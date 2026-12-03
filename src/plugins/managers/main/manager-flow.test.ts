import { describe, expect, it } from 'vitest';
import { type FlowBase, MANAGER_WORKFLOW_ID } from '../../workflow/contract';
import type { Initiative } from '../contract';
import { type ManagerBaseInput, managerBase } from './manager-flow';

function initiative(id: string, state: Initiative['state']): Initiative {
  return {
    id,
    text: `ask ${id}`,
    state,
    owner: null,
    updated: '2026-12-02T10:00:00Z',
  };
}

const NONE: ManagerBaseInput = {
  initiatives: [],
  reviewing: false,
  waiting: false,
};

describe('managerBase', () => {
  // Breaks if the stage priority flips, or a closed initiative counts as open.
  it.each<{
    case: string;
    input: ManagerBaseInput;
    stage: string;
    open: number;
  }>([
    {
      case: 'nothing pending: managing',
      input: { ...NONE, initiatives: [initiative('I1', 'new')] },
      stage: 'managing',
      open: 1,
    },
    {
      case: 'a held round: reviewing',
      input: { ...NONE, reviewing: true },
      stage: 'reviewing',
      open: 0,
    },
    {
      case: 'waiting beats reviewing',
      input: { ...NONE, reviewing: true, waiting: true },
      stage: 'waiting',
      open: 0,
    },
    {
      case: 'open counts new, routed and in progress',
      input: {
        ...NONE,
        initiatives: [
          initiative('I1', 'new'),
          initiative('I2', 'routed'),
          initiative('I3', 'in progress'),
          initiative('I4', 'routed'),
        ],
      },
      stage: 'managing',
      open: 4,
    },
    {
      case: 'parked, done and dropped not counted',
      input: {
        ...NONE,
        waiting: true,
        initiatives: [
          initiative('I1', 'parked'),
          initiative('I2', 'in progress'),
          initiative('I3', 'done'),
          initiative('I4', 'dropped'),
        ],
      },
      stage: 'waiting',
      open: 1,
    },
    {
      case: 'no initiatives: open 0',
      input: NONE,
      stage: 'managing',
      open: 0,
    },
  ])('managerBase ($case)', ({ input, stage, open }) => {
    const expected: FlowBase = { workflow: MANAGER_WORKFLOW_ID, stage, open };

    expect(managerBase(input)).toEqual(expected);
  });
});
