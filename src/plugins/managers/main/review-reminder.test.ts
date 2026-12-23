import { describe, expect, it } from 'vitest';
import { createSlotStore } from '../../../shared/state/slot-store';
import type { ChatSessionInfo } from '../../chat/contract';
import { formsHeldSlot, type HeldRound } from '../../forms/contract';
import type { SendResult } from '../../mailbox/contract';
import {
  type SessionFlow,
  type StageReview,
  sampleFlow,
  workflowFlowsSlot,
} from '../../workflow/contract';
import {
  createReviewReminder,
  type DueForm,
  type DueStage,
  reviewReminderText,
  type TakenIn,
} from './review-reminder';

const flush = () => new Promise<void>((settle) => setImmediate(settle));

const TITLES: Record<string, string> = {
  m: 'Boss',
  w: 'Docs audit',
  v: 'Fix login',
};

// The fake clock's reading when the reminder is made.
const CREATED = 1_700_000_000_000;

const SUBJECT = '/p/docs/features/x/plan-x/plan.md';

function round(
  roundId: string,
  handedOffTurn: number | null,
  presentIn = 'm',
): HeldRound {
  return {
    roundId,
    presentIn,
    stop: 'before-user',
    heading: `Heading ${roundId}`,
    handedOffTurn,
  };
}

function due(roundId: string, workerId: string): DueForm {
  return {
    heading: `Heading ${roundId}`,
    workerRowId: workerId,
    workerTitle: TITLES[workerId],
    roundId,
  };
}

// The worker's flow at plan ready, held for manager `m`'s review since after the reminder was made, its hand-off taken
// in by turn 4; `review` changes any of those.
function heldFlow(
  workerId: string,
  review: Partial<StageReview> = {},
): SessionFlow {
  return sampleFlow(workerId, `/p/${workerId}`, {
    workflow: 'p:large',
    stage: 'planReady',
    review: {
      stage: 'planReady',
      state: 'held',
      reviewer: 'm',
      subject: SUBJECT,
      heldAt: CREATED + 1_000,
      handOff: { messageId: 1, takenInTurn: 4 },
      ...review,
    },
  });
}

// A hand-off sent and not taken in by any turn yet.
const NOT_TAKEN_IN = { messageId: 1, takenInTurn: null };

function dueStage(workerId: string): DueStage {
  return {
    workerRowId: workerId,
    workerTitle: TITLES[workerId],
    stage: 'planReady',
    subject: SUBJECT,
  };
}

// A reminder sent, as [its recipients, its body, its rounds, its stages].
type Sent = [
  string,
  string,
  readonly { roundId: string; workerRowId: string; heading: string }[],
  readonly { workerRowId: string; stage: string; subject: string }[],
];

// The reminder to `managerId` naming `forms` and `stages`.
function reminded(
  managerId: string,
  forms: readonly DueForm[],
  stages: readonly DueStage[] = [],
): Sent {
  return [
    managerId,
    reviewReminderText(forms, stages),
    forms.map(({ roundId, workerRowId, heading }) => ({
      roundId,
      workerRowId,
      heading,
    })),
    stages.map(({ workerRowId, stage, subject }) => ({
      workerRowId,
      stage,
      subject,
    })),
  ];
}

// The reminder over a real slot store's `forms.held` and `workflow.flows`, with managers `m` and `n` in a `managers` set
// the rows can change, a `busy` set of the rows whose own subagents or background tasks run, made at `CREATED` on a
// clock each turn start sets, and a fake mailbox that records each `review-reminder` send, rejecting the first
// `rejects` calls.
function startReminder(options: { rejects?: number } = {}) {
  const managers = new Set(['m', 'n']);
  const busy = new Set<string>();
  const marked = new Set<string>();
  const sessionListeners = new Set<
    (rowId: string, session: ChatSessionInfo | undefined) => void
  >();
  const sessionOf = (rowId: string): ChatSessionInfo =>
    ({ background: busy.has(rowId) ? 1 : 0 }) as ChatSessionInfo;
  // Marks `rowId`'s own work as running or ended, telling the reminder as chat's slot would.
  const setBusy = (rowId: string, isBusy: boolean): void => {
    if (isBusy) {
      busy.add(rowId);
    } else {
      busy.delete(rowId);
    }
    for (const listener of sessionListeners) {
      listener(rowId, sessionOf(rowId));
    }
  };
  const store = createSlotStore(() => undefined);
  const held = store.publish(formsHeldSlot);
  const flows = store.publish(workflowFlowsSlot);
  const sent: Sent[] = [];
  const lines: string[] = [];
  let rejects = options.rejects ?? 0;
  let now = CREATED;
  const reminder = createReviewReminder({
    isManager: (rowId) => managers.has(rowId),
    held: store.read(formsHeldSlot, 'test'),
    flows: store.read(workflowFlowsSlot, 'test'),
    mailbox: {
      send: async (request): Promise<SendResult> => {
        const { data } = request;
        if (data?.kind !== 'review-reminder') {
          throw new Error(`a ${data?.kind ?? 'plain'} mail, not a reminder`);
        }
        sent.push([
          request.to.join(','),
          request.body,
          data.rounds,
          data.stages,
        ]);
        if (rejects > 0) {
          rejects--;
          throw new Error('boom');
        }
        return { ok: true, id: sent.length, receipts: Promise.resolve([]) };
      },
    },
    title: (rowId) => TITLES[rowId] ?? rowId,
    chatSessions: {
      get: (rowId) => sessionOf(rowId),
      all: () => new Map([...busy].map((rowId) => [rowId, sessionOf(rowId)])),
      on: (listener) => {
        sessionListeners.add(listener);
        return { dispose: () => sessionListeners.delete(listener) };
      },
    },
    now: () => now,
    isMarked: (rowId) => marked.has(rowId),
    log: (line) => lines.push(line),
  });
  return {
    held,
    flows,
    managers,
    marked,
    reminder,
    setBusy,
    sent,
    lines,
    start: (sessionId: string, at: number) => {
      now = at;
      reminder.started({ sessionId });
    },
    finish: async (sessionId: string, turn: number) => {
      reminder.finished({ sessionId, how: 'idle', turn });
      await flush();
    },
    rested: async (sessionId: string, turn: number) => {
      reminder.finished({ sessionId, how: 'rested', turn });
      await flush();
    },
    seed: async () => {
      reminder.seed();
      await flush();
    },
  };
}

type Reminder = ReturnType<typeof startReminder>;

const FORMS_R1 = `Worker forms wait for your review: "Pick a name" from Docs audit (round_id r1). Review each with pass_round, send_back_round or answer_round (before the user) or release_round or return_round (after the user); a form holding a look sign-off takes pass_round or send_back_round with the look critic's report and a form holding a memory review or a choice that approves an action takes pass_round, never answer_round. This reminder comes once per form.`;

const STAGE_ACTIONS = `Act on each with run_command, session set to the worker's row: workflow.approveReview (arg: an action id, or '' for the default), workflow.sendBackReview (arg: your note) or workflow.handReviewToUser (then tell the user why in your form or with tell_user). This reminder comes once per hold.`;

const FORM_R1: DueForm = {
  heading: 'Pick a name',
  workerRowId: 'w',
  workerTitle: 'Docs audit',
  roundId: 'r1',
};

const STAGE_V: DueStage = {
  workerRowId: 'v',
  workerTitle: 'Fix login',
  stage: 'planReady',
  subject: SUBJECT,
};

describe('reviewReminderText', () => {
  // Breaks if the wording, the `; ` join, a stage's subject clause or the paragraphs' join drifts; the pinned manager
  // rules read it.
  it.each<{
    given: string;
    forms: DueForm[];
    stages: DueStage[];
    text: string;
  }>([
    {
      given: 'one form',
      forms: [FORM_R1],
      stages: [],
      text: FORMS_R1,
    },
    {
      given: 'two forms',
      forms: [
        FORM_R1,
        {
          heading: 'Ship it?',
          workerRowId: 'v',
          workerTitle: 'Fix login',
          roundId: 'r2',
        },
      ],
      stages: [],
      text: `Worker forms wait for your review: "Pick a name" from Docs audit (round_id r1); "Ship it?" from Fix login (round_id r2). Review each with pass_round, send_back_round or answer_round (before the user) or release_round or return_round (after the user); a form holding a look sign-off takes pass_round or send_back_round with the look critic's report and a form holding a memory review or a choice that approves an action takes pass_round, never answer_round. This reminder comes once per form.`,
    },
    {
      given: 'one stage with a subject',
      forms: [],
      stages: [STAGE_V],
      text: `Worker stages wait for your review: "Fix login" (row v) at planReady, reading /p/docs/features/x/plan-x/plan.md. ${STAGE_ACTIONS}`,
    },
    {
      given: 'one stage with no subject',
      forms: [],
      stages: [{ ...STAGE_V, subject: '' }],
      text: `Worker stages wait for your review: "Fix login" (row v) at planReady. ${STAGE_ACTIONS}`,
    },
    {
      given: 'one form and one stage',
      forms: [FORM_R1],
      stages: [STAGE_V],
      text: `${FORMS_R1}\nWorker stages wait for your review: "Fix login" (row v) at planReady, reading /p/docs/features/x/plan-x/plan.md. ${STAGE_ACTIONS}`,
    },
  ])('$given', ({ forms, stages, text }) => {
    expect(reviewReminderText(forms, stages)).toEqual(text);
  });
});

describe('createReviewReminder', () => {
  // Breaks if a reminder repeats, is missed, is lost after a failed send, names an untaken form or stage, reaches a
  // worker, a demo manager or a stopped manager, the start's seed misses a form already held, a stage is named on a
  // change or at the end of the turn it was held in before its hand-off had time to settle, a stage held in an earlier
  // run is named beside the `stage-held` it is still owed, a forms change forgets a reminded stage, a stage held
  // again is not named again, or a reminder reaches a manager whose own subagents or background tasks still run.
  it.each<{
    given: string;
    rejects?: number;
    run: (reminder: Reminder) => Promise<void>;
    sent: Sent[];
    lines?: string[];
  }>([
    {
      given:
        'two forms taken in at turn 4, turn 4 ends: one message names both',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4)]);
        held.set('v', [round('r2', 3), round('r3', null)]);
        await finish('m', 4);
      },
      sent: [reminded('m', [due('r1', 'w'), due('r2', 'v')])],
      lines: ['review reminder: 2 forms → Boss'],
    },
    {
      given: 'turn 5 ends with the same holds: no second message',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4), round('r2', 4)]);
        await finish('m', 4);
        await finish('m', 5);
      },
      sent: [reminded('m', [due('r1', 'w'), due('r2', 'w')])],
    },
    {
      given:
        "turn 4 ends while the manager's own work runs, turn 5 ends with none: sent at turn 5",
      run: async ({ held, setBusy, start, finish }) => {
        held.set('w', [round('r1', 4)]);
        setBusy('m', true);
        await finish('m', 4);
        held.set('w', [round('r1', 4), round('r2', 4)]);
        await flush();
        start('m', CREATED + 1);
        setBusy('m', false);
        await finish('m', 5);
      },
      sent: [reminded('m', [due('r1', 'w'), due('r2', 'w')])],
    },
    {
      given:
        "turn 4 ends while the manager's own work runs, which ends at idle: sent then",
      run: async ({ held, setBusy, finish }) => {
        held.set('w', [round('r1', 4)]);
        setBusy('m', true);
        await finish('m', 4);
        setBusy('m', false);
        await flush();
      },
      sent: [reminded('m', [due('r1', 'w')])],
    },
    {
      given:
        "turn 4 ends while the manager's own work runs, then its process ends: sent then",
      run: async ({ held, setBusy, finish, rested }) => {
        held.set('w', [round('r1', 4)]);
        setBusy('m', true);
        await finish('m', 4);
        await rested('m', 5);
      },
      sent: [reminded('m', [due('r1', 'w')])],
    },
    {
      given: 'a hold no turn took in',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', null)]);
        await finish('m', 4);
      },
      sent: [],
    },
    {
      given: 'a hold a later, running turn took in',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 5)]);
        await finish('m', 4);
      },
      sent: [],
    },
    {
      given: 'a hold another manager reviews',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4, 'n')]);
        await finish('m', 4);
      },
      sent: [],
    },
    {
      given:
        'a hand-off that resolves with turn 4 after turn 4 ended: sent at once',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', null)]);
        await finish('m', 4);
        held.set('w', [round('r1', 4)]);
        await flush();
      },
      sent: [reminded('m', [due('r1', 'w')])],
    },
    {
      given: 'a reminded round that leaves and comes back: reminded again',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4)]);
        await finish('m', 4);
        held.delete('w');
        held.set('w', [round('r1', 5)]);
        await finish('m', 5);
      },
      sent: [reminded('m', [due('r1', 'w')]), reminded('m', [due('r1', 'w')])],
    },
    {
      given: "a worker's turn end",
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4, 'w')]);
        await finish('w', 4);
      },
      sent: [],
    },
    {
      given: "a demo manager's turn end",
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4, 'd1')]);
        await finish('d1', 4);
      },
      sent: [],
    },
    {
      given: 'a process end, then a hold change',
      run: async ({ held, rested }) => {
        held.set('w', [round('r1', 4)]);
        await rested('m', 4);
        held.set('w', [round('r1', 4), round('r2', 4)]);
        await flush();
      },
      sent: [],
    },
    {
      given:
        'a manager that stops being one, then a hold change: its turn is dropped',
      run: async ({ held, managers, finish }) => {
        held.set('w', [round('r1', null)]);
        await finish('m', 4);
        managers.delete('m');
        held.set('w', [round('r1', 4)]);
        await flush();
        managers.add('m');
        held.set('v', [round('r2', null)]);
        await flush();
      },
      sent: [],
    },
    {
      given: 'a send that fails, then the next turn end',
      rejects: 1,
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4)]);
        await finish('m', 4);
        await finish('m', 5);
      },
      sent: [reminded('m', [due('r1', 'w')]), reminded('m', [due('r1', 'w')])],
      lines: [
        'review reminder: 1 forms → Boss',
        'review reminder not sent to Boss: boom',
        'review reminder: 1 forms → Boss',
      ],
    },
    {
      given:
        'a send that fails, then an unrelated round is held: the first form is sent again',
      rejects: 1,
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4)]);
        await finish('m', 4);
        held.set('v', [round('r2', null)]);
        await flush();
      },
      sent: [reminded('m', [due('r1', 'w')]), reminded('m', [due('r1', 'w')])],
    },
    {
      given:
        'a reminded hold that moves to manager n: n is reminded at its turn end',
      run: async ({ held, finish }) => {
        held.set('w', [round('r1', 4)]);
        await finish('m', 4);
        held.set('w', [round('r1', null, 'n')]);
        held.set('w', [round('r1', 5, 'n')]);
        await finish('n', 5);
      },
      sent: [reminded('m', [due('r1', 'w')]), reminded('n', [due('r1', 'w')])],
    },
    {
      given:
        'forms held at the start: the seed reminds each manager of its taken-in forms',
      run: async ({ held, seed }) => {
        held.set('w', [round('r1', 9), round('r2', null)]);
        held.set('v', [round('r3', 2, 'n'), round('r4', 2, 'd1')]);
        await seed();
      },
      sent: [reminded('m', [due('r1', 'w')]), reminded('n', [due('r3', 'v')])],
    },
    {
      given: 'a seeded form, then the next turn end: no second message',
      run: async ({ held, seed, finish }) => {
        held.set('w', [round('r1', 4)]);
        await seed();
        await finish('m', 5);
      },
      sent: [reminded('m', [due('r1', 'w')])],
    },
    {
      given: 'a stage taken in at turn 4, turn 4 ends: named',
      run: async ({ flows, finish }) => {
        flows.set('w', heldFlow('w'));
        await finish('m', 4);
      },
      sent: [reminded('m', [], [dueStage('w')])],
      lines: ['review reminder: 0 forms, 1 stages → Boss'],
    },
    {
      given: 'a reminded stage, then turn 5 ends: no second message',
      run: async ({ flows, finish }) => {
        flows.set('w', heldFlow('w'));
        await finish('m', 4);
        await finish('m', 5);
      },
      sent: [reminded('m', [], [dueStage('w')])],
    },
    {
      given:
        'a stage with no hand-off held before turn 4 started, turn 4 ends: named',
      run: async ({ flows, start, finish }) => {
        flows.set('w', heldFlow('w', { handOff: null }));
        start('m', CREATED + 2_000);
        await finish('m', 4);
      },
      sent: [reminded('m', [], [dueStage('w')])],
    },
    {
      given:
        'a stage with no hand-off held during turn 4, turn 4 ends: nothing',
      run: async ({ flows, start, finish }) => {
        start('m', CREATED + 500);
        flows.set('w', heldFlow('w', { handOff: null }));
        await finish('m', 4);
      },
      sent: [],
    },
    {
      given:
        'a stage with no hand-off held, no turn start recorded, turn 4 ends: nothing',
      run: async ({ flows, finish }) => {
        flows.set('w', heldFlow('w', { handOff: null }));
        await finish('m', 4);
      },
      sent: [],
    },
    {
      given:
        'turn 4 ended, then a fresh stage with no hand-off yet lands: nothing',
      run: async ({ flows, finish }) => {
        await finish('m', 4);
        flows.set('w', heldFlow('w', { handOff: null }));
        await flush();
      },
      sent: [],
    },
    {
      given: 'a reminded stage, then a forms change: not named again',
      run: async ({ held, flows, finish }) => {
        flows.set('w', heldFlow('w'));
        await finish('m', 4);
        held.set('v', [round('r2', null)]);
        await flush();
      },
      sent: [reminded('m', [], [dueStage('w')])],
    },
    {
      given: 'a stage whose reminder fails, then the next turn end',
      rejects: 1,
      run: async ({ flows, finish }) => {
        flows.set('w', heldFlow('w'));
        await finish('m', 4);
        await finish('m', 5);
      },
      sent: [
        reminded('m', [], [dueStage('w')]),
        reminded('m', [], [dueStage('w')]),
      ],
      lines: [
        'review reminder: 0 forms, 1 stages → Boss',
        'review reminder not sent to Boss: boom',
        'review reminder: 0 forms, 1 stages → Boss',
      ],
    },
    {
      given: 'a stage whose hand-off no turn took in',
      run: async ({ flows, finish }) => {
        flows.set('w', heldFlow('w', { handOff: NOT_TAKEN_IN }));
        await finish('m', 4);
      },
      sent: [],
    },
    {
      given: 'a stage a later, running turn took in',
      run: async ({ flows, finish }) => {
        flows.set(
          'w',
          heldFlow('w', { handOff: { messageId: 1, takenInTurn: 5 } }),
        );
        await finish('m', 4);
      },
      sent: [],
    },
    {
      given: 'a stage another manager reviews',
      run: async ({ flows, finish }) => {
        flows.set('w', heldFlow('w', { reviewer: 'n' }));
        await finish('m', 4);
      },
      sent: [],
    },
    {
      given: 'a stage sent back for revising',
      run: async ({ flows, finish }) => {
        flows.set('w', heldFlow('w', { state: 'revising' }));
        await finish('m', 4);
      },
      sent: [],
    },
    {
      given:
        "a stage's hand-off taken in by turn 4 after turn 4 ended: sent at once",
      run: async ({ flows, finish }) => {
        flows.set('w', heldFlow('w', { handOff: NOT_TAKEN_IN }));
        await finish('m', 4);
        flows.set('w', heldFlow('w'));
        await flush();
      },
      sent: [reminded('m', [], [dueStage('w')])],
    },
    {
      given: 'a reminded stage released, then held again: named again',
      run: async ({ flows, finish }) => {
        flows.set('w', heldFlow('w'));
        await finish('m', 4);
        flows.set('w', heldFlow('w', { state: 'released', reviewer: null }));
        flows.set(
          'w',
          heldFlow('w', {
            heldAt: CREATED + 2_000,
            handOff: { messageId: 2, takenInTurn: 5 },
          }),
        );
        await finish('m', 5);
      },
      sent: [
        reminded('m', [], [dueStage('w')]),
        reminded('m', [], [dueStage('w')]),
      ],
    },
    {
      given: 'a form and a stage due at one turn end: one message names both',
      run: async ({ held, flows, finish }) => {
        held.set('v', [round('r1', 4)]);
        flows.set('w', heldFlow('w'));
        await finish('m', 4);
      },
      sent: [reminded('m', [due('r1', 'v')], [dueStage('w')])],
      lines: ['review reminder: 1 forms, 1 stages → Boss'],
    },
    {
      given:
        'seeded, then a stage held and taken in in an earlier run lands: sent at once',
      run: async ({ flows, seed }) => {
        await seed();
        flows.set('w', heldFlow('w', { heldAt: CREATED - 1_000 }));
        await flush();
      },
      sent: [reminded('m', [], [dueStage('w')])],
    },
    {
      given:
        'seeded, then a stage held in an earlier run lands, its hand-off sent or not, no turn took it in: nothing',
      run: async ({ flows, seed }) => {
        await seed();
        flows.set(
          'w',
          heldFlow('w', { heldAt: CREATED - 1_000, handOff: NOT_TAKEN_IN }),
        );
        flows.set(
          'v',
          heldFlow('v', { heldAt: CREATED - 1_000, handOff: null }),
        );
        await flush();
      },
      sent: [],
    },
    {
      given:
        "seeded, an earlier run's stage lands untaken, then this run's running turn 1 takes its owed hand-off in: nothing yet",
      run: async ({ flows, seed }) => {
        await seed();
        flows.set(
          'w',
          heldFlow('w', { heldAt: CREATED - 1_000, handOff: NOT_TAKEN_IN }),
        );
        flows.set(
          'w',
          heldFlow('w', {
            heldAt: CREATED - 1_000,
            handOff: { messageId: 1, takenInTurn: 1 },
          }),
        );
        await flush();
      },
      sent: [],
    },
    {
      given:
        'seeded, then a stage held in this run lands, no turn took it in: it waits for the turn that takes it in',
      run: async ({ flows, seed, finish }) => {
        await seed();
        flows.set('w', heldFlow('w', { handOff: NOT_TAKEN_IN }));
        await finish('m', 3);
        flows.set('w', heldFlow('w'));
        await flush();
        await finish('m', 4);
      },
      sent: [reminded('m', [], [dueStage('w')])],
    },
    {
      given: 'a stage held for a demo manager, seeded or at its turn end',
      run: async ({ flows, seed, finish }) => {
        await seed();
        flows.set(
          'w',
          heldFlow('w', { reviewer: 'd1', heldAt: CREATED - 1_000 }),
        );
        await finish('d1', 4);
      },
      sent: [],
    },
    {
      given: 'a process end, then a stage change',
      run: async ({ flows, rested }) => {
        flows.set('w', heldFlow('w', { handOff: NOT_TAKEN_IN }));
        await rested('m', 4);
        flows.set('w', heldFlow('w'));
        await flush();
      },
      sent: [],
    },
  ])(
    'reviewReminder_TurnFinished: $given',
    async ({ rejects, run, sent, lines }) => {
      const reminder = startReminder({ rejects });

      await run(reminder);

      expect(reminder.sent).toEqual(sent);
      if (lines !== undefined) {
        expect(reminder.lines).toEqual(lines);
      }
    },
  );

  // Breaks if a stage held in an earlier run is named before the seed, when the managers may not be known yet, or is
  // not named once the seed runs.
  it('seed_NamesAStageHeldBeforeIt', async () => {
    const { flows, sent, seed } = startReminder();
    flows.set('w', heldFlow('w', { heldAt: CREATED - 1_000 }));
    await flush();
    const beforeSeed = [...sent];

    await seed();

    expect({ beforeSeed, sent }).toEqual({
      beforeSeed: [],
      sent: [reminded('m', [], [dueStage('w')])],
    });
  });

  it.each<{
    name: string;
    run: (reminder: Reminder) => Promise<void> | void;
    expected: TakenIn;
  }>([
    {
      name: 'reminded',
      run: async ({ held, flows, finish }) => {
        held.set('w', [round('r1', 4)]);
        flows.set('w', heldFlow('w'));
        await finish('m', 4);
      },
      expected: {
        forms: [{ ...due('r1', 'w'), wasReminded: true }],
        stages: [
          { ...dueStage('w'), heldAt: CREATED + 1_000, wasReminded: true },
        ],
      },
    },
    {
      name: 'not reminded',
      run: ({ held, flows }) => {
        held.set('w', [round('r1', 4)]);
        flows.set('w', heldFlow('w'));
      },
      expected: {
        forms: [{ ...due('r1', 'w'), wasReminded: false }],
        stages: [
          { ...dueStage('w'), heldAt: CREATED + 1_000, wasReminded: false },
        ],
      },
    },
    {
      name: 'not taken in',
      run: ({ held, flows, start }) => {
        start('m', CREATED + 500);
        held.set('w', [round('r1', null)]);
        flows.set('w', heldFlow('w', { handOff: NOT_TAKEN_IN }));
        flows.set('v', heldFlow('v', { handOff: null }));
      },
      expected: { forms: [], stages: [] },
    },
    {
      name: 'held answers',
      run: ({ held }) => {
        held.set('w', [{ ...round('r1', 4), stop: 'after-user' }]);
      },
      expected: {
        forms: [{ ...due('r1', 'w'), wasReminded: false }],
        stages: [],
      },
    },
    {
      name: "another manager's",
      run: ({ held, flows }) => {
        held.set('w', [round('r1', 4, 'n')]);
        flows.set('w', heldFlow('w', { reviewer: 'n' }));
      },
      expected: { forms: [], stages: [] },
    },
    {
      name: 'lost hand-off',
      run: ({ flows, start }) => {
        flows.set('w', heldFlow('w', { handOff: null }));
        start('m', CREATED + 2_000);
      },
      expected: {
        forms: [],
        stages: [
          { ...dueStage('w'), heldAt: CREATED + 1_000, wasReminded: false },
        ],
      },
    },
    {
      name: 'earlier run',
      run: async ({ flows }) => {
        const heldAt = CREATED - 1_000;
        flows.set('w', heldFlow('w', { heldAt }));
        await flush();
        flows.set('w', heldFlow('w', { heldAt, handOff: NOT_TAKEN_IN }));
      },
      expected: {
        forms: [],
        stages: [
          { ...dueStage('w'), heldAt: CREATED - 1_000, wasReminded: false },
        ],
      },
    },
  ])('takenIn_$name', async ({ run, expected }) => {
    const reminder = startReminder();

    await run(reminder);

    expect(reminder.reminder.takenIn('m')).toEqual(expected);
  });

  it('marked_ChangeInHeld_SendsNothing', async () => {
    const { held, marked, sent, finish } = startReminder();
    held.set('w', [round('r1', null)]);
    await finish('m', 4);
    marked.add('m');

    held.set('w', [round('r1', 4)]);
    await flush();
    await finish('m', 5);
    const whileMarked = [...sent];
    marked.delete('m');
    await finish('m', 6);

    expect({ whileMarked, sent }).toEqual({
      whileMarked: [],
      sent: [reminded('m', [due('r1', 'w')])],
    });
  });

  it('unmarkReminded_RemindsAgain', async () => {
    const { held, flows, reminder, sent, finish } = startReminder();
    held.set('w', [round('r1', 4)]);
    flows.set('w', heldFlow('w'));
    const unreminded = reminder.takenIn('m');

    reminder.markReminded('m', unreminded);
    await finish('m', 4);
    const whileReminded = [...sent];
    reminder.unmarkReminded('m', unreminded);
    await finish('m', 5);
    reminder.unmarkReminded('m', reminder.takenIn('m'));
    await finish('m', 6);

    expect({ whileReminded, sent }).toEqual({
      whileReminded: [],
      sent: [reminded('m', [due('r1', 'w')], [dueStage('w')])],
    });
  });
});
