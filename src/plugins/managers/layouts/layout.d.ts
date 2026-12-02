// The managers layout contract: what a layout in `layouts/managers/<name>/layout.js` draws under the side bar's
// session rows with. Under a manager's row, in the `managers.foot` row part's wrapper, the app draws one
// `managerFoot`: its worker count and their states. Under each worker's row, as its section's nested line
// (`SidebarSection.nestedLine`, part id `managers.workerLine`), the app draws one `workerLine`: its running time or
// `idle`, context tokens, model and effort. Every other row's wrappers stay empty. In a tagged manager session's hub,
// as the body of its Initiatives section (chat's side part `managers.initiatives`), the app draws one `initiatives`:
// each open initiative with the workers that have it, then the Parked and Done folds. The app sets
// `data-layout-owner="managers"` and `data-layout="<name>"` on the element each part returns, `<name>` being the
// layout that drew it, so `[data-layout-owner="managers"][data-layout="<name>"] …` in a layout's CSS selects only its
// own parts.
//
// The app keeps:
// - the foot's row part wrapper, ordered before chat's profile on the row's foot line, and the worker line's wrapper,
//   on the slim worker row's second line;
// - which rows get a part: a manager's row the foot, a worker's row the line; which sessions get the initiatives: a
//   tagged manager's, every other session's section drawing nothing and so hidden;
// - the section's frame, title and summary (`<n> open`), and each worker chip's content, which is the row parts'
//   `slimBuild`s;
// - every redraw: on each change of the managers and their links, of the session rows, of the layouts, and of the
//   rows' activities (the foot and the initiatives); of a worker's chat session and controls, and of the usage
//   snapshot (the line); of the manager's initiatives and of a fold's toggle (the initiatives); and a one-second tick
//   while a worker's clock runs (the line).
import type { BaseKit, DotStatus } from '../../../shared/page/layout-host/kit';

// A manager's foot line. `workers` is how many workers it holds; `states` groups them by the top activity word each
// shows, `needs you` first, then by rank, highest first, a worker with no activity counted in none; `text` is the
// line the default draws: `3 workers · 1 needs you · 1 at manager · 1 working`.
export interface ManagerFootInput {
  workers: number;
  states: { word: string; count: number }[];
  text: string;
}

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

// An open initiative: its text and the manager's workers whose title is its owner, none when no one has it.
export interface InitiativeInput {
  text: string;
  workers: readonly InitiativeWorkerInput[];
}

// The Parked or Done fold: its title (`Parked`, `Done`), how many it holds, whether it is open, and each held
// initiative's text.
export interface InitiativeFoldInput {
  id: 'parked' | 'done';
  title: string;
  count: number;
  open: boolean;
  items: readonly string[];
}

// A manager's initiatives: the open ones in ledger order, then both folds, Parked first, each also at a count of 0.
export interface InitiativesInput {
  open: readonly InitiativeInput[];
  folds: readonly InitiativeFoldInput[];
}

// The kit every managers part gets.
export interface ManagersKit extends BaseKit {}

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
  toggleFold(element: HTMLElement, id: 'parked' | 'done'): void;
}

// What a part returns: its root, appended to `parent`.
export interface ManagersPart {
  element: HTMLElement;
}

// Each part comes from the first layout that defines it among the `managers.layout` setting and `default`; a part
// that throws, returns no element appended to `parent`, or appends other nodes beside it is drawn by `default`
// instead.
export interface Layout {
  managerFoot?(
    parent: HTMLElement,
    input: ManagerFootInput,
    kit: ManagersKit,
  ): ManagersPart;
  workerLine?(
    parent: HTMLElement,
    input: WorkerLineInput,
    kit: ManagersKit,
  ): ManagersPart;
  initiatives?(
    parent: HTMLElement,
    input: InitiativesInput,
    kit: InitiativesKit,
  ): ManagersPart;
}
// Every member of Layout, required: the built-in `default` defines them all.
export interface CompleteLayout extends Required<Layout> {}
