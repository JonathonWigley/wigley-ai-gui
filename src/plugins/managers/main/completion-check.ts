import { type AgentEvent, MAIN_AGENT_ID } from '../../../contracts/agent';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { MailKind, RowMail } from '../../mailbox/contract';
import type { HookHandler } from '../../sessions/contract';
import { heldCountText } from './hold-note';

export const COMPLETION_CHECK_HOOK = 'managers.completionCheck';

// The mail that hands a manager the end of a worker's work.
const COMPLETION_KINDS: ReadonlySet<MailKind> = new Set<MailKind>([
  'result',
  'worker-stopped',
]);

const REMINDER_TEXT =
  "This turn took in a worker's result or stop and told the user nothing. If it finished work the user asked for, or " +
  'the work failed, stopped for good or changed scope, call tell_user now with what finished and what the user owes ' +
  "next. If the work was not the user's, end the turn.";

// A reply names the hold when it holds the word `held`.
const NAMES_THE_HOLD = /\bheld\b/i;

// The reminder to a held manager whose reply said nothing of the hold.
export function holdReminderText(waiting: number): string {
  return (
    `Your mailbox is held since the user's stop: ${heldCountText(waiting)}, and this reply does not say so. If the ` +
    'matter the user stopped you on is closed, call move_on now, tell the user you moved on and ask whether they want ' +
    `anything more on it. Otherwise end the reply with a line saying ${heldCountText(waiting)}.`
  );
}

const NO_REMINDER = { remind: false };

export interface CompletionCheckDeps {
  // A row in the real state's managers; demo managers are left out.
  isManager(rowId: string): boolean;
  isMailOnlyTurn(sessionId: string): boolean;
  messagesOf(rowId: string, until: number): Promise<readonly RowMail[]>;
  // The mailbox's `heldCount`: the messages a stop hold keeps from the row, null while none is up.
  heldCount(rowId: string): number | null;
  now(): number;
  // Whether the app tool's contribution marks it as putting something in front of the user.
  reachesUser(appTool: string): boolean;
  log: PluginLog;
}

// What the tracker hears of a session: a turn that started, a live agent event, and the turn's end.
export type CompletionCheckEvent =
  | { type: 'turnStarted'; turn: number }
  | { type: 'agentEvent'; event: AgentEvent }
  | { type: 'turnFinished' };

export interface CompletionCheck {
  note(sessionId: string, event: CompletionCheckEvent): void;
  forget(sessionId: string): void;
  handler: HookHandler;
}

interface SessionTurn {
  // The row's turn numbers since the last turn end; mail delivered in one of them was taken in by this turn.
  turnNumbers: Set<number>;
  // The main agent's calls that reach the user and have not finished yet.
  tellingCallIds: Set<string>;
  toldUser: boolean;
}

// Answers the completion Stop hook from what each session's turn took in and called, from one turn end to the next.
export function createCompletionCheck(
  deps: CompletionCheckDeps,
): CompletionCheck {
  const turns = new Map<string, SessionTurn>();

  const turnOf = (sessionId: string): SessionTurn => {
    let turn = turns.get(sessionId);
    if (turn === undefined) {
      turn = {
        turnNumbers: new Set(),
        tellingCallIds: new Set(),
        toldUser: false,
      };
      turns.set(sessionId, turn);
    }
    return turn;
  };

  return {
    note(sessionId, event) {
      switch (event.type) {
        case 'turnStarted':
          turnOf(sessionId).turnNumbers.add(event.turn);
          break;
        case 'agentEvent': {
          // The turn told the user once a main-agent call that reaches the user finishes ok.
          const agentEvent = event.event;
          if (isMainCallReachingUser(deps, agentEvent)) {
            turnOf(sessionId).tellingCallIds.add(agentEvent.toolUseId);
          } else if (agentEvent.type === 'toolFinished') {
            const turn = turns.get(sessionId);
            if (
              turn?.tellingCallIds.delete(agentEvent.toolUseId) &&
              agentEvent.ok
            ) {
              turn.toldUser = true;
            }
          }
          break;
        }
        case 'turnFinished':
          turns.delete(sessionId);
          break;
      }
    },
    forget: (sessionId) => {
      turns.delete(sessionId);
    },
    handler: async (session, request) => {
      const texts = [
        (await isReminderDue(deps, turns.get(session.id), session.id, request))
          ? REMINDER_TEXT
          : null,
        holdReminderOf(deps, session.id, request),
      ].filter((text) => text !== null);
      return texts.length === 0
        ? NO_REMINDER
        : { remind: true, text: texts.join('\n\n') };
    },
  };
}

// The hold reminder for a stop of a held real manager whose reply, the hook's `reply`, does not name the hold; null
// otherwise, and for a request that carries no reply text.
function holdReminderOf(
  deps: CompletionCheckDeps,
  sessionId: string,
  request: unknown,
): string | null {
  const reply = replyOf(request);
  const isHeldManagersStop =
    modeOf(request) === 'stop' && deps.isManager(sessionId);
  if (!isHeldManagersStop || reply === null) {
    return null;
  }
  const waiting = deps.heldCount(sessionId);
  const hidesWaitingMail =
    waiting !== null && waiting > 0 && !NAMES_THE_HOLD.test(reply);
  return !hidesWaitingMail ? null : holdReminderText(waiting);
}

// A main-agent call of an app tool marked as reaching the user.
function isMainCallReachingUser(
  deps: CompletionCheckDeps,
  event: AgentEvent,
): event is Extract<AgentEvent, { type: 'toolStarted' }> {
  return (
    event.type === 'toolStarted' &&
    event.agentId === MAIN_AGENT_ID &&
    event.appTool !== undefined &&
    deps.reachesUser(event.appTool)
  );
}

// A stop of a real manager's mail-only turn that took in a worker's result or stop and reached the user by no tool
// that finished ok. A `messagesOf` that rejects is logged and reminds of nothing.
async function isReminderDue(
  deps: CompletionCheckDeps,
  turn: SessionTurn | undefined,
  sessionId: string,
  request: unknown,
): Promise<boolean> {
  if (turn === undefined || turn.toldUser || turn.turnNumbers.size === 0) {
    return false;
  }
  const isStop = modeOf(request) === 'stop';
  const isManagersMailOnlyTurn =
    deps.isManager(sessionId) && deps.isMailOnlyTurn(sessionId);
  if (!isStop || !isManagersMailOnlyTurn) {
    return false;
  }
  const { turnNumbers } = turn;
  let mail: readonly RowMail[];
  try {
    mail = await deps.messagesOf(sessionId, deps.now());
  } catch (error) {
    deps.log(
      `completion check: mail of ${sessionId} not read: ${errorText(error)}`,
    );
    return false;
  }
  return mail.some(
    ({ message, receipts }) =>
      COMPLETION_KINDS.has(message.kind) &&
      receipts.some(
        (receipt) =>
          receipt.rowId === sessionId &&
          receipt.state === 'delivered' &&
          receipt.turn !== null &&
          turnNumbers.has(receipt.turn),
      ),
  );
}

function modeOf(request: unknown): unknown {
  return typeof request === 'object' && request !== null
    ? (request as { mode?: unknown }).mode
    : undefined;
}

// The request's `reply`, the main agent's last text of the turn; null when it carries none.
function replyOf(request: unknown): string | null {
  const reply =
    typeof request === 'object' && request !== null
      ? (request as { reply?: unknown }).reply
      : undefined;
  return typeof reply === 'string' ? reply : null;
}
