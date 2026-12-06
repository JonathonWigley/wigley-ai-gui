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

// The managers, links and ended managers main holds now, written at start, once `managers.json` is read, and after
// each change.
export const managersStateSlot: SlotKey<ManagersState, 'main', 'managers'> = {
  id: 'managers.state',
  process: 'main',
  kind: 'value',
};

// What an initiative can wait on from the user, in the order the hub's Initiatives groups show them.
export const INITIATIVE_WAITS_KINDS = ['answer', 'review', 'input'] as const;
export type InitiativeWaitsKind = (typeof INITIATIVE_WAITS_KINDS)[number];

// What an initiative waits on from the user, with a short line of what is owed, null when the ledger gives none.
export interface InitiativeWaits {
  kind: InitiativeWaitsKind;
  text: string | null;
}

// One ask a manager took on from the user: an item of the intake tool's ledger, `text` being the item's request,
// `title` its few-word name and `owner` the session title of who has it, each null when the ledger gives none.
// `open` is the tool's word on whether the ask is still live, whatever `state` says. `waits` is null while it waits on
// nothing from the user. `updated` is the tool's ISO time.
export interface Initiative {
  id: string;
  text: string;
  title: string | null;
  state: 'new' | 'routed' | 'in progress' | 'done' | 'parked' | 'dropped';
  open: boolean;
  owner: string | null;
  waits: InitiativeWaits | null;
  updated: string;
}

// An initiative that is not open never needs the user, whatever its `waits`.
export function needsYou(initiative: Initiative): boolean {
  return initiative.open && initiative.waits !== null;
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

// The domain pending manager rows: each tagged manager whose title no domain charter names, once the `intake` reads
// settled; `[]` before the ledgers' first full read and while `intake` is missing or unreadable; a read in flight keeps
// the rows already pending. The demo step's pending rows stand in for them while it runs. Set only when it changed.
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
// not held. `released` tells the page each manager that ended, as the main event does.
export interface ManagersChannel extends ChannelShape {
  invoke: {
    toggleManager(rowId: string): Promise<void>;
    attach(rowId: string, managerId: string | null): Promise<void>;
    toggleAnswers(rowId: string): Promise<void>;
    moveOn(rowId: string): Promise<void>;
  };
  messages: { released: ManagersReleased };
}
