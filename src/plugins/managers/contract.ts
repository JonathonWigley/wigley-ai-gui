import type { ChannelShape, EventShape } from '../../contracts/plugin';
import type { SlotKey } from '../../contracts/state';

// Every manager and every link, by app row id. `managers` holds each manager row with its answers switch and the
// rules its workers carry at each process start (`''` for none); `workers` maps a worker row to its manager's row. A
// manager is never a worker, and every `workers` value is a key of `managers`.
export interface ManagersState {
  managers: Record<string, { answersForms: boolean; workerRules: string }>;
  workers: Record<string, string>;
}

export const EMPTY_MANAGERS_STATE: ManagersState = {
  managers: {},
  workers: {},
};

// The managers and links main holds now, written at start, once `managers.json` is read, and after each change.
export const managersStateSlot: SlotKey<ManagersState, 'main', 'managers'> = {
  id: 'managers.state',
  process: 'main',
  kind: 'value',
};

// A manager that ended, by the user's untag or the close of its row, with the title its row last had and how many
// workers it let go.
export interface ManagersReleased {
  managerId: string;
  managerTitle: string;
  workers: number;
}

// A linked worker whose row closed, with its manager's row and the title that row has at the close.
export interface ManagersWorkerClosed {
  workerRowId: string;
  managerRowId: string;
  managerTitle: string;
}

// `released`: a manager ended, emitted once per end, also when it released no worker.
export interface ManagersMainEvents extends EventShape {
  released: ManagersReleased;
  // A linked worker's row closed: emitted once per close, before its link is dropped from `managers.state`; never on
  // a detach, an untag or a manager's close.
  workerClosed: ManagersWorkerClosed;
}

// Each invoke acts on a row in `sessions.rows` and rejects with the reason in words when it refuses. `toggleManager`
// tags the row as a manager, detaching it from its own manager first, or untags it, releasing its workers.
// `attach` links the row to the manager `managerId`, or detaches it for null. `toggleAnswers` flips a manager's
// answers switch. `released` tells the page each manager that ended, as the main event does.
export interface ManagersChannel extends ChannelShape {
  invoke: {
    toggleManager(rowId: string): Promise<void>;
    attach(rowId: string, managerId: string | null): Promise<void>;
    toggleAnswers(rowId: string): Promise<void>;
  };
  messages: { released: ManagersReleased };
}
