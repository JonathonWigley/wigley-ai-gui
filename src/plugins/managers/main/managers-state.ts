import type { ManagersState } from '../contract';

// Why a change was refused: the row names itself as its manager, the row is a manager and so cannot be a worker, or
// the named manager is not one.
export type ManagersRefusal = 'self' | 'is-a-manager' | 'not-a-manager';

// `released` names a manager that ended in the change, with how many workers it let go.
export type ManagersOutcome =
  | {
      kind: 'changed';
      state: ManagersState;
      released: { managerId: string; workers: number } | null;
    }
  | { kind: 'same' }
  | { kind: 'refused'; refusal: ManagersRefusal };

const SAME: ManagersOutcome = { kind: 'same' };

function isManager(state: ManagersState, rowId: string): boolean {
  return Object.hasOwn(state.managers, rowId);
}

function isWorker(state: ManagersState, rowId: string): boolean {
  return Object.hasOwn(state.workers, rowId);
}

function withoutEntries<V>(
  record: Record<string, V>,
  drops: (key: string, value: V) => boolean,
): Record<string, V> {
  return Object.fromEntries(
    Object.entries(record).filter(([key, value]) => !drops(key, value)),
  );
}

function changed(
  state: ManagersState,
  released: { managerId: string; workers: number } | null = null,
): ManagersOutcome {
  return { kind: 'changed', state, released };
}

function refused(refusal: ManagersRefusal): ManagersOutcome {
  return { kind: 'refused', refusal };
}

// The state without the worker row's link.
function unlinked(state: ManagersState, rowId: string): ManagersState {
  return {
    managers: state.managers,
    workers: withoutEntries(state.workers, (workerId) => workerId === rowId),
  };
}

// The manager gone with every link to it, released with the count of those links.
function untagged(state: ManagersState, managerId: string): ManagersOutcome {
  const workers = withoutEntries(
    state.workers,
    (_workerId, linkedTo) => linkedTo === managerId,
  );
  const managers = withoutEntries(state.managers, (id) => id === managerId);
  const releasedCount =
    Object.keys(state.workers).length - Object.keys(workers).length;
  return changed({ managers, workers }, { managerId, workers: releasedCount });
}

function linked(
  state: ManagersState,
  rowId: string,
  managerId: string,
): ManagersOutcome {
  const isLinkedAlready =
    isWorker(state, rowId) && state.workers[rowId] === managerId;
  if (isLinkedAlready) {
    return SAME;
  }
  return changed({
    managers: state.managers,
    workers: { ...state.workers, [rowId]: managerId },
  });
}

// The record the row's role asks for: the row is a manager exactly while its role is `managerRole`, so it is tagged
// or untagged when the two disagree.
export function roleApplied(
  state: ManagersState,
  rowId: string,
  role: string | null,
  managerRole: string,
): ManagersOutcome {
  const isManagerRole = role === managerRole;
  if (isManagerRole === isManager(state, rowId)) {
    return SAME;
  }
  return isManagerRole ? tagged(state, rowId) : untagged(state, rowId);
}

// What the reconcile does with a row: a manager saved with no role, from before roles, keeps its record and takes
// `managerRole` (`takes-role`); every other row's record follows its role.
export function reconciled(
  state: ManagersState,
  rowId: string,
  role: string | null,
  managerRole: string,
): ManagersOutcome | { kind: 'takes-role' } {
  if (role === null && isManager(state, rowId)) {
    return { kind: 'takes-role' };
  }
  return roleApplied(state, rowId, role, managerRole);
}

// The row tagged as a manager with its switch off and no worker rules, detached from its own manager first.
function tagged(state: ManagersState, rowId: string): ManagersOutcome {
  const detached = unlinked(state, rowId);
  return changed({
    managers: {
      ...detached.managers,
      [rowId]: { answersForms: false, workerRules: '' },
    },
    workers: detached.workers,
  });
}

// Links the row to `managerId`, or detaches it for null.
export function attach(
  state: ManagersState,
  rowId: string,
  managerId: string | null,
): ManagersOutcome {
  if (rowId === managerId) {
    return refused('self');
  }
  if (isManager(state, rowId)) {
    return refused('is-a-manager');
  }
  if (managerId === null) {
    return isWorker(state, rowId) ? changed(unlinked(state, rowId)) : SAME;
  }
  if (!isManager(state, managerId)) {
    return refused('not-a-manager');
  }
  return linked(state, rowId, managerId);
}

export function toggleAnswers(
  state: ManagersState,
  rowId: string,
): ManagersOutcome {
  if (!isManager(state, rowId)) {
    return refused('not-a-manager');
  }
  const manager = state.managers[rowId];
  return changed({
    managers: {
      ...state.managers,
      [rowId]: { ...manager, answersForms: !manager.answersForms },
    },
    workers: state.workers,
  });
}

// Sets the rules the manager's workers carry at each process start; `''` clears them.
export function setWorkerRules(
  state: ManagersState,
  managerId: string,
  rules: string,
): ManagersOutcome {
  if (!isManager(state, managerId)) {
    return refused('not-a-manager');
  }
  const manager = state.managers[managerId];
  if (manager.workerRules === rules) {
    return SAME;
  }
  return changed({
    managers: {
      ...state.managers,
      [managerId]: { ...manager, workerRules: rules },
    },
    workers: state.workers,
  });
}

// The manager `managerId` takes every worker of `fromId`, and its answers switch and worker rules in place of its own;
// `fromId` stays a manager with no worker, so its close ends it releasing none.
export function tookOver(
  state: ManagersState,
  managerId: string,
  fromId: string,
): ManagersOutcome {
  if (managerId === fromId) {
    return refused('self');
  }
  if (!isManager(state, managerId) || !isManager(state, fromId)) {
    return refused('not-a-manager');
  }
  const from = state.managers[fromId];
  const own = state.managers[managerId];
  const hasWorkersToMove = workerCount(state, fromId) > 0;
  const hasSameSwitchAndRules =
    own.answersForms === from.answersForms &&
    own.workerRules === from.workerRules;
  if (!hasWorkersToMove && hasSameSwitchAndRules) {
    return SAME;
  }
  return changed({
    managers: {
      ...state.managers,
      [managerId]: {
        answersForms: from.answersForms,
        workerRules: from.workerRules,
      },
    },
    workers: Object.fromEntries(
      Object.entries(state.workers).map(([workerId, linkedTo]) => [
        workerId,
        linkedTo === fromId ? managerId : linkedTo,
      ]),
    ),
  });
}

// How many workers the manager holds.
export function workerCount(state: ManagersState, managerId: string): number {
  return Object.values(state.workers).filter(
    (linkedTo) => linkedTo === managerId,
  ).length;
}

// Whether a launch links the row to its starter: the starter is a manager and the row is not one.
function isLinkableLaunch(
  state: ManagersState,
  rowId: string,
  startedBy: string,
): boolean {
  return isManager(state, startedBy) && !isManager(state, rowId);
}

// A row a session started: linked to its starter when the starter is a manager and the row is not one.
export function launched(
  state: ManagersState,
  rowId: string,
  startedBy: string,
): ManagersOutcome {
  return isLinkableLaunch(state, rowId, startedBy)
    ? linked(state, rowId, startedBy)
    : SAME;
}

// The manager a row reports to at a process start: its linked manager, else the starter `launched` would link it to,
// for a launch's first start before that link lands, else null.
export function managerAtStart(
  state: ManagersState,
  rowId: string,
  startedBy: string | null,
): string | null {
  if (isWorker(state, rowId)) {
    return state.workers[rowId];
  }
  const isUnlinkedLaunch =
    startedBy !== null && isLinkableLaunch(state, rowId, startedBy);
  return isUnlinkedLaunch ? startedBy : null;
}

// A closed row: a manager ends as at its untag, a worker loses its link.
export function rowClosed(
  state: ManagersState,
  rowId: string,
): ManagersOutcome {
  if (isManager(state, rowId)) {
    return untagged(state, rowId);
  }
  return isWorker(state, rowId) ? changed(unlinked(state, rowId)) : SAME;
}

// Drops each manager whose row is gone, with its links, and each link whose worker row is gone; `dropped` counts the
// managers and links removed.
export function keepRows(
  state: ManagersState,
  isLive: (rowId: string) => boolean,
): { state: ManagersState; dropped: number } {
  const managers = withoutEntries(
    state.managers,
    (managerId) => !isLive(managerId),
  );
  const workers = withoutEntries(
    state.workers,
    (workerId, managerId) =>
      !isLive(workerId) || !Object.hasOwn(managers, managerId),
  );
  const droppedManagers =
    Object.keys(state.managers).length - Object.keys(managers).length;
  const droppedLinks =
    Object.keys(state.workers).length - Object.keys(workers).length;
  return {
    state: { managers, workers },
    dropped: droppedManagers + droppedLinks,
  };
}

// The state to publish: the demo's alone while a demo holds any, so the page shows no real manager beside it, else
// the real state.
export function publishedState(
  real: ManagersState,
  demo: ManagersState | null,
): ManagersState {
  return demo ?? real;
}
