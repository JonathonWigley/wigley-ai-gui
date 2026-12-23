import {
  type Initiative,
  type InitiativeWaits,
  type InitiativeWaitsKind,
  isUnroutedWaits,
  needsYou,
} from '../contract';

// Why a card needs the user: what it waits on, or `unrouted` for a capture the route gate gave up on.
export type NeedsYouReason = InitiativeWaitsKind | 'unrouted';

// One entry of a card's `waits` with the reason it shows.
export interface NeedsYouReasonEntry {
  reason: NeedsYouReason;
  waits: InitiativeWaits;
}

// A card that needs the user, with one reason entry per entry of its `waits`, in that list's order.
export interface NeedsYouEntry {
  initiative: Initiative;
  reasons: readonly NeedsYouReasonEntry[];
}

// An open card that waits on nothing and has a present linked session, with the newest one's row.
export interface InProgressEntry {
  initiative: Initiative;
  workerRowId: string;
}

// A manager's cards as its hub shows them, each in at most one bucket, every bucket but `next` in ledger order.
export interface InitiativesModel {
  needsYou: readonly NeedsYouEntry[];
  inProgress: readonly InProgressEntry[];
  next: readonly Initiative[];
  doneToday: readonly Initiative[];
}

// `initiatives` bucketed: what needs the user, the open work that waits on nothing and has a session among
// `workerRowIds` (the manager's own present rows), what starts next at `now`, and what was done at or after `since`. A
// parked card, a duty before it is due, a captured card that is not unrouted, a dropped or moved one, and one done
// before `since` are in none.
export function initiativesModel(
  initiatives: readonly Initiative[],
  workerRowIds: readonly string[],
  since: number,
  now: number,
): InitiativesModel {
  const present = new Set(workerRowIds);
  const working = initiatives.filter(
    (initiative) => initiative.open && !needsYou(initiative),
  );
  const newestRowOf = ({ rows }: Initiative) =>
    rows.findLast((rowId) => present.has(rowId));
  return {
    needsYou: initiatives.flatMap((initiative) =>
      needsYou(initiative)
        ? [
            {
              initiative,
              reasons: initiative.waits.map((waits) => ({
                reason: reasonOf(initiative, waits),
                waits,
              })),
            },
          ]
        : [],
    ),
    inProgress: working.flatMap((initiative) => {
      const workerRowId = newestRowOf(initiative);
      return workerRowId === undefined ? [] : [{ initiative, workerRowId }];
    }),
    next: working
      .filter(
        (initiative) =>
          newestRowOf(initiative) === undefined && startsNext(initiative, now),
      )
      .toSorted(byNextOrder),
    doneToday: initiatives.filter(
      ({ state, closed }) =>
        state === 'done' && closed !== null && closed >= since,
    ),
  };
}

const NEXT_ROUTES = ['worker', 'follow-up', 'research', 'amend', 'correction'];

function isDue({ route, due }: Initiative, now: number): boolean {
  return route === 'duty' && due !== null && Date.parse(due) <= now;
}

// A relayed card the user picked for now: relay offers it, and the pick routes it.
function isPickedRelay({ route, state }: Initiative): boolean {
  return route === 'relay' && (state === 'routed' || state === 'in progress');
}

// Whether a card no session holds is work that starts next: a listed route's, a picked relay, or a duty once it is due.
function startsNext(initiative: Initiative, now: number): boolean {
  const { ask, route } = initiative;
  const isListed = route !== null && NEXT_ROUTES.includes(route);
  return (
    ask === null &&
    (isListed || isPickedRelay(initiative) || isDue(initiative, now))
  );
}

// Due duties first, then by rank, an unranked card last, then by id number.
function byNextOrder(a: Initiative, b: Initiative): number {
  const placeOf = ({ route, rank }: Initiative) =>
    route === 'duty' ? 0 : (rank ?? Number.MAX_SAFE_INTEGER);
  const numberOf = ({ id }: Initiative) =>
    Number(id.slice(id.lastIndexOf('/I') + 2));
  return placeOf(a) - placeOf(b) || numberOf(a) - numberOf(b);
}

// `unrouted` for an unrouted card's route gate mark, else the entry's kind.
function reasonOf(
  initiative: Initiative,
  waits: InitiativeWaits,
): NeedsYouReason {
  return initiative.unrouted && isUnroutedWaits(waits)
    ? 'unrouted'
    : waits.kind;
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
