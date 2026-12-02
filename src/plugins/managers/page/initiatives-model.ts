import { type Initiative, isOpenInitiative } from '../contract';

// An open initiative and the rows of the workers whose title is its owner.
export interface InitiativeEntry {
  initiative: Initiative;
  workerRowIds: readonly string[];
}

// A manager's initiatives as its hub shows them; a dropped one is in none.
export interface InitiativesModel {
  open: readonly InitiativeEntry[];
  parked: readonly Initiative[];
  done: readonly Initiative[];
}

// `initiatives` in ledger order, split by state, each open one with the rows of `workers` (the manager's own, in
// their order) whose title equals its owner.
export function initiativesModel(
  initiatives: readonly Initiative[],
  workers: readonly { rowId: string; title: string }[],
): InitiativesModel {
  const open = initiatives.filter(isOpenInitiative).map((initiative) => ({
    initiative,
    workerRowIds: workers
      .filter(
        (worker) =>
          initiative.owner !== null && worker.title === initiative.owner,
      )
      .map((worker) => worker.rowId),
  }));
  return {
    open,
    parked: initiatives.filter(({ state }) => state === 'parked'),
    done: initiatives.filter(({ state }) => state === 'done'),
  };
}
