import { describe, expect, it } from 'vitest';
import type { PlanFormat } from '../../../contracts/contributions';
import type { MainWorkflow, SessionFlow, StageReview } from '../contract';
import { newFlow } from '../flow';
import {
  type ChecklistHookContext,
  type ChecklistHookReply,
  checklistHookHandler,
  checklistHookReply,
  hasOpenWork,
} from './checklist-hook';
import { samplePlan, taskLine } from './sample-fixtures.test-support';
import { sampleDeclared } from './sample-workflows';

function flowWith(fields: Partial<SessionFlow>): SessionFlow {
  return { ...newFlow('s1', '/r'), ...fields };
}

function trackingWorkflow(fields: Partial<MainWorkflow> = {}): MainWorkflow {
  return {
    id: 'tracking',
    label: 'Tracking',
    order: 10,
    claims: () => false,
    firstStage: 'a',
    stages: [],
    ...fields,
  };
}

const REPORTED_CHECKLIST = {
  checklistReported: true,
  checklist: [
    { id: 'T1', text: 'a', done: true },
    { id: 'T2', text: 'b', done: false },
    { id: 'T3', text: 'c', done: false },
  ],
};

const ONE_OPEN = {
  checklistReported: true,
  checklist: [{ id: 'T1', text: 'a', done: false }],
};

const LARGE = sampleDeclared('large');

const MANAGER_BASE = {
  base: { workflow: 'manager', stage: 'managing', needYou: 3 },
};

const UNTRACKED_BASE = trackingWorkflow({
  id: 'manager',
  tracksChecklist: false,
});

const FORMAT: PlanFormat = {
  groupHeading: { pattern: '^### Wave (\\d+)', title: 'Wave {1}' },
  taskDocs: {
    link: 'bareMd',
    statusField: 'Status',
    statusLines: 5,
    statuses: ['todo', 'in progress', 'done'],
    running: 'in progress',
  },
};

// Three tasks over two waves, the second wave's first task in progress.
const PLAN_RUNNING = samplePlan({
  tasks: [
    taskLine('t1', true, { group: 1 }),
    taskLine('t2', false, { group: 2, status: 'in progress' }),
    taskLine('t3', false, { group: 2 }),
  ],
});

// Three tasks in one wave, the last two in progress.
const PLAN_TWO_RUNNING = samplePlan({
  tasks: [
    taskLine('t1', true),
    taskLine('t2', false, { status: 'in progress' }),
    taskLine('t3', false, { status: 'in progress' }),
  ],
});

const PLAN_NONE_RUNNING = samplePlan(
  { tasks: [taskLine('t1', true), taskLine('t2', false)] },
  { reported: false },
);

const DUE: ChecklistHookContext = {
  workflow: null,
  tracking: null,
  base: null,
  runFinished: false,
  planFormat: FORMAT,
  reminderDue: true,
  formOpen: false,
  tasksReadable: true,
};

const NOTHING_REPORTED: ChecklistHookReply = {
  reported: false,
  open: 0,
  items: [],
  step: null,
  tracked: true,
  remind: false,
  plan: false,
  running: [],
};

const CHECKLIST_REPLY: ChecklistHookReply = {
  reported: true,
  open: 2,
  items: REPORTED_CHECKLIST.checklist,
  step: null,
  tracked: true,
  remind: true,
  plan: false,
  running: [{ id: 'T2', number: 2, text: 'b' }],
};

describe('checklistHookReply', () => {
  it.each<{
    name: string;
    flow: SessionFlow | null;
    context: ChecklistHookContext;
    reply: ChecklistHookReply;
  }>([
    {
      name: 'a session with no flow',
      flow: null,
      context: DUE,
      reply: NOTHING_REPORTED,
    },
    {
      name: 'a fresh flow',
      flow: flowWith({}),
      context: DUE,
      reply: NOTHING_REPORTED,
    },
    {
      name: 'a sent checklist runs its first open item',
      flow: flowWith(REPORTED_CHECKLIST),
      context: DUE,
      reply: CHECKLIST_REPLY,
    },
    {
      name: 'a read plan beats the checklist, its running task numbered across waves',
      flow: flowWith({ ...REPORTED_CHECKLIST, plan: PLAN_RUNNING }),
      context: DUE,
      reply: {
        ...CHECKLIST_REPLY,
        items: [
          { text: 't1', done: true, running: false },
          { text: 't2', done: false, running: true },
          { text: 't3', done: false, running: false },
        ],
        plan: true,
        running: [{ id: null, number: 2, text: 't2' }],
      },
    },
    {
      name: 'every running item',
      flow: flowWith({
        checklistReported: true,
        checklist: [
          { id: 'T1', text: 'a', done: false, running: false },
          { id: 'T2', text: 'b', done: false, running: true },
          { id: 'T3', text: 'c', done: false, running: false },
          { id: 'T4', text: 'd', done: false, running: true },
        ],
      }),
      context: DUE,
      reply: {
        ...CHECKLIST_REPLY,
        open: 4,
        items: [
          { id: 'T1', text: 'a', done: false, running: false },
          { id: 'T2', text: 'b', done: false, running: true },
          { id: 'T3', text: 'c', done: false, running: false },
          { id: 'T4', text: 'd', done: false, running: true },
        ],
        running: [
          { id: 'T2', number: 2, text: 'b' },
          { id: 'T4', number: 4, text: 'd' },
        ],
      },
    },
    {
      name: 'every running plan task',
      flow: flowWith({ plan: PLAN_TWO_RUNNING }),
      context: DUE,
      reply: {
        ...CHECKLIST_REPLY,
        items: [
          { text: 't1', done: true, running: false },
          { text: 't2', done: false, running: true },
          { text: 't3', done: false, running: true },
        ],
        plan: true,
        running: [
          { id: null, number: 2, text: 't2' },
          { id: null, number: 3, text: 't3' },
        ],
      },
    },
    {
      name: 'an unreported read plan with no task in progress',
      flow: flowWith({ plan: PLAN_NONE_RUNNING }),
      context: DUE,
      reply: {
        ...NOTHING_REPORTED,
        reported: true,
        open: 1,
        items: [
          { text: 't1', done: true, running: false },
          { text: 't2', done: false, running: false },
        ],
        remind: true,
        plan: true,
      },
    },
    {
      name: 'a plan not read yet leaves the checklist',
      flow: flowWith({ ...REPORTED_CHECKLIST, plan: samplePlan(null) }),
      context: DUE,
      reply: CHECKLIST_REPLY,
    },
    {
      name: 'a stage whose step name differs from its id',
      flow: flowWith({ workflow: LARGE.id, stage: 'coldRead' }),
      context: { ...DUE, workflow: LARGE },
      reply: { ...NOTHING_REPORTED, step: 'cold_read' },
    },
    {
      name: 'a tracking workflow that turns tracking off',
      flow: flowWith(REPORTED_CHECKLIST),
      context: {
        ...DUE,
        tracking: trackingWorkflow({ tracksChecklist: false }),
      },
      reply: { ...CHECKLIST_REPLY, tracked: false, remind: false },
    },
    {
      name: 'a tracking workflow that leaves tracking on',
      flow: flowWith(REPORTED_CHECKLIST),
      context: { ...DUE, tracking: trackingWorkflow() },
      reply: CHECKLIST_REPLY,
    },
    {
      name: 'an unreadable task ledger leaves the list untracked',
      flow: flowWith(REPORTED_CHECKLIST),
      context: { ...DUE, tasksReadable: false },
      reply: { ...CHECKLIST_REPLY, tracked: false, remind: false },
    },
    {
      name: 'an unreadable task ledger leaves a read plan tracked',
      flow: flowWith({ plan: PLAN_NONE_RUNNING }),
      context: { ...DUE, tasksReadable: false },
      reply: {
        ...NOTHING_REPORTED,
        reported: true,
        open: 1,
        items: [
          { text: 't1', done: true, running: false },
          { text: 't2', done: false, running: false },
        ],
        remind: true,
        plan: true,
      },
    },
    {
      name: 'a turn with no reminder due',
      flow: flowWith(REPORTED_CHECKLIST),
      context: { ...DUE, reminderDue: false },
      reply: { ...CHECKLIST_REPLY, remind: false },
    },
    {
      name: 'a turn that ends with a form open',
      flow: flowWith(REPORTED_CHECKLIST),
      context: { ...DUE, formOpen: true },
      reply: { ...CHECKLIST_REPLY, remind: false },
    },
    {
      name: 'a turn that ends on a plain-text question',
      flow: flowWith(REPORTED_CHECKLIST),
      context: { ...DUE, formOpen: false },
      reply: CHECKLIST_REPLY,
    },
    {
      name: 'a turn that ends while its subagents still run',
      flow: flowWith({ ...REPORTED_CHECKLIST, runningSubagents: ['a1'] }),
      context: DUE,
      reply: { ...CHECKLIST_REPLY, remind: false },
    },
    {
      name: 'a manager base with no claimed run turns tracking off',
      flow: flowWith({ ...REPORTED_CHECKLIST, ...MANAGER_BASE }),
      context: { ...DUE, tracking: trackingWorkflow(), base: UNTRACKED_BASE },
      reply: { ...CHECKLIST_REPLY, tracked: false, remind: false },
    },
    {
      name: 'a manager base under a claimed run keeps tracking but never reminds',
      flow: flowWith({
        ...REPORTED_CHECKLIST,
        ...MANAGER_BASE,
        workflow: 'claimed',
      }),
      context: { ...DUE, tracking: trackingWorkflow(), base: UNTRACKED_BASE },
      reply: { ...CHECKLIST_REPLY, remind: false },
    },
    {
      name: 'a manager base under a finished run turns tracking off',
      flow: flowWith({
        ...REPORTED_CHECKLIST,
        ...MANAGER_BASE,
        workflow: 'claimed',
      }),
      context: {
        ...DUE,
        tracking: trackingWorkflow(),
        base: UNTRACKED_BASE,
        runFinished: true,
      },
      reply: { ...CHECKLIST_REPLY, tracked: false, remind: false },
    },
    {
      name: 'a base that tracks leaves the reminder on',
      flow: flowWith({ ...REPORTED_CHECKLIST, ...MANAGER_BASE }),
      context: { ...DUE, base: trackingWorkflow() },
      reply: CHECKLIST_REPLY,
    },
    {
      name: 'a list with every item done',
      flow: flowWith({
        checklistReported: true,
        checklist: [{ text: 'a', done: true }],
      }),
      context: DUE,
      reply: {
        ...CHECKLIST_REPLY,
        open: 0,
        items: [{ text: 'a', done: true }],
        remind: false,
        running: [],
      },
    },
  ])('$name', ({ flow, context, reply }) => {
    expect(checklistHookReply(flow, context)).toEqual(reply);
  });
});

const ALL_DONE = {
  checklistReported: true,
  checklist: [{ id: 'T1', text: 'a', done: true }],
};

const HELD_REVIEW: StageReview = {
  stage: 'planReady',
  state: 'held',
  reviewer: 'm1',
  subject: '',
  heldAt: 1,
  handOff: null,
};

describe('hasOpenWork', () => {
  it.each<{
    name: string;
    before: SessionFlow | null;
    after: SessionFlow | null;
    readable?: false;
    expected: boolean;
  }>([
    {
      name: 'an open item',
      before: flowWith(ONE_OPEN),
      after: flowWith(ONE_OPEN),
      expected: true,
    },
    {
      name: 'the last open item done since the last read',
      before: flowWith(ONE_OPEN),
      after: flowWith(ALL_DONE),
      expected: false,
    },
    {
      name: 'an open item added since the last read',
      before: flowWith(ALL_DONE),
      after: flowWith(ONE_OPEN),
      expected: true,
    },
    {
      name: 'no list',
      before: flowWith({}),
      after: flowWith({}),
      expected: false,
    },
    {
      name: 'no flow',
      before: null,
      after: null,
      expected: false,
    },
    {
      name: 'an unreadable ledger',
      before: flowWith(ONE_OPEN),
      after: flowWith(ONE_OPEN),
      readable: false,
      expected: false,
    },
    {
      name: 'an open plan task',
      before: flowWith({ plan: PLAN_NONE_RUNNING }),
      after: flowWith({ plan: PLAN_NONE_RUNNING }),
      expected: true,
    },
    {
      name: 'an open plan task in a stage sent back',
      before: flowWith({
        plan: PLAN_NONE_RUNNING,
        review: { ...HELD_REVIEW, state: 'revising' },
      }),
      after: flowWith({
        plan: PLAN_NONE_RUNNING,
        review: { ...HELD_REVIEW, state: 'revising' },
      }),
      expected: true,
    },
    {
      name: 'an open plan task in a stage held for review',
      before: flowWith({ plan: PLAN_NONE_RUNNING, review: HELD_REVIEW }),
      after: flowWith({ plan: PLAN_NONE_RUNNING, review: HELD_REVIEW }),
      expected: false,
    },
  ])(
    'HasOpenWork_OpenItemsTheSessionCanWorkOn ($name)',
    async ({ before, after, readable, expected }) => {
      let flow = before;
      const answer = await hasOpenWork(
        {
          ready: Promise.resolve(),
          flowOf: () => flow,
          workflowOf: () => null,
          trackingWorkflowOf: () => null,
          baseWorkflowOf: () => null,
          runFinished: () => false,
          planFormatOf: () => FORMAT,
          reminderDue: () => false,
          formOpen: () => false,
          refreshTasks: async () => {
            flow = after;
          },
          tasksReadable: () => readable ?? true,
        },
        's1',
      );

      expect(answer).toBe(expected);
    },
  );
});

describe('checklistHookHandler', () => {
  it('Handler_WaitsForReady_ThenRepliesForTheSession', async () => {
    let open: () => void = () => undefined;
    const ready = new Promise<void>((resolve) => {
      open = resolve;
    });
    const flows = new Map<string, SessionFlow>();
    const handler = checklistHookHandler({
      ready,
      flowOf: (sessionId) => flows.get(sessionId) ?? null,
      workflowOf: (flow) => (flow.workflow === LARGE.id ? LARGE : null),
      trackingWorkflowOf: () => null,
      baseWorkflowOf: () => null,
      runFinished: () => false,
      planFormatOf: () => FORMAT,
      reminderDue: (sessionId) => sessionId === 's1',
      formOpen: () => false,
      refreshTasks: async () => undefined,
      tasksReadable: () => true,
    });

    const reply = handler({ id: 's1' } as Parameters<typeof handler>[0], {});
    flows.set(
      's1',
      flowWith({ ...REPORTED_CHECKLIST, workflow: LARGE.id, stage: 'plan' }),
    );
    open();

    expect(await reply).toMatchObject({
      reported: true,
      open: 2,
      step: 'plan',
      remind: true,
    });
  });

  // `open` is 2 only when the reply came from the flow the refresh left.
  it.each<{
    name: string;
    mode: string;
    before: SessionFlow | null;
    tracksChecklist?: false;
    baseTracksChecklist?: false;
    refreshes: boolean;
    open: number;
  }>([
    {
      name: 'a stop on a reported list',
      mode: 'stop',
      before: flowWith(ONE_OPEN),
      refreshes: true,
      open: 2,
    },
    {
      name: 'an edit before any list',
      mode: 'edit',
      before: flowWith({}),
      refreshes: true,
      open: 2,
    },
    {
      name: 'an edit on a reported list',
      mode: 'edit',
      before: flowWith(ONE_OPEN),
      refreshes: false,
      open: 1,
    },
    {
      name: 'an edit on an untracked list',
      mode: 'edit',
      before: flowWith({}),
      tracksChecklist: false,
      refreshes: false,
      open: 0,
    },
    {
      name: 'a stop on an untracked list',
      mode: 'stop',
      before: flowWith(ONE_OPEN),
      tracksChecklist: false,
      refreshes: false,
      open: 1,
    },
    {
      name: 'a stop under a manager base',
      mode: 'stop',
      before: flowWith({ ...ONE_OPEN, ...MANAGER_BASE }),
      baseTracksChecklist: false,
      refreshes: false,
      open: 1,
    },
    {
      name: 'an edit on a read plan',
      mode: 'edit',
      before: flowWith({ plan: PLAN_NONE_RUNNING }),
      refreshes: false,
      open: 1,
    },
    {
      name: 'a compaction',
      mode: 'compact',
      before: flowWith(ONE_OPEN),
      refreshes: false,
      open: 1,
    },
    {
      name: 'a stop with no flow',
      mode: 'stop',
      before: null,
      refreshes: false,
      open: 0,
    },
  ])(
    'Handler_ReadsTheLedgerFirst_OnlyWhenTheAnswerTurnsOnIt ($name)',
    async ({
      mode,
      before,
      tracksChecklist,
      baseTracksChecklist,
      refreshes,
      open,
    }) => {
      let flow = before;
      const refreshed: string[] = [];
      const handler = checklistHookHandler({
        ready: Promise.resolve(),
        flowOf: () => flow,
        workflowOf: () => null,
        trackingWorkflowOf: () => trackingWorkflow({ tracksChecklist }),
        baseWorkflowOf: (held) =>
          held.base === null
            ? null
            : trackingWorkflow({ tracksChecklist: baseTracksChecklist }),
        runFinished: () => false,
        planFormatOf: () => FORMAT,
        reminderDue: () => true,
        formOpen: () => false,
        refreshTasks: async (sessionId) => {
          refreshed.push(sessionId);
          await Promise.resolve();
          flow = flowWith(REPORTED_CHECKLIST);
        },
        tasksReadable: () => true,
      });

      const reply = await handler(
        { id: 's1' } as Parameters<typeof handler>[0],
        { mode },
      );

      expect(refreshed).toEqual(refreshes ? ['s1'] : []);
      expect(reply).toMatchObject({ open });
    },
  );

  it('Handler_LedgerUnreadableAfterTheRead_AnswersUntracked', async () => {
    let readable = true;
    const handler = checklistHookHandler({
      ready: Promise.resolve(),
      flowOf: () => flowWith({}),
      workflowOf: () => null,
      trackingWorkflowOf: () => null,
      baseWorkflowOf: () => null,
      runFinished: () => false,
      planFormatOf: () => FORMAT,
      reminderDue: () => true,
      formOpen: () => false,
      refreshTasks: async () => {
        readable = false;
      },
      tasksReadable: () => readable,
    });

    const reply = await handler({ id: 's1' } as Parameters<typeof handler>[0], {
      mode: 'edit',
    });

    expect(reply).toMatchObject({ reported: false, tracked: false });
  });

  it('Handler_ReadsTheSessionsOpenForm', async () => {
    const handler = checklistHookHandler({
      ready: Promise.resolve(),
      flowOf: () => flowWith(REPORTED_CHECKLIST),
      workflowOf: () => null,
      trackingWorkflowOf: () => null,
      baseWorkflowOf: () => null,
      runFinished: () => false,
      planFormatOf: () => FORMAT,
      reminderDue: () => true,
      formOpen: (sessionId) => sessionId === 's1',
      refreshTasks: async () => undefined,
      tasksReadable: () => true,
    });
    const ask = (id: string) =>
      handler({ id } as Parameters<typeof handler>[0], { mode: 'stop' });

    expect([await ask('s1'), await ask('s2')]).toMatchObject([
      { remind: false },
      { remind: true },
    ]);
  });
});
