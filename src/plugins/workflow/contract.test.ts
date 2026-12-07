import { describe, expect, it } from 'vitest';
import type { RowActivity } from '../sessions/contract';
import {
  actionCommandShortId,
  type PageStage,
  type PageStageReview,
  qualifiedWorkflowId,
  type SessionFlow,
  type StageReview,
  type StageReviewState,
  type StageStatus,
  shownRowActivity,
  stageStatusText,
  statusLine,
} from './contract';
import { newFlow } from './flow';

const STAGE_LABEL: RowActivity = {
  word: 'ready to make',
  tone: 'attention',
  rank: 15,
  emphasis: 'raised',
};

const IDLE: Partial<SessionFlow> = {};
const TURN: Partial<SessionFlow> = { turnRunning: true };
const SUBAGENT: Partial<SessionFlow> = { runningSubagents: ['agent-1'] };

function stageWith(
  status: StageStatus | null,
  rowActivity: RowActivity | undefined,
  {
    id = 'build',
    label = 'Build',
    review,
    statusProgress,
  }: Partial<
    Pick<PageStage, 'id' | 'label' | 'review' | 'statusProgress'>
  > = {},
): PageStage {
  return {
    id,
    label,
    inStepper: true,
    order: 10,
    actions: [],
    detail: () => '',
    status: () => status,
    rowActivity,
    review,
    statusProgress,
  };
}

const PLAN_REVIEW: PageStageReview = {
  heldActivity: { word: 'plan approval', tone: 'idle', rank: 15 },
  revisingWord: 'revising',
};

// The page `planReady` stage's id, label and review.
const PLAN_READY = { id: 'planReady', label: 'Make', review: PLAN_REVIEW };

// A review record in `state`, of the stage `stage`.
function reviewIn(state: StageReviewState, stage = 'planReady'): StageReview {
  return {
    stage,
    state,
    reviewer: state === 'released' ? null : 'row-m',
    subject: '/r/plan-f/plan.md',
    heldAt: 1_000,
    handOff: null,
  };
}

describe('declared ids', () => {
  it('actionCommandShortId_QualifiedWorkflow_DashesTheColon', () => {
    expect(actionCommandShortId('wigley:large', 'clearAndMake')).toBe(
      'wigley-large-clearAndMake',
    );
  });

  it('qualifiedWorkflowId_PluginAndId_JoinsWithAColon', () => {
    expect(qualifiedWorkflowId('wigley', 'large')).toBe('wigley:large');
  });
});

describe('shownRowActivity', () => {
  it.each<{
    name: string;
    status: StageStatus | null;
    rowActivity: RowActivity | undefined;
    busy: Partial<SessionFlow>;
    record?: StageReview;
    shown: Pick<RowActivity, 'word' | 'tone' | 'rank'> | null;
  }>([
    {
      name: 'paused idle',
      status: 'paused',
      rowActivity: undefined,
      busy: IDLE,
      shown: null,
    },
    {
      name: 'paused turn',
      status: 'paused',
      rowActivity: undefined,
      busy: TURN,
      shown: null,
    },
    {
      name: 'paused subagent',
      status: 'paused',
      rowActivity: undefined,
      busy: SUBAGENT,
      shown: null,
    },
    {
      name: 'running',
      status: 'running',
      rowActivity: undefined,
      busy: IDLE,
      shown: null,
    },
    {
      name: 'done',
      status: 'done',
      rowActivity: undefined,
      busy: IDLE,
      shown: null,
    },
    {
      name: 'no status',
      status: null,
      rowActivity: undefined,
      busy: IDLE,
      shown: null,
    },
    {
      name: 'ready with own label',
      status: 'ready',
      rowActivity: STAGE_LABEL,
      busy: IDLE,
      shown: { word: 'ready to make', tone: 'attention', rank: 15 },
    },
    {
      name: 'paused with own label',
      status: 'paused',
      rowActivity: STAGE_LABEL,
      busy: IDLE,
      shown: { word: 'ready to make', tone: 'attention', rank: 15 },
    },
    {
      name: 'held',
      status: 'ready',
      rowActivity: STAGE_LABEL,
      busy: IDLE,
      record: reviewIn('held'),
      shown: { word: 'plan approval', tone: 'idle', rank: 15 },
    },
    {
      name: 'held, a turn running',
      status: 'ready',
      rowActivity: STAGE_LABEL,
      busy: TURN,
      record: reviewIn('held'),
      shown: null,
    },
    {
      name: 'revising',
      status: 'ready',
      rowActivity: STAGE_LABEL,
      busy: IDLE,
      record: reviewIn('revising'),
      shown: { word: 'revising', tone: 'idle', rank: 15 },
    },
    {
      name: 'released',
      status: 'ready',
      rowActivity: STAGE_LABEL,
      busy: IDLE,
      record: reviewIn('released'),
      shown: { word: 'ready to make', tone: 'attention', rank: 15 },
    },
    {
      name: 'held in another stage',
      status: 'ready',
      rowActivity: STAGE_LABEL,
      busy: IDLE,
      record: reviewIn('held', 'plan'),
      shown: { word: 'ready to make', tone: 'attention', rank: 15 },
    },
  ])(
    'shownRowActivity_StatusAndRowActivity_TheRowsActivity $name',
    ({ status, rowActivity, busy, record, shown }) => {
      const flow = { ...newFlow('a', '/p'), ...busy, review: record ?? null };
      const stage =
        record === undefined
          ? stageWith(status, rowActivity)
          : stageWith(status, rowActivity, PLAN_READY);

      const activity = shownRowActivity(stage, flow);

      expect(
        activity && {
          word: activity.word,
          tone: activity.tone,
          rank: activity.rank,
        },
      ).toEqual(shown);
    },
  );
});

describe('stageStatusText', () => {
  it.each<{ name: string; fields: Partial<SessionFlow>; text: string }>([
    { name: 'no record, idle', fields: IDLE, text: 'Make · ready' },
    {
      name: 'held, idle',
      fields: { ...IDLE, review: reviewIn('held') },
      text: 'Make · plan approval',
    },
    {
      name: 'held, a turn running',
      fields: { ...TURN, review: reviewIn('held') },
      text: 'Make · plan approval',
    },
    {
      name: 'revising, idle',
      fields: { ...IDLE, review: reviewIn('revising') },
      text: 'Make · revising',
    },
    {
      name: 'released, idle',
      fields: { ...IDLE, review: reviewIn('released') },
      text: 'Make · ready',
    },
    {
      name: 'held in another stage',
      fields: { ...IDLE, review: reviewIn('held', 'plan') },
      text: 'Make · ready',
    },
  ])('stageStatusText_ReviewRecord_ReadsItsWord $name', ({ fields, text }) => {
    const flow = { ...newFlow('a', '/p'), ...fields };

    expect(
      stageStatusText(stageWith('ready', STAGE_LABEL, PLAN_READY), flow),
    ).toBe(text);
  });

  it('statusLine_HeldStage_IsTheReviewWordThenTheStagesProgress', () => {
    const stage = stageWith('ready', STAGE_LABEL, {
      ...PLAN_READY,
      statusProgress: () => ' 3/9',
    });
    const flow = { ...newFlow('a', '/p'), review: reviewIn('held') };

    expect(statusLine(stage, flow)).toBe('Make · plan approval 3/9');
  });
});
