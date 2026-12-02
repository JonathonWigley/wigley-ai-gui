import type { MessageNotice, NoticeKind } from '../../../contracts/agent';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { firstLine } from '../../../shared/first-line';
import type {
  ChatMainExports,
  ChatSessionInfo,
  SendPrefix,
} from '../../chat/contract';
import {
  isWakingKind,
  type Participant,
  participantKey,
  type PostKind,
  type RoomMessage,
  sessionThread,
  WAKING_KINDS,
} from '../contract';
import type { ReportingLines } from './reporting-lines';
import type { RoomService } from './room-service';
import type { Roster } from './roster';

// The kinds of a worker's post to its manager that start the resting manager.
const MANAGER_WAKING_KINDS: readonly PostKind[] = [...WAKING_KINDS, 'result'];

// The post kinds a notice names as its own kind; every other post is a `note`.
const POST_NOTICE_KINDS = [
  'question',
  'blocker',
  'handoff',
  'result',
] as const satisfies readonly NoticeKind[];

// The most code points of a notice's summary.
const NOTICE_SUMMARY_MAX = 200;

type Lines = Pick<ReportingLines, 'reportsTo' | 'isReportedTo'>;

// `chatState` reads the row's `chat.session` value, undefined before it has
// one. `reportingLines` is read once per message. `onTurnFinished` hears
// chat's `turnFinished`, `onSessionEnded` sessions' `ended`.
export interface DeliveryDeps {
  readonly room: Pick<
    RoomService,
    'onMessage' | 'unreadAddressed' | 'isUnread' | 'onRead'
  >;
  readonly roster: Pick<Roster, 'sessions' | 'participant' | 'roomOf' | 'has'>;
  readonly chat: Pick<
    ChatMainExports,
    | 'profileOf'
    | 'send'
    | 'sendIntoTurn'
    | 'addSendPrefix'
    | 'oweNotice'
    | 'takeInNotice'
  >;
  readonly reportingLines: () => Lines;
  chatState(
    rowId: string,
  ): Pick<ChatSessionInfo, 'activity' | 'running' | 'userStopped'> | undefined;
  onTurnFinished(
    listener: (sessionId: string, how: 'idle' | 'rested') => void,
  ): Disposable;
  onSessionEnded(listener: (sessionId: string) => void): Disposable;
  readonly log: PluginLog;
}

// What reaches a row for a message. `line` marks a post along a reporting
// line: its text carries the message, and it may enter a running turn.
// `startsResting` marks a worker's post that starts its resting manager.
interface Wake {
  readonly text: string;
  readonly line: boolean;
  readonly startsResting: boolean;
}

// A text for a row, sent or owed, for the message it came from, with that
// message's notice.
interface OwedText {
  readonly text: string;
  readonly room: string;
  readonly id: number;
  readonly notice: MessageNotice;
}

// The notice each text a row gets for `message` carries.
export function noticeOf(message: RoomMessage): MessageNotice {
  const postKind = message.userWord
    ? undefined
    : POST_NOTICE_KINDS.find((kind) => kind === message.kind);
  return {
    id: `chatroom:${message.room}#${message.id}`,
    from: message.from.name,
    kind: postKind ?? 'note',
    summary: firstLine(message.body, NOTICE_SUMMARY_MAX),
  };
}

function addresses(message: RoomMessage, participant: Participant): boolean {
  const key = participantKey(participant);
  return message.to.some((target) => participantKey(target) === key);
}

function isMessage(message: RoomMessage, room: string, id: number): boolean {
  return message.room === room && message.id === id;
}

function owedKey(owed: Pick<OwedText, 'room' | 'id'>): string {
  return `${owed.room}#${owed.id}`;
}

// The main agent's row of `participant`, else null.
function mainAgentRow(participant: Participant): string | null {
  return participant.kind === 'agent' && participant.agentId === null
    ? participant.rowId
    : null;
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

// Whether `message` is a main agent's post addressed to row `rowId`'s main
// agent from a session that reports to the row, of one of `kinds`.
function isReporterPost(
  message: RoomMessage,
  rowId: string,
  mainAgent: Participant,
  lines: Lines,
  kinds: readonly PostKind[],
): boolean {
  const senderRow = mainAgentRow(message.from);
  return (
    senderRow !== null &&
    lines.reportsTo(senderRow) === rowId &&
    addresses(message, mainAgent) &&
    kinds.some((kind) => kind === message.kind)
  );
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
  const senderRow = mainAgentRow(message.from);
  if (senderRow === null || senderRow === rowId) {
    return false;
  }
  const isAddressed = addresses(message, mainAgent);
  const isInRowThread =
    message.to.length === 0 && message.thread === sessionThread(rowId);
  const isFromReportsTo = lines.reportsTo(rowId) === senderRow;
  const isBetweenReportedTo =
    lines.isReportedTo(senderRow) && lines.isReportedTo(rowId);
  const isAskFromReporter = isReporterPost(
    message,
    rowId,
    mainAgent,
    lines,
    WAKING_KINDS,
  );
  return (
    (isFromReportsTo && (isAddressed || isInRowThread)) ||
    (isBetweenReportedTo && isAddressed) ||
    isAskFromReporter
  );
}

// Wakes an app-run session's main agent with a chat message when a question,
// blocker or handoff in any room names it, or the user's word reaches it: at
// once when the session is idle with its process running. A post along a
// reporting line (from the session it reports to, or between sessions others
// report to, of any kind; or a question, blocker or handoff from a session
// that reports to it) carries the whole message instead, and reaches a running
// turn at once. A worker's question, blocker, handoff or result to its resting
// manager starts the manager by `send`, unless the user stopped it; a start
// that fails is owed while the manager's session lives. Every other wake or
// post for a busy or resting session is owed to it: chat is told its notice at
// once, it leads the next message chat writes to start a turn there (the send
// prefix), and what is still owed and unread at the session's next idle turn
// end goes by `send`. Every text carries its message's notice
// (`noticeOf`). A read that leaves an owed message read drops its text and
// tells chat its notice was taken in.
export function startDelivery(deps: DeliveryDeps): Disposable {
  const { room, roster, chat } = deps;

  const isRunning = (rowId: string): boolean =>
    deps.chatState(rowId)?.running === true;
  const isIdle = (rowId: string): boolean =>
    isRunning(rowId) && deps.chatState(rowId)?.activity === 'idle';
  const isUserStopped = (rowId: string): boolean =>
    deps.chatState(rowId)?.userStopped === true;
  // Row id → `<room>#<message id>` → the text owed, in the order owed.
  const owed = new Map<string, Map<string, OwedText>>();
  let isStopped = false;

  const logFailure = (what: string) => (error: unknown) => {
    deps.log(`chatroom ${what} failed: ${errorText(error)}`);
  };

  const owe = (rowId: string, text: OwedText): void => {
    const texts = owed.get(rowId) ?? new Map<string, OwedText>();
    texts.set(owedKey(text), text);
    owed.set(rowId, texts);
    chat.oweNotice(rowId, text.notice);
  };

  // Removes each of `texts` the row still owes as that same entry; returns
  // those it removed.
  const dropOwed = (rowId: string, texts: readonly OwedText[]): OwedText[] => {
    const rowTexts = owed.get(rowId);
    if (rowTexts === undefined) {
      return [];
    }
    const dropped = texts.filter(
      (text) => rowTexts.get(owedKey(text)) === text,
    );
    for (const text of dropped) {
      rowTexts.delete(owedKey(text));
    }
    if (rowTexts.size === 0) {
      owed.delete(rowId);
    }
    return dropped;
  };

  // The agent read each of `texts` some other way: chat hears its notice
  // taken in.
  const takeIn = (rowId: string, texts: readonly OwedText[]): void => {
    if (isStopped) {
      return;
    }
    for (const text of texts) {
      chat.takeInNotice(rowId, text.notice.id);
    }
  };

  // Each of `texts` whose message the row's main agent has read, in order.
  const readOf = async (
    rowId: string,
    texts: readonly OwedText[],
  ): Promise<OwedText[]> => {
    const mainAgent = roster.participant(rowId, null);
    const unread = await Promise.all(
      texts.map((text) => room.isUnread(mainAgent, text.room, text.id)),
    );
    return texts.filter((_text, index) => !unread[index]);
  };

  // Drops each of `texts` whose message the row's main agent has read.
  const dropRead = async (
    rowId: string,
    texts: readonly OwedText[],
  ): Promise<void> => {
    const read = await readOf(rowId, texts);
    takeIn(rowId, dropOwed(rowId, read));
  };

  // Owes `texts` again, ahead of what was owed since, then drops those read
  // while they were out.
  const oweAgain = (rowId: string, texts: readonly OwedText[]): void => {
    if (isStopped) {
      return;
    }
    const since = owed.get(rowId) ?? new Map<string, OwedText>();
    const returned = texts.filter((text) => !since.has(owedKey(text)));
    if (returned.length === 0) {
      return;
    }
    owed.set(
      rowId,
      new Map([
        ...returned.map((text): [string, OwedText] => [owedKey(text), text]),
        ...since,
      ]),
    );
    dropRead(rowId, returned).catch(logFailure('returned owed text'));
  };

  const prefixFor = ({ rowId }: { rowId: string }): SendPrefix | null => {
    const texts = [...(owed.get(rowId)?.values() ?? [])];
    if (texts.length === 0) {
      return null;
    }
    return {
      text: '',
      noticed: texts.map(({ notice, text }) => ({ notice, text })),
      delivered: () => {
        dropOwed(rowId, texts);
      },
      returned: () => oweAgain(rowId, texts),
    };
  };

  // Sends `text` to the row by chat's `send`; with `oweOnFailure`, a send that
  // fails while the row's session lives owes it.
  const send = (
    rowId: string,
    text: OwedText,
    { oweOnFailure }: { oweOnFailure: boolean },
  ): void => {
    if (isStopped) {
      return;
    }
    chat
      .send(rowId, { text: text.text, images: [], notice: text.notice })
      .catch((error: unknown) => {
        deps.log(`chatroom wake not sent to ${rowId}: ${errorText(error)}`);
        const isOwed = oweOnFailure && !isStopped && roster.has(rowId);
        if (isOwed) {
          owe(rowId, text);
        }
      });
  };

  // Writes a line post into the row's running turn; one the turn does not
  // take goes out at once when the row is idle by then, else is owed.
  const deliverIntoTurn = async (
    rowId: string,
    text: OwedText,
  ): Promise<void> => {
    if (isStopped) {
      return;
    }
    let isTaken = false;
    try {
      isTaken = await chat.sendIntoTurn(rowId, {
        text: text.text,
        images: [],
        notice: text.notice,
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
      send(rowId, text, { oweOnFailure: false });
    } else {
      owe(rowId, text);
    }
  };

  // Whether `message` is among those the room counts unread and addressed to
  // `mainAgent`.
  const isUnreadAddressed = async (
    message: RoomMessage,
    mainAgent: Participant,
  ): Promise<boolean> => {
    const unread = await room.unreadAddressed(mainAgent, message.room);
    return unread.some((each) => isMessage(each, message.room, message.id));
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
    const isUserWordToRow =
      message.userWord &&
      (isAddressed ||
        (message.to.length === 0 &&
          (await isUnreadAddressed(message, mainAgent))));
    const startsResting =
      !isRunning(rowId) &&
      isReporterPost(message, rowId, mainAgent, lines, MANAGER_WAKING_KINDS);
    if (isUserWordToRow) {
      return {
        text: wakeText(message, true, ownRoom),
        line: false,
        startsResting,
      };
    }
    if (isLinePost(message, rowId, mainAgent, lines) || startsResting) {
      return {
        text: deliveredText(message, ownRoom),
        line: true,
        startsResting,
      };
    }
    return isAddressed && isWakingKind(message.kind)
      ? { text: wakeText(message, false, ownRoom), line: false, startsResting }
      : null;
  };

  const heard = async (message: RoomMessage): Promise<void> => {
    const lines = deps.reportingLines();
    const notice = noticeOf(message);
    const rows = roster
      .sessions()
      .filter(({ rowId }) => chat.profileOf(rowId) !== null);
    for (const { rowId } of rows) {
      const mainAgent = roster.participant(rowId, null);
      const wake = await wakeFor(message, rowId, mainAgent, lines);
      if (wake === null || isStopped) {
        continue;
      }
      const text: OwedText = {
        text: wake.text,
        room: message.room,
        id: message.id,
        notice,
      };
      if (isIdle(rowId)) {
        send(rowId, text, { oweOnFailure: false });
      } else if (wake.line && isRunning(rowId)) {
        void deliverIntoTurn(rowId, text);
      } else if (wake.startsResting && !isUserStopped(rowId)) {
        send(rowId, text, { oweOnFailure: true });
      } else {
        owe(rowId, text);
      }
    }
  };

  // At an idle turn end: every owed text still unread, by `send`, oldest
  // first; the rest the agent read in the meantime.
  const sendOwed = async (rowId: string): Promise<void> => {
    const texts = owed.get(rowId);
    if (texts === undefined) {
      return;
    }
    owed.delete(rowId);
    const entries = [...texts.values()];
    const read = await readOf(rowId, entries);
    takeIn(rowId, read);
    for (const text of entries) {
      if (!read.includes(text)) {
        send(rowId, text, { oweOnFailure: false });
      }
    }
  };

  const listeners = [
    chat.addSendPrefix(prefixFor),
    room.onMessage((message) => {
      heard(message).catch(logFailure('wake'));
    }),
    room.onRead((reader, rooms) => {
      const rowId = mainAgentRow(reader);
      if (rowId === null) {
        return;
      }
      const texts = owed.get(rowId);
      if (texts === undefined) {
        return;
      }
      const inRooms = [...texts.values()].filter((text) =>
        rooms.includes(text.room),
      );
      dropRead(rowId, inRooms).catch(logFailure('read owed text'));
    }),
    deps.onTurnFinished((sessionId, how) => {
      if (how === 'idle') {
        sendOwed(sessionId).catch(logFailure('owed wake'));
      }
    }),
    deps.onSessionEnded((sessionId) => {
      owed.delete(sessionId);
    }),
  ];

  return {
    dispose() {
      isStopped = true;
      for (const listener of listeners) {
        listener.dispose();
      }
      owed.clear();
    },
  };
}
