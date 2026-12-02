// The managers layout contract: what a layout in `layouts/managers/<name>/layout.js` draws under the side bar's
// session rows with. Under a manager's row, in the `managers.foot` row part's wrapper, the app draws one
// `managerFoot`: its worker count and their states. Under each worker's row, as its section's nested line
// (`SidebarSection.nestedLine`, part id `managers.workerLine`), the app draws one `workerLine`: its running time or
// `idle`, context tokens, project, model and effort. Every other row's wrappers stay empty. The app sets
// `data-layout-owner="managers"` and `data-layout="<name>"` on the element each part returns, `<name>` being the
// layout that drew it, so `[data-layout-owner="managers"][data-layout="<name>"] …` in a layout's CSS selects only its
// own parts.
//
// The app keeps:
// - the foot's row part wrapper, ordered before chat's profile on the row's foot line, and the worker line's wrapper,
//   on the slim worker row's second line;
// - which rows get a part: a manager's row the foot, a worker's row the line;
// - every redraw: on each change of the managers and their links, of the session rows, of the layouts, and of the
//   rows' activities (the foot); of a worker's chat session and controls, and of the usage snapshot (the line); and
//   a one-second tick while a worker's clock runs (the line).
import type { BaseKit } from '../../../shared/page/layout-host/kit';

// A manager's foot line. `workers` is how many workers it holds; `states` groups them by the top activity word each
// shows, `needs you` first, then by rank, highest first, a worker with no activity counted in none; `text` is the
// line the default draws: `3 workers · 1 needs you · 1 at manager · 1 working`.
export interface ManagerFootInput {
  workers: number;
  states: { word: string; count: number }[];
  text: string;
}

// A worker's line, each field but `project` null while unknown: `project` is the name its row's project group would
// show; `model` and `effort` the shown choices of its controls; `contextTokens` its context; `activeMs` its active
// time, null while the worker is not working; `spendUsd` its spend, which the default line leaves out; `text` the line
// the default draws, the known pieces joined by ` · `: `3m 05s · 126k · ai · Opus · High`, `idle` in place of the time
// while it is not working.
export interface WorkerLineInput {
  project: string;
  model: string | null;
  effort: string | null;
  contextTokens: number | null;
  activeMs: number | null;
  spendUsd: number | null;
  text: string;
}

// The kit every managers part gets.
export interface ManagersKit extends BaseKit {}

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
}
// Every member of Layout, required: the built-in `default` defines them all.
export interface CompleteLayout extends Required<Layout> {}
