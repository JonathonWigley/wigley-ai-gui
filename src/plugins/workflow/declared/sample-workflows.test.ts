import { describe, expect, it } from 'vitest';
import { posixPaths } from '../../../shared/paths/posix-paths';
import {
  actionCommandShortId,
  CHECKLIST_STAGE,
  CHECKLIST_WORKFLOW_ID,
  type ChecklistItem,
  type MainWorkflow,
  type PageWorkflow,
  type PlanProgress,
  type SessionFlow,
  type SkillStartedSignal,
  type WorkflowDraw,
  type WorkflowSignal,
} from '../contract';
import { foldFlow, newFlow } from '../flow';
import { buildMainWorkflow } from './build-main';
import { buildPageWorkflow } from './build-page';
import { NO_PLAN_FOLD } from './plan-fold';
import { planFormatReader } from './plan-format-reader';
import {
  SAMPLE_SOURCE,
  samplePlan,
  taskLine,
} from './sample-fixtures.test-support';
import {
  SAMPLE_AURI_FILE,
  type SampleWorkflowId,
  sampleDeclared,
} from './sample-workflows';
import { workflowsReader } from './workflows-reader';

const IDS: readonly SampleWorkflowId[] = ['build', 'spike'];

const BUILD = sampleDeclared('build');
const SPIKE = sampleDeclared('spike');

// The samples' main halves, by `order` as the engine keeps them.
const WORKFLOWS: readonly MainWorkflow[] = IDS.map((id) =>
  buildMainWorkflow(sampleDeclared(id), {
    planFold: NO_PLAN_FOLD,
    paths: posixPaths,
  }),
).toSorted((a, b) => a.order - b.order);

const mainOf = (id: string): MainWorkflow => {
  const workflow = WORKFLOWS.find((each) => each.id === id);
  if (workflow === undefined) {
    throw new Error(`no workflow ${id}`);
  }
  return workflow;
};

// The page half of sample `id` over no-op deps.
function pageOf(id: SampleWorkflowId): PageWorkflow {
  return buildPageWorkflow(sampleDeclared(id), {
    draw: {} as WorkflowDraw,
    planPane: { checklist: () => null },
    runAction: async () => undefined,
    openDoc: () => undefined,
    paths: { join: (folder, ...segments) => [folder, ...segments].join('/') },
  });
}

function pageStageOf(id: SampleWorkflowId, stageId: string) {
  const stage = pageOf(id).stages.find((each) => each.id === stageId);
  if (stage === undefined) {
    throw new Error(`no page stage ${id}.${stageId}`);
  }
  return stage;
}

function skill(name: string): SkillStartedSignal {
  return {
    type: 'skillStarted',
    at: 1,
    skill: name,
    args: '',
    argsPath: null,
  };
}

function step(name: string): WorkflowSignal {
  return { type: 'stepReported', step: name };
}

const NEW_FLOW = newFlow('s1', '/r');

const fold = (flow: SessionFlow, signal: WorkflowSignal) =>
  foldFlow(flow, signal, WORKFLOWS);

const foldAll = (flow: SessionFlow, signals: readonly WorkflowSignal[]) =>
  signals.reduce(fold, flow);

function flowOf(
  workflow: string,
  stage: string,
  fields: Partial<SessionFlow> = {},
): SessionFlow {
  return { ...NEW_FLOW, workflow, stage, ...fields };
}

const ONE_OF_THREE: ChecklistItem[] = [
  { text: 'a', done: true },
  { text: 'b', done: false },
  { text: 'c', done: false },
];

describe('sample workflows', () => {
  // Breaks: a sample the contract refuses, which task 13 would ship.
  it('SAMPLE_AURI_FILE_ReadsThroughTheWorkflowsReader', () => {
    const workflows = SAMPLE_AURI_FILE.workflows ?? [];
    const planFormat = SAMPLE_AURI_FILE.planFormat ?? {};

    expect({
      version: SAMPLE_AURI_FILE.version,
      ids: workflows.map(({ id }) => id),
      workflows: workflowsReader.read(workflows, SAMPLE_SOURCE),
      planFormat: planFormatReader.read(planFormat, SAMPLE_SOURCE),
    }).toEqual({
      version: 1,
      ids: ['build', 'spike'],
      workflows: { ok: true, value: workflows },
      planFormat: { ok: true, value: planFormat },
    });
  });

  // Breaks: a sample declaration under another plugin or id.
  it('sampleDeclared_QualifiesUnderThePluginName', () => {
    expect([
      SPIKE.id,
      sampleDeclared('build', 'demo').id,
      BUILD.planFormat === null,
      SPIKE.planFormat === null,
    ]).toEqual(['wigley:spike', 'demo:build', false, false]);
  });
});

describe('sample workflows › levels', () => {
  // Breaks: a claim that keeps the old workflow, or loses where it came from.
  it('claimOrder_MovesUp', () => {
    const spike = fold(
      { ...NEW_FLOW, checklist: [{ text: 'a', done: true }] },
      skill('wigley:spike'),
    );
    const build = fold(
      { ...spike, checklist: [{ text: 'a', done: true }] },
      skill('wigley:build'),
    );

    expect(spike).toMatchObject({ workflow: SPIKE.id, movedUpFrom: null });
    expect(build).toMatchObject({
      workflow: BUILD.id,
      movedUpFrom: SPIKE.id,
      stage: 'explore',
      checklist: null,
    });
  });

  it('movingDown_SetsMovedUpFromToo', () => {
    const flow = foldAll(NEW_FLOW, [
      skill('wigley:build'),
      skill('wigley:spike'),
    ]);

    expect(flow).toMatchObject({
      workflow: SPIKE.id,
      movedUpFrom: BUILD.id,
      stage: 'interview',
    });
  });

  it.each([
    { workflow: SPIKE.id, stage: 'check' },
    { workflow: BUILD.id, stage: 'interview' },
  ])(
    'sharedStageIds_FoldOnlyTheCurrentWorkflow $workflow',
    ({ workflow, stage }) => {
      const flow = fold(flowOf(workflow, 'interview'), skill('wigley:review'));

      expect(flow.stage).toBe(stage);
    },
  );

  it.each(['wigley:review', 'wigley:debug', 'wigley:explore'])(
    'skillsOutsideTheLevels_ClaimNothing %s',
    (name) => {
      expect(fold(NEW_FLOW, skill(name)).workflow).toBe(CHECKLIST_WORKFLOW_ID);
    },
  );

  it.each(['wigley:build', 'wigley:feature-primer', 'wigley:spike'])(
    'claims_AreDisjoint %s',
    (name) => {
      const claimers = WORKFLOWS.filter((workflow) =>
        workflow.claims(skill(name)),
      );

      expect(claimers).toHaveLength(1);
    },
  );
});

// The stage rules of Spike: from a flow in `from` (a new flow when null),
// `signal` gives `stage`, still in the workflow.
const LEVEL_RULES: {
  workflow: string;
  from: string | null;
  signal: WorkflowSignal;
  stage: string;
}[] = [
  {
    workflow: SPIKE.id,
    from: null,
    signal: skill('wigley:spike'),
    stage: 'interview',
  },
  {
    workflow: SPIKE.id,
    from: null,
    signal: skill('spike'),
    stage: 'interview',
  },
  ...[
    { from: 'interview', signal: step('build'), stage: 'build' },
    { from: 'build', signal: step('check'), stage: 'check' },
    { from: 'check', signal: step('land'), stage: 'land' },
    { from: 'land', signal: step('done'), stage: 'done' },
    { from: 'interview', signal: step('done'), stage: 'done' },
    { from: 'check', signal: step('build'), stage: 'build' },
    { from: 'done', signal: skill('wigley:spike'), stage: 'interview' },
    { from: 'build', signal: step('interview'), stage: 'interview' },
    { from: 'build', signal: step('review'), stage: 'build' },
    { from: 'build', signal: skill('wigley:review'), stage: 'check' },
    { from: 'build', signal: { type: 'turnEnded' } as const, stage: 'build' },
  ].map((row) => ({ workflow: SPIKE.id, ...row })),
];

describe('sample workflows › Spike stages', () => {
  it.each(
    LEVEL_RULES.map((row) => ({
      ...row,
      name: `${row.workflow} ${row.from ?? 'new flow'}, ${JSON.stringify(row.signal)}`,
    })),
  )('foldFlow_LevelRules ($name)', ({ workflow, from, signal, stage }) => {
    const start = from === null ? NEW_FLOW : flowOf(workflow, from);

    const after = foldFlow(start, signal, [mainOf(workflow)]);

    expect({
      stage: after.stage,
      workflow: after.workflow,
      movedUpFrom: after.movedUpFrom,
    }).toEqual({ stage, workflow, movedUpFrom: null });
  });

  // Breaks: a stage that reports under another step, or a run that never ends.
  it.each([
    {
      id: 'build' as const,
      order: 20,
      firstStage: 'primer',
      reported: [
        'explore',
        'interview',
        'plan',
        'cold_read',
        'make',
        'review',
        'fix',
        'close',
        'done',
        'answered',
      ],
      finishing: ['closed', 'done', 'answered'],
    },
    {
      id: 'spike' as const,
      order: 40,
      firstStage: 'interview',
      reported: ['interview', 'make', 'review', 'close', 'done'],
      finishing: ['done'],
    },
  ])('$id_Values', ({ id, order, firstStage, reported, finishing }) => {
    const workflow = mainOf(sampleDeclared(id).id);
    const { stages } = sampleDeclared(id).decl;

    expect({
      order: workflow.order,
      firstStage: workflow.firstStage,
      reported: stages.flatMap((stage) => stage.step ?? []),
      finishing: stages
        .filter((stage) => stage.finishes === true)
        .map((stage) => stage.id),
    }).toEqual({ order, firstStage, reported, finishing });
  });

  // Breaks: a trail with a word lost, doubled or out of order.
  it.each([
    {
      id: 'build' as const,
      trail: 'Explore › Interview › Cold read › Make › Review › Fix › Close',
    },
    { id: 'spike' as const, trail: 'Interview › Make › Review › Close' },
  ])('$id Trail_Reads $trail', ({ id, trail }) => {
    const bySlot = new Map(
      pageOf(id)
        .stages.filter((stage) => stage.inStepper)
        .map((stage) => [stage.stepSlot ?? stage.id, stage.label]),
    );

    expect({
      trail: [...bySlot.values()].join(' › '),
      done: pageStageOf(id, 'done').label,
    }).toEqual({ trail, done: 'Close' });
  });

  it.each(
    IDS.flatMap((id) => [
      { id, stage: 'land', turnRunning: true, status: 'running' },
      { id, stage: 'land', turnRunning: false, status: 'paused' },
      { id, stage: 'done', turnRunning: true, status: 'running' },
      { id, stage: 'done', turnRunning: false, status: 'done' },
    ]),
  )(
    '$id Status $stage turnRunning $turnRunning',
    ({ id, stage, turnRunning, status }) => {
      const flow = flowOf(sampleDeclared(id).id, stage, { turnRunning });

      expect(pageStageOf(id, stage).status(flow)).toBe(status);
    },
  );

  it.each([true, false])(
    'build Status answered turnRunning %s',
    (turnRunning) => {
      const flow = flowOf(BUILD.id, 'answered', { turnRunning });

      expect(pageStageOf('build', 'answered').status(flow)).toBeNull();
    },
  );

  it.each([
    { checklist: null, progress: '' },
    { checklist: ONE_OF_THREE, progress: ' 1/3' },
  ])('spike buildStatusProgress $progress', ({ checklist, progress }) => {
    const flow = flowOf(SPIKE.id, 'build', { checklist });

    expect(pageStageOf('spike', 'build').statusProgress?.(flow)).toBe(progress);
  });
});

const MAIN_WRITE: WorkflowSignal = {
  type: 'fileWritten',
  path: '/r/a.ts',
  agentId: 'main',
  inWorkFolder: true,
};

const SCRATCH_WRITE: WorkflowSignal = {
  type: 'fileWritten',
  path: '/tmp/scratch/notes.md',
  agentId: 'main',
  inWorkFolder: false,
};

const ASK_ROUND: WorkflowSignal = { type: 'appToolCalled', tool: 'ask_round' };

const PROGRESS: PlanProgress = {
  title: 'Spec',
  checked: 1,
  total: 2,
  wave: 1,
  counters: {},
  tasks: [taskLine('t1', true), taskLine('t2', false)],
};

const READ_PLAN = samplePlan(PROGRESS);

describe('sample workflows › inferred steps', () => {
  // Breaks: a skill, write or app tool that moves no stage, a reload that
  // restarts its run, or a close that forgets the stage it reopens to.
  it.each<{
    name: string;
    flow: SessionFlow;
    signals: WorkflowSignal[];
    stages: string[];
  }>([
    {
      name: 'Spike runs on its skills and a write',
      flow: NEW_FLOW,
      signals: [
        skill('wigley:spike'),
        MAIN_WRITE,
        skill('wigley:review'),
        skill('wigley:wrap-up'),
      ],
      stages: ['interview', 'build', 'check', 'land'],
    },
    {
      name: 'Build stays in explore on a write and interviews on ask_round',
      flow: NEW_FLOW,
      signals: [skill('wigley:build'), MAIN_WRITE, ASK_ROUND],
      stages: ['explore', 'explore', 'interview'],
    },
    {
      name: 'Build stays in make on ask_round',
      flow: flowOf(BUILD.id, 'make', { plan: READ_PLAN }),
      signals: [ASK_ROUND],
      stages: ['make'],
    },
    {
      name: 'a Spike claim after a scratch write then a code write builds',
      flow: NEW_FLOW,
      signals: [SCRATCH_WRITE, MAIN_WRITE, skill('wigley:spike')],
      stages: [CHECKLIST_STAGE, CHECKLIST_STAGE, 'build'],
    },
    {
      name: 'Spike interviews on ask_round from build',
      flow: flowOf(SPIKE.id, 'build'),
      signals: [ASK_ROUND],
      stages: ['interview'],
    },
    {
      name: 'Build interviews on ask_round from explore',
      flow: flowOf(BUILD.id, 'explore', { plan: READ_PLAN }),
      signals: [ASK_ROUND],
      stages: ['interview'],
    },
    {
      name: 'Build closes from make through review and land',
      flow: flowOf(BUILD.id, 'make', { plan: READ_PLAN }),
      signals: [step('review'), skill('wigley:wrap-up'), { type: 'planGone' }],
      stages: ['review', 'land', 'closed'],
    },
    {
      name: 'Build reopens to review after closing through land',
      flow: flowOf(BUILD.id, 'review', { plan: READ_PLAN, turnRunning: true }),
      signals: [
        skill('wigley:wrap-up'),
        { type: 'planGone' },
        { type: 'planChanged', progress: PROGRESS },
      ],
      stages: ['land', 'closed', 'review'],
    },
    {
      name: 'a Spike reload in build keeps build',
      flow: flowOf(SPIKE.id, 'build'),
      signals: [skill('wigley:spike')],
      stages: ['build'],
    },
    {
      name: 'a Spike reload in done starts at interview',
      flow: flowOf(SPIKE.id, 'done'),
      signals: [skill('wigley:spike')],
      stages: ['interview'],
    },
  ])('inferredSteps: $name', ({ flow, signals, stages }) => {
    const seen: string[] = [];
    signals.reduce((current, signal) => {
      const next = fold(current, signal);
      seen.push(next.stage);
      return next;
    }, flow);

    expect(seen).toEqual(stages);
  });
});

describe('sample workflows › fix cycles', () => {
  // Build counting its entries into `fix`.
  const counting = sampleDeclared('build');
  counting.decl.counters = { fix: { counts: 'fix', resetOn: 'claim' } };
  counting.decl.fixCycles = { counter: 'fix' };
  const main = buildMainWorkflow(counting, {
    planFold: NO_PLAN_FOLD,
    paths: posixPaths,
  });

  // Breaks: an entry to fix uncounted or counted twice, or a reload of
  // wigley:build mid-run that zeroes the count.
  it.each<{
    name: string;
    from: string;
    fix: number;
    signals: WorkflowSignal[];
    stage: string;
    cycles: number;
  }>([
    {
      name: 'review then fix',
      from: 'review',
      fix: 0,
      signals: [step('fix')],
      stage: 'fix',
      cycles: 1,
    },
    {
      name: 'fix, review, fix',
      from: 'fix',
      fix: 1,
      signals: [step('review'), step('fix')],
      stage: 'fix',
      cycles: 2,
    },
    {
      name: 'fix then fix',
      from: 'fix',
      fix: 1,
      signals: [step('fix')],
      stage: 'fix',
      cycles: 1,
    },
    {
      name: 'a wigley:build reload in fix',
      from: 'fix',
      fix: 2,
      signals: [skill('wigley:build')],
      stage: 'fix',
      cycles: 2,
    },
    {
      name: 'another step',
      from: 'interview',
      fix: 1,
      signals: [step('make')],
      stage: 'make',
      cycles: 1,
    },
  ])('fixCycles: $name', ({ from, fix, signals, stage, cycles }) => {
    const flow = signals.reduce(
      (current, signal) => foldFlow(current, signal, [main]),
      flowOf(BUILD.id, from, { counters: { fix } }),
    );

    expect({ stage: flow.stage, cycles: main.fixCycles?.(flow) }).toEqual({
      stage,
      cycles,
    });
  });
});

describe('sample workflows › page halves', () => {
  it('badge_ReadsX', () => {
    const page = pageOf('spike');

    expect({ id: page.id, label: page.label, badge: page.badge }).toEqual({
      id: 'wigley:spike',
      label: 'Spike',
      badge: 'X',
    });
  });

  it('spike progressText_CountsTheChecklist', () => {
    const flow = flowOf(SPIKE.id, 'build', { checklist: ONE_OF_THREE });

    expect(pageOf('spike').progressText?.(flow)).toBe('1/3');
  });

  // Breaks: a Build key bound to no command, or to the old plugin's.
  it('sampleKeys_BindUnderActionCommandIds', () => {
    const keyed = Object.entries(BUILD.decl.actions ?? {}).flatMap(
      ([actionId, action]) =>
        action.key === undefined
          ? []
          : [
              [
                action.key,
                `workflow.${actionCommandShortId(BUILD.id, actionId)}`,
              ],
            ],
    );

    expect(Object.fromEntries(keyed)).toEqual({
      '<Leader>wn': 'workflow.wigley-build-makeInNewSession',
      '<Leader>wr': 'workflow.wigley-build-resumeMake',
      '<Leader>wo': 'workflow.wigley-build-openPlan',
      '<Leader>wt': 'workflow.wigley-build-retro',
      '<Leader>wd': 'workflow.wigley-build-dismiss',
    });
  });
});
