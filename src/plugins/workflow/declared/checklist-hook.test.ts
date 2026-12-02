import { describe, expect, it } from 'vitest';
import type { PlanFormat } from '../../../contracts/contributions';
import type { MainWorkflow, SessionFlow } from '../contract';
import { newFlow } from '../flow';
import {
  type ChecklistHookContext,
  type ChecklistHookReply,
  checklistHookHandler,
  checklistHookReply,
} from './checklist-hook';
import { samplePlan, taskLine } from './sample-fixtures.test-support';
import { sampleDeclared } from './sample-workflows';

function flowWith(fields: Partial<SessionFlow>): SessionFlow {
  return { ...newFlow('s1', '/r'), ...fields };
}

function trackingWorkflow(fields: Partial<MainWorkflow> = {}): MainWorkflow {
  return {
    id: 'tracking',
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
    { text: 'a', done: true },
    { text: 'b', done: false },
    { text: 'c', done: false },
  ],
};

const LARGE = sampleDeclared('large');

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

const PLAN_NONE_RUNNING = samplePlan(
  { tasks: [taskLine('t1', true), taskLine('t2', false)] },
  { reported: false },
);

const DUE: ChecklistHookContext = {
  workflow: null,
  tracking: null,
  planFormat: FORMAT,
  reminderDue: true,
};

const NOTHING_REPORTED: ChecklistHookReply = {
  reported: false,
  open: 0,
  items: [],
  step: null,
  tracked: true,
  remind: false,
  plan: false,
  running: null,
};

const CHECKLIST_REPLY: ChecklistHookReply = {
  reported: true,
  open: 2,
  items: REPORTED_CHECKLIST.checklist,
  step: null,
  tracked: true,
  remind: true,
  plan: false,
  running: { number: 2, text: 'b' },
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
        running: { number: 2, text: 't2' },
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
      name: 'a turn with no reminder due',
      flow: flowWith(REPORTED_CHECKLIST),
      context: { ...DUE, reminderDue: false },
      reply: { ...CHECKLIST_REPLY, remind: false },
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
        running: null,
      },
    },
  ])('$name', ({ flow, context, reply }) => {
    expect(checklistHookReply(flow, context)).toEqual(reply);
  });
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
      planFormatOf: () => FORMAT,
      reminderDue: (sessionId) => sessionId === 's1',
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
});
