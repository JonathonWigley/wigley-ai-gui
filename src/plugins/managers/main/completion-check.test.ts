import { describe, expect, it } from 'vitest';
import { type AgentEvent, MAIN_AGENT_ID } from '../../../contracts/agent';
import type { MailKind, MailMessage, RowMail } from '../../mailbox/contract';
import type { SessionInfo } from '../../sessions/contract';
import {
  type CompletionCheckEvent,
  createCompletionCheck,
  holdReminderText,
} from './completion-check';

const SESSION_ID = 'row-m';
const NOW = 9000;
const FORGET = 'forget';

// The app tools their contributions mark as reaching the user, as the sessions plugin answers them.
const REACHING_USER: ReadonlySet<string> = new Set(['tell_user', 'ask_round']);

const REMINDER =
  "This turn took in a worker's result or stop and told the user nothing. If it finished work the user asked for, or " +
  'the work failed, stopped for good or changed scope, call tell_user now with what finished and what the user owes ' +
  "next. If the work was not the user's, end the turn.";

function rowMail(id: number, kind: MailKind): RowMail {
  return {
    message: { id, kind } as MailMessage,
    receipts: [
      {
        messageId: id,
        rowId: SESSION_ID,
        state: 'delivered',
        at: 1,
        turn: id,
        copy: false,
        reason: null,
      },
    ],
  };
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
  // Breaks if a reminder skips its manager, mail-only, untold or completion-kind test, matches mail by kind alone,
  // counts a subagent's call, a failed call or a tool not marked as reaching the user, misses a marked tool, keeps a turn
  // past its end or a forget, or reminds or logs nothing when the mailbox read fails.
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
      given: 'a turn that took in a worker-stopped event',
      steps: [...takenIn(4)],
      mail: [rowMail(4, 'worker-stopped')],
      remind: true,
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
  ])('$given → remind $remind', async (row) => {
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
      heldCount: () => null,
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
  });

  // Breaks if a held manager's reply that hides the hold goes through, a reply naming it is sent back, a row with no
  // hold, no manager, no reply or no stop is reminded, or the hold reminder drops the completion reminder beside it.
  it.each<{
    given: string;
    reply?: string;
    held?: number | null;
    isManager?: boolean;
    mode?: string;
    // A mail-only turn that took in a result, so the completion reminder is due too.
    tookInResult?: boolean;
    text: string | null;
  }>([
    {
      given: 'a held manager whose reply says nothing waits',
      reply: 'Nothing needs you right now.',
      text: holdReminderText(2),
    },
    {
      given: 'a held manager whose reply names the held messages',
      reply: 'Fixed the brief.\n\n2 held messages wait.',
      text: null,
    },
    {
      given: 'a held manager whose reply says Held in another case',
      reply: 'HELD items are waiting.',
      text: null,
    },
    {
      given: 'a manager with no hold up',
      reply: 'Nothing needs you right now.',
      held: null,
      text: null,
    },
    {
      given: 'a held row that is no manager',
      reply: 'Done.',
      isManager: false,
      text: null,
    },
    {
      given: 'a held manager with nothing waiting yet',
      reply: 'Nothing needs you right now.',
      held: 0,
      text: null,
    },
    {
      given: 'a stop that carries no reply',
      text: null,
    },
    {
      given: 'a request whose mode is not stop',
      reply: 'Done.',
      mode: 'other',
      text: null,
    },
    {
      given: 'a held manager whose turn also owes the completion reminder',
      reply: 'Done.',
      tookInResult: true,
      text: `${REMINDER}\n\n${holdReminderText(2)}`,
    },
  ])('hold reminder: $given', async (row) => {
    const check = createCompletionCheck({
      isManager: () => row.isManager ?? true,
      isMailOnlyTurn: () => true,
      messagesOf: () => Promise.resolve([rowMail(7, 'result')]),
      heldCount: () => (row.held === undefined ? 2 : row.held),
      now: () => NOW,
      reachesUser: (appTool) => REACHING_USER.has(appTool),
      log: () => undefined,
    });
    if (row.tookInResult === true) {
      for (const step of takenIn(7)) {
        check.note(SESSION_ID, step);
      }
    }

    const answer = await check.handler(
      { id: SESSION_ID, info: {} as SessionInfo },
      { mode: row.mode ?? 'stop', reply: row.reply },
    );

    expect(answer).toEqual(
      row.text === null ? { remind: false } : { remind: true, text: row.text },
    );
  });
});
