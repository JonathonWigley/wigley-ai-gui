// The managers layout contract: what a layout in `layouts/managers/<name>/layout.js` draws under the side bar's session
// rows with. Under each worker's row, as its section's nested line (`SidebarSection.nestedLine`, part id
// `managers.workerLine`), the app draws one `workerLine`: its running time or `idle`, context tokens, model and effort.
// A manager's row is a brief card sessions draws, its title line holding the app's tags (Headless, the profile, Error,
// Needs you); under its title while it is folded, as the brief build of the row part `managers.cardLine`, the app draws
// one `cardLine`: the workers the fold hides. In a tagged manager session's hub, as the body of its Initiatives section
// (chat's side part `managers.initiatives`), the app draws one `initiatives`: the stop hold while one is up, then the
// cards that need the user, then the cards in progress with their sessions, then the cards that start next, the ones
// past the first few behind a fold, then the Done today fold. The app sets `data-layout-owner="managers"` and
// `data-layout="<name>"` on the element each part returns, `<name>` being the layout that drew it, so
// `[data-layout-owner="managers"][data-layout="<name>"] …` in a layout's CSS selects only its own parts.
//
// The app keeps:
// - the worker line's wrapper, on the slim worker row's second line, and the card line's, in the brief card's foot;
// - which rows get a part: a worker's row the line, a manager's card the card line, drawn only while its fold hides a
//   worker; which sessions get the initiatives: a tagged manager's, every other session's section drawing nothing and
//   so hidden;
// - each section's frame, title and summary (`<n> need you`), and each worker chip's content, which is the row parts'
//   `slimBuild`s;
// - every redraw: on each change of the managers and their links, of the session rows, of the layouts, and of the rows'
//   activities (the initiatives); of a fold's toggle in the side bar (the card line); of a worker's chat session and
//   controls, and of the usage snapshot (the line); of the manager's initiatives, of the managers' domains, of a fold's
//   toggle and at local midnight while Done today holds a card (the initiatives); and a one-second tick while a
//   worker's clock runs (the line).
import type { BaseKit, DotStatus } from '../../../shared/page/layout-host/kit';

// A worker's line, each field null while unknown: `model` and `effort` the shown choices of its controls;
// `contextTokens` its context; `activeMs` its active time, null while the worker is not working; `spendUsd` its spend,
// which the default line leaves out; `text` the line the default draws, the known pieces joined by ` · `:
// `3m 05s · 126k · Opus · High`, `idle` in place of the time while it is not working.
export interface WorkerLineInput {
  model: string | null;
  effort: string | null;
  contextTokens: number | null;
  activeMs: number | null;
  spendUsd: number | null;
  text: string;
}

// A session linked to a card in progress, a worker or not: its row, its title, and the tone of the activity its row
// shows, `idle` for none.
export interface InitiativeWorkerInput {
  rowId: string;
  title: string;
  tone: DotStatus;
}

// A worker on its folded manager's card: its row and its title.
export interface CardWorkerInput {
  rowId: string;
  title: string;
}

// A folded manager's card line: the workers its fold hides, in the side bar's order (newest first), at least one.
// `default` draws each as a small dark card holding its title and its compact chip.
export interface ManagerCardLineInput {
  workers: readonly CardWorkerInput[];
}

// Why a card needs the user: an answer, a review, input, a now-or-backlog pick, an install, or a capture no manager
// routed.
export type NeedsYouReason =
  | 'answer'
  | 'review'
  | 'input'
  | 'pick'
  | 'install'
  | 'owed'
  | 'unrouted';

// One thing a card waits on from the user: `reason` why it needs the user, `reasonText` that reason in words
// (`Pick now or backlog`), and `waitsText` what it waits on in words, null for none.
export interface NeedsYouReasonInput {
  reason: NeedsYouReason;
  reasonText: string;
  waitsText: string | null;
}

// What the last proof, measurement or trial found about a card's estimate or claim.
export type VerdictKind = 'confirmed' | 'changed' | 'disproved';

// A card's last verdict: `kind`; `day` the local date it was recorded (`2026-12-20`); `measured` the measured value;
// `source` the report that measured it; and `text` the whole line as plain text, `<kind> <day>: <measured>`.
export interface VerdictInput {
  kind: VerdictKind;
  day: string;
  measured: string;
  source: string;
  text: string;
}

// A card that needs the user: `id` its item id (`I52`); `title` its short title, the request itself when it has none;
// `request` the user's request in full; `reasons` each thing it waits on, at least one, in the tool's order of kinds
// (answer, review, input, install, pick), an unrouted card's `unrouted` in its `input`'s place; `from` the line naming
// the manager a relayed card came from (`from Software Factory`), null for none; `verdict` its last verdict, null for
// none.
// `waitingCards` is one line naming the cards an ask card is for, null for none.
export interface NeedsYouCardInput {
  id: string;
  title: string;
  request: string;
  reasons: readonly NeedsYouReasonInput[];
  from: string | null;
  verdict: VerdictInput | null;
  waitingCards: string | null;
}

// An open card that waits on nothing and has a session: `id`, `title`, `request` and `verdict` as a Needs you card's;
// `worker` the newest open session linked to it.
export interface InProgressCardInput {
  id: string;
  title: string;
  request: string;
  verdict: VerdictInput | null;
  worker: InitiativeWorkerInput;
}

// A card that starts next: `note` where its last session stopped, null for none.
export interface NextCardInput {
  id: string;
  title: string;
  request: string;
  verdict: VerdictInput | null;
  note: string | null;
}

// The cards that start next: `count` all of them, `items` the first ones, and `more` the rest behind a fold, null when
// `items` holds them all.
export interface NextGroupInput {
  title: string;
  count: number;
  items: readonly NextCardInput[];
  more: { open: boolean; items: readonly NextCardInput[] } | null;
}

// A group of cards: `title` its head (`Needs you`, `In progress`) and `items` in ledger order, none for an empty group.
export interface InitiativeGroupInput<Item> {
  title: string;
  items: readonly Item[];
}

export type InitiativeFoldId = 'next' | 'done';

// A fold: its title (`Done today`), how many it holds, whether it is open, and each held card's title.
export interface InitiativeFoldInput {
  id: InitiativeFoldId;
  title: string;
  count: number;
  open: boolean;
  items: readonly string[];
}

// The stop hold the user's stop put on the manager: `title` its head (`Held messages`), `count` the messages waiting,
// `summary` a line naming the count (`2 messages wait since your stop`), and `text` what clears it.
export interface HeldInput {
  title: string;
  count: number;
  summary: string;
  text: string;
}

// A manager's initiatives: `held` the stop hold, null while none is up; the Needs you, In progress and Next groups;
// then the folds, each also at a count of 0.
export interface InitiativesInput {
  held: HeldInput | null;
  needsYou: InitiativeGroupInput<NeedsYouCardInput>;
  inProgress: InitiativeGroupInput<InProgressCardInput>;
  next: NextGroupInput;
  folds: readonly InitiativeFoldInput[];
}

// The kit every managers part gets.
export interface ManagersKit extends BaseKit {}

// The kit of a manager's card line. `workerChip` appends a holder to `parent` with the worker's compact chip, the row
// parts' `slimBuild`s, and returns it; it holds nothing when no row part has one.
export interface CardLineKit extends ManagersKit {
  workerChip(parent: HTMLElement, rowId: string): HTMLElement;
}

// The kit of a part in the manager's hub. `openWorker` makes a click on `element` open the worker's row
// (`sessions.selectRow`).
export interface HubKit extends ManagersKit {
  openWorker(element: HTMLElement, rowId: string): void;
}

// `workerChip` appends a holder to `parent` with the worker's compact chip, the row parts' `slimBuild`s, and returns
// it; it holds nothing when no row part has one. `toggleFold` makes a click on `element` open or fold the hub's fold
// `id` (`managers.toggleHubFold`).
export interface InitiativesKit extends HubKit {
  workerChip(parent: HTMLElement, rowId: string): HTMLElement;
  toggleFold(element: HTMLElement, id: InitiativeFoldId): void;
}

// What a part returns: its root, appended to `parent`.
export interface ManagersPart {
  element: HTMLElement;
}

// Each part comes from the first layout that defines it among the `managers.layout` setting and `default`; a part
// that throws, returns no element appended to `parent`, or appends other nodes beside it is drawn by `default`
// instead.
export interface Layout {
  workerLine?(
    parent: HTMLElement,
    input: WorkerLineInput,
    kit: ManagersKit,
  ): ManagersPart;
  cardLine?(
    parent: HTMLElement,
    input: ManagerCardLineInput,
    kit: CardLineKit,
  ): ManagersPart;
  initiatives?(
    parent: HTMLElement,
    input: InitiativesInput,
    kit: InitiativesKit,
  ): ManagersPart;
}
// Every member of Layout, required: the built-in `default` defines them all.
export interface CompleteLayout extends Required<Layout> {}
