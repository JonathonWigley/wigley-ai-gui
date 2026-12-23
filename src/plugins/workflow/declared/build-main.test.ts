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
import { createPlanFold } from '../plan/plan-fold';
import { planFileName } from '../plan/read-plan';
import { buildMainWorkflow } from './build-main';
import {
  SAMPLE_PLAN_DIR,
  samplePlan,
  taskLine,
} from './sample-fixtures.test-support';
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
  namesPlan: () => false,
};

const DEPS = { planFold: READS_PROGRESS, paths: posixPaths };

const skill = (
  name: string,
  argsPath: string | null = null,
): WorkflowSignal => ({
  type: 'skillStarted',
  at: 1,
  skill: name,
  args: argsPath ?? '',
  argsPath,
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
  planFold: PlanFold = READS_PROGRESS,
): SessionFlow {
  const workflows = [buildMainWorkflow(workflow, { ...DEPS, planFold })];
  return signals.reduce(
    (current, signal) => foldFlow(current, signal, workflows),
    flow,
  );
}

const BUILD = sampleDeclared('build');

// A Build flow in `stage` with a read plan of two open tasks.
function buildIn(stage: string, fields: Partial<SessionFlow> = {}) {
  return {
    ...newFlow('s1', '/r'),
    workflow: BUILD.id,
    stage,
    plan: samplePlan(progress({})),
    ...fields,
  };
}

// The Build example with `interview` also entered on the explore step, so one
// signal matches a trigger of the current stage and one of a later stage.
function buildWithSecondExploreTrigger(): DeclaredWorkflow {
  const workflow = sampleDeclared('build');
  const interview = workflow.decl.stages.find(({ id }) => id === 'interview');
  interview?.enter.push({ step: 'explore', from: ['planning'] });
  return workflow;
}

const SPIKE = sampleDeclared('spike');

function spikeIn(stage: string, fields: Partial<SessionFlow> = {}) {
  return { ...newFlow('s1', '/r'), workflow: SPIKE.id, stage, ...fields };
}

// The Build example with `make` also entered on any `ask_round` call.
function buildWithMakeToolTrigger(): DeclaredWorkflow {
  const workflow = sampleDeclared('build');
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
      flow: buildIn('make'),
      signal: skill('wigley:build'),
      expected: { stage: 'make', plan: samplePlan(progress({})) },
    },
    {
      name: 'a tool trigger matches a main call of its tool',
      flow: buildIn('explore'),
      signal: appTool('ask_round'),
      expected: { stage: 'interview' },
    },
    {
      name: 'a tool trigger does not match another tool',
      flow: buildIn('explore'),
      signal: appTool('send_message'),
      expected: { stage: 'explore' },
    },
    {
      name: 'a tool trigger does not match after a step report this turn',
      flow: buildIn('explore', { stepReportedInTurn: true }),
      signal: appTool('ask_round'),
      expected: { stage: 'explore' },
    },
    {
      name: 'a tool trigger does not match in its own stage',
      workflow: buildWithMakeToolTrigger(),
      flow: buildIn('make', { plan: ROUND_UNRECORDED }),
      signal: appTool('ask_round'),
      expected: { stage: 'make', plan: ROUND_UNRECORDED },
    },
    {
      name: "a fileWritten trigger matches the main agent's write",
      workflow: SPIKE,
      flow: spikeIn('interview'),
      signal: written('main'),
      expected: { stage: 'build' },
    },
    {
      name: "a fileWritten trigger does not match a subagent's write",
      workflow: SPIKE,
      flow: spikeIn('interview'),
      signal: written('a1'),
      expected: { stage: 'interview' },
    },
    {
      name: 'a fileWritten trigger does not match a write outside the work folders',
      workflow: SPIKE,
      flow: spikeIn('interview'),
      signal: written('main', '/tmp/brief.md', false),
      expected: { stage: 'interview' },
    },
    {
      name: "a fileWritten trigger matches a write in the session's worktree",
      workflow: SPIKE,
      flow: spikeIn('interview'),
      signal: written('main', '/w/.worktrees/r-fix/a.ts'),
      expected: { stage: 'build' },
    },
    {
      name: 'a fileWritten trigger does not match after a step report this turn',
      workflow: SPIKE,
      flow: spikeIn('interview', { stepReportedInTurn: true }),
      signal: written('main'),
      expected: { stage: 'interview' },
    },
    {
      name: 'land keeps the stage it was entered from',
      flow: buildIn('review'),
      signal: skill('wigley:wrap-up'),
      expected: { stage: 'land', enteredFrom: 'review' },
    },
    {
      name: 'closed entered from land keeps where land was entered from',
      flow: buildIn('land', { enteredFrom: 'review' }),
      signal: { type: 'planGone' },
      expected: { stage: 'closed', enteredFrom: 'review' },
    },
    {
      name: 'a step trigger does not match in its own stage',
      flow: buildIn('explore'),
      signal: step('explore'),
      expected: { stage: 'explore' },
    },
    {
      name: "a later stage's trigger wins over the current stage's",
      workflow: buildWithSecondExploreTrigger(),
      flow: buildIn('explore'),
      signal: step('explore'),
      expected: { stage: 'interview' },
    },
    {
      name: 'a from group lets interview in from explore',
      flow: buildIn('explore'),
      signal: step('interview'),
      expected: { stage: 'interview' },
    },
    {
      name: 'a from list keeps interview out from review',
      flow: buildIn('review'),
      signal: step('interview'),
      expected: { stage: 'review' },
    },
    {
      name: 'planReady enters on an idle turn end with tasks',
      flow: buildIn('plan', { turnRunning: true }),
      signal: { type: 'turnEnded' },
      expected: { stage: 'planReady' },
    },
    {
      name: 'planReady waits while a subagent runs',
      flow: buildIn('plan', { turnRunning: true, runningSubagents: ['a1'] }),
      signal: { type: 'turnEnded' },
      expected: { stage: 'plan' },
    },
    {
      name: 'planReady waits for a plan with tasks',
      flow: buildIn('plan', {
        turnRunning: true,
        plan: samplePlan(progress({ total: 0, tasks: [] })),
      }),
      signal: { type: 'turnEnded' },
      expected: { stage: 'plan' },
    },
    {
      name: 'review enters when a review round is added',
      flow: buildIn('make', {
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
      flow: buildIn('make', {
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
      flow: buildIn('review'),
      signal: { type: 'planGone' },
      expected: { stage: 'closed', enteredFrom: 'review' },
    },
    {
      name: 'a busy planChanged in closed reopens to enteredFrom',
      flow: buildIn('closed', { enteredFrom: 'fix', turnRunning: true }),
      signal: { type: 'planChanged', progress: progress({ checked: 1 }) },
      expected: { stage: 'fix', enteredFrom: 'fix' },
    },
    {
      name: 'an idle planChanged in closed stays closed',
      flow: buildIn('closed', { enteredFrom: 'fix' }),
      signal: { type: 'planChanged', progress: progress({ checked: 1 }) },
      expected: { stage: 'closed' },
    },
    {
      name: 'a claim from the Checklist flow enters the claimed stage',
      flow: newFlow('s1', '/r'),
      signal: skill('wigley:build'),
      expected: { workflow: BUILD.id, stage: 'explore', plan: null },
    },
  ])('$name', ({ workflow, flow, signal, expected }) => {
    expect(folds(workflow ?? BUILD, flow, [signal])).toMatchObject(expected);
  });

  it('RecordsStage_SnapshotsTheCounter_AndAReopenDoesNot', () => {
    const counted = progress({ counters: { reviewRounds: 2 } });
    const entered = folds(
      BUILD,
      buildIn('planReady', { plan: samplePlan(counted) }),
      [step('make')],
    );
    const reopened = folds(
      BUILD,
      buildIn('closed', {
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
    const flow = buildIn('planReady', { countdownEndsAt: 9_000 });

    expect(folds(BUILD, flow, [step('make')]).countdownEndsAt).toBe(null);
  });

  it.each<WorkflowSignal>([
    { type: 'turnStarted', at: 1 },
    { type: 'cleared' },
  ])('$type stops the countdown', (signal) => {
    const flow = buildIn('planReady', { countdownEndsAt: 9_000 });

    expect(folds(BUILD, flow, [signal]).countdownEndsAt).toBe(null);
  });
});

describe('buildMainWorkflow › counters', () => {
  // The Build example counting its entries into `fix`.
  function buildCountingFixes(): DeclaredWorkflow {
    const workflow = sampleDeclared('build');
    workflow.decl.counters = { fix: { counts: 'fix', resetOn: 'claim' } };
    workflow.decl.fixCycles = { counter: 'fix' };
    const fix = workflow.decl.stages.find(({ id }) => id === 'fix');
    if (fix !== undefined) {
      fix.progress = ' · cycle {counter.fix}';
    }
    return workflow;
  }

  it('TwoFixesFromReview_CountTwo_AndANewRunResets', () => {
    const counting = buildCountingFixes();
    const inReview: SessionFlow = {
      ...newFlow('s1', '/r'),
      workflow: counting.id,
      stage: 'review',
    };

    const twice = folds(counting, inReview, [
      step('fix'),
      step('make'),
      step('review'),
      step('fix'),
    ]);
    const fixStage = counting.decl.stages.find(({ id }) => id === 'fix');
    const restarted = folds(counting, { ...twice, stage: 'done' }, [
      skill('wigley:build'),
    ]);

    expect(twice.counters).toEqual({ fix: 2 });
    expect(renderTemplate(fixStage?.progress ?? '', twice)).toBe(' · cycle 2');
    expect(buildMainWorkflow(counting, DEPS).fixCycles?.(twice)).toBe(2);
    expect(restarted).toMatchObject({
      stage: 'explore',
      counters: { fix: 0 },
    });
  });
});

describe('buildMainWorkflow › flagsUnclaimedWork', () => {
  it.each([
    { name: 'a declaration that sets it', flag: true as const, flags: true },
    { name: 'a declaration that leaves it out', flag: undefined, flags: false },
  ])('$name flags $flags', ({ flag, flags }) => {
    const spike = sampleDeclared('spike');
    spike.decl.flagsUnclaimedWork = flag;

    expect(buildMainWorkflow(spike, DEPS).flagsUnclaimedWork).toBe(flags);
  });
});

describe('buildMainWorkflow › label', () => {
  // Breaks: a run switch labelled with the id, or with no label.
  it('BuildMain_CarriesTheDeclarationsLabel', () => {
    const spike = sampleDeclared('spike');
    spike.decl.label = 'Tiny';

    expect(buildMainWorkflow(spike, DEPS).label).toBe('Tiny');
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
    const main = buildMainWorkflow(BUILD, DEPS);
    const noSubject = sampleDeclared('build');
    const declared = noSubject.decl.stages.find(
      ({ id }) => id === 'planReady',
    )?.review;
    delete declared?.subject;
    const withFolder = buildIn('planReady', {
      plan: samplePlan(progress({}), { dir: '/r/plan-f' }),
    });
    const review = stageOf(main, 'planReady').review;

    expect(review?.subject(withFolder)).toBe(
      `/r/plan-f/${planFileName(BUILD.planFormat)}`,
    );
    expect(review?.subject(buildIn('planReady', { plan: null }))).toBe('');
    expect(stageOf(main, 'make').review).toBeUndefined();
    expect(
      stageOf(buildMainWorkflow(noSubject, DEPS), 'planReady').review?.subject(
        withFolder,
      ),
    ).toBe('');
  });
});

describe('buildMainWorkflow › a trigger that clears the plan', () => {
  // The Build example whose `wigley:build` trigger also clears the plan.
  function buildClearingOnBuild(): DeclaredWorkflow {
    const workflow = sampleDeclared('build');
    for (const { enter } of workflow.decl.stages) {
      for (const trigger of enter) {
        if ('skill' in trigger && trigger.skill === 'wigley:build') {
          trigger.clearsPlan = true;
        }
      }
    }
    return workflow;
  }

  const HELD = samplePlan(progress({}), { snapshots: { reviewRounds: 1 } });
  const OTHER_DIR = '/r/docs/features/f/plan-y';

  it.each<{
    name: string;
    stage: string;
    signal: WorkflowSignal;
    expected: Pick<SessionFlow, 'stage' | 'plan'>;
  }>([
    {
      name: 'another plan in the argument replaces the old one',
      stage: 'planReady',
      signal: skill('wigley:build', OTHER_DIR),
      expected: {
        stage: 'explore',
        plan: {
          dir: OTHER_DIR,
          reported: false,
          unreportedDir: null,
          progress: null,
          snapshots: {},
        },
      },
    },
    {
      name: 'the same plan in the argument keeps its progress',
      stage: 'planReady',
      signal: skill('wigley:build', SAMPLE_PLAN_DIR),
      expected: { stage: 'explore', plan: HELD },
    },
    {
      name: 'no argument drops the plan',
      stage: 'planReady',
      signal: skill('wigley:build'),
      expected: { stage: 'explore', plan: null },
    },
    {
      name: 'an argument naming no plan drops the plan',
      stage: 'planReady',
      signal: skill('wigley:build', '/r/src'),
      expected: { stage: 'explore', plan: null },
    },
    {
      name: 'a trigger whose from leaves the stage out clears nothing',
      stage: 'make',
      signal: skill('wigley:build'),
      expected: { stage: 'make', plan: HELD },
    },
    {
      name: 'a trigger that only clears drops a plan the argument names',
      stage: 'planReady',
      signal: skill('wigley:feature-primer', SAMPLE_PLAN_DIR),
      expected: { stage: 'primer', plan: null },
    },
  ])('$name', ({ stage, signal, expected }) => {
    const flow = buildIn(stage, { plan: HELD });

    const folded = folds(
      buildClearingOnBuild(),
      flow,
      [signal],
      createPlanFold(),
    );

    expect({ stage: folded.stage, plan: folded.plan }).toEqual(expected);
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
