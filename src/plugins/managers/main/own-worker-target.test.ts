import { describe, expect, it } from 'vitest';
import type { RiskyRun } from '../../agent-commands/contract';
import type { ManagersState } from '../contract';
import { ownWorkerTarget } from './own-worker-target';

// Manager `row-m` with worker `row-w`, manager `row-m2` with worker `row-w2`.
const STATE: ManagersState = {
  managers: {
    'row-m': { answersForms: false, workerRules: '' },
    'row-m2': { answersForms: false, workerRules: '' },
  },
  workers: { 'row-w': 'row-m', 'row-w2': 'row-m2' },
};

// The manager's main agent acting on its own worker.
const BASE_RUN: RiskyRun = {
  command: 'sessions.closeSession',
  plugin: 'sessions',
  callerSessionId: 'row-m',
  callerIsMainAgent: true,
  targetSessionId: 'row-w',
  arg: undefined,
};

describe('ownWorkerTarget', () => {
  // Breaks if any one condition is dropped: the main agent, the target, or the target linked to the caller.
  it.each<{ given: string; run?: Partial<RiskyRun>; target: string | null }>([
    { given: "the manager's main agent on its own worker", target: 'row-w' },
    {
      given: 'a subagent of the manager',
      run: { callerIsMainAgent: false },
      target: null,
    },
    { given: 'no target', run: { targetSessionId: null }, target: null },
    {
      given: 'another manager',
      run: { callerSessionId: 'row-m2' },
      target: null,
    },
    {
      given: "another manager's worker",
      run: { targetSessionId: 'row-w2' },
      target: null,
    },
    {
      given: 'a caller that is no manager',
      run: { callerSessionId: 'row-w' },
      target: null,
    },
  ])('ownWorkerTarget_Conditions: $given', ({ run, target }) => {
    expect(ownWorkerTarget(STATE, { ...BASE_RUN, ...run })).toBe(target);
  });
});
