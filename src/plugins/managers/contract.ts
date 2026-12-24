import type { ChannelShape, EventShape } from '../../contracts/plugin';
import type { KeyedSlotKey, SlotKey } from '../../contracts/state';
import type { HeldRound } from '../forms/contract';

// A manager whose row closed, as it was at the close: the title its row showed, its host session id and profile
// (null where none was known), its answers switch and the rows of the workers it held. `endedAt` is the close's ISO
// time.
export interface EndedManager {
  title: string;
  hostSessionId: string | null;
  profile: string | null;
  answersForms: boolean;
  workers: string[];
  endedAt: string;
}

// Every manager and every link, by app row id. `managers` holds each manager row with its answers switch; `workers`
// maps a worker row to its manager's row. A manager is never a worker, and every `workers` value is a key of
// `managers`. `ended` holds each manager whose row closed in the last 30 days, by that row's id, until a takeover
// consumes it; an untag or a takeover's close of an open manager records none.
export interface ManagersState {
  managers: Record<string, { answersForms: boolean }>;
  workers: Record<string, string>;
  ended: Record<string, EndedManager>;
}

export const EMPTY_MANAGERS_STATE: ManagersState = {
  managers: {},
  workers: {},
  ended: {},
};

// The tool a manager's main agent calls to tell the user, in its own chat, that work they asked for finished.
export const TELL_USER = 'tell_user';

// The title of the one manager the self-test's stand-in domain names: a manager row takes workers in a self-test only
// under it, so a script that attaches one launches its manager with this first message, and closes it after.
export const SELF_TEST_MANAGER_TITLE = 'managers self-test boss';

// The managers, links and ended managers main holds now, written at start, once `managers.json` is read, and after
// each change.
export const managersStateSlot: SlotKey<ManagersState, 'main', 'managers'> = {
  id: 'managers.state',
  process: 'main',
  kind: 'value',
};

// Every manager and link, the real ones and, while a demo runs, the demo's beside them, for a main part that judges a
// row whichever holds it.
export const managersEveryRowSlot: SlotKey<ManagersState, 'main', 'managers'> =
  {
    id: 'managers.everyRow',
    process: 'main',
    kind: 'value',
  };

// A card on the board: one item of an intake ledger, `<ledger>/I<n>` (`managers/I29`).
export type CardId = string;

const CARD_ID = /^(?<ledger>[^/\s]+)\/(?<id>I\d+)$/;

export function cardIdOf(ledger: string, id: string): CardId {
  return `${ledger}/${id}`;
}

// The ledger and item id of `card`; null for anything not `<ledger>/I<n>`, the ledger holding no `/` and no whitespace.
export function cardRefOf(card: CardId): { ledger: string; id: string } | null {
  const groups = CARD_ID.exec(card)?.groups;
  return groups === undefined ? null : { ledger: groups.ledger, id: groups.id };
}

// The waits kinds a ledger item may carry, in the order intake lists them.
export const INITIATIVE_WAITS_KINDS = [
  'answer',
  'review',
  'input',
  'install',
  'owed',
  'pick',
] as const;
export type InitiativeWaitsKind = (typeof INITIATIVE_WAITS_KINDS)[number];

// What an initiative waits on from the user, with a short line of what is owed, null when the ledger gives none.
export interface InitiativeWaits {
  kind: InitiativeWaitsKind;
  text: string | null;
}

// One waits entry of a card, as the reader gives it back.
export type CardWaits = InitiativeWaits;

// The waits kinds the app sets and clears itself; intake sets `install` through the install card and `pick` through
// relay.
export const HELD_WAITS_KINDS = ['answer', 'review', 'input'] as const;
export type HeldWaitsKind = (typeof HELD_WAITS_KINDS)[number];

export function isHeldWaitsKind(kind: string): kind is HeldWaitsKind {
  return (HELD_WAITS_KINDS as readonly string[]).includes(kind);
}

// The text that starts the `answer` wait intake sets for a changed or disproved verdict (`verdict disproved: keep,
// re-scope or drop`) and clears for a confirmed one: that entry is intake's, never one the app clears as a stray.
const VERDICT_WAITS_PREFIX = 'verdict ';

export function isVerdictWaits(waits: InitiativeWaits): boolean {
  return (
    waits.kind === 'answer' &&
    waits.text !== null &&
    waits.text.startsWith(VERDICT_WAITS_PREFIX)
  );
}

// A waits entry of a kind the app holds.
export interface HeldWaits {
  kind: HeldWaitsKind;
  text: string | null;
}

// One write the app makes to a card through the intake tool. An `install` move's `card` is the source card: the new
// install card opens in its ledger, its source naming that card. A `waits` move sets one kind's entry and a
// `clearWaits` move clears one kind's, each leaving the card's other kinds as they are.
export type CardMove = { card: CardId } & (
  | { kind: 'start' }
  | { kind: 'waits'; waits: HeldWaits }
  | { kind: 'clearWaits'; clears: HeldWaitsKind }
  | { kind: 'close'; evidence: string; cause: 'result' | 'installed' }
  | { kind: 'link'; row: string }
  | { kind: 'unlink'; row: string; stopped: string | null }
  | { kind: 'plan'; folder: string | null }
  | { kind: 'install'; text: string }
  | { kind: 'verdict'; verdict: CardVerdict }
);

// What a proof, measurement or trial found about a card's estimate or claim.
export const VERDICT_KINDS = ['confirmed', 'changed', 'disproved'] as const;
export type VerdictKind = (typeof VERDICT_KINDS)[number];

export function isVerdictKind(word: unknown): word is VerdictKind {
  return (VERDICT_KINDS as readonly unknown[]).includes(word);
}

// A verdict as the app writes it: `measured` the measured value and `source` the report that measured it, one line
// each.
export interface CardVerdict {
  kind: VerdictKind;
  measured: string;
  source: string;
}

// A verdict as the ledger holds it, `at` the epoch ms intake recorded it.
export interface InitiativeVerdict extends CardVerdict {
  at: number;
}

// Where a relayed card came from: its ledger, the source card and the user's own words.
export interface InitiativeOrigin {
  ledger: string;
  id: CardId;
  words: string;
}

// The start of the waits text the route gate writes on a captured card it gave up routing.
export const UNROUTED_PREFIX = 'Unrouted';

// What the route gate marks a captured card waiting on once it gave up routing it.
export const UNROUTED_WAITS: HeldWaits = {
  kind: 'input',
  text: `${UNROUTED_PREFIX}: your manager has not sorted this message yet`,
};

// Whether `waits` is the route gate's unrouted mark: `input` with a text starting `UNROUTED_PREFIX`.
export function isUnroutedWaits(waits: InitiativeWaits): boolean {
  return (
    waits.kind === 'input' && waits.text?.startsWith(UNROUTED_PREFIX) === true
  );
}

// Whether intake calls an item in `state` open: new, routed, in progress and offered.
export function isOpenState(state: Initiative['state']): boolean {
  return (
    state === 'new' ||
    state === 'routed' ||
    state === 'in progress' ||
    state === 'offered'
  );
}

export interface DoneLine {
  line: string;
  text: string;
  met: { evidence: string } | null;
  dropped: { why: string } | null;
}

export interface CardName {
  id: CardId;
  name: string | null;
}

// One ask a manager took on from the user: an item of the intake tool's ledger, `id` its card id, `text` being the
// item's request, `title` its few-word name and `owner` the session title of who has it, each null when the ledger
// gives none. `open` is the tool's word on whether the ask is still live, whatever `state` says. `waits` holds one
// entry per kind it waits on from the user, `[]` for nothing. `updated` is the tool's ISO time. `rows` are the app rows
// of the sessions linked to it, workers or not, `decisions` are the decisions linked to it, each `<domain>/D<n>`, `[]`
// when the ledger gives none, `until` is `'reset'` on a card parked until the token reset, `origin` is set on a relayed
// card, and `closed` is the epoch ms of the close that made it done. `unrouted` is true on a captured card one of whose
// waits entries `isUnroutedWaits`. `route` is the ledger's route word (`worker`, `follow-up`, …) and `rank` the
// card's place among its domain's follow-ups, 1 first, each null when the ledger gives none. `when` is the ledger's
// free-text time the card is next looked at and `due` its due time (a time `Date.parse` reads), each null when the
// ledger gives none. `verdict` is the last verdict a proof recorded on it, null for none.
export interface Initiative {
  id: CardId;
  text: string;
  title: string | null;
  route: string | null;
  rank: number | null;
  state:
    | 'captured'
    | 'new'
    | 'routed'
    | 'in progress'
    | 'offered'
    | 'parked'
    | 'done'
    | 'dropped'
    | 'moved';
  open: boolean;
  owner: string | null;
  waits: readonly InitiativeWaits[];
  updated: string;
  rows: readonly string[];
  decisions: readonly string[];
  until: 'reset' | null;
  origin: InitiativeOrigin | null;
  closed: number | null;
  unrouted: boolean;
  when: string | null;
  due: string | null;
  verdict: InitiativeVerdict | null;
  note: string | null;
  goal: string | null;
  doneWhen: readonly DoneLine[];
  plan: string | null;
  ask: InitiativeAsk | null;
  for: readonly CardName[];
}

// What an ask card asks of the user: `kind` as the ledger words it, and `target` what is owed.
export interface InitiativeAsk {
  kind: string;
  target: string;
}

// An initiative that is neither open nor unrouted never needs the user, whatever its `waits`.
export function needsYou(initiative: Initiative): boolean {
  return (
    (initiative.open || initiative.unrouted) && initiative.waits.length > 0
  );
}

export function needYouCount(initiatives: readonly Initiative[]): number {
  return initiatives.filter(needsYou).length;
}

// Whether `held`, the values of the `forms.held` slot, holds a round `rowId` reviews, at either stop.
export function reviewsHeldRound(
  held: Iterable<readonly HeldRound[]>,
  rowId: string,
): boolean {
  for (const rounds of held) {
    if (rounds.some((round) => round.presentIn === rowId)) {
      return true;
    }
  }
  return false;
}

// Each tagged manager row's initiatives: the items of every `domain` ledger whose manager session is the row's title,
// one ledger after another, root first, each in its ledger's order, all taken by the first manager row in row order
// that has the title; `[]` when none matches. A row that is no manager has no key. Main republishes a row's key only
// when its value changed.
export const managersInitiativesSlot: KeyedSlotKey<
  readonly Initiative[],
  'main',
  'managers'
> = {
  id: 'managers.initiatives',
  process: 'main',
  kind: 'keyed',
};

// Each tagged manager row's domains: the name of every `domain` ledger whose manager session is the row's title, root
// first, taken by the first manager row in row order that has the title, as `managers.initiatives` takes their items;
// `[]` when none matches. Read from the last good `intake ledgers` list, so a failed list leaves it as it was. A row
// that is no manager has no key. Main republishes a row's key only when its value changed.
export const managersDomainsSlot: KeyedSlotKey<
  readonly string[],
  'main',
  'managers'
> = {
  id: 'managers.domains',
  process: 'main',
  kind: 'keyed',
};

// The domain pending manager rows: each tagged manager whose title no domain charter in the last good `intake ledgers`
// list names; `[]` before the first good list, so while `intake` is missing from the start; a failed list keeps the
// last good list's rows. The demo step's pending rows stand in for them while it runs. Set only when it changed.
export const managersDomainPendingSlot: SlotKey<
  readonly string[],
  'main',
  'managers'
> = {
  id: 'managers.domainPending',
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
// sets the row's role through chat.setRole: the managers `role` setting's role to tag it, chat's default role to untag
// it, and the managers record follows the role change before the call resolves. It refuses a connected row, which has
// no chat role and so is never a manager, and an untag whose default role is the `role` setting's, naming the clash.
// `attach` links the row to the manager `managerId`, or detaches it for null. `toggleAnswers` flips a manager's answers
// switch. `moveOn` ends the hold a user's stop put on a real manager, as its `move_on` tool does; nothing for a manager
// not held. `restartAll` runs chat's restart on every open manager row at once, the caller's own included, and puts
// an info notice in the caller's chat naming them (or saying there are none), then an error notice for each restart
// that rejects; a manager mid-turn restarts at its turn's end, by chat's own wait. `released` tells the page each
// manager that ended, as the main event does.
export interface ManagersChannel extends ChannelShape {
  invoke: {
    toggleManager(rowId: string): Promise<void>;
    attach(rowId: string, managerId: string | null): Promise<void>;
    toggleAnswers(rowId: string): Promise<void>;
    moveOn(rowId: string): Promise<void>;
    restartAll(callerRowId: string): Promise<void>;
  };
  messages: { released: ManagersReleased };
}
