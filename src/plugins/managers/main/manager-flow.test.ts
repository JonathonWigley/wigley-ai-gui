import { describe, expect, it } from 'vitest';
import { type FlowBase, MANAGER_WORKFLOW_ID } from '../../workflow/contract';
import type { Initiative } from '../contract';
import { intakeOpen } from '../contract.test-support';
import { type ManagerBaseInput, managerBase } from './manager-flow';

function initiative(
  id: string,
  state: Initiative['state'],
  waits: Initiative['waits'] = [],
): Initiative {
  return {
    id: `managers/${id}`,
    title: null,
    text: `ask ${id}`,
    state,
    open: intakeOpen(state),
    owner: null,
    waits,
    updated: '2026-12-02T10:00:00Z',
    rows: [],
    decisions: [],
    until: null,
    origin: null,
    closed: null,
    unrouted: false,
    route: null,
    rank: null,
    when: null,
    due: null,
    verdict: null,
    note: null,
    ask: null,
    for: [],
  };
}

const ANSWER: Initiative['waits'] = [{ kind: 'answer', text: null }];

const NONE: ManagerBaseInput = {
  initiatives: [],
  reviewing: false,
  waiting: false,
};

describe('managerBase', () => {
  // Breaks if the stage priority flips, or a closed or parked initiative, or one that waits on nothing, counts as
  // needing the user.
  it.each<{
    case: string;
    input: ManagerBaseInput;
    stage: string;
    needYou: number;
  }>([
    {
      case: 'nothing pending: managing',
      input: {
        ...NONE,
        initiatives: [initiative('I1', 'new', ANSWER)],
      },
      stage: 'managing',
      needYou: 1,
    },
    {
      case: 'a held round: reviewing',
      input: { ...NONE, reviewing: true },
      stage: 'reviewing',
      needYou: 0,
    },
    {
      case: 'waiting beats reviewing',
      input: { ...NONE, reviewing: true, waiting: true },
      stage: 'waiting',
      needYou: 0,
    },
    {
      case: 'needYou counts open initiatives that wait',
      input: {
        ...NONE,
        initiatives: [
          initiative('I1', 'new', ANSWER),
          initiative('I2', 'routed', [{ kind: 'review', text: 'the plan' }]),
          initiative('I3', 'in progress', [{ kind: 'input', text: null }]),
          initiative('I4', 'routed', ANSWER),
        ],
      },
      stage: 'managing',
      needYou: 4,
    },
    {
      case: 'an open initiative that waits on nothing counts 0',
      input: { ...NONE, initiatives: [initiative('I1', 'in progress')] },
      stage: 'managing',
      needYou: 0,
    },
    {
      case: 'open and waiting counts, open alone and parked waiting do not',
      input: {
        ...NONE,
        initiatives: [
          initiative('I1', 'in progress', ANSWER),
          initiative('I2', 'in progress'),
          initiative('I3', 'parked', ANSWER),
        ],
      },
      stage: 'managing',
      needYou: 1,
    },
    {
      case: 'parked, done and dropped not counted',
      input: {
        ...NONE,
        waiting: true,
        initiatives: [
          initiative('I1', 'parked', ANSWER),
          initiative('I2', 'in progress', ANSWER),
          initiative('I3', 'done', ANSWER),
          initiative('I4', 'dropped', ANSWER),
        ],
      },
      stage: 'waiting',
      needYou: 1,
    },
    {
      case: 'no initiatives: needYou 0',
      input: NONE,
      stage: 'managing',
      needYou: 0,
    },
  ])('managerBase ($case)', ({ input, stage, needYou }) => {
    const expected: FlowBase = {
      workflow: MANAGER_WORKFLOW_ID,
      stage,
      needYou,
    };

    expect(managerBase(input)).toEqual(expected);
  });
});
