import {
  type Initiative,
  type InitiativeWaitsKind,
  needsYou,
} from '../contract';

// An initiative that needs the user, and the rows of the workers whose title is its owner.
export interface InitiativeEntry {
  initiative: Initiative;
  workerRowIds: readonly string[];
}

// The initiatives that wait on the user for one kind of thing.
export interface InitiativeGroup {
  kind: InitiativeWaitsKind;
  entries: readonly InitiativeEntry[];
}

// A manager's initiatives as its hub shows them; an open one that waits on nothing, and a dropped one, are in none.
export interface InitiativesModel {
  groups: readonly InitiativeGroup[];
  parked: readonly Initiative[];
  done: readonly Initiative[];
}

const GROUP_ORDER: readonly InitiativeWaitsKind[] = [
  'answer',
  'review',
  'input',
];

// `initiatives` in ledger order: those that need the user grouped by what they wait on, a kind with none left out,
// each with the rows of `workers` (the manager's own, in their order) whose title equals its owner; then the parked
// and the done.
export function initiativesModel(
  initiatives: readonly Initiative[],
  workers: readonly { rowId: string; title: string }[],
): InitiativesModel {
  const waiting = initiatives.filter(needsYou);
  const groups = GROUP_ORDER.map((kind) => ({
    kind,
    entries: waiting
      .filter((initiative) => initiative.waits?.kind === kind)
      .map((initiative) => entryOf(initiative, workers)),
  })).filter(({ entries }) => entries.length > 0);
  return {
    groups,
    parked: initiatives.filter(({ state }) => state === 'parked'),
    done: initiatives.filter(({ state }) => state === 'done'),
  };
}

function entryOf(
  initiative: Initiative,
  workers: readonly { rowId: string; title: string }[],
): InitiativeEntry {
  return {
    initiative,
    workerRowIds: workers
      .filter(
        (worker) =>
          initiative.owner !== null && worker.title === initiative.owner,
      )
      .map((worker) => worker.rowId),
  };
}
