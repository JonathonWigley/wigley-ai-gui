import type {
  BaseKit,
  KitRowOptions,
  PromptActionInput,
} from '../../../shared/page/layout-host/kit';

// The contract of a Labels layout. Each part appends its root element to `parent` and returns it; the app sets
// `data-layout="<name>"` and `data-layout-owner="labels"` on that root. A layout's `layout.css` restyles under
// `[data-layout-owner="labels"][data-layout="<name>"]`.
//
// Slots. A slot member places an element the app owns or fills:
// - `status` → `div.labels-status-slot`, which takes no box of its own; the app draws the `status` part into it.
// - `rows` (criteria) → `ol.labels-criteria-rows`; the app replaces its children with the `criterionRow`s.
// - `filterBar` → `div.labels-filter-bar`; the app draws the `filters` part into it on each render.
// - `filterBox` places the app's filter frame (`labels-filter`) and returns it; the app keeps the one frame and its
//   input across every redraw.
// - `rows` (examples) → `ol.labels-example-rows`; the app replaces its children with the `exampleRow`s, or the
//   `empty` part, on each draw.
// - `body` → `div.labels-judge-body`; the app draws `judgeItem` into it.
// - `noteBox` and `dropBox` place the app's note and drop-reason frames (`labels-note`, `labels-drop`) and return
//   them; the app keeps each `hidden` while its box is closed.
// Each slot places once per draw: a slot called twice throws `<slot> placed twice`, which fails the part, so it
// draws with `default`. A slot a pane part leaves out is appended at the end of the part's root.
// The app sets the click on each `criterionRow` and `exampleRow` root and toggles `is-selected` and `is-cursor` there,
// so a row gives `kit.row` no click.
//
// The class names `labels-example-task` (an example row's task line) and `labels-judge-text` (the judge's task and
// record text, each a `pre`) are part of this contract: the self-test reads them, so a layout keeps them.

// A pane's root, appended to `parent`. The `criteria` and `examples` roots fill their pane, a grid of one
// `minmax(0, 1fr)` cell, and lay out their own children; the `judge` root sits in the pane that scrolls.
export interface LabelsPane {
  element: HTMLElement;
}

// An answer: yes, no, or not applicable.
export type LabelValue = 'yes' | 'no' | 'na';

// The examples pane's filters: `home` every example, the private or the public ones; `state` the ones to label (no
// current label or a stale one, not dropped), the labelled, stale or dropped ones, or all.
export type HomeFilter = 'all' | 'private' | 'public';
export type StateFilter = 'toLabel' | 'labelled' | 'stale' | 'dropped' | 'all';

// The criteria pane's status: `unbound` while no plugin binds Labels, `problem` saying why when main knows;
// `loading` until the first read ends; `refused` after a failed read, `problem` its line, over the last criteria read;
// `ready` after a read. `isEmpty` is true when no criterion shows. Ready and not empty draws nothing visible.
export interface StatusInput {
  status: 'unbound' | 'loading' | 'ready' | 'refused';
  problem: string | null;
  isEmpty: boolean;
}

// One criterion's row. `need` is the test answers of each value calibration needs; `testYes` and `testNo` the
// test-split answers it holds; `na` the not-applicable answers of both splits; `stale` and `dropped` its stale labels
// and dropped examples; `distance` the answers it still lacks (0 when ready); `poolShort` how many more unlabelled
// test examples it needs than it has (0 when the pool holds enough); `isCalibrated` whether its newest calibration was
// decisive.
export interface CriterionRowInput {
  id: string;
  need: number;
  testYes: number;
  testNo: number;
  na: number;
  stale: number;
  dropped: number;
  distance: number;
  poolShort: number;
  isCalibrated: boolean;
}

// The examples pane's filters as set now; `filter` is the text filter on ids, `''` for none. A layout's filter
// buttons run `labels.setHomeFilter` and `labels.setStateFilter` with a value as their arg.
export interface FiltersInput {
  home: HomeFilter;
  state: StateFilter;
  filter: string;
}

// One example's row. `label` is its current answer, null for none; `isStale` true when that answer was given to
// another version of the criterion or record; `dropped` the drop's reason, null when kept; `task` the first line of
// its task. `prompt` is the actions that act on the row while it is the cursor row, in order, each drawn with
// `kit.keyHint(parent, action.command, { label: action.label })`; empty on every other row.
export interface ExampleRowInput {
  id: string;
  isPrivate: boolean;
  split: 'test' | 'dev';
  label: LabelValue | null;
  isStale: boolean;
  dropped: string | null;
  task: string;
  prompt: readonly PromptActionInput[];
}

// Why the examples pane shows no rows: its examples being read, a read that failed (`problem` its line), no
// criterion under the cursor, none cut for `criterion`, or filters that match none.
export interface EmptyInput {
  reason: 'reading' | 'failed' | 'noCriterion' | 'noExamples' | 'filtered';
  criterion: string | null;
  problem: string | null;
}

// The judge view of the cursor example. `kind` is `none` with no example under the cursor, `reading` while it is
// read, `failed` when the read failed (`problem` its line), and `shown` with `criterion`, `example`, `text` (the
// record exactly as the judge reads it) and `label` (its current answer, null for none) filled; they are null and `''`
// otherwise. `pendingNote` is the note waiting to go with the next answer to this example, null for none.
// `isBodyShown` says whether the criterion body shows. `prompt` is the actions that act on the example, in order, as
// an `exampleRow`'s; empty with no example.
export interface JudgeItemInput {
  kind: 'none' | 'reading' | 'failed' | 'shown';
  problem: string | null;
  criterion: { id: string; body: string } | null;
  example: {
    id: string;
    isPrivate: boolean;
    split: 'test' | 'dev';
    dropped: string | null;
    task: string;
  } | null;
  text: string;
  label: {
    value: LabelValue;
    note: string;
    at: string;
    isStale: boolean;
  } | null;
  pendingNote: string | null;
  isBodyShown: boolean;
  prompt: readonly PromptActionInput[];
}

// The kit every Labels part draws with: the base kit, its keys in the part's scope.
export interface LabelsKit extends BaseKit {}
export interface CriteriaKit extends LabelsKit {
  status(parent: HTMLElement): HTMLElement;
  rows(parent: HTMLElement): HTMLElement;
}
export interface ExamplesKit extends LabelsKit {
  filterBar(parent: HTMLElement): HTMLElement;
  filterBox(parent: HTMLElement): HTMLElement;
  rows(parent: HTMLElement): HTMLElement;
}
export interface JudgeKit extends LabelsKit {
  body(parent: HTMLElement): HTMLElement;
  noteBox(parent: HTMLElement): HTMLElement;
  dropBox(parent: HTMLElement): HTMLElement;
}
export interface RowKit extends LabelsKit {}

// A user layout defines only the parts it changes; `default` draws the rest. The `criteria`, `examples` and `judge`
// panes are drawn into app-owned containers once per layout set; `criterionRow`, `filters`, `exampleRow` and `empty`
// on every render, one call per item; `judgeItem` on every render that changes it; `status` on every render that
// changes its input, and again after each layout set. Kit scopes: `criteria`, `status` and `criterionRow`
// `labels.criteria`; `examples`, `filters`, `exampleRow` and `empty` `labels.examples`; `judge` and `judgeItem`
// `labels.judge`. A user layout draws the hints of its keys that are not vim keys itself: `rescan` and `undo` in the
// criteria pane, `filter`, `rescan`, `cycleHome` and `cycleState` in the examples pane, `toggleBody` and the prompt's
// actions in `judgeItem`, and the prompt's actions on an `exampleRow`.
export interface LabelsLayout {
  criteria?(parent: HTMLElement, kit: CriteriaKit): LabelsPane;
  status?(parent: HTMLElement, input: StatusInput, kit: LabelsKit): HTMLElement;
  criterionRow?(
    parent: HTMLElement,
    input: CriterionRowInput,
    kit: RowKit,
  ): HTMLElement;
  examples?(parent: HTMLElement, kit: ExamplesKit): LabelsPane;
  filters?(
    parent: HTMLElement,
    input: FiltersInput,
    kit: LabelsKit,
  ): HTMLElement;
  exampleRow?(
    parent: HTMLElement,
    input: ExampleRowInput,
    kit: RowKit,
  ): HTMLElement;
  empty?(parent: HTMLElement, input: EmptyInput, kit: LabelsKit): HTMLElement;
  judge?(parent: HTMLElement, kit: JudgeKit): LabelsPane;
  judgeItem?(
    parent: HTMLElement,
    input: JudgeItemInput,
    kit: LabelsKit,
  ): HTMLElement;
}

// A layout with every part defined, as `default` is.
export interface CompleteLabelsLayout extends Required<LabelsLayout> {}

export type { KitRowOptions };
