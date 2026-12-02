import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { ChatMainExports, ChatSessionInfo } from '../../chat/contract';
import {
  type Participant,
  participantKey,
  type PostKind,
  type RoomMessage,
  sessionThread,
} from '../contract';
import type { ReportingLines } from './reporting-lines';
import type { RoomService } from './room-service';
import type { Roster } from './roster';

const WAKING_KINDS: readonly PostKind[] = ['question', 'blocker', 'handoff'];

type Lines = Pick<ReportingLines, 'reportsTo' | 'isReportedTo'>;

// `chatState` reads the row's `chat.session` value, undefined before it has
// one. `reportingLines` is read once per message. `onTurnStarted` hears chat's
// `turnStarted`, `onTurnFinished` its `turnFinished`, `onSessionEnded`
// sessions' `ended`.
export interface DeliveryDeps {
  readonly room: Pick<RoomService, 'onMessage' | 'unreadAddressed'>;
  readonly roster: Pick<Roster, 'sessions' | 'participant' | 'roomOf'>;
  readonly chat: Pick<ChatMainExports, 'profileOf' | 'send' | 'sendIntoTurn'>;
  readonly reportingLines: () => Lines;
  chatState(
    rowId: string,
  ): Pick<ChatSessionInfo, 'activity' | 'running'> | undefined;
  onTurnStarted(listener: (sessionId: string) => void): Disposable;
  onTurnFinished(
    listener: (sessionId: string, how: 'idle' | 'rested') => void,
  ): Disposable;
  onSessionEnded(listener: (sessionId: string) => void): Disposable;
  readonly log: PluginLog;
}

// What reaches a row for a message. `line` marks a post along a reporting
// line: its text carries the message, and it may enter a running turn.
interface Wake {
  readonly text: string;
  readonly line: boolean;
}

// A wake held for a busy or resting row. `tracksUnread` is false for a post
// `unreadAddressed` never returns (an empty `to` in the row's own thread),
// which goes out without the unread check.
interface PendingWake extends Wake {
  readonly room: string;
  readonly id: number;
  readonly tracksUnread: boolean;
}

function addresses(message: RoomMessage, participant: Participant): boolean {
  const key = participantKey(participant);
  return message.to.some((target) => participantKey(target) === key);
}

function isMessage(message: RoomMessage, room: string, id: number): boolean {
  return message.room === room && message.id === id;
}

function pendingKey(wake: Pick<PendingWake, 'room' | 'id'>): string {
  return `${wake.room}#${wake.id}`;
}

function isUnread(unread: readonly RoomMessage[], wake: PendingWake): boolean {
  return (
    !wake.tracksUnread ||
    unread.some((each) => isMessage(each, wake.room, wake.id))
  );
}

// Names the room only when it is not the session's own.
function whereOf(message: RoomMessage, ownRoom: string | null): string {
  return message.room === ownRoom
    ? `thread ${message.thread}`
    : `thread ${message.thread} of room ${message.room}`;
}

function wakeText(
  message: RoomMessage,
  isUserWord: boolean,
  ownRoom: string | null,
): string {
  const where = whereOf(message, ownRoom);
  return isUserWord
    ? `Chatroom: the user wrote to you in ${where}. Call chatroom_read to read it.`
    : `Chatroom: ${message.from.name} sent you a ${message.kind} in ${where}. Call chatroom_read to read it.`;
}

// A post along a reporting line, delivered whole.
export function deliveredText(
  message: RoomMessage,
  ownRoom: string | null,
): string {
  const { name } = message.from;
  return `Chatroom: ${name} sent you a ${message.kind} (#${message.id}, ${whereOf(message, ownRoom)}):\n\n${message.body}\n\nReply with chatroom_post to "${name}".`;
}

// Whether `message` is a main agent's post along a reporting line to row
// `rowId`: from the session the row reports to, addressed to the row or with
// an empty `to` in the row's own thread; from a session others report to,
// addressed to another session others report to; or a question, blocker or
// handoff from a session that reports to the row, addressed to the row.
function isLinePost(
  message: RoomMessage,
  rowId: string,
  mainAgent: Participant,
  lines: Lines,
): boolean {
  const { from } = message;
  const senderRow =
    from.kind === 'agent' && from.agentId === null ? from.rowId : null;
  if (senderRow === null || senderRow === rowId) {
    return false;
  }
  const isAddressed = addresses(message, mainAgent);
  const isInRowThread =
    message.to.length === 0 && message.thread === sessionThread(rowId);
  const isFromReportsTo = lines.reportsTo(rowId) === senderRow;
  const isBetweenReportedTo =
    lines.isReportedTo(senderRow) && lines.isReportedTo(rowId);
  const isAskFromReporter =
    lines.reportsTo(senderRow) === rowId &&
    isAddressed &&
    WAKING_KINDS.includes(message.kind as PostKind);
  return (
    (isFromReportsTo && (isAddressed || isInRowThread)) ||
    (isBetweenReportedTo && isAddressed) ||
    isAskFromReporter
  );
}

// Wakes an app-run session's main agent with a chat message when a question,
// blocker or handoff in any room names it, or the user's word reaches it: at
// once when the session is idle with its process running, else at its next
// idle turn end if still unread. A post along a reporting line (from the
// session it reports to, or between sessions others report to, of any kind; or
// a question, blocker or handoff from a session that reports to it)
// carries the whole message instead, and reaches a running turn at once; one a
// running turn did not take, or one for a resting session, goes out at the
// session's next turn start, else at its next idle turn end. A resting session
// (no process running: stopped, exited, or not started since the app opened)
// is never woken, so a wake never starts a resting session's process.
export function startDelivery(deps: DeliveryDeps): Disposable {
  const { room, roster, chat } = deps;

  const isRunning = (rowId: string): boolean =>
    deps.chatState(rowId)?.running === true;
  const isIdle = (rowId: string): boolean =>
    isRunning(rowId) && deps.chatState(rowId)?.activity === 'idle';
  // Row id → `<room>#<message id>` → the wake, for rows that were busy or
  // resting.
  const pending = new Map<string, Map<string, PendingWake>>();
  let isStopped = false;

  const send = (rowId: string, text: string): void => {
    if (isStopped) {
      return;
    }
    chat.send(rowId, { text, images: [] }).catch((error: unknown) => {
      deps.log(`chatroom wake not sent to ${rowId}: ${errorText(error)}`);
    });
  };

  const keepPending = (rowId: string, wake: PendingWake): void => {
    const wakes = pending.get(rowId) ?? new Map<string, PendingWake>();
    wakes.set(pendingKey(wake), wake);
    pending.set(rowId, wakes);
  };

  // Writes a line post into the row's running turn; one the turn does not
  // take goes out at once when the row is idle by then, else waits.
  const deliverIntoTurn = async (
    rowId: string,
    wake: PendingWake,
  ): Promise<void> => {
    if (isStopped) {
      return;
    }
    let isTaken = false;
    try {
      isTaken = await chat.sendIntoTurn(rowId, {
        text: wake.text,
        images: [],
      });
    } catch (error: unknown) {
      deps.log(
        `chatroom post not sent into the turn of ${rowId}: ${errorText(error)}`,
      );
    }
    if (isTaken || isStopped) {
      return;
    }
    if (isIdle(rowId)) {
      send(rowId, wake.text);
    } else {
      keepPending(rowId, wake);
    }
  };

  // The wake when `message` reaches the row's main agent, else null.
  const wakeFor = async (
    message: RoomMessage,
    rowId: string,
    mainAgent: Participant,
    lines: Lines,
  ): Promise<Wake | null> => {
    const ownRoom = roster.roomOf(rowId);
    const isAddressed = addresses(message, mainAgent);
    const isAddressedAsk =
      isAddressed && WAKING_KINDS.includes(message.kind as PostKind);
    if (message.userWord) {
      if (isAddressed) {
        return { text: wakeText(message, true, ownRoom), line: false };
      }
      if (message.to.length === 0) {
        const unread = await room.unreadAddressed(mainAgent, message.room);
        if (unread.some((each) => isMessage(each, message.room, message.id))) {
          return { text: wakeText(message, true, ownRoom), line: false };
        }
      }
    }
    if (isLinePost(message, rowId, mainAgent, lines)) {
      return { text: deliveredText(message, ownRoom), line: true };
    }
    return isAddressedAsk
      ? { text: wakeText(message, false, ownRoom), line: false }
      : null;
  };

  const heard = async (message: RoomMessage): Promise<void> => {
    const lines = deps.reportingLines();
    const rows = roster
      .sessions()
      .filter(({ rowId }) => chat.profileOf(rowId) !== null);
    for (const { rowId } of rows) {
      const mainAgent = roster.participant(rowId, null);
      const wake = await wakeFor(message, rowId, mainAgent, lines);
      if (wake === null || isStopped) {
        continue;
      }
      const held: PendingWake = {
        ...wake,
        room: message.room,
        id: message.id,
        tracksUnread: !wake.line || addresses(message, mainAgent),
      };
      if (isIdle(rowId)) {
        send(rowId, wake.text);
      } else if (wake.line && isRunning(rowId)) {
        void deliverIntoTurn(rowId, held);
      } else {
        keepPending(rowId, held);
      }
    }
  };

  // At an idle turn end: every held wake still unread, by `send`.
  const sendPending = async (rowId: string): Promise<void> => {
    const wakes = pending.get(rowId);
    if (wakes === undefined) {
      return;
    }
    pending.delete(rowId);
    const unread = await room.unreadAddressed(roster.participant(rowId, null));
    for (const wake of wakes.values()) {
      if (isUnread(unread, wake)) {
        send(rowId, wake.text);
      }
    }
  };

  // At a turn start: every held line post still unread, into the turn.
  const sendPendingIntoTurn = async (rowId: string): Promise<void> => {
    const wakes = pending.get(rowId);
    if (wakes === undefined) {
      return;
    }
    const lineWakes = [...wakes.values()].filter((wake) => wake.line);
    if (lineWakes.length === 0) {
      return;
    }
    for (const wake of lineWakes) {
      wakes.delete(pendingKey(wake));
    }
    if (wakes.size === 0) {
      pending.delete(rowId);
    }
    const unread = await room.unreadAddressed(roster.participant(rowId, null));
    for (const wake of lineWakes) {
      if (isUnread(unread, wake)) {
        await deliverIntoTurn(rowId, wake);
      }
    }
  };

  const logFailure = (what: string) => (error: unknown) => {
    deps.log(`chatroom ${what} failed: ${errorText(error)}`);
  };

  const listeners = [
    room.onMessage((message) => {
      heard(message).catch(logFailure('wake'));
    }),
    deps.onTurnStarted((sessionId) => {
      sendPendingIntoTurn(sessionId).catch(logFailure('pending line post'));
    }),
    deps.onTurnFinished((sessionId, how) => {
      if (how === 'idle') {
        sendPending(sessionId).catch(logFailure('pending wake'));
      }
    }),
    deps.onSessionEnded((sessionId) => {
      pending.delete(sessionId);
    }),
  ];

  return {
    dispose() {
      isStopped = true;
      for (const listener of listeners) {
        listener.dispose();
      }
      pending.clear();
    },
  };
}
