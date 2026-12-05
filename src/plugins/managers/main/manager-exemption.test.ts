import { describe, expect, it } from 'vitest';
import type { RiskyRun } from '../../agent-commands/contract';
import type { ManagersState } from '../contract';
import { managerExemption } from './manager-exemption';

// Manager `row-m` with worker `row-w`; `row-x` is a session of neither.
const STATE: ManagersState = {
  managers: { 'row-m': { answersForms: false, workerRules: '' } },
  workers: { 'row-w': 'row-m' },
  ended: {},
};

const TITLES: Record<string, string> = {
  'row-m': 'Boss',
  'row-w': 'Docs audit',
  'row-x': 'Side project',
};

// The manager's main agent closing its own worker.
const BASE_RUN: RiskyRun = {
  command: 'sessions.closeSession',
  plugin: 'sessions',
  callerSessionId: 'row-m',
  callerIsMainAgent: true,
  targetSessionId: 'row-w',
  arg: undefined,
};

describe('managerExemption', () => {
  // Breaks if the exemption stops at the manager's own workers, lets a non-manager or a subagent skip the Allow, or
  // reaches past the sessions and workflow plugins.
  it.each<{ given: string; run: Partial<RiskyRun>; reason: string | null }>([
    {
      given: "a close of the manager's worker",
      run: {},
      reason: 'manager "Boss" runs sessions commands on "Docs audit"',
    },
    {
      given: 'a close of a session that is not its worker',
      run: { targetSessionId: 'row-x' },
      reason: 'manager "Boss" runs sessions commands on "Side project"',
    },
    {
      given: 'an untargeted sessions command',
      run: { command: 'sessions.closePane', targetSessionId: null },
      reason: 'manager "Boss" runs sessions commands',
    },
    {
      given: 'a workflow action',
      run: { command: 'workflow.mainAction', plugin: 'workflow' },
      reason: 'manager "Boss" runs workflow commands on "Docs audit"',
    },
    {
      given: 'a subagent of the manager',
      run: { callerIsMainAgent: false },
      reason: null,
    },
    {
      given: 'a caller that is not a manager',
      run: { callerSessionId: 'row-w', targetSessionId: 'row-x' },
      reason: null,
    },
    {
      given: "another plugin's risky command",
      run: { command: 'chat.endSession', plugin: 'chat' },
      reason: null,
    },
  ])('$given', ({ run, reason }) => {
    const exemption = managerExemption({
      state: () => STATE,
      title: (rowId) => TITLES[rowId],
    });

    expect(exemption({ ...BASE_RUN, ...run })).toBe(reason);
  });
});
