import type { EndedManager, ManagersState } from '../contract';

// Why a change was refused: the row names itself as its manager, the row is a manager and so cannot be a worker, the
// named manager is not one, or the named manager has no domain yet.
export type ManagersRefusal =
  | 'self'
  | 'is-a-manager'
  | 'not-a-manager'
  | 'domain-pending';

// `released` names a manager that ended in the change, with how many workers it let go.
export type ManagersOutcome =
  | {
      kind: 'changed';
      state: ManagersState;
      released: { managerId: string; workers: number } | null;
    }
  | { kind: 'same' }
  | { kind: 'refused'; refusal: ManagersRefusal };

// What a manager's close records beside what the state holds of it.
export type ManagerEnding = Pick<
  EndedManager,
  'title' | 'hostSessionId' | 'profile' | 'endedAt'
>;

// Why a takeover of an ended manager leaves one of its former workers be: its row is closed, it is a manager now, or
// it is linked to a manager.
export type FormerWorkerSkip = 'closed' | 'is-a-manager' | 'linked';

// How long an ended manager is kept.
export const ENDED_KEPT_MS = 30 * 24 * 60 * 60 * 1000;

const SAME: ManagersOutcome = { kind: 'same' };

function isManager(state: ManagersState, rowId: string): boolean {
  return Object.hasOwn(state.managers, rowId);
}

function isWorker(state: ManagersState, rowId: string): boolean {
  return Object.hasOwn(state.workers, rowId);
}

function isEnded(state: ManagersState, rowId: string): boolean {
  return Object.hasOwn(state.ended, rowId);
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
    ...state,
    workers: withoutEntries(state.workers, (workerId) => workerId === rowId),
  };
}

// The rows linked to the manager.
function workersOf(state: ManagersState, managerId: string): string[] {
  return Object.keys(state.workers).filter(
    (workerId) => state.workers[workerId] === managerId,
  );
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
  return changed(
    { ...state, managers, workers },
    { managerId, workers: releasedCount },
  );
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
    ...state,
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

// The row tagged as a manager with its switch off, detached from its own manager first.
function tagged(state: ManagersState, rowId: string): ManagersOutcome {
  const detached = unlinked(state, rowId);
  return changed({
    ...detached,
    managers: {
      ...detached.managers,
      [rowId]: { answersForms: false },
    },
  });
}

// Links the row to `managerId`, or detaches it for null; a manager `isDomainPending` names takes no new worker, and a
// detach is never refused for it.
export function attach(
  state: ManagersState,
  rowId: string,
  managerId: string | null,
  isDomainPending: (rowId: string) => boolean,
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
  if (isDomainPending(managerId)) {
    return refused('domain-pending');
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
    ...state,
    managers: {
      ...state.managers,
      [rowId]: { ...manager, answersForms: !manager.answersForms },
    },
  });
}

// Why a takeover of an ended manager leaves the former worker be, null when it re-links it; `isOpen` says whether
// the row is still open.
export function formerWorkerSkip(
  state: ManagersState,
  rowId: string,
  isOpen: (rowId: string) => boolean,
): FormerWorkerSkip | null {
  if (!isOpen(rowId)) {
    return 'closed';
  }
  if (isManager(state, rowId)) {
    return 'is-a-manager';
  }
  return isWorker(state, rowId) ? 'linked' : null;
}

// The manager `managerId` takes `fromId`'s answers switch in place of its own, and its workers.
// From a manager, every worker moves, and `fromId` stays a manager with no worker, so its close ends it releasing
// none. From an ended manager, each former worker `formerWorkerSkip` passes is linked, and the ended entry goes.
export function tookOver(
  state: ManagersState,
  managerId: string,
  fromId: string,
  isOpen: (rowId: string) => boolean,
): ManagersOutcome {
  if (managerId === fromId) {
    return refused('self');
  }
  if (!isManager(state, managerId)) {
    return refused('not-a-manager');
  }
  if (isManager(state, fromId)) {
    return tookOverManager(state, managerId, fromId);
  }
  return isEnded(state, fromId)
    ? tookOverEnded(state, managerId, fromId, isOpen)
    : refused('not-a-manager');
}

function tookOverManager(
  state: ManagersState,
  managerId: string,
  fromId: string,
): ManagersOutcome {
  const from = state.managers[fromId];
  const own = state.managers[managerId];
  const hasWorkersToMove = workerCount(state, fromId) > 0;
  const hasSameSwitch = own.answersForms === from.answersForms;
  if (!hasWorkersToMove && hasSameSwitch) {
    return SAME;
  }
  return changed({
    ...state,
    managers: {
      ...state.managers,
      [managerId]: { answersForms: from.answersForms },
    },
    workers: Object.fromEntries(
      Object.entries(state.workers).map(([workerId, linkedTo]) => [
        workerId,
        linkedTo === fromId ? managerId : linkedTo,
      ]),
    ),
  });
}

function tookOverEnded(
  state: ManagersState,
  managerId: string,
  endedId: string,
  isOpen: (rowId: string) => boolean,
): ManagersOutcome {
  const ended = state.ended[endedId];
  const relinked = ended.workers.filter(
    (workerId) => formerWorkerSkip(state, workerId, isOpen) === null,
  );
  return changed({
    ...state,
    managers: {
      ...state.managers,
      [managerId]: { answersForms: ended.answersForms },
    },
    workers: {
      ...state.workers,
      ...Object.fromEntries(relinked.map((workerId) => [workerId, managerId])),
    },
    ended: withoutEntries(state.ended, (id) => id === endedId),
  });
}

// How many workers the manager holds.
export function workerCount(state: ManagersState, managerId: string): number {
  return workersOf(state, managerId).length;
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

// A closed row: a manager ends as at its untag, first recorded as ended with `ending` and what the state holds of it
// unless `ending` is null; a worker loses its link.
export function rowClosed(
  state: ManagersState,
  rowId: string,
  ending: ManagerEnding | null,
): ManagersOutcome {
  if (!isManager(state, rowId)) {
    return isWorker(state, rowId) ? changed(unlinked(state, rowId)) : SAME;
  }
  if (ending === null) {
    return untagged(state, rowId);
  }
  const ended: EndedManager = {
    ...ending,
    ...state.managers[rowId],
    workers: workersOf(state, rowId),
  };
  return untagged(
    { ...state, ended: { ...state.ended, [rowId]: ended } },
    rowId,
  );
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
    state: { ...state, managers, workers },
    dropped: droppedManagers + droppedLinks,
  };
}

// The state without each ended manager that ended more than `ENDED_KEPT_MS` before `now`; `state` itself when none
// did.
export function withoutStaleEnded(
  state: ManagersState,
  now: number,
): ManagersState {
  const ended = withoutEntries(
    state.ended,
    (_rowId, { endedAt }) => Date.parse(endedAt) < now - ENDED_KEPT_MS,
  );
  const isPruned =
    Object.keys(ended).length !== Object.keys(state.ended).length;
  return isPruned ? { ...state, ended } : state;
}

// The state to publish: the demo's alone while a demo holds any, so the page shows no real manager beside it, else
// the real state.
export function publishedState(
  real: ManagersState,
  demo: ManagersState | null,
): ManagersState {
  return demo ?? real;
}

export function isHeld(state: ManagersState, rowId: string): boolean {
  return (
    Object.hasOwn(state.managers, rowId) || Object.hasOwn(state.workers, rowId)
  );
}

// Both states in one: a row the demo holds takes the demo's role and link and none of the real state's.
export function everyRowState(
  real: ManagersState,
  demo: ManagersState | null,
): ManagersState {
  if (demo === null) {
    return real;
  }
  const isDemoRow = (rowId: string): boolean => isHeld(demo, rowId);
  return {
    managers: {
      ...withoutEntries(real.managers, isDemoRow),
      ...demo.managers,
    },
    workers: { ...withoutEntries(real.workers, isDemoRow), ...demo.workers },
    ended: { ...real.ended, ...demo.ended },
  };
}
