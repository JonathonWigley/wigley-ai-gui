// The managers layout contract: what a layout in `layouts/managers/<name>/layout.js` draws under the side bar's session
// rows with. Under each worker's row, as its section's nested line (`SidebarSection.nestedLine`, part id
// `managers.workerLine`), the app draws one `workerLine`: its running time or `idle`, context tokens, model and effort.
// A manager's row is a brief card sessions draws; under its title, as the brief build of the row part
// `managers.cardLine`, the app draws one `cardLine`: what the manager is doing and how many of its initiatives need the
// user. In a tagged manager session's hub, as the body of its Initiatives section (chat's side part
// `managers.initiatives`), the app draws one `initiatives`: the initiatives that need the user, grouped by what they
// wait on, then the Parked fold; as the body of its Worker chat section (`managers.workerChat`, folded until the user
// opens it), one `workerChat`: what reached the manager, oldest at the top and newest at the bottom. The app sets
// `data-layout-owner="managers"` and `data-layout="<name>"` on the element each part returns, `<name>` being the layout
// that drew it, so `[data-layout-owner="managers"][data-layout="<name>"] …` in a layout's CSS selects only its own
// parts.
//
// The app keeps:
// - the worker line's wrapper, on the slim worker row's second line, and the card line's, in the brief card's foot;
// - which rows get a part: a worker's row the line, a manager's card the card line, drawn only while its `text` is not
//   empty; which sessions get the initiatives and the worker chat: a tagged
//   manager's, every other session's section drawing nothing and so hidden, and the worker chat drawing nothing too
//   for a manager no notice reached;
// - each section's frame, title and summary (`<n> need you`, `<n> not taken in`), and each worker chip's content, which
//   is the row parts' `slimBuild`s;
// - every redraw: on each change of the managers and their links, of the session rows, of the layouts, and of the
//   rows' activities (the initiatives and the card line); of the held rounds, a manager's chat session and its
//   initiatives (the card line); of a worker's chat session and controls, and of the usage
//   snapshot (the line); of the manager's initiatives and of a fold's toggle (the initiatives); of the manager's
//   notifications and of `managers.showAllWorkerChat` (the worker chat); and a one-second tick while a worker's clock
//   runs (the line). The worker chat has no timer: its times and day lines change only at a redraw.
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

// What a manager is doing, as its card says it: `compacting` while its session compacts, ahead of every other state,
// `error` while its row shows an error, `held` while the user's stop holds what its workers send it until it moves on,
// `reviewing` while a worker's form waits on its review, `working` while its agent runs, else `idle`.
export type ManagerState =
  | 'compacting'
  | 'error'
  | 'held'
  | 'reviewing'
  | 'working'
  | 'idle';

// A manager's card line: `state` null while the card shows Needs you, which says it, unless it is `compacting`; `word`
// the state's words (`compacting`, `error`, `held · <n> waiting` or `held` with none waiting, `reviewing a worker's
// form`, `working`, `idle`), null with it; `needYou` how many of its initiatives wait on the user; `text` the line the
// default draws, the state's words and `<needYou> need you` while `needYou` is above 0, joined by ` · ` (`working · 2
// need you`, `2 need you`).
export interface ManagerCardLineInput {
  state: ManagerState | null;
  word: string | null;
  needYou: number;
  text: string;
}

// What an initiative waits on the user for: an answer, a review, or input.
export type InitiativeWaitsKind = 'answer' | 'review' | 'input';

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
// review`, `Needs your input`) and `items` in ledger order.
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

// A manager's initiatives: a group per kind that any initiative needing the user waits on, in the order answer, review,
// input, then the Parked fold, also at a count of 0.
export interface InitiativesInput {
  groups: readonly InitiativeGroupInput[];
  folds: readonly InitiativeFoldInput[];
}

// One message of the worker chat, from a notification: its `from`, `kind` (`question`, `blocker`, `handoff`,
// `result`, `stopped` or `note`), whether that kind warns (`question` and `blocker`), its summary as `text` (`''` for
// none), `time` the local `HH:MM` and `day` the day line it falls under (`Today`, `Yesterday`, else `Dec 1`).
// `workerRowId` is the row of the manager's first worker, in the side bar's order, whose title is `from`, null when
// none is. `reply` is the manager's reply in turns notices alone started, on the newest notice taken in by that turn end, which its
// chat draws nothing of; null for none.
export interface WorkerChatMessage {
  id: string;
  takenIn: boolean;
  kind: string;
  warn: boolean;
  from: string;
  text: string;
  time: string;
  day: string;
  workerRowId: string | null;
  reply: string | null;
}

// The worker chat: the messages shown, oldest first, and `earlier` how many older ones are held back. `firstNotTakenIn`
// is the id of the oldest shown message not taken in, which the `not taken in` divider goes above; `lastTakenIn` the
// id of the newest shown message taken in when it is older than that one or none is, which the `seen by manager`
// mark goes under; each null for none.
export interface WorkerChatInput {
  messages: readonly WorkerChatMessage[];
  earlier: number;
  firstNotTakenIn: string | null;
  lastTakenIn: string | null;
}

// The kit every managers part gets.
export interface ManagersKit extends BaseKit {}

// The kit of a manager's card line. `moveOn` makes a click on `element` let this card's held manager move on
// (`managers.moveOn`), without selecting its row.
export interface CardLineKit extends ManagersKit {
  moveOn(element: HTMLElement): void;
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

// `showAll` makes a click on `element` show every held message of this manager's worker chat for the app run
// (`managers.showAllWorkerChat`).
export interface WorkerChatKit extends HubKit {
  showAll(element: HTMLElement): void;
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
  workerChat?(
    parent: HTMLElement,
    input: WorkerChatInput,
    kit: WorkerChatKit,
  ): ManagersPart;
}
// Every member of Layout, required: the built-in `default` defines them all.
export interface CompleteLayout extends Required<Layout> {}
