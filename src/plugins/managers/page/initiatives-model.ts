import {
  type Initiative,
  type InitiativeWaitsKind,
  needsYou,
} from '../contract';

// Why a card needs the user: what it waits on, or `unrouted` for a capture the route gate gave up on.
export type NeedsYouReason = InitiativeWaitsKind | 'unrouted';

export interface NeedsYouEntry {
  initiative: Initiative;
  reason: NeedsYouReason;
}

// An open card that waits on nothing, with the rows of the manager's present workers linked to it, in link order.
export interface InProgressEntry {
  initiative: Initiative;
  workerRowIds: readonly string[];
}

// A manager's cards as its hub shows them, each in at most one bucket, every bucket in ledger order.
export interface InitiativesModel {
  needsYou: readonly NeedsYouEntry[];
  inProgress: readonly InProgressEntry[];
  atReset: readonly Initiative[];
  parked: readonly Initiative[];
  doneToday: readonly Initiative[];
}

// `initiatives` in ledger order, bucketed: what needs the user, the open work that waits on nothing with its workers
// among `workerRowIds` (the manager's own present rows), parked until the token reset, parked otherwise, and done at or
// after `since`. A captured card that is not unrouted, a dropped or moved one, and one done before `since` are in none.
export function initiativesModel(
  initiatives: readonly Initiative[],
  workerRowIds: readonly string[],
  since: number,
): InitiativesModel {
  const present = new Set(workerRowIds);
  const isParked = ({ state }: Initiative) => state === 'parked';
  return {
    needsYou: initiatives.flatMap((initiative) =>
      needsYou(initiative) && initiative.waits !== null
        ? [
            {
              initiative,
              reason: initiative.unrouted ? 'unrouted' : initiative.waits.kind,
            },
          ]
        : [],
    ),
    inProgress: initiatives
      .filter((initiative) => initiative.open && !needsYou(initiative))
      .map((initiative) => ({
        initiative,
        workerRowIds: initiative.rows.filter((rowId) => present.has(rowId)),
      })),
    atReset: initiatives.filter(
      (initiative) => isParked(initiative) && initiative.until === 'reset',
    ),
    parked: initiatives.filter(
      (initiative) => isParked(initiative) && initiative.until !== 'reset',
    ),
    doneToday: initiatives.filter(
      ({ state, closed }) =>
        state === 'done' && closed !== null && closed >= since,
    ),
  };
}

// The start of the local calendar day holding `now`.
export function localMidnightOf(now: number): number {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

// The start of the next local calendar day, built from the date parts so a DST day still lands on midnight.
export function nextLocalMidnightOf(now: number): number {
  const day = new Date(now);
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate() + 1,
  ).getTime();
}
