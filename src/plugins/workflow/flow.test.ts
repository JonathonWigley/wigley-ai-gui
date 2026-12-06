import { describe, expect, it, vi } from 'vitest';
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
  startsSkill,
  type WorkflowSignal,
} from './contract';
import { foldFlow, markUnclaimedWork, newFlow } from './flow';

function flowWith(fields: Partial<SessionFlow>): SessionFlow {
  return { ...newFlow('s1', '/r'), ...fields };
}

// Every signal that can decide a run switch carries this time.
const AT = 9_000;

function skill(name: string): WorkflowSignal {
  return {
    type: 'skillStarted',
    at: AT,
    skill: name,
    args: '',
    argsPath: null,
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
    flow: flowWith({ ...SMALL_AT_BUILD, movedUpFrom: 'medium' }),
    signal: skill('wigley:small'),
    expected: UNCHANGED,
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
      expected: { runStart: null },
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
      expected: { runStart: null, workflow: 'medium' },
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
