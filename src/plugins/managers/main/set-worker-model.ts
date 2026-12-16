import { CONTROL_ROLES, type SessionControl } from '../../../contracts/agent';
import type { KeyedSlotReader } from '../../../contracts/state';
import type { ManagersState } from '../contract';
import type { ModelAndEffort } from './manager-controls';

export const SET_WORKER_MODEL_COMMAND = 'managers.setWorkerModel';
export const SET_MANAGER_MODEL_COMMAND = 'managers.setManagerModel';

// `model` and `effort` are values of the worker's own pickers; `''` leaves that one as it is.
export interface SetWorkerModelArg {
  worker: string;
  model: string;
  effort: string;
}

// The same values for a manager row.
export interface SetManagerModelArg {
  manager: string;
  model: string;
  effort: string;
}

export interface SetWorkerModelDeps {
  // The real managers state; a demo link is not in it.
  state(): ManagersState;
  controls: KeyedSlotReader<SessionControl[]>;
  // Whether chat holds the row, so its controls come once its process starts.
  isHeld(rowId: string): boolean;
  // Picks the values on the row, once its turn ends and its controls come.
  set(rowId: string, values: ModelAndEffort): void;
}

const ROLES = [
  { arg: 'model', role: CONTROL_ROLES.model },
  { arg: 'effort', role: CONTROL_ROLES.effort },
] as const;

// Checks the values against the row's controls and picks them, naming `command` in each refusal.
function pickValues(
  deps: SetWorkerModelDeps,
  command: string,
  rowId: string,
  arg: { model: string; effort: string },
): void {
  const values: ModelAndEffort = {
    model: arg.model.trim(),
    effort: arg.effort.trim(),
  };
  if (values.model === '' && values.effort === '') {
    throw new Error(`${command}: name a model or an effort`);
  }
  const controls = deps.controls.get(rowId) ?? [];
  if (controls.length === 0 && !deps.isHeld(rowId)) {
    throw new Error(
      `${command}: ${rowId} is not run by the app and its settings are not known`,
    );
  }
  if (controls.length > 0) {
    for (const { arg: name, role } of ROLES) {
      const value = values[name];
      // A model change can change which effort values hold.
      const isCheckedAtApply = name === 'effort' && values.model !== '';
      if (value === '' || isCheckedAtApply) {
        continue;
      }
      const control = controls.find((candidate) => candidate.role === role);
      if (control === undefined) {
        throw new Error(`${command}: ${rowId} has no ${name} setting`);
      }
      const choices = control.choices.map((choice) => choice.value);
      if (!choices.includes(value)) {
        throw new Error(
          `${command}: unknown ${name} "${value}". Choices: ${choices.join(', ')}.`,
        );
      }
    }
  }
  deps.set(rowId, values);
}

// Sets the model and effort of the caller manager's own worker, as the user's pick in the worker's chat picker does:
// at once when it is idle, else when its turn ends. Throws, setting nothing, when the caller is not the worker's
// manager, when both values are blank, when chat neither holds the worker nor knows its controls, or when its controls
// are known and one value is no choice of its control or its harness has no such control; a worker whose controls have
// not come yet takes the values when they do. An effort named with a new model is checked at the apply, against the
// new model's choices, as the tag's is.
export function setWorkerModel(
  deps: SetWorkerModelDeps,
  run: { arg: SetWorkerModelArg; callerSessionId?: string },
): void {
  const { arg, callerSessionId } = run;
  if (callerSessionId === undefined) {
    throw new Error(
      `${SET_WORKER_MODEL_COMMAND}: run it from a manager's session`,
    );
  }
  if (deps.state().workers[arg.worker] !== callerSessionId) {
    throw new Error(
      `${SET_WORKER_MODEL_COMMAND}: ${arg.worker} is not a worker of this manager`,
    );
  }
  pickValues(deps, SET_WORKER_MODEL_COMMAND, arg.worker, arg);
}

// Sets the model and effort of the manager row `arg.manager` the same way, from any caller: a manager's model is the
// user's call, so no caller check holds. Throws, setting nothing, when the row is not a manager, and on each refusal
// `setWorkerModel` names.
export function setManagerModel(
  deps: SetWorkerModelDeps,
  run: { arg: SetManagerModelArg },
): void {
  const { arg } = run;
  if (deps.state().managers[arg.manager] === undefined) {
    throw new Error(
      `${SET_MANAGER_MODEL_COMMAND}: ${arg.manager} is not a manager`,
    );
  }
  pickValues(deps, SET_MANAGER_MODEL_COMMAND, arg.manager, arg);
}
