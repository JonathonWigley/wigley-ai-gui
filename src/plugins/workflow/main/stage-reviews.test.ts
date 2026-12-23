import { describe, expect, it } from 'vitest';
import type { Receipt, RowMail, SendRequest } from '../../mailbox/contract';
import { posixPaths } from '../../../shared/paths/posix-paths';
import type {
  MainStageReview,
  SessionFlow,
  StageReview,
  WorkflowSignal,
} from '../contract';
import { buildMainWorkflow } from '../declared/build-main';
import { NO_PLAN_FOLD } from '../declared/plan-fold';
import {
  SAMPLE_PLAN_DIR,
  samplePlan,
  taskLine,
} from '../declared/sample-fixtures.test-support';
import { sampleDeclared } from '../declared/sample-workflows';
import { foldFlow, newFlow } from '../flow';
import { createPlanFold } from '../plan/plan-fold';
import { fakeMailbox, rowMail } from './engine-fakes.test-support';
import { createStageReviews } from './stage-reviews';

const NOW = 9_000;
const BUILD = sampleDeclared('build');
const MAIN_BUILD = buildMainWorkflow(BUILD, {
  planFold: NO_PLAN_FOLD,
  paths: posixPaths,
});
const SUBJECT = `${SAMPLE_PLAN_DIR}/plan.md`;
const TITLES: Readonly<Record<string, string>> = {
  s1: 'worker one',
  m1: 'manager one',
  m2: 'manager two',
};
const TURN_ENDED: WorkflowSignal = { type: 'turnEnded' };

const READY: SessionFlow = {
  ...newFlow('s1', '/r'),
  workflow: BUILD.id,
  stage: 'planReady',
  plan: samplePlan({ tasks: [taskLine('t1', false)] }),
};
const COLD_READ: SessionFlow = { ...READY, stage: 'coldRead' };
const HELD: StageReview = {
  stage: 'planReady',
  state: 'held',
  reviewer: 'm1',
  subject: SUBJECT,
  heldAt: 40,
  handOff: { messageId: 30, takenInTurn: 2 },
};
// A hold that just began: no hand-off yet.
const FRESH: StageReview = { ...HELD, heldAt: NOW, handOff: null };
const REVISING: StageReview = { ...HELD, state: 'revising', handOff: null };
const RELEASED: StageReview = {
  ...HELD,
  state: 'released',
  reviewer: null,
  handOff: null,
};
const HELD_FLOW: SessionFlow = { ...READY, review: HELD };

// The record a hold the reviews wrote at NOW reads once its first hand-off
// went out.
const HELD_NOW_SENT: StageReview = {
  ...FRESH,
  handOff: { messageId: 1, takenInTurn: null },
};

// The planReady review of the sample Build, else null.
function reviewSpecOf(flow: SessionFlow): MainStageReview | null {
  if (flow.workflow !== BUILD.id) {
    return null;
  }
  return (
    MAIN_BUILD.stages.find((stage) => stage.id === flow.stage)?.review ?? null
  );
}

// The reviews over fakes of every dep, holding `flow` as s1's: s1's reviewer
// is `reviewer`, the demo runs while `demo`, and `runAction` records each run
// with the record it met, then resolves true until `onRun` replaces it.
function startReviews(
  flow: SessionFlow | null,
  options: { reviewer?: string | null; demo?: boolean } = {},
) {
  const flows = new Map<string, SessionFlow>();
  if (flow !== null) {
    flows.set(flow.sessionId, flow);
  }
  let reviewer = options.reviewer === undefined ? 'm1' : options.reviewer;
  let demo = options.demo === true;
  const logged: string[] = [];
  const cancelled: string[] = [];
  const runs: {
    shortId: string;
    caller: string | null;
    reviewAtRun: StageReview | null;
  }[] = [];
  let runAction: () => Promise<boolean> = async () => true;
  const receiptListeners: ((receipt: Receipt) => void)[] = [];
  const turnListeners: ((rowId: string, turn: number) => void)[] = [];
  const mail = fakeMailbox();
  const current = () => flows.get('s1') ?? null;
  const setFlow = (next: SessionFlow) => flows.set(next.sessionId, next);
  const reviews = createStageReviews({
    log: (line) => logged.push(line),
    clock: { now: () => NOW },
    flowOf: (sessionId) => flows.get(sessionId) ?? null,
    flows: () => [...flows.values()],
    setReviewNow: (sessionId, patch) => {
      const held = flows.get(sessionId);
      if (held !== undefined) {
        flows.set(sessionId, { ...held, ...patch });
      }
    },
    setReview: (sessionId, patch) => {
      const held = flows.get(sessionId);
      if (held !== undefined) {
        flows.set(sessionId, { ...held, ...patch });
      }
    },
    cancelCountdown: (sessionId) => {
      cancelled.push(sessionId);
      const held = flows.get(sessionId);
      if (held !== undefined) {
        flows.set(sessionId, { ...held, countdownEndsAt: null });
      }
    },
    specOf: reviewSpecOf,
    declOf: (held) => {
      const stage = BUILD.decl.stages.find((each) => each.id === held.stage);
      return held.workflow !== BUILD.id || stage === undefined
        ? null
        : { workflow: BUILD, stage };
    },
    reviewerOf: (sessionId) => (sessionId === 's1' ? reviewer : null),
    isDemoRunning: () => demo,
    title: (rowId) => TITLES[rowId] ?? rowId,
    mailbox: mail.exports,
    inOrder: (_sessionId, run) => {
      const folding = run();
      folding?.catch((error: unknown) => logged.push(String(error)));
    },
    onReceipt: (listener) => {
      receiptListeners.push(listener);
      return { dispose: () => undefined };
    },
    onTurnStarted: (listener) => {
      turnListeners.push(listener);
      return { dispose: () => undefined };
    },
    runAction: (_sessionId, shortId, caller) => {
      runs.push({ shortId, caller, reviewAtRun: current()?.review ?? null });
      return runAction();
    },
  });
  return {
    reviews,
    mail,
    logged,
    cancelled,
    runs,
    flow: current,
    setFlow,
    setReviewer: (next: string | null) => {
      reviewer = next;
    },
    setDemo: (next: boolean) => {
      demo = next;
    },
    onRun: (next: () => Promise<boolean>) => {
      runAction = next;
    },
    receive: (received: Receipt) => {
      for (const listener of receiptListeners) {
        listener(received);
      }
    },
    turnStarted: (rowId: string, turn: number) => {
      for (const listener of turnListeners) {
        listener(rowId, turn);
      }
    },
  };
}

type Reviews = ReturnType<typeof startReviews>;

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// Each sent request as its kind and recipients.
const mailOf = (subject: Reviews) =>
  subject.mail.sent.map((request: SendRequest) => [request.kind, request.to]);

// The reviewer's receipt of message 1, delivered in turn 7, as `fields`
// change it.
function receipt(fields: Partial<Receipt> = {}): Receipt {
  return {
    messageId: 1,
    rowId: 'm1',
    state: 'delivered',
    at: 1,
    turn: 7,
    copy: false,
    reason: null,
    ...fields,
  };
}

// Holds s1 at planReady with a fresh record and lets the hand-off go out as
// message 1.
async function holdWithHandOff(subject: Reviews): Promise<void> {
  const held = { ...READY, review: FRESH };
  subject.setFlow(held);
  subject.reviews.folded(COLD_READ, held);
  await settle();
}

const APPROVE_LINE =
  '- approve it: run_command workflow.approveReview with arg "" to run Clear & build, or arg "makeInNewSession" to run Build in new session';
const HAND_LINE =
  '- hand it to the user: run_command workflow.handReviewToUser, then tell the user why in your form or with tell_user';

describe('createStageReviews › hand-off', () => {
  it('folded_HoldBegan_SendsStageHeldToTheReviewer', async () => {
    const subject = startReviews(null);

    await holdWithHandOff(subject);

    expect(subject.mail.sent).toEqual([
      {
        from: { app: 'workflow' },
        to: ['m1'],
        kind: 'stage-held',
        body: [
          'Worker "worker one" (row s1) is held at Build · Make for your review (plan approval).',
          `Read ${SUBJECT}, then do one of these, each with session "s1":`,
          APPROVE_LINE,
          '- send it back for changes: run_command workflow.sendBackReview with your note as arg (2 of 2 send-backs left)',
          HAND_LINE,
        ].join('\n'),
        refs: [{ type: 'file', value: SUBJECT }],
        important: false,
        replyTo: null,
        forwardOf: null,
        answerBy: null,
        onNoAnswer: null,
        key: null,
        data: {
          kind: 'stage-held',
          workerRowId: 's1',
          workflow: BUILD.id,
          stage: 'planReady',
          word: 'plan approval',
          subject: SUBJECT,
          sendBacksLeft: 2,
        },
      },
    ]);
    expect(subject.flow()?.review).toEqual(HELD_NOW_SENT);
    expect(subject.logged).toContain(
      'stage-held sent to manager one for worker one (message #1)',
    );
  });

  it.each<{ name: string; run: (subject: Reviews) => unknown; body: string }>([
    {
      name: 'stage-held with an empty subject',
      run: (subject) => {
        const held: SessionFlow = {
          ...READY,
          review: { ...FRESH, subject: '' },
          reviewSendBacks: { '': 1 },
        };
        subject.setFlow(held);
        subject.reviews.folded(COLD_READ, held);
      },
      body: [
        'Worker "worker one" (row s1) is held at Build · Make for your review (plan approval).',
        'Do one of these, each with session "s1":',
        APPROVE_LINE,
        '- send it back for changes: run_command workflow.sendBackReview with your note as arg (1 of 2 send-backs left)',
        HAND_LINE,
      ].join('\n'),
    },
    {
      name: 'stage-sent-back with a subject',
      run: (subject) =>
        subject.reviews.sendBack('m1', 's1', '  tighten wave 2  '),
      body: [
        'Your manager "manager one" sent Make back (revising): tighten wave 2',
        `Revise ${SUBJECT} as the note asks, then end your turn: the app holds Make for your manager's review again. 1 of 2 send-backs left.`,
      ].join('\n'),
    },
    {
      name: 'stage-sent-back with an empty subject',
      run: (subject) => {
        subject.setFlow({ ...READY, review: { ...HELD, subject: '' } });
        return subject.reviews.sendBack('m1', 's1', 'split task 3');
      },
      body: [
        'Your manager "manager one" sent Make back (revising): split task 3',
        "Revise your work as the note asks, then end your turn: the app holds Make for your manager's review again. 1 of 2 send-backs left.",
      ].join('\n'),
    },
    {
      name: 'stage-released',
      run: (subject) => subject.reviews.acted('s1', null)(true),
      body: 'The user acted on "worker one" (row s1) at Build · Make themselves, so its review ended: nothing waits on you.',
    },
  ])('HandOffTexts_FullBodies: $name', async ({ run, body }) => {
    const subject = startReviews(HELD_FLOW);

    await run(subject);
    await settle();

    expect(subject.mail.sent.map((request) => request.body)).toEqual([body]);
  });

  it('folded_RevisionEndsWhileTheDemoRuns_SendsStageHeldToTheRecordsReviewer', async () => {
    const before = { ...READY, turnRunning: true, review: REVISING };
    const subject = startReviews(before, { reviewer: null, demo: true });
    const after = subject.reviews.afterFold(
      before,
      { ...READY, review: REVISING },
      TURN_ENDED,
    );
    subject.setFlow(after);

    subject.reviews.folded(before, after);
    await settle();

    expect(mailOf(subject)).toEqual([['stage-held', ['m1']]]);
    expect(subject.flow()?.review).toEqual(HELD_NOW_SENT);
  });

  it('HandOff_Refused_KeepsTheHeldRecordAndLogs', async () => {
    const subject = startReviews(null);
    subject.mail.refuse('row m1 is gone');

    await holdWithHandOff(subject);

    expect(subject.flow()?.review).toEqual(FRESH);
    expect(subject.logged).toContain(
      'stage hand-off not sent to manager one: row m1 is gone',
    );
  });

  const UNTAKEN = { messageId: 1, takenInTurn: null };
  it.each<{
    name: string;
    turns?: [string, number][];
    receipts: Receipt[];
    handOff: StageReview['handOff'];
    logged?: string[];
  }>([
    {
      name: 'delivered in turn 7',
      receipts: [receipt()],
      handOff: { messageId: 1, takenInTurn: 7 },
    },
    {
      name: 'read after turn 4 started',
      turns: [
        ['m2', 11],
        ['m1', 4],
      ],
      receipts: [receipt({ state: 'read', turn: null })],
      handOff: { messageId: 1, takenInTurn: 4 },
    },
    {
      name: 'dropped, heard twice',
      receipts: [
        receipt({ state: 'dropped', turn: null, reason: 'ended' }),
        receipt({ state: 'dropped', turn: null, reason: 'ended' }),
      ],
      handOff: null,
      logged: ['stage-held to manager one for worker one dropped: ended'],
    },
    {
      name: 'a copy',
      receipts: [receipt({ copy: true })],
      handOff: UNTAKEN,
    },
    {
      name: 'another message',
      receipts: [receipt({ messageId: 2 })],
      handOff: UNTAKEN,
    },
    {
      name: 'another row',
      receipts: [receipt({ rowId: 'm2' })],
      handOff: UNTAKEN,
    },
    {
      name: 'a second receipt after one set it',
      receipts: [receipt(), receipt({ turn: 9 })],
      handOff: { messageId: 1, takenInTurn: 7 },
    },
  ])(
    'HandOff_Receipt_SetsTakenInTurn: $name',
    async ({ turns, receipts, handOff, logged }) => {
      const subject = startReviews(null);
      await holdWithHandOff(subject);

      for (const [rowId, turn] of turns ?? []) {
        subject.turnStarted(rowId, turn);
      }
      for (const each of receipts) {
        subject.receive(each);
      }

      expect(subject.flow()?.review?.handOff).toEqual(handOff);
      if (logged !== undefined) {
        expect(
          subject.logged.filter((line) => line.includes('dropped')),
        ).toEqual(logged);
      }
    },
  );
});

describe('createStageReviews › a note whose receipt was missed', () => {
  const AWAITING: StageReview = {
    ...REVISING,
    handOff: { messageId: 5, takenInTurn: null },
  };
  const noteReceipt = (fields: Partial<Receipt> = {}) =>
    receipt({ messageId: 5, rowId: 's1', ...fields });

  it.each<{
    name: string;
    stored: () => Promise<readonly RowMail[]>;
    review: StageReview;
    logged: string[];
  }>([
    {
      name: 'delivered',
      stored: async () => [rowMail(5, [noteReceipt()])],
      review: REVISING,
      logged: [],
    },
    {
      name: 'returned, then read',
      stored: async () => [
        rowMail(5, [
          noteReceipt({ state: 'returned', turn: null }),
          noteReceipt({ state: 'read', turn: null }),
        ]),
      ],
      review: REVISING,
      logged: [],
    },
    {
      name: 'still queued',
      stored: async () => [
        rowMail(5, [noteReceipt({ state: 'queued', turn: null })]),
      ],
      review: AWAITING,
      logged: [],
    },
    {
      name: "only another row's copy delivered",
      stored: async () => [
        rowMail(5, [noteReceipt({ rowId: 'm1', copy: true })]),
      ],
      review: AWAITING,
      logged: [],
    },
    {
      name: 'the message is gone',
      stored: async () => [rowMail(4)],
      review: REVISING,
      logged: [],
    },
    {
      name: 'the mailbox fails',
      stored: () => Promise.reject(new Error('no mail')),
      review: AWAITING,
      logged: ['Error: no mail'],
    },
  ])(
    'opened_ReadsTheNotesReceipt: $name',
    async ({ stored, review, logged }) => {
      const flow: SessionFlow = { ...READY, review: AWAITING };
      const subject = startReviews(flow);
      subject.mail.storeMail(stored);

      subject.reviews.opened(flow);
      await settle();

      expect(subject.flow()?.review).toEqual(review);
      expect(subject.logged).toEqual(logged);
      expect(subject.mail.sent).toEqual([]);
    },
  );
});

describe('createStageReviews › afterFold', () => {
  const REVISING_FLOW: SessionFlow = { ...READY, review: REVISING };
  const ON_COLD_READ: StageReview = { ...HELD, stage: 'coldRead' };
  it.each<{
    name: string;
    demo: boolean;
    before: SessionFlow;
    after: SessionFlow;
    review: StageReview | null;
  }>([
    {
      name: 'the route, entering the stage',
      demo: false,
      before: COLD_READ,
      after: READY,
      review: { ...FRESH, reviewer: 'm2' },
    },
    {
      name: 'the demo runs, entering the stage',
      demo: true,
      before: COLD_READ,
      after: READY,
      review: null,
    },
    {
      name: "the demo runs, the record's turn ends",
      demo: true,
      before: { ...REVISING_FLOW, turnRunning: true },
      after: REVISING_FLOW,
      review: { ...REVISING, state: 'held', reviewer: 'm1', heldAt: NOW },
    },
    {
      name: 'the demo runs, a record of the stage the fold left',
      demo: true,
      before: { ...COLD_READ, review: ON_COLD_READ },
      after: { ...READY, review: ON_COLD_READ },
      review: null,
    },
    {
      name: 'the demo runs, a record of another workflow',
      demo: true,
      before: { ...HELD_FLOW, workflow: 'gone:large' },
      after: HELD_FLOW,
      review: null,
    },
  ])(
    'afterFold_Reviewer_RouteOrTheRecordsWhileTheDemoRuns: $name',
    ({ demo, before, after, review }) => {
      const subject = startReviews(null, { reviewer: 'm2', demo });

      const folded = subject.reviews.afterFold(before, after, TURN_ENDED);

      expect(folded.review).toEqual(review);
    },
  );

  // Breaks if a held planReady flow waits in its hold once a tick is read,
  // so the reviewer approves a plan that is already being made.
  it('afterFold_ATickReadWhileHeld_EntersMakeAndEndsTheRecord', () => {
    const main = buildMainWorkflow(BUILD, {
      planFold: createPlanFold(),
      paths: posixPaths,
    });
    const tasks = [taskLine('t1', true), taskLine('t2', false)];
    const signal: WorkflowSignal = {
      type: 'planChanged',
      progress: {
        title: 'Sample',
        checked: 1,
        total: 2,
        wave: 1,
        counters: {},
        tasks,
      },
    };
    const after = foldFlow(HELD_FLOW, signal, [main]);
    const subject = startReviews(null);

    const folded = subject.reviews.afterFold(HELD_FLOW, after, signal);

    expect([folded.stage, folded.review]).toEqual(['make', null]);
  });

  it('afterFold_UnregisteredWorkflow_KeepsTheRecord', () => {
    const subject = startReviews(null);
    const before: SessionFlow = { ...HELD_FLOW, workflow: 'gone:large' };
    const after: SessionFlow = { ...before, stage: 'make' };

    expect(subject.reviews.afterFold(before, after, TURN_ENDED)).toBe(after);
  });

  it('afterFold_RevisionEndsWhileItsWorkflowIsUnregistered_SendsOnceItIsBack', async () => {
    const revised: SessionFlow = { ...REVISING_FLOW, workflow: 'gone:large' };
    const subject = startReviews(revised);

    const folded = subject.reviews.afterFold(
      { ...revised, turnRunning: true },
      revised,
      TURN_ENDED,
    );
    subject.setFlow({ ...folded, workflow: BUILD.id });
    subject.reviews.workflowsChanged();
    await settle();

    expect(folded.review).toEqual({
      ...REVISING,
      state: 'held',
      heldAt: NOW,
      handOff: null,
    });
    expect(mailOf(subject)).toEqual([['stage-held', ['m1']]]);
  });
});

describe('createStageReviews › re-check', () => {
  const rows: {
    name: string;
    flow: SessionFlow;
    reviewer: string | null;
    demo?: boolean;
    prepare?: (subject: Reviews) => void;
    via?: 'reviewersChanged' | 'opened' | 'workflowsChanged';
    review: StageReview | null;
    cancelled: string[];
    mail: unknown[];
  }[] = [
    {
      name: 'held, the same reviewer',
      flow: HELD_FLOW,
      reviewer: 'm1',
      review: HELD,
      cancelled: [],
      mail: [],
    },
    {
      name: 'held, no reviewer',
      flow: HELD_FLOW,
      reviewer: null,
      review: RELEASED,
      cancelled: [],
      mail: [],
    },
    {
      name: 'held, another reviewer',
      flow: HELD_FLOW,
      reviewer: 'm2',
      review: {
        ...HELD,
        reviewer: 'm2',
        heldAt: NOW,
        handOff: { messageId: 1, takenInTurn: null },
      },
      cancelled: ['s1'],
      mail: [['stage-held', ['m2']]],
    },
    {
      name: 'revising, the same reviewer',
      flow: { ...READY, review: REVISING },
      reviewer: 'm1',
      review: REVISING,
      cancelled: [],
      mail: [],
    },
    {
      name: 'revising, no reviewer',
      flow: { ...READY, review: REVISING },
      reviewer: null,
      review: { ...REVISING, state: 'released', reviewer: null },
      cancelled: [],
      mail: [],
    },
    {
      name: 'revising, another reviewer',
      flow: { ...READY, review: REVISING },
      reviewer: 'm2',
      review: { ...REVISING, reviewer: 'm2' },
      cancelled: [],
      mail: [],
    },
    {
      name: 'held with no hand-off',
      flow: { ...READY, review: FRESH },
      reviewer: 'm1',
      review: HELD_NOW_SENT,
      cancelled: [],
      mail: [['stage-held', ['m1']]],
    },
    {
      name: 'held with its hand-off under way',
      flow: { ...READY, review: FRESH },
      reviewer: 'm1',
      prepare: (subject) => {
        subject.mail.hold();
        subject.reviews.folded(COLD_READ, { ...READY, review: FRESH });
      },
      review: FRESH,
      cancelled: [],
      mail: [['stage-held', ['m1']]],
    },
    {
      name: 'none, idle on the reviewed stage with a reviewer',
      flow: READY,
      reviewer: 'm1',
      review: HELD_NOW_SENT,
      cancelled: ['s1'],
      mail: [['stage-held', ['m1']]],
    },
    {
      name: 'none, busy',
      flow: { ...READY, turnRunning: true },
      reviewer: 'm1',
      review: null,
      cancelled: [],
      mail: [],
    },
    {
      name: 'none, its stage action ran',
      flow: READY,
      reviewer: 'm1',
      prepare: (subject) => subject.reviews.acted('s1', null)(true),
      via: 'reviewersChanged',
      review: null,
      cancelled: [],
      mail: [],
    },
    {
      name: 'none, its stage action ran before the flow opened',
      flow: READY,
      reviewer: 'm1',
      prepare: (subject) => subject.reviews.acted('s1', null)(true),
      via: 'opened',
      review: HELD_NOW_SENT,
      cancelled: ['s1'],
      mail: [['stage-held', ['m1']]],
    },
    {
      name: 'none, no reviewer',
      flow: READY,
      reviewer: null,
      review: null,
      cancelled: [],
      mail: [],
    },
    {
      name: 'none, a stage with no review',
      flow: { ...READY, stage: 'make' },
      reviewer: 'm1',
      review: null,
      cancelled: [],
      mail: [],
    },
    {
      name: 'an unregistered workflow',
      flow: { ...HELD_FLOW, workflow: 'gone:large' },
      reviewer: null,
      review: HELD,
      cancelled: [],
      mail: [],
    },
    {
      name: 'held, no reviewer',
      flow: HELD_FLOW,
      reviewer: null,
      via: 'workflowsChanged',
      review: HELD,
      cancelled: [],
      mail: [],
    },
    {
      name: 'revising, no reviewer',
      flow: { ...READY, review: REVISING },
      reviewer: null,
      via: 'workflowsChanged',
      review: REVISING,
      cancelled: [],
      mail: [],
    },
    {
      name: 'none, idle on the reviewed stage with a reviewer',
      flow: READY,
      reviewer: 'm1',
      via: 'workflowsChanged',
      review: HELD_NOW_SENT,
      cancelled: ['s1'],
      mail: [['stage-held', ['m1']]],
    },
    {
      name: 'the demo runs',
      flow: HELD_FLOW,
      reviewer: null,
      demo: true,
      review: HELD,
      cancelled: [],
      mail: [],
    },
  ];

  it.each(
    rows.flatMap((row) =>
      (['reviewersChanged', 'opened'] as const)
        .filter((via) => row.via === undefined || row.via === via)
        .map((via) => ({ ...row, via })),
    ),
  )(
    'ReviewerRecheck_Table: $name, through $via',
    async ({ flow, reviewer, demo, prepare, via, review, cancelled, mail }) => {
      const subject = startReviews(flow, { reviewer, demo });
      prepare?.(subject);

      if (via === 'opened') {
        subject.reviews.opened(flow);
      } else {
        subject.reviews[via]();
      }
      await settle();

      expect(subject.flow()?.review).toEqual(review);
      expect(subject.cancelled).toEqual(cancelled);
      expect(mailOf(subject)).toEqual(mail);
    },
  );

  it('folded_HoldBeganWithNoReviewer_SendsAtTheReCheckThatFindsOne', async () => {
    const held: SessionFlow = { ...READY, review: FRESH };
    const subject = startReviews(held, { reviewer: null });

    subject.reviews.folded({ ...READY, review: REVISING }, held);
    await settle();
    const mailAtTheHold = mailOf(subject);
    subject.setReviewer('m1');
    subject.reviews.reviewersChanged();
    await settle();

    expect(mailAtTheHold).toEqual([]);
    expect(mailOf(subject)).toEqual([['stage-held', ['m1']]]);
  });

  it('actedInStage_LeavingTheStage_Forgets', async () => {
    const subject = startReviews(READY, { reviewer: null });
    subject.reviews.acted('s1', null)(true);
    const made: SessionFlow = { ...READY, stage: 'make' };

    subject.setFlow(made);
    subject.reviews.folded(READY, made);
    subject.setFlow(READY);
    subject.reviews.folded(made, READY);
    subject.setReviewer('m1');
    subject.reviews.reviewersChanged();
    await settle();

    expect(subject.flow()?.review).toEqual(HELD_NOW_SENT);
  });
});

describe('createStageReviews › decisions', () => {
  const NOT_HELD =
    '"worker one" is not held for review: it has no review at its stage.';
  const cases: {
    name: string;
    flow: SessionFlow | null;
    caller: string;
    refusal: string;
  }[] = [
    { name: 'no flow', flow: null, caller: 'm1', refusal: NOT_HELD },
    { name: 'no record', flow: READY, caller: 'm1', refusal: NOT_HELD },
    {
      name: 'no review at its stage',
      flow: { ...READY, stage: 'make', review: { ...HELD, stage: 'make' } },
      caller: 'm1',
      refusal: NOT_HELD,
    },
    {
      name: 'revising',
      flow: { ...READY, review: REVISING },
      caller: 'm1',
      refusal:
        '"worker one" is not held for review: it is being revised after a send-back.',
    },
    {
      name: 'released',
      flow: { ...READY, review: RELEASED },
      caller: 'm1',
      refusal:
        '"worker one" is not held for review: it was handed to the user.',
    },
    {
      name: "another manager's",
      flow: HELD_FLOW,
      caller: 'm2',
      refusal: '"worker one" is held for another manager\'s review, not yours.',
    },
  ];
  const methods: {
    method: string;
    decide: (subject: Reviews, caller: string) => unknown;
  }[] = [
    {
      method: 'approve',
      decide: (subject, caller) => subject.reviews.approve(caller, 's1', null),
    },
    {
      method: 'sendBack',
      decide: (subject, caller) =>
        subject.reviews.sendBack(caller, 's1', 'tighten it'),
    },
    {
      method: 'handToUser',
      decide: (subject, caller) => subject.reviews.handToUser(caller, 's1'),
    },
  ];

  it.each(
    cases.flatMap((each) => methods.map((method) => ({ ...each, ...method }))),
  )(
    'NotHeldForTheCaller_RefusesEveryMethod: $method, $name',
    async ({ flow, caller, refusal, decide }) => {
      const subject = startReviews(flow);

      const outcome = await decide(subject, caller);

      expect(outcome).toEqual({ ok: false, refusal });
      expect(subject.flow()).toBe(flow);
      expect(subject.mail.sent).toEqual([]);
      expect(subject.runs).toEqual([]);
    },
  );

  const BUSY_FLOW: SessionFlow = { ...HELD_FLOW, turnRunning: true };
  it.each<{
    name: string;
    flow: SessionFlow;
    decide: (subject: Reviews) => Promise<unknown>;
    refusal: string;
  }>([
    {
      name: 'approve, an action the review does not approve',
      flow: HELD_FLOW,
      decide: (subject) => subject.reviews.approve('m1', 's1', 'retro'),
      refusal:
        '"retro" is not an action this review approves: use "" or one of clearAndMake, makeInNewSession.',
    },
    {
      name: 'approve, a busy worker',
      flow: BUSY_FLOW,
      decide: (subject) => subject.reviews.approve('m1', 's1', null),
      refusal: '"worker one" is busy: approve once its turn ends.',
    },
    {
      name: 'sendBack, an empty note',
      flow: HELD_FLOW,
      decide: (subject) => subject.reviews.sendBack('m1', 's1', '  \n '),
      refusal: 'The note is empty: write what the worker should change.',
    },
    {
      name: 'sendBack, the cap reached',
      flow: { ...HELD_FLOW, reviewSendBacks: { [SUBJECT]: 2 } },
      decide: (subject) => subject.reviews.sendBack('m1', 's1', 'again'),
      refusal: '2 of 2 used: approve it or hand it to the user',
    },
    {
      name: 'sendBack, a busy worker',
      flow: BUSY_FLOW,
      decide: (subject) => subject.reviews.sendBack('m1', 's1', 'tighten'),
      refusal: '"worker one" is busy: send it back once its turn ends.',
    },
  ])('OwnChecks_Refusals: $name', async ({ flow, decide, refusal }) => {
    const subject = startReviews(flow);

    const outcome = await decide(subject);

    expect(outcome).toEqual({ ok: false, refusal });
    expect(subject.flow()).toBe(flow);
    expect(subject.mail.sent).toEqual([]);
    expect(subject.runs).toEqual([]);
  });

  it.each([
    {
      action: null,
      shortId: 'wigley-build-clearAndMake',
      label: 'Clear & build',
    },
    {
      action: 'makeInNewSession',
      shortId: 'wigley-build-makeInNewSession',
      label: 'Build in new session',
    },
  ])(
    'approve_DefaultOrNamedAction_EndsTheHoldThenRunsItWithTheCaller: $shortId',
    async ({ action, shortId, label }) => {
      const subject = startReviews(HELD_FLOW);

      const outcome = await subject.reviews.approve('m1', 's1', action);

      expect(outcome).toEqual({
        ok: true,
        text: `Approved "worker one": ${label} runs.`,
      });
      expect(subject.runs).toEqual([
        { shortId, caller: 'm1', reviewAtRun: null },
      ]);
    },
  );

  const OTHER: StageReview = { ...HELD, reviewer: 'm2', heldAt: 77 };
  const STILL_HELD = ' It is still held for your review.';
  const ENDED = ' Its review ended: it left Make or started a turn.';
  const CHANGED = ' Its review changed meanwhile.';
  const failures = [
    {
      failure: 'resolved false',
      result: async () => false,
      text: 'Clear & build did not run for "worker one": the workflow log says why.',
    },
    {
      failure: 'rejected',
      result: async (): Promise<boolean> => {
        throw new Error('fresh process did not start');
      },
      text: 'Clear & build failed for "worker one": fresh process did not start.',
    },
  ];
  const meanwhile: {
    name: string;
    during: (subject: Reviews) => void;
    review: StageReview | null;
    cancelled: string[];
    suffix: string;
    mail: unknown[];
  }[] = [
    {
      name: 'still idle in the stage',
      during: () => undefined,
      review: HELD,
      cancelled: ['s1'],
      suffix: STILL_HELD,
      mail: [],
    },
    {
      name: 'moved to another stage',
      during: (subject) => subject.setFlow({ ...READY, stage: 'make' }),
      review: null,
      cancelled: [],
      suffix: ENDED,
      mail: [],
    },
    {
      name: 'a turn running',
      during: (subject) => subject.setFlow({ ...READY, turnRunning: true }),
      review: null,
      cancelled: [],
      suffix: ENDED,
      mail: [],
    },
    {
      name: 'a new record written',
      during: (subject) => subject.setFlow({ ...READY, review: OTHER }),
      review: OTHER,
      cancelled: [],
      suffix: ENDED,
      mail: [],
    },
    {
      name: 'the route unlinked',
      during: (subject) => subject.setReviewer(null),
      review: RELEASED,
      cancelled: ['s1'],
      suffix: CHANGED,
      mail: [],
    },
    {
      name: 'the route moved to another manager',
      during: (subject) => subject.setReviewer('m2'),
      review: {
        ...HELD,
        reviewer: 'm2',
        heldAt: NOW,
        handOff: { messageId: 1, takenInTurn: null },
      },
      cancelled: ['s1', 's1'],
      suffix: CHANGED,
      mail: [['stage-held', ['m2']]],
    },
  ];

  it.each(
    failures.flatMap((failure) =>
      meanwhile.map((each) => ({ ...failure, ...each })),
    ),
  )(
    'approve_ActionDidNotRunOrRejected_PutBackWhileIdleInTheStageThenReChecked: $failure, $name',
    async ({ result, text, during, review, cancelled, suffix, mail }) => {
      const subject = startReviews(HELD_FLOW);
      subject.onRun(async () => {
        during(subject);
        return result();
      });

      const outcome = await subject.reviews.approve('m1', 's1', null);
      await settle();

      expect(outcome).toEqual({ ok: false, refusal: text + suffix });
      expect(subject.flow()?.review).toEqual(review);
      expect(subject.cancelled).toEqual(cancelled);
      expect(mailOf(subject)).toEqual(mail);
    },
  );

  describe('sendBack_Table', () => {
    it('the record reads revising with the count + 1 when the note is sent', async () => {
      const subject = startReviews(HELD_FLOW);
      const atSend: (SessionFlow | null)[] = [];
      subject.mail.onSend(() => atSend.push(subject.flow()));

      await subject.reviews.sendBack('m1', 's1', 'tighten wave 2');

      expect(atSend).toEqual([
        {
          ...HELD_FLOW,
          review: { ...HELD, state: 'revising', handOff: null },
          reviewSendBacks: { [SUBJECT]: 1 },
        },
      ]);
      expect(subject.flow()?.review).toEqual({
        ...HELD,
        state: 'revising',
        handOff: { messageId: 1, takenInTurn: null },
      });
    });

    const AWAITED = { messageId: 1, takenInTurn: null };
    const noteReceipt = (fields: Partial<Receipt> = {}) =>
      receipt({ rowId: 's1', ...fields });
    it.each<{
      name: string;
      resolved?: Receipt[];
      heard?: Receipt[];
      handOff: StageReview['handOff'];
      logged?: string[];
    }>([
      { name: 'delivered', heard: [noteReceipt()], handOff: null },
      {
        name: 'read with no turn known',
        heard: [noteReceipt({ state: 'read', turn: null })],
        handOff: null,
      },
      {
        name: 'dropped, heard twice',
        heard: [
          noteReceipt({ state: 'dropped', turn: null, reason: 'ended' }),
          noteReceipt({ state: 'dropped', turn: null, reason: 'ended' }),
        ],
        handOff: null,
        logged: ['stage-sent-back to worker one dropped: ended'],
      },
      {
        name: 'delivered by the time the send resolved',
        resolved: [noteReceipt()],
        handOff: null,
      },
      {
        name: 'queued',
        heard: [noteReceipt({ state: 'queued', turn: null })],
        handOff: AWAITED,
      },
      {
        name: 'returned',
        heard: [noteReceipt({ state: 'returned', turn: null })],
        handOff: AWAITED,
      },
      {
        name: 'a copy',
        heard: [noteReceipt({ copy: true })],
        handOff: AWAITED,
      },
      { name: "the reviewer's row", heard: [receipt()], handOff: AWAITED },
    ])(
      'the note is awaited until the worker takes it in or it drops: $name',
      async ({ resolved = [], heard = [], handOff, logged = [] }) => {
        const subject = startReviews(HELD_FLOW);
        subject.mail.resolveWith(resolved);

        await subject.reviews.sendBack('m1', 's1', 'tighten');
        await settle();
        for (const each of heard) {
          subject.receive(each);
        }

        expect(subject.flow()?.review?.handOff).toEqual(handOff);
        expect(
          subject.logged.filter((line) => line.includes('dropped')),
        ).toEqual(logged);
      },
    );

    it.each<{ name: string; counts: Record<string, number> }>([
      { name: 'no count yet', counts: {} },
      { name: 'one used', counts: { [SUBJECT]: 1 } },
    ])(
      'a mailbox refusal rolls back to the held record and the old count: $name',
      async ({ counts }) => {
        const flow = { ...HELD_FLOW, reviewSendBacks: counts };
        const subject = startReviews(flow);
        subject.mail.refuse('row s1 is gone');

        const outcome = await subject.reviews.sendBack('m1', 's1', 'tighten');

        expect(outcome).toEqual({
          ok: false,
          refusal:
            'The note did not reach "worker one": row s1 is gone. It stays held for your review.',
        });
        expect(subject.flow()).toEqual(flow);
      },
    );

    it.each<{
      name: string;
      during: (subject: Reviews) => void;
      review: StageReview;
      sendBacks: Record<string, number>;
      mail: unknown[];
    }>([
      {
        name: 'another record written',
        during: (subject) => {
          const flow = subject.flow();
          if (flow !== null) {
            subject.setFlow({ ...flow, review: OTHER });
          }
        },
        review: OTHER,
        sendBacks: { [SUBJECT]: 1 },
        mail: [['stage-sent-back', ['s1']]],
      },
      {
        name: 'the route unlinked',
        during: (subject) => {
          subject.setReviewer(null);
          subject.reviews.reviewersChanged();
        },
        review: { ...REVISING, state: 'released', reviewer: null },
        sendBacks: { [SUBJECT]: 1 },
        mail: [['stage-sent-back', ['s1']]],
      },
      {
        name: 'a re-check moved it to another manager',
        during: (subject) => {
          subject.setReviewer('m2');
          subject.reviews.reviewersChanged();
        },
        review: { ...HELD, reviewer: 'm2', heldAt: NOW, handOff: null },
        sendBacks: {},
        mail: [
          ['stage-sent-back', ['s1']],
          ['stage-held', ['m2']],
        ],
      },
    ])(
      'a mailbox refusal after the review changed says so: $name',
      async ({ during, review, sendBacks, mail }) => {
        const subject = startReviews(HELD_FLOW);
        subject.mail.onSend(() => {
          subject.mail.onSend(() => undefined);
          during(subject);
        });
        subject.mail.refuse('row s1 is gone');

        const outcome = await subject.reviews.sendBack('m1', 's1', 'tighten');
        await settle();

        expect(outcome).toEqual({
          ok: false,
          refusal:
            'The note did not reach "worker one": row s1 is gone. Its review changed meanwhile.',
        });
        expect(subject.flow()?.review).toEqual(review);
        expect(subject.flow()?.reviewSendBacks).toEqual(sendBacks);
        expect(mailOf(subject)).toEqual(mail);
      },
    );

    it('a sent note gives the ok text and carries the note and send-backs left', async () => {
      const subject = startReviews(HELD_FLOW);

      const outcome = await subject.reviews.sendBack(
        'm1',
        's1',
        '  tighten wave 2 ',
      );

      expect(outcome).toEqual({
        ok: true,
        text: 'Sent "worker one" back with your note (1 of 2 send-backs left). It comes back for your review when its turn ends.',
      });
      expect(subject.mail.sent.map(({ to, data }) => ({ to, data }))).toEqual([
        {
          to: ['s1'],
          data: {
            kind: 'stage-sent-back',
            reviewerRowId: 'm1',
            stage: 'planReady',
            word: 'revising',
            subject: SUBJECT,
            note: 'tighten wave 2',
            sendBacksLeft: 1,
          },
        },
      ]);
    });

    it('a turn end folded while the note is pending holds again', async () => {
      const subject = startReviews(HELD_FLOW);
      const release = subject.mail.hold();
      const pending = subject.reviews.sendBack('m1', 's1', 'tighten');
      const revising = subject.flow() ?? READY;
      const turnStarted: SessionFlow = { ...revising, turnRunning: true };

      subject.setFlow(turnStarted);
      subject.setFlow(
        subject.reviews.afterFold(turnStarted, revising, TURN_ENDED),
      );
      release();

      expect(await pending).toMatchObject({ ok: true });
      expect(subject.flow()?.review).toEqual({
        ...HELD,
        heldAt: NOW,
        handOff: null,
      });
    });

    it('another subject counts from 0', async () => {
      const other = '/r/docs/features/f/plan-y/plan.md';
      const subject = startReviews({
        ...HELD_FLOW,
        reviewSendBacks: { [other]: 2 },
      });

      const outcome = await subject.reviews.sendBack('m1', 's1', 'tighten');

      expect(outcome).toMatchObject({ ok: true });
      expect(subject.flow()?.reviewSendBacks).toEqual({
        [other]: 2,
        [SUBJECT]: 1,
      });
    });
  });

  it('handToUser_Held_ReleasedWithTheOkText', () => {
    const subject = startReviews(HELD_FLOW);

    const outcome = subject.reviews.handToUser('m1', 's1');

    expect(outcome).toEqual({
      ok: true,
      text: 'Handed "worker one" to the user. Tell the user why: in the form you send now, or with tell_user.',
    });
    expect(subject.flow()?.review).toEqual(RELEASED);
  });
});

describe('createStageReviews › acted', () => {
  // Each row settles, then a re-check with reviewer m1 shows whether the
  // stage action counts as run.
  it.each<{
    name: string;
    record: StageReview | null;
    caller: string | null;
    ran: boolean;
    review: StageReview | null;
    mail: unknown[];
    logged?: string;
  }>([
    {
      name: 'no record, ran',
      record: null,
      caller: null,
      ran: true,
      review: null,
      mail: [],
    },
    {
      name: 'no record, did not run',
      record: null,
      caller: null,
      ran: false,
      review: HELD_NOW_SENT,
      mail: [['stage-held', ['m1']]],
    },
    {
      name: "the reviewer's run, ran",
      record: HELD,
      caller: 'm1',
      ran: true,
      review: null,
      mail: [],
      logged: 'review of worker one ended: manager one approved it',
    },
    {
      name: "the reviewer's run, did not run",
      record: HELD,
      caller: 'm1',
      ran: false,
      review: HELD,
      mail: [],
    },
    {
      name: "the user's run, ran",
      record: HELD,
      caller: null,
      ran: true,
      review: null,
      mail: [['stage-released', ['m1']]],
      logged:
        'review of worker one ended by the user: stage-released to manager one',
    },
    {
      name: "the user's run, did not run",
      record: HELD,
      caller: null,
      ran: false,
      review: HELD,
      mail: [],
    },
    {
      name: "another session's run, ran",
      record: REVISING,
      caller: 'm2',
      ran: true,
      review: null,
      mail: [['stage-released', ['m1']]],
    },
    {
      name: "another session's run, did not run",
      record: REVISING,
      caller: 'm2',
      ran: false,
      review: REVISING,
      mail: [],
    },
    {
      name: 'a released record, ran',
      record: RELEASED,
      caller: null,
      ran: true,
      review: null,
      mail: [],
    },
    {
      name: 'a released record, did not run',
      record: RELEASED,
      caller: null,
      ran: false,
      review: RELEASED,
      mail: [],
    },
  ])(
    'acted_Table: $name',
    async ({ record, caller, ran, review, mail, logged }) => {
      const subject = startReviews({ ...READY, review: record });

      const settleRun = subject.reviews.acted('s1', caller);
      const atOnce = subject.flow()?.review;
      settleRun(ran);
      subject.reviews.reviewersChanged();
      await settle();

      expect(atOnce).toBeNull();
      expect(subject.flow()?.review).toEqual(review);
      expect(mailOf(subject)).toEqual(mail);
      if (logged !== undefined) {
        expect(subject.logged).toContain(logged);
      }
    },
  );

  // Each row re-checks while its action runs, so a re-check that holds the
  // worker again shows in the record or the mail.
  it.each<{
    name: string;
    flow: SessionFlow;
    run: (subject: Reviews) => Promise<unknown>;
    outcome?: unknown;
    review: StageReview | null;
    mail: unknown[];
  }>([
    {
      name: "the user's run of a held worker, ran",
      flow: HELD_FLOW,
      run: async (subject) => {
        const settleRun = subject.reviews.acted('s1', null);
        subject.reviews.reviewersChanged();
        settleRun(true);
      },
      review: null,
      mail: [['stage-released', ['m1']]],
    },
    {
      name: 'a run with no record, ran',
      flow: READY,
      run: async (subject) => {
        const settleRun = subject.reviews.acted('s1', null);
        subject.reviews.reviewersChanged();
        settleRun(true);
      },
      review: null,
      mail: [],
    },
    {
      name: 'an approval, ran',
      flow: HELD_FLOW,
      run: (subject) => {
        subject.onRun(async () => {
          subject.reviews.reviewersChanged();
          return true;
        });
        return subject.reviews.approve('m1', 's1', null);
      },
      outcome: { ok: true, text: 'Approved "worker one": Clear & build runs.' },
      review: null,
      mail: [],
    },
    {
      name: 'an approval, did not run',
      flow: HELD_FLOW,
      run: (subject) => {
        subject.onRun(async () => {
          subject.reviews.reviewersChanged();
          return false;
        });
        return subject.reviews.approve('m1', 's1', null);
      },
      outcome: {
        ok: false,
        refusal:
          'Clear & build did not run for "worker one": the workflow log says why. It is still held for your review.',
      },
      review: HELD,
      mail: [],
    },
  ])(
    'ActionUnderWay_ReCheck_HoldsNothing: $name',
    async ({ flow, run, outcome, review, mail }) => {
      const subject = startReviews(flow);

      const result = await run(subject);
      await settle();

      expect(result).toEqual(outcome);
      expect(subject.flow()?.review).toEqual(review);
      expect(mailOf(subject)).toEqual(mail);
    },
  );
});
