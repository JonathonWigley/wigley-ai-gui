import { describe, expect, it } from 'vitest';
import { type AgentEvent, MAIN_AGENT_ID } from '../../../contracts/agent';
import type {
  MailKind,
  MailMessage,
  Receipt,
  ReceiptState,
  RowMail,
} from '../../mailbox/contract';
import type { SessionInfo } from '../../sessions/contract';
import {
  type CompletionCheckEvent,
  createCompletionCheck,
} from './completion-check';

const SESSION_ID = 'row-m';
const NOW = 9000;
const FORGET = 'forget';

// The app tools their contributions mark as reaching the user, as the sessions plugin answers them.
const REACHING_USER: ReadonlySet<string> = new Set(['tell_user', 'ask_round']);

const REMINDER =
  "This turn took in a worker's result and told the user nothing. If it finished work the user asked for, or " +
  'the work failed, stopped for good or changed scope, call tell_user now with what finished and what the user owes ' +
  "next. If the work was not the user's, end the turn.";

function receipt(
  messageId: number,
  state: ReceiptState,
  turn: number | null,
  at = NOW,
): Receipt {
  return {
    messageId,
    rowId: SESSION_ID,
    state,
    at,
    turn,
    copy: false,
    reason: null,
  };
}

// A message to the row, delivered in the turn numbered as its id unless `receipts` says otherwise.
function rowMail(
  id: number,
  kind: MailKind,
  receipts: readonly Receipt[] = [receipt(id, 'delivered', id)],
  body = 'Status: done — x',
): RowMail {
  return { message: { id, kind, body } as MailMessage, receipts };
}

function resultSaying(...lines: string[]): RowMail {
  return rowMail(7, 'result', undefined, lines.join('\n'));
}

// A mail's delivery receipt carries its id as the turn that took it in, so a turn start for the id takes the mail in.
function takenIn(...ids: number[]): CompletionCheckEvent[] {
  return ids.map((turn) => ({ type: 'turnStarted', turn }));
}

// An app tool call of `agentId` that started and finished, ok or not.
function toolCall(
  appTool: string,
  {
    agentId = MAIN_AGENT_ID,
    ok = true,
  }: { agentId?: string; ok?: boolean } = {},
): CompletionCheckEvent[] {
  const started: AgentEvent = {
    type: 'toolStarted',
    at: 1,
    agentId,
    toolUseId: 't1',
    tool: `mcp__plugin_auri_auri__${appTool}`,
    summary: '',
    appTool,
  };
  const finished: AgentEvent = {
    type: 'toolFinished',
    at: 2,
    agentId,
    toolUseId: 't1',
    ok,
  };
  return [
    { type: 'agentEvent', event: started },
    { type: 'agentEvent', event: finished },
  ];
}

const TURN_FINISHED: CompletionCheckEvent = { type: 'turnFinished' };

describe('createCompletionCheck', () => {
  // Breaks if a reminder skips its manager, mail-only, untold, result-kind or done-or-blocked test, matches unread mail,
  // counts a held receipt, misses mail read in the turn or counts mail read before it, counts a subagent's call, a
  // failed call or a tool not marked as reaching the user, misses a marked tool, keeps a turn past its end or a forget,
  // or reminds or logs nothing when the mailbox read fails.
  it.each<{
    given: string;
    steps: (CompletionCheckEvent | typeof FORGET)[];
    isManager?: boolean;
    mailOnly?: boolean;
    mail?: readonly RowMail[] | 'rejects';
    mode?: string;
    remind: boolean;
    logs?: string[];
  }>([
    {
      given: "a manager's mail-only turn that took in a result",
      steps: [...takenIn(7)],
      remind: true,
    },
    {
      given: 'the same turn after a tell_user finished ok',
      steps: [...takenIn(7), ...toolCall('tell_user')],
      remind: false,
    },
    {
      given: 'the same turn after a tell_user finished not ok',
      steps: [...takenIn(7), ...toolCall('tell_user', { ok: false })],
      remind: true,
    },
    {
      given: 'the same turn after another tool reaching the user finished ok',
      steps: [...takenIn(7), ...toolCall('ask_round')],
      remind: false,
    },
    {
      given: 'the same turn after a form read-back finished ok',
      steps: [...takenIn(7), ...toolCall('collect_last_round')],
      remind: true,
    },
    {
      given: 'the same turn after another app tool finished ok',
      steps: [...takenIn(7), ...toolCall('move_on')],
      remind: true,
    },
    {
      given: "the same turn after a subagent's tell_user finished ok",
      steps: [...takenIn(7), ...toolCall('tell_user', { agentId: 'sub-1' })],
      remind: true,
    },
    {
      given: 'a mail-only turn that took in only a progress message',
      steps: [...takenIn(8)],
      mail: [rowMail(7, 'result'), rowMail(8, 'progress')],
      remind: false,
    },
    {
      given: "a turn the user's message started that took in a result",
      steps: [...takenIn(7)],
      mailOnly: false,
      remind: false,
    },
    {
      given: 'a row that is no manager',
      steps: [...takenIn(7)],
      isManager: false,
      remind: false,
    },
    {
      given: 'a blocked result',
      steps: [...takenIn(7)],
      mail: [resultSaying('Status: blocked — x', 'You need to: nothing')],
      remind: true,
    },
    {
      given: 'a partial result that owes nothing',
      steps: [...takenIn(7)],
      mail: [resultSaying('Status: partial — x', 'You need to: nothing')],
      remind: false,
    },
    {
      given: 'a partial result that owes an install',
      steps: [...takenIn(7)],
      mail: [
        resultSaying('Status: partial — x', 'You need to: install Auri 1.2.3'),
      ],
      remind: false,
    },
    {
      given: 'a result with no labelled lines',
      steps: [...takenIn(7)],
      mail: [resultSaying('Done.')],
      remind: false,
    },
    {
      given: 'a turn that took in a worker-stopped event',
      steps: [...takenIn(4)],
      mail: [rowMail(4, 'worker-stopped')],
      remind: false,
    },
    {
      given: 'a turn that took in a worker-stalled event',
      steps: [...takenIn(4)],
      mail: [rowMail(4, 'worker-stalled')],
      remind: false,
    },
    {
      given: 'a result whose manager receipt is held only, not yet delivered',
      steps: [...takenIn(7)],
      mail: [rowMail(7, 'result', [receipt(7, 'held', null)])],
      remind: false,
    },
    {
      given: 'a result read with read_messages in this turn',
      steps: [...takenIn(7)],
      mail: [rowMail(3, 'result', [receipt(3, 'read', null)])],
      remind: true,
    },
    {
      given: 'a result read with read_messages before this turn started',
      steps: [...takenIn(7)],
      mail: [rowMail(3, 'result', [receipt(3, 'read', null, NOW - 1)])],
      remind: false,
    },
    {
      given: "a result held, then delivered with this turn's number",
      steps: [...takenIn(7)],
      mail: [
        rowMail(7, 'result', [
          receipt(7, 'held', null),
          receipt(7, 'delivered', 7),
        ]),
      ],
      remind: true,
    },
    {
      given:
        'a worker-stopped event in a turn numbered as an earlier app run numbered the turn a result came in',
      steps: [...takenIn(3)],
      mail: [
        rowMail(7, 'result', [receipt(7, 'delivered', 3, NOW - 1)]),
        rowMail(8, 'worker-stopped', [receipt(8, 'delivered', 3)]),
      ],
      remind: false,
    },
    {
      given: 'the next turn, which took in nothing, after a turn end',
      steps: [...takenIn(7), TURN_FINISHED],
      remind: false,
    },
    {
      given: 'the next turn, which took in only a progress message',
      steps: [...takenIn(7), TURN_FINISHED, ...takenIn(8)],
      mail: [rowMail(7, 'result'), rowMail(8, 'progress')],
      remind: false,
    },
    {
      given: 'a turn whose mailbox read rejects',
      steps: [...takenIn(7)],
      mail: 'rejects',
      remind: false,
      logs: [
        `completion check: mail of ${SESSION_ID} not read: mailbox stopped`,
      ],
    },
    {
      given: 'ids that match no message or only a worker-ended one',
      steps: [...takenIn(7, 12)],
      mail: [rowMail(99, 'result'), rowMail(7, 'worker-ended')],
      remind: false,
    },
    {
      given: 'a request whose mode is not stop',
      steps: [...takenIn(7)],
      mode: 'other',
      remind: false,
    },
    {
      given: 'a forgotten session',
      steps: [...takenIn(7), FORGET],
      remind: false,
    },
  ])(
    'createCompletionCheck_RemindsOnceAFinishedResultWentUntold ($given)',
    async (row) => {
      const mail = row.mail ?? [rowMail(7, 'result')];
      const logs: string[] = [];
      const check = createCompletionCheck({
        isManager: () => row.isManager ?? true,
        isMailOnlyTurn: () => row.mailOnly ?? true,
        messagesOf: (rowId, until) => {
          if (mail === 'rejects') {
            return Promise.reject(new Error('mailbox stopped'));
          }
          return Promise.resolve(
            rowId === SESSION_ID && until === NOW ? mail : [],
          );
        },
        now: () => NOW,
        reachesUser: (appTool) => REACHING_USER.has(appTool),
        log: (line) => logs.push(line),
      });
      for (const step of row.steps) {
        if (step === FORGET) {
          check.forget(SESSION_ID);
        } else {
          check.note(SESSION_ID, step);
        }
      }

      const reply = await check.handler(
        { id: SESSION_ID, info: {} as SessionInfo },
        { mode: row.mode ?? 'stop' },
      );

      expect(reply).toEqual(
        row.remind ? { remind: true, text: REMINDER } : { remind: false },
      );
      expect(logs).toEqual(row.logs ?? []);
    },
  );
});
