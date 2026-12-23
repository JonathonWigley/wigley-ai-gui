import { type AgentEvent, MAIN_AGENT_ID } from '../../../contracts/agent';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { resultStatusOf } from '../../../shared/final-result';
import {
  type MailMessage,
  type Receipt,
  type RowMail,
  takenInTurn,
} from '../../mailbox/contract';
import { type HookHandler, modeOf } from '../../sessions/contract';

export const COMPLETION_CHECK_HOOK = 'managers.completionCheck';

const ENDING_STATUSES: ReadonlySet<string> = new Set(['done', 'blocked']);

const REMINDER_TEXT =
  "This turn took in a worker's result and told the user nothing. If it finished work the user asked for, or " +
  'the work failed, stopped for good or changed scope, call tell_user now with what finished and what the user owes ' +
  "next. If the work was not the user's, end the turn.";

const NO_REMINDER = { remind: false };

export interface CompletionCheckDeps {
  // A row in the real state's managers; demo managers are left out.
  isManager(rowId: string): boolean;
  isMailOnlyTurn(sessionId: string): boolean;
  messagesOf(rowId: string, until: number): Promise<readonly RowMail[]>;
  now(): number;
  // Whether the app tool's contribution marks it as putting something in front of the user.
  reachesUser(appTool: string): boolean;
  log: PluginLog;
}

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
  // The last of `turnNumbers` to start, and when the first of them started: mail read since then was read in it.
  latestTurn: number | null;
  startedAt: number;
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
        latestTurn: null,
        startedAt: deps.now(),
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
        case 'turnStarted': {
          const turn = turnOf(sessionId);
          turn.turnNumbers.add(event.turn);
          turn.latestTurn = event.turn;
          break;
        }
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

// A stop of a real manager's mail-only turn that took in a worker's done or blocked result and reached the user by no
// tool that finished ok. Mail counts as taken in by the row's receipt that `takenInTurn` places in one of the turn's
// numbers and that was made since the turn started. A `messagesOf` that rejects
// is logged and reminds of nothing.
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
      endsWork(message) &&
      receipts.some(
        (receipt) =>
          receipt.rowId === sessionId && isTakenInTurn(receipt, turn),
      ),
  );
}

function endsWork({ kind, body }: MailMessage): boolean {
  return kind === 'result' && ENDING_STATUSES.has(resultStatusOf(body));
}

function isTakenInTurn(receipt: Receipt, turn: SessionTurn): boolean {
  // A receipt made before the turn started belongs to an earlier turn, whatever its number: a row's turn numbers begin
  // again with each app run, and receipts outlast it.
  if (receipt.at < turn.startedAt) {
    return false;
  }
  const takenTurn = takenInTurn(receipt, turn.latestTurn)?.turn ?? null;
  return takenTurn !== null && turn.turnNumbers.has(takenTurn);
}
