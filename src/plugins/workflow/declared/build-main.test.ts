import { describe, expect, it } from 'vitest';
import type { PredicateDecl } from '../../../contracts/contributions';
import { posixPaths } from '../../../shared/paths/posix-paths';
import type {
  DeclaredWorkflow,
  MainStage,
  MainWorkflow,
  PlanProgress,
  SessionFlow,
  WorkflowSignal,
} from '../contract';
import { foldFlow, newFlow } from '../flow';
import { planFileName } from '../plan/read-plan';
import { buildMainWorkflow } from './build-main';
import { samplePlan, taskLine } from './sample-fixtures.test-support';
import { sampleDeclared } from './sample-workflows';
import type { PlanFold } from './plan-fold';
import { renderTemplate } from './templates';
import { holds } from './triggers';

// A plan fold that takes each `planChanged` progress and keeps the plan
// otherwise, standing in for the plan capability.
const READS_PROGRESS: PlanFold = {
  fold: (flow, signal) =>
    signal.type === 'planChanged' && flow.plan !== null
      ? { ...flow.plan, progress: signal.progress }
      : flow.plan,
};

const DEPS = { planFold: READS_PROGRESS, paths: posixPaths };

const skill = (name: string, args = ''): WorkflowSignal => ({
  type: 'skillStarted',
  at: 1,
  skill: name,
  args,
  argsPath: null,
});
const step = (stage: string): WorkflowSignal => ({
  type: 'stepReported',
  step: stage,
});

const progress = (fields: Partial<PlanProgress>): PlanProgress => ({
  title: 'Spec',
  checked: 0,
  total: 2,
  wave: 1,
  counters: {},
  tasks: [taskLine('t1', false), taskLine('t2', false)],
  ...fields,
});

function folds(
  workflow: DeclaredWorkflow,
  flow: SessionFlow,
  signals: readonly WorkflowSignal[],
): SessionFlow {
  const workflows = [buildMainWorkflow(workflow, DEPS)];
  return signals.reduce(
    (current, signal) => foldFlow(current, signal, workflows),
    flow,
  );
}

const LARGE = sampleDeclared('large');

// A Large flow in `stage` with a read plan of two open tasks.
function largeIn(stage: string, fields: Partial<SessionFlow> = {}) {
  return {
    ...newFlow('s1', '/r'),
    workflow: LARGE.id,
    stage,
    plan: samplePlan(progress({})),
    ...fields,
  };
}

// The Large example with `interview` also entered on the explore step, so one
// signal matches a trigger of the current stage and one of a later stage.
function largeWithSecondExploreTrigger(): DeclaredWorkflow {
  const workflow = sampleDeclared('large');
  const interview = workflow.decl.stages.find(({ id }) => id === 'interview');
  interview?.enter.push({ step: 'explore', from: ['featureRun'] });
  return workflow;
}

const SMALL = sampleDeclared('small');

function smallIn(stage: string, fields: Partial<SessionFlow> = {}) {
  return { ...newFlow('s1', '/r'), workflow: SMALL.id, stage, ...fields };
}

// The Large example with `make` also entered on any `ask_round` call.
function largeWithMakeToolTrigger(): DeclaredWorkflow {
  const workflow = sampleDeclared('large');
  const make = workflow.decl.stages.find(({ id }) => id === 'make');
  make?.enter.push({ tool: 'ask_round' });
  return workflow;
}

// A plan holding one review round that make's entry has not recorded.
const ROUND_UNRECORDED = samplePlan(
  progress({ counters: { reviewRounds: 1 } }),
  { snapshots: { reviewRounds: 0 } },
);

const appTool = (tool: string): WorkflowSignal => ({
  type: 'appToolCalled',
  tool,
});

const written = (
  agentId: string,
  path = '/r/a.ts',
  inWorkFolder = true,
): WorkflowSignal => ({
  type: 'fileWritten',
  path,
  agentId,
  inWorkFolder,
});

describe('buildMainWorkflow › trigger rules', () => {
  it.each<{
    name: string;
    workflow?: DeclaredWorkflow;
    flow: SessionFlow;
    signal: WorkflowSignal;
    expected: Partial<SessionFlow>;
  }>([
    {
      name: 'an own skill outside its from keeps the stage and the plan',
      flow: largeIn('explore'),
      signal: skill('wigley:feature'),
      expected: { stage: 'explore', plan: samplePlan(progress({})) },
    },
    {
      name: 'a tool trigger matches a main call of its tool',
      flow: largeIn('explore'),
      signal: appTool('ask_round'),
      expected: { stage: 'interview' },
    },
    {
      name: 'a tool trigger does not match another tool',
      flow: largeIn('explore'),
      signal: appTool('send_message'),
      expected: { stage: 'explore' },
    },
    {
      name: 'a tool trigger does not match after a step report this turn',
      flow: largeIn('explore', { stepReportedInTurn: true }),
      signal: appTool('ask_round'),
      expected: { stage: 'explore' },
    },
    {
      name: 'a tool trigger does not match in its own stage',
      workflow: largeWithMakeToolTrigger(),
      flow: largeIn('make', { plan: ROUND_UNRECORDED }),
      signal: appTool('ask_round'),
      expected: { stage: 'make', plan: ROUND_UNRECORDED },
    },
    {
      name: "a fileWritten trigger matches the main agent's write",
      workflow: SMALL,
      flow: smallIn('scope'),
      signal: written('main'),
      expected: { stage: 'build' },
    },
    {
      name: "a fileWritten trigger does not match a subagent's write",
      workflow: SMALL,
      flow: smallIn('scope'),
      signal: written('a1'),
      expected: { stage: 'scope' },
    },
    {
      name: 'a fileWritten trigger does not match a write outside the work folders',
      workflow: SMALL,
      flow: smallIn('scope'),
      signal: written('main', '/tmp/brief.md', false),
      expected: { stage: 'scope' },
    },
    {
      name: "a fileWritten trigger matches a write in the session's worktree",
      workflow: SMALL,
      flow: smallIn('scope'),
      signal: written('main', '/w/.worktrees/r-fix/a.ts'),
      expected: { stage: 'build' },
    },
    {
      name: 'a fileWritten trigger does not match after a step report this turn',
      workflow: SMALL,
      flow: smallIn('scope', { stepReportedInTurn: true }),
      signal: written('main'),
      expected: { stage: 'scope' },
    },
    {
      name: 'land keeps the stage it was entered from',
      flow: largeIn('review'),
      signal: skill('wigley:wrap-up'),
      expected: { stage: 'land', enteredFrom: 'review' },
    },
    {
      name: 'closed entered from land keeps where land was entered from',
      flow: largeIn('land', { enteredFrom: 'review' }),
      signal: { type: 'planGone' },
      expected: { stage: 'closed', enteredFrom: 'review' },
    },
    {
      name: 'a step trigger does not match in its own stage',
      flow: largeIn('explore'),
      signal: step('explore'),
      expected: { stage: 'explore' },
    },
    {
      name: "a later stage's trigger wins over the current stage's",
      workflow: largeWithSecondExploreTrigger(),
      flow: largeIn('explore'),
      signal: step('explore'),
      expected: { stage: 'interview' },
    },
    {
      name: 'a from group lets interview in from explore',
      flow: largeIn('explore'),
      signal: step('interview'),
      expected: { stage: 'interview' },
    },
    {
      name: 'a from group keeps interview out from make',
      flow: largeIn('make'),
      signal: step('interview'),
      expected: { stage: 'make' },
    },
    {
      name: 'planReady enters on an idle turn end with tasks',
      flow: largeIn('plan', { turnRunning: true }),
      signal: { type: 'turnEnded' },
      expected: { stage: 'planReady' },
    },
    {
      name: 'planReady waits while a subagent runs',
      flow: largeIn('plan', { turnRunning: true, runningSubagents: ['a1'] }),
      signal: { type: 'turnEnded' },
      expected: { stage: 'plan' },
    },
    {
      name: 'planReady waits for a plan with tasks',
      flow: largeIn('plan', {
        turnRunning: true,
        plan: samplePlan(progress({ total: 0, tasks: [] })),
      }),
      signal: { type: 'turnEnded' },
      expected: { stage: 'plan' },
    },
    {
      name: 'review enters when a review round is added',
      flow: largeIn('make', {
        plan: samplePlan(progress({ counters: { reviewRounds: 1 } }), {
          snapshots: { reviewRounds: 1 },
        }),
      }),
      signal: {
        type: 'planChanged',
        progress: progress({ counters: { reviewRounds: 2 } }),
      },
      expected: { stage: 'review' },
    },
    {
      name: 'review waits while the round count holds',
      flow: largeIn('make', {
        plan: samplePlan(progress({ counters: { reviewRounds: 1 } }), {
          snapshots: { reviewRounds: 1 },
        }),
      }),
      signal: {
        type: 'planChanged',
        progress: progress({ checked: 1, counters: { reviewRounds: 1 } }),
      },
      expected: { stage: 'make' },
    },
    {
      name: 'closed keeps the stage it was entered from',
      flow: largeIn('review'),
      signal: { type: 'planGone' },
      expected: { stage: 'closed', enteredFrom: 'review' },
    },
    {
      name: 'a busy planChanged in closed reopens to enteredFrom',
      flow: largeIn('closed', { enteredFrom: 'fix', turnRunning: true }),
      signal: { type: 'planChanged', progress: progress({ checked: 1 }) },
      expected: { stage: 'fix', enteredFrom: 'fix' },
    },
    {
      name: 'an idle planChanged in closed stays closed',
      flow: largeIn('closed', { enteredFrom: 'fix' }),
      signal: { type: 'planChanged', progress: progress({ checked: 1 }) },
      expected: { stage: 'closed' },
    },
    {
      name: 'a claim from the Checklist flow enters the claimed stage',
      flow: newFlow('s1', '/r'),
      signal: skill('wigley:feature'),
      expected: { workflow: LARGE.id, stage: 'explore', plan: null },
    },
  ])('$name', ({ workflow, flow, signal, expected }) => {
    expect(folds(workflow ?? LARGE, flow, [signal])).toMatchObject(expected);
  });

  it('RecordsStage_SnapshotsTheCounter_AndAReopenDoesNot', () => {
    const counted = progress({ counters: { reviewRounds: 2 } });
    const entered = folds(
      LARGE,
      largeIn('planReady', { plan: samplePlan(counted) }),
      [skill('wigley:make', 'docs/plan-x')],
    );
    const reopened = folds(
      LARGE,
      largeIn('closed', {
        enteredFrom: 'make',
        turnRunning: true,
        plan: samplePlan(counted, { snapshots: { reviewRounds: 1 } }),
      }),
      [{ type: 'planChanged', progress: counted }],
    );

    expect(entered).toMatchObject({
      stage: 'make',
      plan: { snapshots: { reviewRounds: 2 } },
    });
    expect(reopened).toMatchObject({
      stage: 'make',
      plan: { snapshots: { reviewRounds: 1 } },
    });
  });

  it('StageChange_StopsTheCountdown', () => {
    const flow = largeIn('planReady', { countdownEndsAt: 9_000 });

    expect(folds(LARGE, flow, [skill('wigley:make')]).countdownEndsAt).toBe(
      null,
    );
  });

  it.each<WorkflowSignal>([
    { type: 'turnStarted', at: 1 },
    { type: 'cleared' },
  ])('$type stops the countdown', (signal) => {
    const flow = largeIn('planReady', { countdownEndsAt: 9_000 });

    expect(folds(LARGE, flow, [signal]).countdownEndsAt).toBe(null);
  });
});

describe('buildMainWorkflow › counters', () => {
  it('TwoFixesFromReview_CountTwo_AndANewRunResets', () => {
    const medium = sampleDeclared('medium');
    const inReview: SessionFlow = {
      ...newFlow('s1', '/r'),
      workflow: medium.id,
      stage: 'review',
    };

    const twice = folds(medium, inReview, [
      step('fix'),
      step('build'),
      step('review'),
      step('fix'),
    ]);
    const fixStage = medium.decl.stages.find(({ id }) => id === 'fix');
    const restarted = folds(medium, { ...twice, stage: 'done' }, [
      skill('wigley:medium'),
    ]);

    expect(twice.counters).toEqual({ fix: 2 });
    expect(renderTemplate(fixStage?.progress ?? '', twice)).toBe(' · cycle 2');
    expect(buildMainWorkflow(medium, DEPS).fixCycles?.(twice)).toBe(2);
    expect(restarted).toMatchObject({
      stage: 'interview',
      counters: { fix: 0 },
    });
  });
});

describe('buildMainWorkflow › flagsUnclaimedWork', () => {
  it.each([
    { name: 'a declaration that sets it', flag: true as const, flags: true },
    { name: 'a declaration that leaves it out', flag: undefined, flags: false },
  ])('$name flags $flags', ({ flag, flags }) => {
    const small = sampleDeclared('small');
    small.decl.flagsUnclaimedWork = flag;

    expect(buildMainWorkflow(small, DEPS).flagsUnclaimedWork).toBe(flags);
  });
});

describe('buildMainWorkflow › label', () => {
  // Breaks: a run switch labelled with the id, or with no label.
  it('BuildMain_CarriesTheDeclarationsLabel', () => {
    const small = sampleDeclared('small');
    small.decl.label = 'Tiny';

    expect(buildMainWorkflow(small, DEPS).label).toBe('Tiny');
  });
});

describe('buildMainWorkflow › review', () => {
  const stageOf = (workflow: MainWorkflow, id: string): MainStage => {
    const found = workflow.stages.find((each) => each.id === id);
    if (found === undefined) {
      throw new Error(`no stage ${id}`);
    }
    return found;
  };

  // Breaks: a subject rendered with no plan file, the folder alone, or a file
  // joined when the flow has no plan folder.
  it('Review_SubjectRendersThePlanFile_AndAStageWithoutReviewHasNone', () => {
    const main = buildMainWorkflow(LARGE, DEPS);
    const noSubject = sampleDeclared('large');
    const declared = noSubject.decl.stages.find(
      ({ id }) => id === 'planReady',
    )?.review;
    delete declared?.subject;
    const withFolder = largeIn('planReady', {
      plan: samplePlan(progress({}), { dir: '/r/plan-f' }),
    });
    const review = stageOf(main, 'planReady').review;

    expect(review?.subject(withFolder)).toBe(
      `/r/plan-f/${planFileName(LARGE.planFormat)}`,
    );
    expect(review?.subject(largeIn('planReady', { plan: null }))).toBe('');
    expect(stageOf(main, 'make').review).toBeUndefined();
    expect(
      stageOf(buildMainWorkflow(noSubject, DEPS), 'planReady').review?.subject(
        withFolder,
      ),
    ).toBe('');
  });
});

describe('holds with the plan unread', () => {
  const unread = (fields: Partial<SessionFlow>): SessionFlow => ({
    ...newFlow('s1', '/r'),
    plan: samplePlan(null),
    ...fields,
  });

  it.each<{ predicate: PredicateDecl; flow: SessionFlow; held: boolean }>([
    { predicate: 'planRead', flow: unread({}), held: false },
    { predicate: 'planHasTasks', flow: unread({}), held: false },
    { predicate: 'planOpen', flow: unread({}), held: false },
    { predicate: 'planStarted', flow: unread({}), held: false },
    {
      predicate: { counterRose: 'reviewRounds' },
      flow: unread({}),
      held: false,
    },
    { predicate: 'idle', flow: unread({}), held: true },
    { predicate: 'busy', flow: unread({ turnRunning: true }), held: true },
    { predicate: { not: 'planStarted' }, flow: unread({}), held: true },
    { predicate: { not: 'idle' }, flow: unread({}), held: false },
    {
      predicate: { not: { counterRose: 'reviewRounds' } },
      flow: unread({}),
      held: true,
    },
  ])('$predicate → $held', ({ predicate, flow, held }) => {
    expect(holds(predicate, flow)).toBe(held);
  });
});

describe('holds with the plan read', () => {
  // A flow whose plan is read with `checked` of three boxes ticked.
  const read = (checked: number): SessionFlow => ({
    ...newFlow('s1', '/r'),
    plan: samplePlan(
      progress({
        checked,
        total: 3,
        tasks: [0, 1, 2].map((index) =>
          taskLine(`t${index + 1}`, index < checked),
        ),
      }),
    ),
  });

  it.each<{ predicate: PredicateDecl; checked: number; held: boolean }>([
    { predicate: 'planStarted', checked: 0, held: false },
    { predicate: 'planStarted', checked: 1, held: true },
    { predicate: { not: 'planStarted' }, checked: 1, held: false },
    { predicate: { not: { not: 'planStarted' } }, checked: 1, held: true },
  ])(
    '$predicate at $checked ticked → $held',
    ({ predicate, checked, held }) => {
      expect(holds(predicate, read(checked))).toBe(held);
    },
  );
});
