import { describe, expect, it } from 'vitest';
import type { SessionControl } from '../../../contracts/agent';
import type { KeyedSlotReader } from '../../../contracts/state';
import type { ManagersState } from '../contract';
import type { ModelAndEffort } from './manager-controls';
import {
  setManagerModel,
  setWorkerModel,
  type SetWorkerModelArg,
} from './set-worker-model';

function control(id: string, role: string, values: string[]): SessionControl {
  return {
    id,
    label: id,
    role,
    value: null,
    choices: values.map((value) => ({ value, label: value })),
  };
}

const CONTROLS = [
  control('model', 'model', ['opus', 'sonnet']),
  control('effort', 'effort', ['low', 'medium']),
];

const STATE = {
  workers: { 'row-w': 'row-m', 'row-x': 'row-other' },
} as unknown as ManagersState;

function controlsReader(
  list: SessionControl[] | undefined,
): KeyedSlotReader<SessionControl[]> {
  const values = new Map<string, SessionControl[]>();
  if (list !== undefined) {
    values.set('row-w', list);
  }
  return {
    get: (key) => values.get(key),
    all: () => values,
    on: () => ({ dispose: () => undefined }),
  };
}

describe('setWorkerModel', () => {
  // Breaks if a manager can set another manager's worker, a typo reaches the picker, or a blank value is picked.
  it.each<{
    given: string;
    arg: Partial<SetWorkerModelArg>;
    caller?: string | null;
    // The worker's controls; CONTROLS when absent, none held when null.
    controls?: SessionControl[] | null;
    // Whether chat holds the worker; true when absent.
    isHeld?: boolean;
    set?: ModelAndEffort;
    error?: string;
  }>([
    {
      given: 'a model and effort of its picker',
      arg: { model: 'sonnet', effort: 'medium' },
      set: { model: 'sonnet', effort: 'medium' },
    },
    {
      given: 'a model alone, padded',
      arg: { model: ' sonnet ' },
      set: { model: 'sonnet', effort: '' },
    },
    {
      given: 'controls not come yet',
      arg: { model: 'anything' },
      controls: null,
      set: { model: 'anything', effort: '' },
    },
    {
      given: 'a new model with an effort, checked at the apply',
      arg: { model: 'opus', effort: 'max' },
      set: { model: 'opus', effort: 'max' },
    },
    {
      given: 'a worker chat does not hold, its controls unknown',
      arg: { model: 'sonnet' },
      controls: null,
      isHeld: false,
      error: 'row-w is not run by the app and its settings are not known',
    },
    {
      given: 'no caller',
      arg: { model: 'sonnet' },
      caller: null,
      error: "run it from a manager's session",
    },
    {
      given: "another manager's worker",
      arg: { worker: 'row-x', model: 'sonnet' },
      error: 'row-x is not a worker of this manager',
    },
    {
      given: 'neither value',
      arg: {},
      error: 'name a model or an effort',
    },
    {
      given: 'a model its picker lacks',
      arg: { model: 'gpt' },
      error: 'unknown model "gpt". Choices: opus, sonnet.',
    },
    {
      given: 'an effort on a harness with no effort setting',
      arg: { effort: 'low' },
      controls: [CONTROLS[0]],
      error: 'row-w has no effort setting',
    },
  ])('setWorkerModel_ChecksThenSets: $given', (row) => {
    const sets: [string, ModelAndEffort][] = [];
    const run = () =>
      setWorkerModel(
        {
          state: () => STATE,
          controls: controlsReader(
            row.controls === null ? undefined : (row.controls ?? CONTROLS),
          ),
          isHeld: () => row.isHeld ?? true,
          set: (rowId, values) => sets.push([rowId, values]),
        },
        {
          arg: { worker: 'row-w', model: '', effort: '', ...row.arg },
          ...(row.caller === null
            ? {}
            : { callerSessionId: row.caller ?? 'row-m' }),
        },
      );

    if (row.error !== undefined) {
      expect(run).toThrow(row.error);
      expect(sets).toEqual([]);
      return;
    }
    run();
    expect(sets).toEqual([['row-w', row.set]]);
  });
});

describe('setManagerModel', () => {
  const MANAGERS_STATE = {
    managers: { 'row-w': { answersForms: false } },
    workers: {},
  } as unknown as ManagersState;

  // Breaks if a non-manager row takes a manager pick, a caller is required, or a typo reaches the picker.
  it.each<{
    given: string;
    manager: string;
    model: string;
    set?: ModelAndEffort;
    error?: string;
  }>([
    {
      given: 'a manager row and a model of its picker',
      manager: 'row-w',
      model: 'opus',
      set: { model: 'opus', effort: 'low' },
    },
    {
      given: 'a row that is no manager',
      manager: 'row-x',
      model: 'opus',
      error: 'managers.setManagerModel: row-x is not a manager',
    },
    {
      given: 'a model its picker lacks',
      manager: 'row-w',
      model: 'gpt',
      error: 'unknown model "gpt". Choices: opus, sonnet.',
    },
  ])('setManagerModel_ChecksThenSets: $given', (row) => {
    const sets: [string, ModelAndEffort][] = [];
    const run = () =>
      setManagerModel(
        {
          state: () => MANAGERS_STATE,
          controls: controlsReader(CONTROLS),
          isHeld: () => true,
          set: (rowId, values) => sets.push([rowId, values]),
        },
        { arg: { manager: row.manager, model: row.model, effort: 'low' } },
      );

    if (row.error !== undefined) {
      expect(run).toThrow(row.error);
      expect(sets).toEqual([]);
      return;
    }
    run();
    expect(sets).toEqual([[row.manager, row.set]]);
  });
});
