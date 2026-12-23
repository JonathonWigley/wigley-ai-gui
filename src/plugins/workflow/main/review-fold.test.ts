import { describe, expect, it } from 'vitest';
import type {
  MainStageReview,
  SessionFlow,
  StageReview,
  WorkflowSignal,
} from '../contract';
import { newFlow } from '../flow';
import { reviewAfterFold } from './review-fold';

const TURN_ENDED: WorkflowSignal = { type: 'turnEnded' };
const PLAN_CHANGED: WorkflowSignal = {
  type: 'planChanged',
  progress: {
    title: 'P',
    checked: 0,
    total: 1,
    wave: null,
    counters: {},
    tasks: [],
  },
};

// A review whose subject is `subject` for every flow.
function spec(subject: string): MainStageReview {
  return { subject: () => subject, approve: ['go'], sendBacks: 2 };
}

const IN_RUN: SessionFlow = {
  ...newFlow('s1', '/r'),
  workflow: 'p:large',
  stage: 'featureRun',
};
const AT_READY: SessionFlow = { ...IN_RUN, stage: 'planReady' };
const HELD: StageReview = {
  stage: 'planReady',
  state: 'held',
  reviewer: 'm1',
  subject: '/r/plan-0.md',
  heldAt: 10,
  handOff: { messageId: 3, takenInTurn: 2 },
};
const REVISING: StageReview = { ...HELD, state: 'revising', handOff: null };
const HELD_AT_READY: SessionFlow = {
  ...AT_READY,
  review: HELD,
  reviewSendBacks: { '/r/plan-0.md': 1 },
};
const REVISING_AT_READY: SessionFlow = {
  ...AT_READY,
  review: REVISING,
  reviewSendBacks: { '/r/plan-0.md': 1 },
  countdownEndsAt: 500,
};

// Marks a row whose result is `after` itself.
const SAME = 'after itself';

describe('reviewAfterFold', () => {
  it.each<{
    name: string;
    before: SessionFlow;
    after: SessionFlow;
    signal: WorkflowSignal;
    spec: MainStageReview | null;
    reviewer: string | null;
    now: number;
    expected: SessionFlow | typeof SAME;
  }>([
    {
      name: 'entering with a reviewer holds and clears the countdown',
      before: IN_RUN,
      after: { ...AT_READY, countdownEndsAt: 900 },
      signal: TURN_ENDED,
      spec: spec('/r/plan-1.md'),
      reviewer: 'm1',
      now: 101,
      expected: {
        ...AT_READY,
        countdownEndsAt: null,
        review: {
          stage: 'planReady',
          state: 'held',
          reviewer: 'm1',
          subject: '/r/plan-1.md',
          heldAt: 101,
          handOff: null,
        },
      },
    },
    {
      name: 'entering with no reviewer',
      before: IN_RUN,
      after: { ...AT_READY, countdownEndsAt: 900 },
      signal: TURN_ENDED,
      spec: spec('/r/plan-2.md'),
      reviewer: null,
      now: 102,
      expected: SAME,
    },
    {
      name: 'entering a stage with no spec',
      before: IN_RUN,
      after: AT_READY,
      signal: TURN_ENDED,
      spec: null,
      reviewer: 'm1',
      now: 103,
      expected: SAME,
    },
    {
      name: 'leaving the stage clears the record',
      before: HELD_AT_READY,
      after: { ...HELD_AT_READY, stage: 'make' },
      signal: { type: 'turnStarted', at: 4 },
      spec: spec('/r/plan-4.md'),
      reviewer: null,
      now: 104,
      expected: { ...HELD_AT_READY, stage: 'make', review: null },
    },
    {
      name: 'a workflow change clears the record',
      before: HELD_AT_READY,
      after: { ...HELD_AT_READY, workflow: 'p:other' },
      signal: TURN_ENDED,
      spec: spec('/r/plan-5.md'),
      reviewer: null,
      now: 105,
      expected: { ...HELD_AT_READY, workflow: 'p:other', review: null },
    },
    {
      name: 'a spec gone clears the record',
      before: HELD_AT_READY,
      after: { ...HELD_AT_READY },
      signal: PLAN_CHANGED,
      spec: null,
      reviewer: 'm1',
      now: 106,
      expected: { ...HELD_AT_READY, review: null },
    },
    {
      name: 'a fold from one reviewed stage straight into another holds the new one',
      before: HELD_AT_READY,
      after: { ...HELD_AT_READY, stage: 'secondLook', countdownEndsAt: 700 },
      signal: TURN_ENDED,
      spec: spec('/r/plan-7.md'),
      reviewer: 'm2',
      now: 107,
      expected: {
        ...HELD_AT_READY,
        stage: 'secondLook',
        countdownEndsAt: null,
        review: {
          stage: 'secondLook',
          state: 'held',
          reviewer: 'm2',
          subject: '/r/plan-7.md',
          heldAt: 107,
          handOff: null,
        },
      },
    },
    {
      name: 'revising, then an idle turn end with a reviewer, holds again',
      before: { ...REVISING_AT_READY, turnRunning: true },
      after: REVISING_AT_READY,
      signal: TURN_ENDED,
      spec: spec('/r/plan-8.md'),
      reviewer: 'm3',
      now: 108,
      expected: {
        ...REVISING_AT_READY,
        countdownEndsAt: null,
        review: {
          ...REVISING,
          state: 'held',
          reviewer: 'm3',
          subject: '/r/plan-8.md',
          heldAt: 108,
          handOff: null,
        },
      },
    },
    {
      name: 'revising, then an idle turn end with no reviewer, holds for the one it names',
      before: { ...REVISING_AT_READY, turnRunning: true },
      after: REVISING_AT_READY,
      signal: TURN_ENDED,
      spec: spec('/r/plan-9.md'),
      reviewer: null,
      now: 109,
      expected: {
        ...REVISING_AT_READY,
        countdownEndsAt: null,
        review: {
          ...REVISING,
          state: 'held',
          subject: '/r/plan-9.md',
          heldAt: 109,
          handOff: null,
        },
      },
    },
    {
      name: 'revising, then a turn end while a subagent runs',
      before: { ...REVISING_AT_READY, turnRunning: true },
      after: { ...REVISING_AT_READY, runningSubagents: ['a1'] },
      signal: TURN_ENDED,
      spec: spec('/r/plan-10.md'),
      reviewer: 'm1',
      now: 110,
      expected: SAME,
    },
    {
      name: 'revising with an outstanding note, then an idle turn end',
      before: { ...REVISING_AT_READY, turnRunning: true },
      after: {
        ...REVISING_AT_READY,
        review: {
          ...REVISING,
          handOff: { messageId: 3, takenInTurn: null },
        },
      },
      signal: TURN_ENDED,
      spec: spec('/r/plan-13.md'),
      reviewer: 'm1',
      now: 113,
      expected: SAME,
    },
    {
      name: 'revising, then planChanged',
      before: REVISING_AT_READY,
      after: { ...REVISING_AT_READY },
      signal: PLAN_CHANGED,
      spec: spec('/r/plan-11.md'),
      reviewer: 'm1',
      now: 111,
      expected: SAME,
    },
    {
      name: 'held, then a turn end in the stage',
      before: { ...HELD_AT_READY, turnRunning: true },
      after: HELD_AT_READY,
      signal: TURN_ENDED,
      spec: spec('/r/plan-12.md'),
      reviewer: 'm1',
      now: 112,
      expected: SAME,
    },
  ])(
    'reviewAfterFold_Rules: $name',
    ({ before, after, signal, spec: planSpec, reviewer, now, expected }) => {
      const result = reviewAfterFold(
        before,
        after,
        signal,
        planSpec,
        reviewer,
        now,
      );

      if (expected === SAME) {
        expect(result).toBe(after);
      } else {
        expect(result).toEqual(expected);
      }
    },
  );
});
