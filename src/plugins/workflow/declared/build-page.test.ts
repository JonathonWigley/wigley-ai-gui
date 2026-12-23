import { describe, expect, it } from 'vitest';
import {
  type ChecklistView,
  defaultChecklist,
  type DeclaredWorkflow,
  type PageWorkflow,
  type SessionFlow,
  STAGE_ACTIVITY_RANK,
  type WorkflowDraw,
} from '../contract';
import { newFlow } from '../flow';
import { buildPageWorkflow } from './build-page';
import {
  SAMPLE_PLAN_DIR,
  samplePlan,
  taskLine,
} from './sample-fixtures.test-support';
import { sampleDeclared } from './sample-workflows';
import type { PlanPane } from './plan-pane';
import { PREVIEW_PROJECT_DIR } from './preview';

const PLAN_PANE_VIEW: ChecklistView = {
  checked: 9,
  total: 9,
  items: [],
} as unknown as ChecklistView;

// The page half of `workflow` over fakes: `ran` holds each action run in
// main with its caller, `opened` each path opened in Docs, `paneCalls` each
// plan pane read.
function buildPage(workflow: DeclaredWorkflow) {
  const ran: [string, string, string | null][] = [];
  const opened: string[] = [];
  const paneCalls: unknown[] = [];
  const planPane: PlanPane = {
    checklist: (_flow, format) => {
      paneCalls.push(format);
      return PLAN_PANE_VIEW;
    },
  };
  const page = buildPageWorkflow(workflow, {
    draw: {} as WorkflowDraw,
    planPane,
    runAction: async (sessionId, action, _flow, callerSessionId) => {
      ran.push([sessionId, action, callerSessionId]);
    },
    openDoc: (path) => opened.push(path),
    paths: { join: (folder, ...segments) => [folder, ...segments].join('/') },
  });
  return { page, ran, opened, paneCalls };
}

function stageOf(page: PageWorkflow, id: string) {
  const stage = page.stages.find((each) => each.id === id);
  if (stage === undefined) {
    throw new Error(`no stage ${id}`);
  }
  return stage;
}

const SPIKE = sampleDeclared('spike');
const BUILD = sampleDeclared('build');

const buildFlow = (fields: Partial<SessionFlow> = {}): SessionFlow => ({
  ...newFlow('s1', '/r'),
  workflow: BUILD.id,
  stage: 'planReady',
  plan: samplePlan({
    title: 'Spec',
    wave: 2,
    tasks: [taskLine('t1', true), taskLine('t2', false, { group: 2 })],
  }),
  ...fields,
});

const spikeFlow = (fields: Partial<SessionFlow> = {}): SessionFlow => ({
  ...newFlow('s1', '/r'),
  workflow: SPIKE.id,
  stage: 'build',
  checklist: [
    { text: 'a', done: true },
    { text: 'b', done: false },
    { text: 'c', done: false },
  ],
  ...fields,
});

describe('buildPageWorkflow › Spike', () => {
  const { page } = buildPage(SPIKE);

  it.each([
    { stage: 'build', fields: {}, status: 'paused' },
    { stage: 'build', fields: { turnRunning: true }, status: 'running' },
    { stage: 'done', fields: {}, status: 'done' },
  ])('Status_$stage_$fields_Is$status', ({ stage, fields, status }) => {
    expect(stageOf(page, stage).status(spikeFlow(fields))).toBe(status);
  });

  it('BuildProgress_CountsTheChecklist', () => {
    const build = stageOf(page, 'build');

    expect(build.statusProgress?.(spikeFlow())).toBe(' 1/3');
    expect(build.chipProgress?.(spikeFlow())).toBe(' 1/3');
  });

  it('Checklist_IsTheDefaultChecklist_AndProgressTheCount', () => {
    const flow = spikeFlow();

    expect(page.checklist?.(flow)).toEqual(defaultChecklist(flow));
    expect(page.progressText?.(flow)).toBe('1/3');
    expect(page.hasPlan).toBeUndefined();
  });
});

describe('buildPageWorkflow › Build', () => {
  it('Stages_KeepTheirOrderStepperAndSlot', () => {
    const { page } = buildPage(BUILD);

    expect(
      page.stages.map(({ id, inStepper, stepSlot, order }) => ({
        id,
        inStepper,
        stepSlot,
        order,
      })),
    ).toEqual([
      { id: 'idle', inStepper: false, stepSlot: undefined, order: 0 },
      { id: 'primer', inStepper: true, stepSlot: 'start', order: 1 },
      { id: 'explore', inStepper: true, stepSlot: 'start', order: 2 },
      { id: 'interview', inStepper: true, stepSlot: undefined, order: 3 },
      { id: 'plan', inStepper: true, stepSlot: 'plan', order: 4 },
      { id: 'coldRead', inStepper: true, stepSlot: 'plan', order: 5 },
      { id: 'planReady', inStepper: true, stepSlot: 'make', order: 6 },
      { id: 'make', inStepper: true, stepSlot: 'make', order: 7 },
      { id: 'review', inStepper: true, stepSlot: undefined, order: 8 },
      { id: 'fix', inStepper: true, stepSlot: undefined, order: 9 },
      { id: 'land', inStepper: true, stepSlot: 'land', order: 10 },
      { id: 'closed', inStepper: true, stepSlot: 'land', order: 11 },
      { id: 'done', inStepper: true, stepSlot: 'land', order: 12 },
      { id: 'answered', inStepper: false, stepSlot: undefined, order: 13 },
    ]);
  });

  it('Answered_HasNoStatusAndItsUnseenActivity', () => {
    const { page } = buildPage(BUILD);
    const answered = stageOf(page, 'answered');

    expect(answered.status(buildFlow({ stage: 'answered' }))).toBeNull();
    expect(answered.unseenActivity).toEqual({
      word: 'answered',
      tone: 'success',
      rank: STAGE_ACTIVITY_RANK,
    });
  });

  it('PlanReady_HasCancelThenItsActions_AndItsActivity', () => {
    const { page } = buildPage(BUILD);
    const planReady = stageOf(page, 'planReady');

    expect(planReady.actions?.map(({ command }) => command)).toEqual([
      'cancelCountdown',
      'wigley-build-clearAndMake',
      'wigley-build-makeInNewSession',
      'wigley-build-openPlan',
    ]);
    expect(planReady.status(buildFlow())).toBe('ready');
    expect(planReady.detail?.(buildFlow())).toBe('Spec · 2 tasks');
    expect(planReady.rowActivity).toEqual({
      word: 'ready to make',
      tone: 'attention',
      emphasis: 'raised',
      rank: STAGE_ACTIVITY_RANK,
    });
    expect(planReady.review).toEqual({
      heldActivity: {
        word: 'plan approval',
        tone: 'idle',
        rank: STAGE_ACTIVITY_RANK,
      },
      revisingWord: 'revising',
    });
  });

  it.each([
    {
      name: 'a countdown running',
      fields: { countdownEndsAt: 9 },
      shown: true,
    },
    { name: 'no countdown', fields: {}, shown: false },
  ])('Cancel with $name is shown: $shown', ({ fields, shown }) => {
    const { page } = buildPage(BUILD);
    const [cancel] = stageOf(page, 'planReady').actions ?? [];

    expect(cancel.available(buildFlow(fields))).toBe(shown);
  });

  it.each([
    { action: 'wigley-build-openPlan', dir: null, shown: false },
    { action: 'wigley-build-openPlan', dir: SAMPLE_PLAN_DIR, shown: true },
    { action: 'wigley-build-clearAndMake', dir: null, shown: false },
    { action: 'wigley-build-clearAndMake', dir: SAMPLE_PLAN_DIR, shown: true },
  ])(
    '$action with plan dir $dir is shown: $shown',
    ({ action, dir, shown }) => {
      const { page } = buildPage(BUILD);
      const spec = stageOf(page, 'planReady').actions?.find(
        ({ command }) => command === action,
      );
      const flow = buildFlow({ plan: samplePlan({ tasks: [] }, { dir }) });

      expect(spec?.available(flow)).toBe(shown);
    },
  );

  it('ResumeMake_IsKeyOnly_AndEnabledOnlyIdle', () => {
    const { page } = buildPage(BUILD);
    const resume = stageOf(page, 'make').actions?.find(
      ({ command }) => command === 'wigley-build-resumeMake',
    );

    expect(resume?.keyOnly).toBe(true);
    expect(resume?.enabled(buildFlow({ stage: 'make' }))).toBe(true);
    expect(
      resume?.enabled(buildFlow({ stage: 'make', turnRunning: true })),
    ).toBe(false);
  });

  it('MakeDetail_LeavesOutTheVerificationTask', () => {
    const { page } = buildPage(BUILD);
    const flow = buildFlow({
      stage: 'make',
      plan: samplePlan({
        title: 'Spec',
        wave: 1,
        tasks: [
          taskLine('t1', true),
          taskLine('t2', false),
          taskLine('verify', false, { verification: true }),
        ],
      }),
    });

    expect(stageOf(page, 'make').detail?.(flow)).toBe('1/2 · wave 1 · Spec');
  });

  it('Checklist_ReadsThePlanPaneWithThePlanFormat', () => {
    const { page, paneCalls } = buildPage(BUILD);

    expect(page.checklist?.(buildFlow())).toBe(PLAN_PANE_VIEW);
    expect(paneCalls).toEqual([BUILD.planFormat]);
  });

  it.each([
    {
      name: 'plan pane',
      workflow: BUILD,
      flow: buildFlow({
        plan: samplePlan({
          checked: 3,
          total: 8,
          wave: 2,
          counters: { reviewRounds: 1 },
        }),
      }),
      text: '3/8 wave 2 review 1',
    },
    {
      name: 'plan pane with no wave or review',
      workflow: BUILD,
      flow: buildFlow({ plan: samplePlan({ checked: 3, total: 8 }) }),
      text: '3/8',
    },
    {
      name: 'plan pane with the plan unread',
      workflow: BUILD,
      flow: buildFlow({ plan: samplePlan(null) }),
      text: null,
    },
    {
      name: 'checklist pane',
      workflow: SPIKE,
      flow: spikeFlow(),
      text: '1/3',
    },
  ])('ProgressText_$name', ({ workflow, flow, text }) => {
    expect(buildPage(workflow).page.progressText?.(flow)).toBe(text);
  });

  it.each([
    { plan: samplePlan({ tasks: [] }), has: true },
    { plan: samplePlan(null), has: false },
    { plan: null, has: false },
  ])('HasPlan_$has', ({ plan, has }) => {
    expect(buildPage(BUILD).page.hasPlan?.(buildFlow({ plan }))).toBe(has);
  });
});

describe('buildPageWorkflow › runAction', () => {
  it('runAction_OpenPlan_OpensThePlanFile', async () => {
    const { page, opened, ran } = buildPage(BUILD);

    await page.runAction?.('s1', 'wigley-build-openPlan', buildFlow(), null);

    expect(opened).toEqual([`${SAMPLE_PLAN_DIR}/plan.md`]);
    expect(ran).toEqual([]);
  });

  it('runAction_OpenPlanWithNoPlanFile_OpensPlanMd', async () => {
    const workflow = { ...sampleDeclared('build'), planFormat: null };
    const { page, opened } = buildPage(workflow);

    await page.runAction?.('s1', 'wigley-build-openPlan', buildFlow(), null);

    expect(opened).toEqual([`${SAMPLE_PLAN_DIR}/plan.md`]);
  });

  it('runAction_OpenPlanWithNoPlan_Rejects', async () => {
    const { page, opened } = buildPage(BUILD);

    await expect(
      page.runAction?.(
        's1',
        'wigley-build-openPlan',
        buildFlow({ plan: null }),
        null,
      ),
    ).rejects.toThrow('the session has no plan');
    expect(opened).toEqual([]);
  });

  it('runAction_OtherCommand_RunsInMain', async () => {
    const { page, ran, opened } = buildPage(BUILD);

    await page.runAction?.(
      's1',
      'wigley-build-clearAndMake',
      buildFlow(),
      null,
    );

    expect(ran).toEqual([['s1', 'wigley-build-clearAndMake', null]]);
    expect(opened).toEqual([]);
  });

  // Breaks: a manager's approval that reaches main as the user's press.
  it('runAction_DeclaredAction_PassesTheCaller', async () => {
    const { page, ran } = buildPage(BUILD);

    await page.runAction?.('s1', 'wigley-build-clearAndMake', buildFlow(), 'm');

    expect(ran).toEqual([['s1', 'wigley-build-clearAndMake', 'm']]);
  });
});

// The stage ids of `workflow`, each id in `reviewed` followed by its held,
// revising and released samples.
function previewStages(
  workflow: DeclaredWorkflow,
  reviewed: readonly string[],
): string[] {
  return workflow.decl.stages.flatMap(({ id }) =>
    reviewed.includes(id) ? [id, id, id, id] : [id],
  );
}

describe('buildPageWorkflow › previews', () => {
  it.each([
    { workflow: SPIKE, stages: previewStages(SPIKE, []) },
    { workflow: BUILD, stages: previewStages(BUILD, ['planReady']) },
  ])('Previews_$workflow.id_OneSamplePerStage', ({ workflow, stages }) => {
    const flows = buildPage(workflow).page.previewFlows?.('p1', 1000) ?? [];

    expect(flows.map(({ stage }) => stage)).toEqual(stages);
    expect(new Set(flows.map((flow) => flow.projectDir))).toEqual(
      new Set([PREVIEW_PROJECT_DIR]),
    );
  });

  it('previewFlows_EverySample_RunsTheCountdownSetting', () => {
    const flows = buildPage(BUILD).page.previewFlows?.('p1', 1000) ?? [];

    expect(
      flows
        .filter(({ countdownEndsAt }) => countdownEndsAt !== null)
        .map(({ stage }) => stage),
    ).toEqual(['planReady']);
    expect(
      flows.find(({ stage }) => stage === 'planReady')?.countdownEndsAt,
    ).toBeGreaterThan(1000);
  });

  // Breaks: a review sample lost, out of order, running a countdown, naming
  // its reviewer once released, or naming another file than the plan's.
  it('Previews_ReviewedStage_SamplesHeldRevisingReleased', () => {
    const flows = buildPage(BUILD).page.previewFlows?.('p1', 1000) ?? [];

    const reviewed = flows.filter(({ review }) => review !== null);

    expect(
      reviewed.map(({ stage, countdownEndsAt, review }) => ({
        stage,
        countdownEndsAt,
        review,
      })),
    ).toEqual(
      (['held', 'revising', 'released'] as const).map((state) => ({
        stage: 'planReady',
        countdownEndsAt: null,
        review: {
          stage: 'planReady',
          state,
          reviewer: state === 'released' ? null : 'sample-manager',
          subject: `${PREVIEW_PROJECT_DIR}/plan-sample/plan.md`,
          heldAt: 1000,
          handOff: null,
        },
      })),
    );
  });

  it('Previews_PlanPane_SampleAPlanWithEveryNamedCounter', () => {
    const [flow] = buildPage(BUILD).page.previewFlows?.('p1', 1000) ?? [];

    expect(flow.plan?.progress?.counters).toEqual({ reviewRounds: 1 });
    expect(flow.checklist).toBeNull();
  });
});
