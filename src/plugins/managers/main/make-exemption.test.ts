import { describe, expect, it } from 'vitest';
import type { WorkflowDecl } from '../../../contracts/contributions';
import type { KeyedSlotReader } from '../../../contracts/state';
import type { RiskyRun } from '../../agent-commands/contract';
import type { DeclaredWorkflow, SessionFlow } from '../../workflow/contract';
import type { ManagersState } from '../contract';
import { makeExemption } from './make-exemption';

// Manager `row-m` with worker `row-w`, manager `row-m2` with worker `row-w2`.
const STATE: ManagersState = {
  managers: {
    'row-m': { answersForms: false, workerRules: '' },
    'row-m2': { answersForms: false, workerRules: '' },
  },
  workers: { 'row-w': 'row-m', 'row-w2': 'row-m2' },
};

const TITLES: Record<string, string> = {
  'row-m': 'Boss',
  'row-w': 'Docs audit',
};

// Workflow `p:large`: stage `planReady` runs `clearAndMake` on its own, stage `featureRun` runs nothing.
const LARGE: DeclaredWorkflow = {
  id: 'p:large',
  pluginName: 'p',
  planFormat: null,
  decl: {
    stages: [
      { id: 'planReady', auto: 'clearAndMake' },
      { id: 'featureRun' },
    ],
  } as unknown as WorkflowDecl,
};

// The manager's main agent running the stage's `auto` action on its own worker.
const BASE_RUN: RiskyRun = {
  command: 'workflow.p-large-clearAndMake',
  plugin: 'workflow',
  callerSessionId: 'row-m',
  callerIsMainAgent: true,
  targetSessionId: 'row-w',
  arg: undefined,
};

function keyedReader<V>(values: Record<string, V>): KeyedSlotReader<V> {
  return {
    get: (key) => values[key],
    all: () => new Map(Object.entries(values)),
    on: () => ({ dispose: () => undefined }),
  };
}

function flowAt(stage: string): SessionFlow {
  return { workflow: 'p:large', stage } as SessionFlow;
}

describe('makeExemption', () => {
  // Breaks if any one condition is dropped: the main agent, the caller's own worker, the worker's flow, its declared
  // workflow, the stage's `auto` action, or the command's plugin.
  it.each<{
    given: string;
    run?: Partial<RiskyRun>;
    // `row-w`'s stage; null for no flow. `row-w2` sits at `planReady`.
    stage?: string | null;
    notDeclared?: true;
    reason: string | null;
  }>([
    {
      given: "the manager's main agent on its worker's stage action",
      reason:
        'manager "Boss" runs the clearAndMake action of its worker "Docs audit" at stage planReady',
    },
    {
      given: 'a subagent of the manager',
      run: { callerIsMainAgent: false },
      reason: null,
    },
    { given: 'no target', run: { targetSessionId: null }, reason: null },
    {
      given: 'another manager',
      run: { callerSessionId: 'row-m2' },
      reason: null,
    },
    {
      given: "another manager's worker",
      run: { targetSessionId: 'row-w2' },
      reason: null,
    },
    {
      given: 'a caller that is no manager',
      run: { callerSessionId: 'row-w' },
      reason: null,
    },
    { given: 'a stage with no auto action', stage: 'featureRun', reason: null },
    { given: 'a worker with no flow', stage: null, reason: null },
    { given: 'a workflow not declared', notDeclared: true, reason: null },
    {
      given: "another of the workflow's actions",
      run: { command: 'workflow.p-large-resumeMake' },
      reason: null,
    },
    {
      given: "the same command id of another plugin",
      run: { plugin: 'docs' },
      reason: null,
    },
  ])('makeExemption_Conditions: $given', ({ run, stage, notDeclared, reason }) => {
    const workerStage = stage === undefined ? 'planReady' : stage;
    const flows: Record<string, SessionFlow> = {
      'row-w2': flowAt('planReady'),
    };
    if (workerStage !== null) {
      flows['row-w'] = flowAt(workerStage);
    }
    const exemption = makeExemption({
      state: () => STATE,
      flows: keyedReader(flows),
      declared: keyedReader(
        notDeclared === true ? {} : { [LARGE.id]: LARGE },
      ),
      title: (rowId) => TITLES[rowId] ?? rowId,
    });

    expect(exemption({ ...BASE_RUN, ...run })).toBe(reason);
  });
});
