import { type AgentEvent, MAIN_AGENT_ID } from '../../../contracts/agent';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { MailKind, RowMail } from '../../mailbox/contract';
import type { HookHandler, TurnRole } from '../../sessions/contract';
import { TELL_USER } from '../contract';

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

const NO_REMINDER = { remind: false };

export interface CompletionCheckDeps {
  // A row in the real state's managers; demo managers are left out.
  isManager(rowId: string): boolean;
  isMailOnlyTurn(sessionId: string): boolean;
  messagesOf(rowId: string, until: number): Promise<readonly RowMail[]>;
  now(): number;
  // The turn role another plugin's app tool declared; a tool that waits on the user reaches the user.
  roleOf(appTool: string): TurnRole;
  log: PluginLog;
}

// What the tracker hears of a session: mail its turn took in, a live agent event, and the turn's end.
export type CompletionCheckEvent =
  | { type: 'mailTakenIn'; ids: readonly number[] }
  | { type: 'agentEvent'; event: AgentEvent }
  | { type: 'turnFinished' };

export interface CompletionCheck {
  note(sessionId: string, event: CompletionCheckEvent): void;
  forget(sessionId: string): void;
  handler: HookHandler;
}

interface SessionTurn {
  mailIds: Set<number>;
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
        mailIds: new Set(),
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
        case 'mailTakenIn':
          for (const id of event.ids) {
            turnOf(sessionId).mailIds.add(id);
          }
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
    handler: async (session, request) =>
      (await isReminderDue(deps, turns.get(session.id), session.id, request))
        ? { remind: true, text: REMINDER_TEXT }
        : NO_REMINDER,
  };
}

// A main-agent call of `tell_user` or of a tool that waits on the user.
function isMainCallReachingUser(
  deps: CompletionCheckDeps,
  event: AgentEvent,
): event is Extract<AgentEvent, { type: 'toolStarted' }> {
  return (
    event.type === 'toolStarted' &&
    event.agentId === MAIN_AGENT_ID &&
    event.appTool !== undefined &&
    (event.appTool === TELL_USER ||
      deps.roleOf(event.appTool) === 'waitsOnUser')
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
  if (turn === undefined || turn.toldUser || turn.mailIds.size === 0) {
    return false;
  }
  const isStop = modeOf(request) === 'stop';
  const isManagersMailOnlyTurn =
    deps.isManager(sessionId) && deps.isMailOnlyTurn(sessionId);
  if (!isStop || !isManagersMailOnlyTurn) {
    return false;
  }
  const { mailIds } = turn;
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
    ({ message }) =>
      mailIds.has(message.id) && COMPLETION_KINDS.has(message.kind),
  );
}

function modeOf(request: unknown): unknown {
  return typeof request === 'object' && request !== null
    ? (request as { mode?: unknown }).mode
    : undefined;
}
