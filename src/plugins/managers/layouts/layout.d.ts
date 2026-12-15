// The managers layout contract: what a layout in `layouts/managers/<name>/layout.js` draws under the side bar's session
// rows with. Under each worker's row, as its section's nested line (`SidebarSection.nestedLine`, part id
// `managers.workerLine`), the app draws one `workerLine`: its running time or `idle`, context tokens, model and effort.
// A manager's row is a brief card sessions draws, its title line holding the app's tags (Headless, the profile, Error,
// Needs you); under its title while it is folded, as the brief build of the row part `managers.cardLine`, the app draws
// one `cardLine`: the workers the fold hides. In a tagged manager session's hub, as the body of its Initiatives section
// (chat's side part `managers.initiatives`), the app draws one `initiatives`: the stop hold while one is up, then the
// initiatives that need the user, grouped by what they wait on, then the Parked fold. The app sets `data-layout-owner="managers"` and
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
//   controls, and of the usage snapshot (the line); of the manager's initiatives and of a fold's toggle (the
//   initiatives); and a one-second tick while a worker's clock runs (the line).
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

// A worker that has an initiative: its row, its title, and the tone of the activity its row shows, `idle` for none.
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

// What an initiative waits on the user for: an answer, a review, input, a now-or-backlog pick, or an install.
export type InitiativeWaitsKind =
  | 'answer'
  | 'review'
  | 'input'
  | 'pick'
  | 'install';

// An initiative that needs the user: `title` its short title, the request itself when it has none; `request` the
// user's request in full; `waitsText` what it waits on in words, null for none; `workers` the manager's workers whose
// title is its owner, none when no one has it.
export interface InitiativeInput {
  title: string;
  request: string;
  waitsText: string | null;
  workers: readonly InitiativeWorkerInput[];
}

// The initiatives that wait on the user for one kind of thing: `title` its head (`Needs your answer`, `Needs your
// review`, `Needs your input`, `Needs your pick`, `Needs your install`) and `items` in ledger order.
export interface InitiativeGroupInput {
  id: InitiativeWaitsKind;
  title: string;
  items: readonly InitiativeInput[];
}

// The Parked fold: its title (`Parked`), how many it holds, whether it is open, and each held
// initiative's title.
export interface InitiativeFoldInput {
  id: 'parked';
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

// A manager's initiatives: `held` the stop hold, null while none is up; a group per kind that any initiative needing
// the user waits on, in the order answer, review, input; then the Parked fold, also at a count of 0.
export interface InitiativesInput {
  held: HeldInput | null;
  groups: readonly InitiativeGroupInput[];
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
  toggleFold(element: HTMLElement, id: 'parked'): void;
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
