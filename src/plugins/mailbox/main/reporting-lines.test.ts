import { describe, expect, it } from 'vitest';
import type { AgentSender, LinesState } from '../contract';
import { managerCopiesOf, refusalOf } from './reporting-lines';

// Two managers, each with workers, and two rows no manager holds.
const LINES: LinesState = {
  managers: { 'row-m1': {}, 'row-m2': {} },
  workers: { 'row-w1a': 'row-m1', 'row-w1b': 'row-m1', 'row-w2a': 'row-m2' },
};

const TITLES: Record<string, string> = {
  'row-m1': 'Manager One',
  'row-m2': 'Manager Two',
  'row-w1a': 'Worker 1A',
  'row-w1b': 'Worker 1B',
  'row-w2a': 'Worker 2A',
  'row-u1': 'Loose One',
  'row-u2': 'Loose Two',
};

const titleOf = (rowId: string) => TITLES[rowId];

function mainAgent(rowId: string): AgentSender {
  return { rowId, agentId: null, title: TITLES[rowId] };
}

function subagent(rowId: string): AgentSender {
  return { rowId, agentId: 'agent-3', title: TITLES[rowId] };
}

describe('refusalOf', () => {
  it.each([
    {
      name: 'subagent to its own row',
      from: subagent('row-w1a'),
      to: ['row-w1a'],
      names: null,
    },
    {
      name: 'subagent to another row',
      from: subagent('row-w1a'),
      to: ['row-m1'],
      names: 'write to "Worker 1A"',
    },
    {
      name: 'worker to its manager',
      from: mainAgent('row-w1a'),
      to: ['row-m1'],
      names: null,
    },
    {
      name: 'worker to a peer',
      from: mainAgent('row-w1a'),
      to: ['row-w1b'],
      names: null,
    },
    {
      name: "worker to another manager's worker",
      from: mainAgent('row-w1a'),
      to: ['row-w2a'],
      names: 'write to your manager "Manager One"',
    },
    {
      name: 'worker to an unmanaged row',
      from: mainAgent('row-w1a'),
      to: ['row-u1'],
      names: 'write to "Manager One"',
    },
    {
      name: 'worker to another manager',
      from: mainAgent('row-w1a'),
      to: ['row-m2'],
      names: 'write to "Manager One"',
    },
    {
      name: 'manager to its worker',
      from: mainAgent('row-m1'),
      to: ['row-w1a'],
      names: null,
    },
    {
      name: 'manager to another manager',
      from: mainAgent('row-m1'),
      to: ['row-m2'],
      names: null,
    },
    {
      name: 'manager to an unmanaged row',
      from: mainAgent('row-m1'),
      to: ['row-u1'],
      names: null,
    },
    {
      name: "manager to another manager's worker",
      from: mainAgent('row-m1'),
      to: ['row-w2a'],
      names: 'write to "Manager Two"',
    },
    {
      name: 'unmanaged to unmanaged',
      from: mainAgent('row-u1'),
      to: ['row-u2'],
      names: null,
    },
    {
      name: 'unmanaged to a manager',
      from: mainAgent('row-u1'),
      to: ['row-m1'],
      names: null,
    },
    {
      name: 'unmanaged to a worker',
      from: mainAgent('row-u1'),
      to: ['row-w1a'],
      names: 'write to "Manager One"',
    },
    {
      name: 'a row to itself',
      from: mainAgent('row-u1'),
      to: ['row-u1'],
      names: 'another session',
    },
    {
      name: 'the first refused target of several',
      from: mainAgent('row-w1a'),
      to: ['row-w1b', 'row-w2a', 'row-u1'],
      names: 'write to your manager "Manager One"',
    },
  ])('$name', ({ from, to, names }) => {
    const refusal = refusalOf(from, to, LINES, titleOf);

    if (names === null) {
      expect(refusal).toBeNull();
    } else {
      expect(refusal).toContain(names);
    }
  });
});

describe('managerCopiesOf', () => {
  it.each([
    {
      name: 'worker to a peer copies the manager',
      from: mainAgent('row-w1a'),
      to: ['row-w1b'],
      expected: ['row-m1'],
    },
    {
      name: 'worker to its manager and a peer copies none',
      from: mainAgent('row-w1a'),
      to: ['row-m1', 'row-w1b'],
      expected: [],
    },
    {
      name: 'worker to its manager only copies none',
      from: mainAgent('row-w1a'),
      to: ['row-m1'],
      expected: [],
    },
    {
      name: 'subagent copies none',
      from: subagent('row-w1a'),
      to: ['row-w1b'],
      expected: [],
    },
    {
      name: 'manager copies none',
      from: mainAgent('row-m1'),
      to: ['row-w1a'],
      expected: [],
    },
  ])('$name', ({ from, to, expected }) => {
    expect(managerCopiesOf(from, to, LINES)).toEqual(expected);
  });
});
