import { describe, expect, it, vi } from 'vitest';
import { posixPaths } from '../../shared/paths/posix-paths';
import {
  CHECKLIST_STAGE,
  CHECKLIST_WORKFLOW_ID,
  type ChecklistItem,
  checklistCount,
  type FlowBase,
  isBusy,
  type MainStage,
  type MainWorkflow,
  type RunStart,
  type SessionFlow,
  type SkillStartedSignal,
  startsSkill,
  type TurnFact,
  type WorkflowSignal,
} from './contract';
import { buildMainWorkflow } from './declared/build-main';
import { samplePlan } from './declared/sample-fixtures.test-support';
import { sampleDeclared } from './declared/sample-workflows';
import { foldFlow, markUnclaimedWork, newFlow } from './flow';
import { createPlanFold } from './plan/plan-fold';

function flowWith(fields: Partial<SessionFlow>): SessionFlow {
  return { ...newFlow('s1', '/r'), ...fields };
}

// Every signal that can decide a run switch carries this time.
const AT = 9_000;

function skill(
  name: string,
  argsPath: string | null = null,
): SkillStartedSignal {
  return {
    type: 'skillStarted',
    at: AT,
    skill: name,
    args: argsPath ?? '',
    argsPath,
  };
}

const CONVERSATION_CLEARED: WorkflowSignal = {
  type: 'conversationCleared',
  at: AT,
};

const reportedBuild: MainStage['enter'] = (_flow, signal) =>
  signal.type === 'stepReported' && signal.step === 'build' ? 'build' : null;

function workflow(
  id: string,
  order: number,
  claimed: string,
  firstStage: string,
  stages: readonly MainStage[] = [
    { id: 'build', order: 10, enter: reportedBuild },
  ],
): MainWorkflow {
  return {
    id,
    label: id.charAt(0).toUpperCase() + id.slice(1),
    order,
    claims: (signal) => startsSkill(signal, claimed),
    firstStage,
    stages,
  };
}

const NO_RULE: MainStage['enter'] = () => null;

// Both hold a stage `done`; only Small's finishes its workflow.
const SMALL = workflow('small', 10, 'wigley:small', 'scope', [
  { id: 'build', order: 10, enter: reportedBuild },
  { id: 'done', order: 20, finishes: true, enter: NO_RULE },
]);
const MEDIUM = workflow('medium', 20, 'wigley:medium', 'interview', [
  { id: 'build', order: 10, enter: reportedBuild },
  { id: 'done', order: 20, enter: NO_RULE },
]);
const WORKFLOWS = [SMALL, MEDIUM];

const CHECKLIST = [{ text: 'a', done: false }];
const UNCHANGED = 'unchanged';

const SMALL_AT_BUILD = { workflow: 'small', stage: 'build' };

const T1_DONE: ChecklistItem = {
  id: 'T1',
  text: 'one',
  done: true,
  running: false,
};
const T2_RUNNING: ChecklistItem = {
  id: 'T2',
  text: 'two',
  done: false,
  running: true,
};
const T3_PENDING: ChecklistItem = {
  id: 'T3',
  text: 'three',
  done: false,
  running: false,
};
const LEDGER = [T1_DONE, T2_RUNNING, T3_PENDING];

// A flow that read `LEDGER`.
const READ: Partial<SessionFlow> = { taskLedger: LEDGER, checklist: LEDGER };

function tasks(items: readonly ChecklistItem[], live = true): WorkflowSignal {
  return { type: 'tasksChanged', items, live };
}

const WORKFLOW_ROWS: {
  name: string;
  flow: SessionFlow;
  signal: WorkflowSignal;
  expected: Partial<SessionFlow> | typeof UNCHANGED;
}[] = [
  {
    name: 'a claim of a new flow goes to the first stage and clears unclaimedWork',
    flow: flowWith({ unclaimedWork: true }),
    signal: skill('wigley:small'),
    expected: {
      workflow: 'small',
      stage: 'scope',
      movedUpFrom: null,
      unclaimedWork: false,
    },
  },
  {
    name: 'a claim by another workflow moves up and starts over',
    flow: flowWith({
      ...SMALL_AT_BUILD,
      checklist: [{ text: 'a', done: true }],
      counters: { n: 1 },
    }),
    signal: skill('wigley:medium'),
    expected: {
      workflow: 'medium',
      stage: 'interview',
      movedUpFrom: 'small',
      counters: {},
      checklist: null,
    },
  },
  {
    name: "the current workflow's own claim with no list changes nothing",
    flow: flowWith({
      ...SMALL_AT_BUILD,
      movedUpFrom: 'medium',
      claimedSkills: ['wigley:small'],
    }),
    signal: skill('wigley:small'),
    expected: UNCHANGED,
  },
  {
    name: "the current workflow's own claim of a skill not claimed yet keeps its name",
    flow: flowWith(SMALL_AT_BUILD),
    signal: skill('wigley:small'),
    expected: { stage: 'build', claimedSkills: ['wigley:small'] },
  },
  {
    name: "the current workflow's own claim mid-run keeps the list, unsets checklistReported and keeps the rest",
    flow: flowWith({
      ...SMALL_AT_BUILD,
      movedUpFrom: 'medium',
      checklist: CHECKLIST,
      checklistReported: true,
      counters: { n: 1 },
    }),
    signal: skill('wigley:small'),
    expected: {
      workflow: 'small',
      stage: 'build',
      movedUpFrom: 'medium',
      counters: { n: 1 },
      checklist: CHECKLIST,
      checklistReported: false,
      runStart: null,
    },
  },
  {
    name: "the current workflow's own claim from a finished stage starts a new run",
    flow: flowWith({
      workflow: 'small',
      stage: 'done',
      movedUpFrom: 'medium',
      checklist: CHECKLIST,
    }),
    signal: skill('wigley:small'),
    expected: { workflow: 'small', movedUpFrom: null, checklist: null },
  },
  {
    name: "another workflow's claim from a finished stage starts a new run",
    flow: flowWith({ workflow: 'small', stage: 'done', movedUpFrom: 'large' }),
    signal: skill('wigley:medium'),
    expected: { workflow: 'medium', stage: 'interview', movedUpFrom: null },
  },
  {
    name: 'a stage of that id finishing in the claiming workflow alone moves up',
    flow: flowWith({ workflow: 'medium', stage: 'done' }),
    signal: skill('wigley:small'),
    expected: { workflow: 'small', stage: 'scope', movedUpFrom: 'medium' },
  },
  {
    name: 'a skill no workflow claims changes nothing',
    flow: flowWith(SMALL_AT_BUILD),
    signal: skill('wigley:review'),
    expected: UNCHANGED,
  },
  {
    name: 'a report on the Checklist flow, not registered here, changes nothing',
    flow: flowWith({}),
    signal: { type: 'stepReported', step: 'build' },
    expected: UNCHANGED,
  },
  {
    name: 'a claim from the Checklist flow leaves movedUpFrom null and unsets checklistReported',
    flow: flowWith({ checklistReported: true, checklist: CHECKLIST }),
    signal: skill('wigley:medium'),
    expected: {
      workflow: 'medium',
      stage: 'interview',
      movedUpFrom: null,
      checklist: null,
      checklistReported: false,
    },
  },
  {
    name: 'another workflow claim mid-run unsets checklistReported',
    flow: flowWith({
      ...SMALL_AT_BUILD,
      checklist: CHECKLIST,
      checklistReported: true,
    }),
    signal: skill('wigley:medium'),
    expected: {
      workflow: 'medium',
      checklist: null,
      checklistReported: false,
    },
  },
  {
    name: 'a live ledger read sets the list and checklistReported',
    flow: flowWith(SMALL_AT_BUILD),
    signal: tasks(LEDGER),
    expected: {
      taskLedger: LEDGER,
      checklist: LEDGER,
      checklistReported: true,
    },
  },
  {
    name: "a watch's opening read sets the list and leaves checklistReported",
    flow: flowWith(SMALL_AT_BUILD),
    signal: tasks(LEDGER, false),
    expected: { checklist: LEDGER, checklistReported: false },
  },
  {
    name: 'an unchanged ledger read keeps the flow',
    flow: flowWith({ ...SMALL_AT_BUILD, ...READ, checklistReported: true }),
    signal: tasks(structuredClone(LEDGER)),
    expected: UNCHANGED,
  },
  {
    name: 'a read that changes only a note replaces the list',
    flow: flowWith({ ...SMALL_AT_BUILD, ...READ, checklistReported: true }),
    signal: tasks([T1_DONE, { ...T2_RUNNING, note: 'waits' }, T3_PENDING]),
    expected: {
      checklist: [T1_DONE, { ...T2_RUNNING, note: 'waits' }, T3_PENDING],
    },
  },
  {
    name: 'a ledger read on the Checklist flow sets the list and checklistReported',
    flow: flowWith({}),
    signal: tasks(LEDGER),
    expected: {
      workflow: CHECKLIST_WORKFLOW_ID,
      stage: CHECKLIST_STAGE,
      checklist: LEDGER,
      checklistReported: true,
    },
  },
  {
    name: 'a ledger read on a workflow id no plugin holds sets the list and checklistReported',
    flow: flowWith({ workflow: 'gone', stage: 'build' }),
    signal: tasks(LEDGER),
    expected: { stage: 'build', checklist: LEDGER, checklistReported: true },
  },
  {
    name: "another workflow's claim empties the list and ledger until the re-read",
    flow: flowWith({ ...SMALL_AT_BUILD, ...READ, checklistReported: true }),
    signal: skill('wigley:medium'),
    expected: {
      workflow: 'medium',
      taskLedger: null,
      checklist: null,
      checklistReported: false,
    },
  },
  {
    name: 'conversationCleared empties the list and ledger until the re-read',
    flow: flowWith({ ...SMALL_AT_BUILD, ...READ, checklistReported: true }),
    signal: CONVERSATION_CLEARED,
    expected: {
      workflow: 'small',
      taskLedger: null,
      checklist: null,
      checklistReported: false,
    },
  },
  {
    name: 'cleared clears unclaimedWork and keeps the workflow, stage, counters and list',
    flow: flowWith({
      ...SMALL_AT_BUILD,
      unclaimedWork: true,
      counters: { n: 1 },
      checklist: CHECKLIST,
      checklistReported: true,
    }),
    signal: { type: 'cleared' },
    expected: {
      workflow: 'small',
      stage: 'build',
      counters: { n: 1 },
      unclaimedWork: false,
      checklist: CHECKLIST,
      checklistReported: true,
    },
  },
  {
    name: 'conversationCleared empties the list and unsets checklistReported, keeping the rest',
    flow: flowWith({
      ...SMALL_AT_BUILD,
      unclaimedWork: true,
      counters: { n: 1 },
      checklist: CHECKLIST,
      checklistReported: true,
    }),
    signal: CONVERSATION_CLEARED,
    expected: {
      workflow: 'small',
      stage: 'build',
      counters: { n: 1 },
      unclaimedWork: true,
      checklist: null,
      checklistReported: false,
    },
  },
  {
    name: 'a saved workflow with no plugin folds the running state only',
    flow: flowWith({ workflow: 'gone', stage: 'build' }),
    signal: { type: 'turnStarted', at: 1 },
    expected: { turnRunning: true, stage: 'build' },
  },
];

describe('foldFlow', () => {
  it.each(WORKFLOW_ROWS)(
    'foldFlow_Workflows: $name',
    ({ flow, signal, expected }) => {
      const before = structuredClone(flow);

      const folded = foldFlow(flow, signal, WORKFLOWS);

      if (expected === UNCHANGED) {
        expect(folded).toBe(flow);
      } else {
        expect(folded).toMatchObject(expected);
      }
      expect(flow).toEqual(before);
    },
  );

  it('foldFlow_Workflows: two workflows claiming a skill give the lower order', () => {
    const lower = workflow('lower', 10, 'wigley:both', 'scope');
    const higher = workflow('higher', 20, 'wigley:both', 'interview');

    const folded = foldFlow(flowWith({}), skill('wigley:both'), [
      lower,
      higher,
    ]);

    expect(folded.workflow).toBe('lower');
  });

  it("foldFlow_Workflows: a report runs only the current workflow's rule", () => {
    const smallEnter = vi.fn(reportedBuild);
    const small = workflow('small', 10, 'wigley:small', 'scope', [
      { id: 'build', order: 10, enter: smallEnter },
    ]);
    const flow = flowWith({ workflow: 'medium', stage: 'interview' });

    const folded = foldFlow(flow, { type: 'stepReported', step: 'build' }, [
      small,
      MEDIUM,
    ]);

    expect(folded.stage).toBe('build');
    expect(smallEnter).not.toHaveBeenCalled();
  });

  it('the first stage rule in array order wins', () => {
    const answers = (id: string): MainStage => ({
      id,
      order: 10,
      enter: () => id,
    });
    const stub = workflow('stub', 10, 'x:stub', 'first', [
      answers('b'),
      answers('a'),
    ]);

    const folded = foldFlow(
      flowWith({ workflow: 'stub', stage: 'first' }),
      { type: 'turnEnded' },
      [stub],
    );

    expect(folded.stage).toBe('b');
  });

  it.each<{
    name: string;
    flow: SessionFlow;
    signal: WorkflowSignal;
    expected: Partial<SessionFlow> | typeof UNCHANGED;
  }>([
    {
      name: 'turnStarted sets turnRunning and turnStartedAt',
      flow: flowWith({}),
      signal: { type: 'turnStarted', at: 7_000 },
      expected: { turnRunning: true, turnStartedAt: 7_000 },
    },
    {
      name: 'turnEnded clears turnRunning and keeps running subagents',
      flow: flowWith({ turnRunning: true, runningSubagents: ['a1'] }),
      signal: { type: 'turnEnded' },
      expected: { turnRunning: false, runningSubagents: ['a1'] },
    },
    {
      name: 'subagentStarted adds the agent',
      flow: flowWith({}),
      signal: { type: 'subagentStarted', agentId: 'a1' },
      expected: { runningSubagents: ['a1'] },
    },
    {
      name: 'subagentStarted for a listed agent changes nothing',
      flow: flowWith({ runningSubagents: ['a1'] }),
      signal: { type: 'subagentStarted', agentId: 'a1' },
      expected: UNCHANGED,
    },
    {
      name: 'subagentFinished removes the agent',
      flow: flowWith({ runningSubagents: ['a1', 'a2'] }),
      signal: { type: 'subagentFinished', agentId: 'a1' },
      expected: { runningSubagents: ['a2'] },
    },
    {
      name: 'subagentFinished for an unlisted agent changes nothing',
      flow: flowWith({ runningSubagents: ['a1', 'a2'] }),
      signal: { type: 'subagentFinished', agentId: 'a9' },
      expected: UNCHANGED,
    },
    {
      name: 'cleared stops the turn and the subagents',
      flow: flowWith({
        turnRunning: true,
        turnStartedAt: 7_000,
        runningSubagents: ['a1'],
      }),
      signal: { type: 'cleared' },
      expected: {
        turnRunning: false,
        turnStartedAt: null,
        runningSubagents: [],
      },
    },
    {
      name: 'turnStarted ends the cut',
      flow: flowWith({ turnCut: true }),
      signal: { type: 'turnStarted', at: 7_000 },
      expected: { turnCut: false },
    },
    {
      name: 'turnEnded ends the cut',
      flow: flowWith({ turnCut: true }),
      signal: { type: 'turnEnded' },
      expected: { turnCut: false },
    },
    {
      name: 'cleared ends the cut',
      flow: flowWith({ turnCut: true }),
      signal: { type: 'cleared' },
      expected: { turnCut: false },
    },
    {
      name: 'turnCut ends a running turn as cut',
      flow: flowWith({ turnRunning: true, turnStartedAt: 7_000 }),
      signal: { type: 'turnCut' },
      expected: { turnRunning: false, turnStartedAt: null, turnCut: true },
    },
    {
      name: 'turnCut ends a running subagent as cut',
      flow: flowWith({ runningSubagents: ['a1'] }),
      signal: { type: 'turnCut' },
      expected: { runningSubagents: [], turnCut: true },
    },
    {
      name: 'turnCut keeps a cut flow cut',
      flow: flowWith({ turnCut: true, runningSubagents: ['a1'] }),
      signal: { type: 'turnCut' },
      expected: { runningSubagents: [], turnCut: true },
    },
    {
      name: 'turnCut with nothing running changes nothing',
      flow: flowWith({ turnStartedAt: 7_000 }),
      signal: { type: 'turnCut' },
      expected: UNCHANGED,
    },
    {
      name: 'a new turn fact is a change',
      flow: flowWith({}),
      signal: { type: 'appToolCalled', tool: 'ask_round' },
      expected: { turnFacts: [{ type: 'appToolCalled', tool: 'ask_round' }] },
    },
    {
      name: 'a turn fact already kept changes nothing',
      flow: flowWith({
        turnFacts: [{ type: 'appToolCalled', tool: 'ask_round' }],
      }),
      signal: { type: 'appToolCalled', tool: 'ask_round' },
      expected: UNCHANGED,
    },
  ])('the running state: $name', ({ flow, signal, expected }) => {
    const folded = foldFlow(flow, signal, []);

    if (expected === UNCHANGED) {
      expect(folded).toBe(flow);
    } else {
      expect(folded).toMatchObject(expected);
    }
  });
});

describe('markUnclaimedWork', () => {
  it('sets the flag on the Checklist flow with a flagging workflow registered', () => {
    expect(markUnclaimedWork(flowWith({}), true).unclaimedWork).toBe(true);
  });

  it.each([
    { name: 'already set', fields: { unclaimedWork: true }, flagged: true },
    { name: 'a workflow', fields: { workflow: 'small' }, flagged: true },
    { name: 'no flagging workflow registered', fields: {}, flagged: false },
  ])('keeps the same flow with $name', ({ fields, flagged }) => {
    const flow = flowWith(fields);

    expect(markUnclaimedWork(flow, flagged)).toBe(flow);
  });

  // Breaks: a manager's own turns, on its base, read as work with no workflow.
  it('markUnclaimedWork_FlowWithABase_IsNotFlagged', () => {
    const flow = flowWith({ base: MANAGING });

    expect(markUnclaimedWork(flow, true)).toBe(flow);
  });
});

const MANAGING: FlowBase = {
  workflow: 'manager',
  stage: 'managing',
  needYou: 2,
};

const reportedDone: MainStage['enter'] = (_flow, signal) =>
  signal.type === 'stepReported' && signal.step === 'done' ? 'done' : null;

// Small with a reported stage `done` that finishes it.
const REPORTING_SMALL = workflow('small', 10, 'wigley:small', 'scope', [
  { id: 'build', order: 10, enter: reportedBuild },
  { id: 'done', order: 20, finishes: true, enter: reportedDone },
]);

describe('foldFlow on a baseSet', () => {
  // Breaks: a base dropped by a claim or a finish, a null that leaves the old
  // base, or a baseSet that moves the claim, stage or running state.
  it.each<{
    name: string;
    flow: SessionFlow;
    signals: WorkflowSignal[];
    expected: Partial<SessionFlow>;
  }>([
    {
      name: 'set on an idle flow',
      flow: flowWith({}),
      signals: [{ type: 'baseSet', base: MANAGING }],
      expected: {
        base: MANAGING,
        workflow: CHECKLIST_WORKFLOW_ID,
        stage: CHECKLIST_STAGE,
      },
    },
    {
      name: 'set under a claimed run',
      flow: flowWith({ ...SMALL_AT_BUILD, turnRunning: true }),
      signals: [{ type: 'baseSet', base: MANAGING }],
      expected: { base: MANAGING, ...SMALL_AT_BUILD, turnRunning: true },
    },
    {
      name: 'null clears it',
      flow: flowWith({ ...SMALL_AT_BUILD, base: MANAGING }),
      signals: [{ type: 'baseSet', base: null }],
      expected: { base: null, ...SMALL_AT_BUILD },
    },
    {
      name: 'a claim after it',
      flow: flowWith({}),
      signals: [{ type: 'baseSet', base: MANAGING }, skill('wigley:small')],
      expected: { base: MANAGING, workflow: 'small', stage: 'scope' },
    },
    {
      name: 'a finish after it',
      flow: flowWith(SMALL_AT_BUILD),
      signals: [
        { type: 'baseSet', base: MANAGING },
        { type: 'stepReported', step: 'done' },
      ],
      expected: { base: MANAGING, workflow: 'small', stage: 'done' },
    },
  ])(
    'foldFlow_BaseSet_SetsAndClearsTheOverlay ($name)',
    ({ flow, signals, expected }) => {
      const folded = signals.reduce(
        (each, signal) => foldFlow(each, signal, [REPORTING_SMALL]),
        flow,
      );

      expect(folded).toMatchObject(expected);
    },
  );

  // Breaks: an equal base that makes a new flow, and so a needless save.
  it('an equal base keeps the same flow', () => {
    const flow = flowWith({ base: { ...MANAGING } });

    expect(foldFlow(flow, { type: 'baseSet', base: MANAGING }, [])).toBe(flow);
  });
});

// An unwritten switch to a workflow's run, carrying since the deciding signal's
// `AT` unless `carrySince` says otherwise.
function decided(seq: number, label: string, carrySince = AT): RunStart {
  return { seq, label, kind: 'workflow', carrySince, written: false };
}

const CLEAR_RUN: RunStart = {
  seq: 1,
  label: 'clear',
  kind: 'clear',
  carrySince: 1_000,
  written: true,
};

// A declared workflow may be labelled `clear`; its run is still a workflow's.
const WORKFLOW_RUN_LABELLED_CLEAR: RunStart = {
  ...decided(1, 'clear', 1_000),
  written: true,
};

const ON_CHECKLIST = {
  workflow: CHECKLIST_WORKFLOW_ID,
  stage: CHECKLIST_STAGE,
};

const RESUMED_AT = 1_000;

// Small finishes in done and answered, Large in closed.
const RESUMING = [
  workflow('small', 10, 'wigley:small', 'scope', [
    { id: 'build', order: 10, enter: reportedBuild },
    { id: 'done', order: 20, finishes: true, enter: NO_RULE },
    { id: 'answered', order: 30, finishes: true, enter: NO_RULE },
  ]),
  workflow('large', 30, 'wigley:feature', 'explore', [
    { id: 'closed', order: 10, finishes: true, enter: NO_RULE },
  ]),
];

describe('foldFlow on a run switch', () => {
  // Breaks: a switch missed or made against a rule row, a seq that does not
  // count up, a first claim that carries only from the claim, a later claim
  // that carries from the turn start, an own claim that leaves a clear run
  // labelled `clear`, or a run read as a clear by its label.
  it.each<{
    name: string;
    flow: SessionFlow;
    signal: WorkflowSignal;
    expected: Partial<SessionFlow>;
  }>([
    {
      name: 'another workflow claims mid-run',
      flow: flowWith(SMALL_AT_BUILD),
      signal: skill('wigley:medium'),
      expected: { runStart: decided(1, 'Medium') },
    },
    {
      name: 'a claim after a clear run carries since the turn start',
      flow: flowWith({
        ...SMALL_AT_BUILD,
        runStart: CLEAR_RUN,
        turnStartedAt: 5_000,
      }),
      signal: skill('wigley:medium'),
      expected: { runStart: decided(2, 'Medium', 5_000) },
    },
    {
      name: 'the same workflow claims mid-run on a clear run',
      flow: flowWith({
        ...SMALL_AT_BUILD,
        runStart: CLEAR_RUN,
        turnStartedAt: 5_000,
      }),
      signal: skill('wigley:small'),
      expected: { runStart: decided(2, 'Small', 5_000) },
    },
    {
      name: 'the same workflow claims mid-run on a workflow run labelled clear',
      flow: flowWith({
        ...SMALL_AT_BUILD,
        runStart: WORKFLOW_RUN_LABELLED_CLEAR,
        turnStartedAt: 5_000,
      }),
      signal: skill('wigley:small'),
      expected: { runStart: WORKFLOW_RUN_LABELLED_CLEAR },
    },
    {
      name: "a base and the current workflow's own claim from a finished stage",
      flow: flowWith({ workflow: 'small', stage: 'done', base: MANAGING }),
      signal: skill('wigley:small'),
      expected: { runStart: decided(1, 'Small') },
    },
    {
      name: 'a base and a claim on the Checklist flow',
      flow: flowWith({ base: MANAGING, turnStartedAt: 5_000 }),
      signal: skill('wigley:small'),
      expected: { runStart: decided(1, 'Small', 5_000), workflow: 'small' },
    },
    {
      name: 'another workflow claims after a written seq 3',
      flow: flowWith({
        ...SMALL_AT_BUILD,
        runStart: { ...decided(3, 'Small', 1_000), written: true },
      }),
      signal: skill('wigley:medium'),
      expected: { runStart: decided(4, 'Medium') },
    },
    {
      name: 'the same workflow claims from a finished stage',
      flow: flowWith({ workflow: 'small', stage: 'done' }),
      signal: skill('wigley:small'),
      expected: { runStart: decided(1, 'Small') },
    },
    {
      name: 'a claim on the Checklist flow carries since the turn start',
      flow: flowWith({ turnStartedAt: 5_000 }),
      signal: skill('wigley:small'),
      expected: { runStart: decided(1, 'Small', 5_000) },
    },
    {
      name: 'a claim on the Checklist flow before any turn carries since the claim',
      flow: flowWith({ turnStartedAt: null }),
      signal: skill('wigley:small'),
      expected: { runStart: decided(1, 'Small') },
    },
    {
      name: 'the same workflow claims mid-run',
      flow: flowWith({ ...SMALL_AT_BUILD, turnStartedAt: 5_000 }),
      signal: skill('wigley:small'),
      expected: { runStart: null },
    },
    {
      name: 'conversationCleared',
      flow: flowWith({ ...SMALL_AT_BUILD, turnStartedAt: 5_000 }),
      signal: CONVERSATION_CLEARED,
      expected: { runStart: { ...decided(1, 'clear'), kind: 'clear' } },
    },
    {
      name: "a base and another workflow's claim",
      flow: flowWith({ ...SMALL_AT_BUILD, base: MANAGING }),
      signal: skill('wigley:medium'),
      expected: { runStart: decided(1, 'Medium'), workflow: 'medium' },
    },
    {
      name: 'a base and conversationCleared',
      flow: flowWith({ ...SMALL_AT_BUILD, base: MANAGING }),
      signal: CONVERSATION_CLEARED,
      expected: { runStart: null },
    },
    {
      name: 'cleared',
      flow: flowWith({ ...SMALL_AT_BUILD, turnStartedAt: 5_000 }),
      signal: { type: 'cleared' },
      expected: { runStart: null },
    },
    {
      name: 'a second switch while seq 1 is unwritten',
      flow: flowWith({
        ...SMALL_AT_BUILD,
        runStart: decided(1, 'Small', 1_000),
      }),
      signal: skill('wigley:medium'),
      expected: { runStart: decided(2, 'Medium') },
    },
  ])('foldFlow_RunSwitch: $name', ({ flow, signal, expected }) => {
    expect(foldFlow(flow, signal, WORKFLOWS)).toMatchObject(expected);
  });

  // Breaks: resumed work that starts no run on a finishing stage, starts one
  // mid-run, carries since the wrong time, drops the base, or keeps a field of
  // the finished run.
  it.each<{
    name: string;
    flow: SessionFlow;
    expected: Partial<SessionFlow> | typeof UNCHANGED;
  }>([
    {
      name: 'Small in done',
      flow: flowWith({
        workflow: 'small',
        stage: 'done',
        checklistReported: true,
      }),
      expected: {
        ...ON_CHECKLIST,
        runStart: decided(1, 'new work', RESUMED_AT),
        checklistReported: false,
      },
    },
    {
      name: 'Small in build',
      flow: flowWith(SMALL_AT_BUILD),
      expected: UNCHANGED,
    },
    {
      name: 'Small in done with a base',
      flow: flowWith({ workflow: 'small', stage: 'done', base: MANAGING }),
      expected: {
        ...ON_CHECKLIST,
        runStart: decided(1, 'new work', RESUMED_AT),
        base: MANAGING,
      },
    },
    {
      name: "Small in done with the run's fields set",
      flow: flowWith({
        workflow: 'small',
        stage: 'done',
        movedUpFrom: 'medium',
        plan: {
          dir: '/r/plan-a',
          reported: true,
          unreportedDir: null,
          progress: null,
          snapshots: {},
        },
        counters: { n: 1 },
        claimedSkills: ['wigley:small'],
        reloadsDue: ['wigley:small'],
        enteredFrom: 'build',
        countdownEndsAt: 5_000,
      }),
      expected: {
        ...ON_CHECKLIST,
        claimedSkills: [],
        reloadsDue: [],
        movedUpFrom: null,
        plan: null,
        counters: {},
        enteredFrom: null,
        countdownEndsAt: null,
      },
    },
    {
      name: 'Small in answered',
      flow: flowWith({ workflow: 'small', stage: 'answered' }),
      expected: {
        ...ON_CHECKLIST,
        runStart: decided(1, 'new work', RESUMED_AT),
      },
    },
    {
      name: 'Large in closed',
      flow: flowWith({ workflow: 'large', stage: 'closed' }),
      expected: {
        ...ON_CHECKLIST,
        runStart: decided(1, 'new work', RESUMED_AT),
      },
    },
  ])('foldFlow_WorkResumed: $name', ({ flow, expected }) => {
    const folded = foldFlow(
      flow,
      { type: 'workResumed', at: RESUMED_AT },
      RESUMING,
    );

    if (expected === UNCHANGED) {
      expect(folded).toBe(flow);
    } else {
      expect(folded).toMatchObject(expected);
    }
  });
});

// Enters `id` on a step report of it, or on a `fact` while in a `from` stage.
function inferred(
  id: string,
  order: number,
  fact: (signal: WorkflowSignal) => boolean,
  from: readonly string[],
): MainStage {
  return {
    id,
    order,
    enter: (flow, signal) => {
      const isReported = signal.type === 'stepReported' && signal.step === id;
      const isInferred = fact(signal) && from.includes(flow.stage);
      return isReported || isInferred ? id : null;
    },
  };
}

const isMainWrite = (signal: WorkflowSignal): boolean =>
  signal.type === 'fileWritten' && signal.agentId === 'main';

const isAskRound = (signal: WorkflowSignal): boolean =>
  signal.type === 'appToolCalled' && signal.tool === 'ask_round';

const MAIN_WRITE_A: TurnFact = {
  type: 'fileWritten',
  path: '/r/a.ts',
  agentId: 'main',
  inWorkFolder: true,
};

const ASK_ROUND: TurnFact = { type: 'appToolCalled', tool: 'ask_round' };

const INFERRING = [
  workflow('small', 10, 'wigley:small', 'scope', [
    inferred('build', 10, isMainWrite, ['scope']),
    { id: 'done', order: 20, finishes: true, enter: NO_RULE },
  ]),
  workflow('spike', 15, 'wigley:spike', 'interview', [
    inferred('build', 10, isMainWrite, ['interview']),
    inferred('interview', 20, isAskRound, ['build']),
  ]),
  workflow('medium', 20, 'wigley:medium', 'interview', [
    inferred('build', 10, isMainWrite, ['interview']),
  ]),
];

const SPIKE_AT_BUILD = { workflow: 'spike', stage: 'build' };

describe('foldFlow on inferred facts', () => {
  // Breaks: a step report not marked, a mark or a fact kept past its turn, a
  // subagent's write, a write outside the work folders or a repeat kept, a
  // late claim that skips the facts, an own claim that replays them, or a
  // claim that keeps another's report.
  it.each<{
    name: string;
    flow: SessionFlow;
    signals: WorkflowSignal[];
    expected: Partial<SessionFlow>;
  }>([
    {
      name: 'a step report marks the turn',
      flow: flowWith({ workflow: 'spike', stage: 'interview' }),
      signals: [{ type: 'stepReported', step: 'build' }],
      expected: { stage: 'build', stepReportedInTurn: true },
    },
    {
      name: 'a report of the stage held marks the turn',
      flow: flowWith(SPIKE_AT_BUILD),
      signals: [{ type: 'stepReported', step: 'build' }],
      expected: { stage: 'build', stepReportedInTurn: true },
    },
    {
      name: 'turnStarted drops the mark and the facts',
      flow: flowWith({
        ...SPIKE_AT_BUILD,
        stepReportedInTurn: true,
        turnFacts: [MAIN_WRITE_A],
      }),
      signals: [{ type: 'turnStarted', at: 1 }],
      expected: { stepReportedInTurn: false, turnFacts: [] },
    },
    {
      name: "the main agent's first write in a work folder and each app tool once",
      flow: flowWith({}),
      signals: [
        { ...MAIN_WRITE_A, path: '/tmp/notes.md', inWorkFolder: false },
        MAIN_WRITE_A,
        { ...MAIN_WRITE_A, path: '/r/b.ts' },
        { ...MAIN_WRITE_A, path: '/r/c.ts', agentId: 'a1' },
        ASK_ROUND,
        ASK_ROUND,
      ],
      expected: { turnFacts: [MAIN_WRITE_A, ASK_ROUND] },
    },
    {
      name: 'a claim on the Checklist flow replays a write',
      flow: flowWith({ turnFacts: [MAIN_WRITE_A] }),
      signals: [skill('wigley:small')],
      expected: { workflow: 'small', stage: 'build' },
    },
    {
      name: 'a claim replays the facts in order',
      flow: flowWith({ turnFacts: [ASK_ROUND, MAIN_WRITE_A] }),
      signals: [skill('wigley:spike')],
      expected: { workflow: 'spike', stage: 'build' },
    },
    {
      name: 'a move-up replays a write',
      flow: flowWith({ ...SMALL_AT_BUILD, turnFacts: [MAIN_WRITE_A] }),
      signals: [skill('wigley:medium')],
      expected: { workflow: 'medium', stage: 'build' },
    },
    {
      name: 'an own claim replays nothing',
      flow: flowWith({
        workflow: 'small',
        stage: 'scope',
        turnFacts: [MAIN_WRITE_A],
      }),
      signals: [skill('wigley:small')],
      expected: { workflow: 'small', stage: 'scope' },
    },
    {
      name: 'cleared drops the mark and the facts',
      flow: flowWith({
        ...SPIKE_AT_BUILD,
        stepReportedInTurn: true,
        turnFacts: [MAIN_WRITE_A],
      }),
      signals: [{ type: 'cleared' }],
      expected: { stepReportedInTurn: false, turnFacts: [] },
    },
    {
      name: 'conversationCleared drops the mark and the facts',
      flow: flowWith({
        ...SPIKE_AT_BUILD,
        stepReportedInTurn: true,
        turnFacts: [MAIN_WRITE_A],
      }),
      signals: [CONVERSATION_CLEARED],
      expected: { stepReportedInTurn: false, turnFacts: [] },
    },
    {
      name: 'workResumed drops the mark',
      flow: flowWith({
        workflow: 'small',
        stage: 'done',
        stepReportedInTurn: true,
      }),
      signals: [{ type: 'workResumed', at: 1 }],
      expected: { stepReportedInTurn: false },
    },
    {
      name: "another workflow's claim drops the mark",
      flow: flowWith({ ...SMALL_AT_BUILD, stepReportedInTurn: true }),
      signals: [skill('wigley:medium')],
      expected: { stepReportedInTurn: false },
    },
    {
      name: 'an own claim keeps the mark',
      flow: flowWith({ ...SMALL_AT_BUILD, stepReportedInTurn: true }),
      signals: [skill('wigley:small')],
      expected: { stepReportedInTurn: true },
    },
  ])('foldFlow_InferredFacts: $name', ({ flow, signals, expected }) => {
    const folded = signals.reduce(
      (each, signal) => foldFlow(each, signal, INFERRING),
      flow,
    );

    expect(folded).toMatchObject(expected);
  });
});

const UNWRITTEN: RunStart = decided(2, 'Medium');

const WRITTEN: RunStart = { ...UNWRITTEN, written: true };

function runWritten(
  seq: number,
  items: readonly ChecklistItem[] | null,
): WorkflowSignal {
  return { type: 'runWritten', seq, items };
}

describe('foldFlow on runWritten', () => {
  const switched = flowWith({
    workflow: 'medium',
    stage: 'interview',
    runStart: UNWRITTEN,
  });

  // Breaks: a write of an earlier switch that marks the newer one, a re-read
  // dropped, checklistReported set without a task, or `written` flipped in
  // place, which `sameFlow` would miss.
  it.each<{
    name: string;
    flow: SessionFlow;
    signal: WorkflowSignal;
    expected: Partial<SessionFlow> | typeof UNCHANGED;
  }>([
    {
      name: 'the matching seq with a task',
      flow: switched,
      signal: runWritten(2, [T2_RUNNING]),
      expected: {
        runStart: WRITTEN,
        checklist: [T2_RUNNING],
        taskLedger: [T2_RUNNING],
        checklistReported: true,
      },
    },
    {
      name: 'the matching seq with no task',
      flow: switched,
      signal: runWritten(2, []),
      expected: {
        runStart: WRITTEN,
        checklist: null,
        checklistReported: false,
      },
    },
    {
      name: 'the matching seq with a failed re-read',
      flow: { ...switched, checklist: CHECKLIST },
      signal: runWritten(2, null),
      expected: { runStart: WRITTEN, checklist: CHECKLIST },
    },
    {
      name: 'another seq',
      flow: switched,
      signal: runWritten(1, [T2_RUNNING]),
      expected: UNCHANGED,
    },
    {
      name: 'no runStart',
      flow: flowWith(SMALL_AT_BUILD),
      signal: runWritten(1, [T2_RUNNING]),
      expected: UNCHANGED,
    },
  ])('foldFlow_RunWritten: $name', ({ flow, signal, expected }) => {
    const folded = foldFlow(flow, signal, WORKFLOWS);

    if (expected === UNCHANGED) {
      expect(folded).toBe(flow);
    } else {
      expect(folded).toMatchObject(expected);
      expect(folded.runStart).not.toBe(flow.runStart);
    }
  });
});

const BUILD = 'wigley:build';

const sampleBuild = sampleDeclared('build');
const BUILD_ENTERING_MAKE_BY_SKILL = {
  ...sampleBuild,
  decl: {
    ...sampleBuild.decl,
    stages: sampleBuild.decl.stages.map((stage) => {
      if (stage.id === 'explore') {
        const enter = stage.enter.filter((trigger) => !('skill' in trigger));
        return { ...stage, enter };
      }
      if (stage.id === 'make') {
        const bySkill = {
          skill: BUILD,
          planFromArgs: true as const,
          from: ['primer', 'idle', 'planning', 'make', 'closed'],
        };
        return { ...stage, enter: [bySkill, ...stage.enter] };
      }
      return stage;
    }),
  },
};

const sampleSpike = sampleDeclared('spike');
const SPIKE_WITH_A_CLAIM_RESET_COUNTER = {
  ...sampleSpike,
  decl: {
    ...sampleSpike.decl,
    counters: { rounds: { counts: 'check', resetOn: 'claim' as const } },
  },
};

const CARRYING = [
  SMALL,
  ...[SPIKE_WITH_A_CLAIM_RESET_COUNTER, BUILD_ENTERING_MAKE_BY_SKILL].map(
    (declared) =>
      buildMainWorkflow(declared, {
        planFold: createPlanFold(),
        paths: posixPaths,
      }),
  ),
];

const CARRIED: WorkflowSignal = { type: 'carried', restoredReloadsDue: null };
const UNDONE: WorkflowSignal = { type: 'carried', restoredReloadsDue: [] };

const PRIMER = 'wigley:feature-primer';
const PLAN_F = '/r/plan-f';
const PLAN_G = '/r/plan-g';

const planWithRounds = (recorded: number) =>
  samplePlan(
    { counters: { reviewRounds: 2 } },
    { dir: PLAN_F, snapshots: { reviewRounds: recorded } },
  );

const MAKING = flowWith({
  workflow: BUILD_ENTERING_MAKE_BY_SKILL.id,
  stage: 'make',
  ...READ,
  runStart: { ...decided(3, 'Build', 1_000), written: true },
  checklistReported: true,
  claimedSkills: [PRIMER, BUILD],
  plan: planWithRounds(1),
  counters: { n: 1 },
  enteredFrom: 'review',
});

describe('foldFlow after a carried change', () => {
  it.each<{
    name: string;
    flow: SessionFlow;
    signals: WorkflowSignal[];
    expected: Partial<SessionFlow>;
  }>([
    {
      name: 'a reload named in full',
      flow: MAKING,
      signals: [CARRIED, skill(BUILD)],
      expected: { reloadsDue: [PRIMER] },
    },
    {
      name: 'a reload by its bare name',
      flow: MAKING,
      signals: [CARRIED, skill('build')],
      expected: { reloadsDue: [PRIMER] },
    },
    {
      name: 'a reload in full of a skill claimed by its bare name',
      flow: { ...MAKING, claimedSkills: ['build'] },
      signals: [CARRIED, skill(BUILD)],
      expected: { reloadsDue: [] },
    },
    {
      name: 'a reload naming the plan the flow follows',
      flow: MAKING,
      signals: [CARRIED, skill(BUILD, PLAN_F)],
      expected: { reloadsDue: [PRIMER] },
    },
    {
      name: 'a reload whose skill trigger has no from',
      flow: MAKING,
      signals: [CARRIED, skill(PRIMER)],
      expected: { reloadsDue: [BUILD] },
    },
    {
      name: 'a reload on a clear run',
      flow: { ...MAKING, runStart: CLEAR_RUN },
      signals: [CARRIED, skill(BUILD)],
      expected: { reloadsDue: [PRIMER] },
    },
    {
      name: 'a reload of a skill whose claim resets a counter',
      flow: flowWith({
        workflow: SPIKE_WITH_A_CLAIM_RESET_COUNTER.id,
        stage: 'interview',
        checklistReported: true,
        claimedSkills: ['wigley:spike'],
        counters: { rounds: 2 },
      }),
      signals: [CARRIED, skill('wigley:spike')],
      expected: { reloadsDue: [] },
    },
    {
      name: 'a second load of one name',
      flow: MAKING,
      signals: [CARRIED, skill(BUILD), skill(BUILD)],
      expected: {
        reloadsDue: [PRIMER],
        checklistReported: false,
        plan: planWithRounds(2),
      },
    },
    {
      name: 'a first load of another claimed skill',
      flow: {
        ...MAKING,
        stage: 'planReady',
        claimedSkills: [PRIMER],
      },
      signals: [CARRIED, skill(BUILD)],
      expected: {
        stage: 'make',
        claimedSkills: [PRIMER, BUILD],
        reloadsDue: [PRIMER],
        checklistReported: false,
        plan: planWithRounds(2),
      },
    },
    {
      name: 'another plan in the arguments',
      flow: MAKING,
      signals: [CARRIED, skill(BUILD, PLAN_G)],
      expected: {
        reloadsDue: [PRIMER],
        checklistReported: false,
        plan: {
          dir: PLAN_G,
          reported: false,
          unreportedDir: null,
          progress: null,
          snapshots: {},
        },
      },
    },
    {
      name: 'a finished stage',
      flow: { ...MAKING, stage: 'closed' },
      signals: [CARRIED, skill(BUILD)],
      expected: {
        stage: 'make',
        runStart: decided(4, 'Build'),
        taskLedger: null,
        checklist: null,
        checklistReported: false,
        claimedSkills: [BUILD],
        reloadsDue: [],
        plan: planWithRounds(2),
      },
    },
    {
      name: "another workflow's skill",
      flow: MAKING,
      signals: [CARRIED, skill('wigley:small')],
      expected: {
        workflow: 'small',
        movedUpFrom: BUILD_ENTERING_MAKE_BY_SKILL.id,
        stage: 'scope',
        runStart: decided(4, 'Small'),
        taskLedger: null,
        checklist: null,
        checklistReported: false,
        claimedSkills: ['wigley:small'],
        reloadsDue: [],
        plan: null,
        counters: {},
        enteredFrom: null,
      },
    },
    {
      name: 'an undo',
      flow: MAKING,
      signals: [CARRIED, UNDONE, skill(BUILD)],
      expected: { checklistReported: false, plan: planWithRounds(2) },
    },
    {
      name: 'an undo where an earlier carry still owes a reload',
      flow: { ...MAKING, reloadsDue: [PRIMER] },
      signals: [
        CARRIED,
        { type: 'carried', restoredReloadsDue: [PRIMER] },
        skill(PRIMER),
      ],
      expected: { reloadsDue: [], checklistReported: true },
    },
    {
      name: 'a clear',
      flow: MAKING,
      signals: [CARRIED, CONVERSATION_CLEARED, skill(BUILD)],
      expected: {
        runStart: decided(5, 'Build'),
        taskLedger: null,
        checklist: null,
        checklistReported: false,
        claimedSkills: [BUILD],
        plan: planWithRounds(2),
      },
    },
  ])('skillStarted_AfterCarried_$name', ({ flow, signals, expected }) => {
    const folded = signals.reduce(
      (each, signal) => foldFlow(each, signal, CARRYING),
      flow,
    );

    expect(folded).toEqual({ ...flow, ...expected });
  });
});

describe('newFlow', () => {
  it('NewFlow_IsOnTheChecklistFlow', () => {
    expect(newFlow('s1', '/r')).toMatchObject({
      workflow: CHECKLIST_WORKFLOW_ID,
      stage: CHECKLIST_STAGE,
      checklistReported: false,
      plan: null,
      counters: {},
      enteredFrom: null,
      countdownEndsAt: null,
    });
  });
});

describe('foldFlow on an unregistered workflow id', () => {
  it('FoldsItsStageRules_OnceTheIdIsRegistered', () => {
    const flow = flowWith({ workflow: 'late', stage: 'scope' });
    const report: WorkflowSignal = { type: 'stepReported', step: 'build' };
    const late = workflow('late', 30, 'x:late', 'scope');

    expect(foldFlow(flow, report, WORKFLOWS)).toBe(flow);
    expect(foldFlow(flow, report, [...WORKFLOWS, late]).stage).toBe('build');
  });
});

describe('foldFlow field hooks', () => {
  it('FoldFields_RunsBeforeTheStageRules_AndAfterStageSeesBoth', () => {
    const seen: string[] = [];
    const stub: MainWorkflow = {
      id: 'stub',
      label: 'Stub',
      order: 10,
      claims: () => false,
      firstStage: 'a',
      stages: [
        {
          id: 'b',
          order: 10,
          enter: (flow) => (flow.counters.n === 1 ? 'b' : null),
        },
      ],
      foldFields: (flow) => ({ ...flow, counters: { n: 1 } }),
      afterStage: (before, next) => {
        seen.push(`${before.stage}>${next.stage}`);
        return { ...next, enteredFrom: before.stage };
      },
    };

    const folded = foldFlow(
      flowWith({ workflow: 'stub', stage: 'a' }),
      { type: 'turnEnded' },
      [stub],
    );

    expect(folded).toMatchObject({
      stage: 'b',
      counters: { n: 1 },
      enteredFrom: 'a',
    });
    expect(seen).toEqual(['a>b']);
  });
});

describe('checklistCount', () => {
  it.each([
    { name: 'no list', checklist: null, count: null },
    { name: 'an empty list', checklist: [], count: null },
    {
      name: 'one of three',
      checklist: [
        { text: 'a', done: true },
        { text: 'b', done: false },
        { text: 'c', done: false },
      ],
      count: '1/3',
    },
  ])('$name → $count', ({ checklist, count }) => {
    expect(checklistCount(flowWith({ checklist }))).toBe(count);
  });
});

describe('isBusy', () => {
  it.each([
    { name: 'no turn and no subagent', fields: {}, expected: false },
    { name: 'a turn', fields: { turnRunning: true }, expected: true },
    {
      name: 'a subagent',
      fields: { runningSubagents: ['a1'] },
      expected: true,
    },
  ])('$name → $expected', ({ fields, expected }) => {
    expect(isBusy(flowWith(fields))).toBe(expected);
  });
});
