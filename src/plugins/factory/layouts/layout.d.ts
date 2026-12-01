import type {
  BaseKit,
  DotStatus,
  PromptActionInput,
  TagTone,
} from '../../../shared/page/layout-host/kit';

// The contract of a Factory layout. Each part appends its root element to `parent` and returns it; the app sets
// `data-layout="<name>"` and `data-layout-owner="factory"` on that root. A layout's `layout.css` restyles under
// `[data-layout-owner="factory"][data-layout="<name>"]`.
//
// Slots. A slot member places an element the app owns or fills:
// - `top` → `div.factory-overview-top`; the app draws into it on each render, in order: `header` once main's first
//   state came; an `empty` line with main's pick problem while no strategy is picked; `attention` while it has an
//   item; `stats` once main's first state came, unless the first report is running; then `columns` while the table has a row, else an `empty` line
//   in place of the table: `Running the factory report…` while the first report runs (before main's first state too),
//   else `No scheduled tasks this week.`.
// - `rows` → `ol.factory-task-rows`; the app replaces its children with one `taskRow` per task on each render, and
//   leaves it empty while the table draws no row.
// - `bottom` → `div.factory-bottom`; the app draws `bottomBar` into it on each render.
// - `header` → `div.factory-walk-header`; the app draws `walkHeader` into it on each render.
// - `split` → the walk's Split (`ui-split factory-walk-split`), the mini-list its start pane and the card its end pane:
//   - `ol.factory-findings` in the start pane; the app replaces its children with one `findingItem` per finding on
//     each render.
//   - `div.factory-card-pane` in the end pane, the pane that scrolls; the app draws `card`, then `decision`, into it
//     when the finding or its data changes.
// - `evidence` → `div.factory-evidence-slot`; the app draws `evidence` into it.
// - `reasonBox` places the app's reason frame (`factory-reason`) and returns it; the app keeps the one frame and its
//   input across every redraw.
// Each slot places once per draw: a slot called twice throws `<slot> placed twice`, which fails the part, so it draws
// with `default`. A slot a part leaves out: the app appends it at the end of the part's root.
// The app sets the click on each `taskRow` and `findingItem` root and toggles `is-cursor` there, so a row gives
// `kit.row` no click. A Button inside a `taskRow` stops its click, so the row's click does not follow.

// A pane's root, appended to `parent`, which it fills.
export interface FactoryPane {
  element: HTMLElement;
}

// The overview's sentence: `Week of <Weekday> <D> <Month>. …`.
export interface HeaderInput {
  sentence: string;
}
// One `Needs your attention` item: `strong` (null for none) drawn semibold, then `text`.
export interface AttentionItemInput {
  strong: string | null;
  text: string;
}
export interface AttentionInput {
  items: readonly AttentionItemInput[];
}
// One empty-state line saying why the overview shows nothing there. `isLoading`: the line waits on the report, drawn
// in `fg-tertiary`. `hint`: the action that fills it, drawn after the text with
// `kit.keyHint(line, hint.command, { label: hint.label })`; null for none.
export interface EmptyInput {
  text: string;
  isLoading: boolean;
  hint: PromptActionInput | null;
}
// The week's four counts; `note` is the week's notes line, null for none.
export interface StatsInput {
  scheduled: number;
  ran: number;
  paused: number;
  missed: number;
  note: string | null;
}
// One task due this week. `scheduled`: `HH:MM` today, else `Ddd HH:MM`. `toDecide`: null for a task no factory backs.
// `hasFindings`: the row draws a `Review ›` Button running `factory.reviewTask` with `{ taskId }`; else a
// `sessionRow` draws a `Session ›` Button running `factory.openSession` with `{ rowId: sessionRow }`. `prompt`: the
// cursor row's actions, each drawn with `kit.keyHint(parent, action.command, { label: action.label })`; empty on every
// other row.
export interface TaskRowInput {
  taskId: string;
  name: string;
  scheduled: string;
  result: string;
  dot: DotStatus;
  toDecide: number | null;
  hasFindings: boolean;
  sessionRow: string | null;
  isCursor: boolean;
  prompt: readonly PromptActionInput[];
}
// The walk's and summary's header: `place` is `<n> of <m>` in the walk, `<n> of <n> decided` in the summary.
// `hasPrev` and `hasNext` say whether each half of the edge prompt draws.
export interface WalkHeaderInput {
  taskName: string;
  place: string;
  hasPrev: boolean;
  hasNext: boolean;
}
// A mini-list mark's colour.
export type MarkTone =
  | 'cursor'
  | 'success'
  | 'error'
  | 'secondary'
  | 'tertiary';
// One finding in the mini-list: its mark, its title, and its kind in words.
export interface FindingItemInput {
  title: string;
  kind: string;
  mark: string;
  markTone: MarkTone;
  isCursor: boolean;
}
// One edit of a proposal: `path` with the home folder as `~`; `diff` is a `diff` fence, drawn with
// `kit.markdown(parent, diff, 'factory-diff', { liveFences: false })`.
export interface EditInput {
  path: string;
  diff: string;
}
export type ProposalInput =
  | { kind: 'edits'; edits: readonly EditInput[]; isStale: boolean }
  | { kind: 'text'; text: string }
  | null;
// One session a finding came from: the id's first 8 characters, the date as `Nov 26`, and its note.
export interface SessionInput {
  id: string;
  date: string;
  note: string;
}
// The finding's card. `kindLine`: `<kind> · from <N> sessions`. Every markdown text is drawn with
// `{ liveFences: false }`.
export interface CardInput {
  title: string;
  kindLine: string;
  finding: string;
  sessions: readonly SessionInput[];
  proposal: ProposalInput;
  signal: string | null;
  onApprove: string;
}
// One trial arm: `percent` the bar's fill (0–100), `text` `<k> of <n>`.
export interface BarInput {
  percent: number;
  text: string;
}
// One trial cell; a null arm draws `no result` and no bar.
export interface TrialCellInput {
  case: string;
  isHold: boolean;
  control: BarInput | null;
  treatment: BarInput | null;
}
// A trial's cells of one model, in the order the cells name each model first.
export interface TrialModelInput {
  model: string;
  cells: readonly TrialCellInput[];
}
export type EvidenceInput =
  | {
      kind: 'trial';
      met: boolean;
      line: string;
      cost: string;
      models: readonly TrialModelInput[];
    }
  | { kind: 'grade'; label: string; tone: TagTone; source: string }
  | { kind: 'untested'; reason: string }
  | { kind: 'notice'; reason: string };
// The decision area. `queue`: a card draws Approve, Reject and Keep watching; a notice draws Revert this change and
// Leave it applied. `held`: the saved decision, whose Button is `primary`. `canRevert`: false for a notice whose status
// is `rejected`, which draws no Revert and reads `Seen`. `failure`: the last apply's error, drawn as an error Card.
export interface DecisionInput {
  queue: 'card' | 'notice';
  held: 'approve' | 'reject' | 'keep' | 'revert' | null;
  canRevert: boolean;
  failure: string | null;
}
// The summary's line, and whether a later task has a finding to decide.
export interface SummaryInput {
  line: string;
  hasNextTask: boolean;
}
// The bottom bar's text and its Apply Button's label; `canApply` is false with no decisions.
export interface BottomBarInput {
  text: string;
  applyLabel: string;
  canApply: boolean;
}
// One item of a confirm group: `<factory> · <title>`, and its reason, null for none.
export interface ConfirmItemInput {
  name: string;
  reason: string | null;
}
export interface ConfirmGroupInput {
  heading: string;
  items: readonly ConfirmItemInput[];
}
export interface ConfirmSheetInput {
  title: string;
  groups: readonly ConfirmGroupInput[];
  applyLabel: string;
}
// One apply step: `<factory> · <title>`, its decision, its dot, and its detail, null for none.
export interface ApplyStepInput {
  name: string;
  decision: string;
  dot: DotStatus;
  detail: string | null;
  isFailed: boolean;
}
// The running sheet (`phase` `running`) or the done sheet (`done`). `hasSession`: the apply's session row is known.
export interface ApplySheetInput {
  phase: 'running' | 'done';
  title: string;
  hasSession: boolean;
  steps: readonly ApplyStepInput[];
}

// The kit every Factory part draws with: the base kit, its keys in the part's scope.
export interface FactoryKit extends BaseKit {}
export interface OverviewKit extends FactoryKit {
  top(parent: HTMLElement): HTMLElement;
  rows(parent: HTMLElement): HTMLElement;
  bottom(parent: HTMLElement): HTMLElement;
}
export interface WalkKit extends FactoryKit {
  header(parent: HTMLElement): HTMLElement;
  split(parent: HTMLElement): HTMLElement;
  bottom(parent: HTMLElement): HTMLElement;
}
export interface CardKit extends FactoryKit {
  evidence(parent: HTMLElement): HTMLElement;
}
export interface DecisionKit extends FactoryKit {
  reasonBox(parent: HTMLElement): HTMLElement;
}

// A user layout defines only the parts it changes; `default` draws the rest. The `overview` and `walk` panes are
// drawn into app-owned containers once per layout set; every other part on each render that shows it. Kit scopes:
// `overview`, `header`, `empty`, `attention`, `stats`, `columns`, `taskRow` and the overview's `bottomBar`
// `factory.overview`; `walk`,
// `walkHeader`, `findingItem`, `card`, `evidence`, `decision` and the walk's `bottomBar` `factory.walk`; the summary's
// `walkHeader`, `summary` and `bottomBar` `factory.summary`; `confirmSheet` `factory.confirm`; `applySheet`
// `factory.sheet`. Every input is plain data: no part reads the `factory.state` slot.
export interface FactoryLayout {
  overview?(parent: HTMLElement, kit: OverviewKit): FactoryPane;
  header?(
    parent: HTMLElement,
    input: HeaderInput,
    kit: FactoryKit,
  ): HTMLElement;
  attention?(
    parent: HTMLElement,
    input: AttentionInput,
    kit: FactoryKit,
  ): HTMLElement;
  empty?(parent: HTMLElement, input: EmptyInput, kit: FactoryKit): HTMLElement;
  stats?(parent: HTMLElement, input: StatsInput, kit: FactoryKit): HTMLElement;
  // The task table's column heads: Task, Scheduled, Result, To decide.
  columns?(parent: HTMLElement, kit: FactoryKit): HTMLElement;
  taskRow?(
    parent: HTMLElement,
    input: TaskRowInput,
    kit: FactoryKit,
  ): HTMLElement;
  walk?(parent: HTMLElement, kit: WalkKit): FactoryPane;
  walkHeader?(
    parent: HTMLElement,
    input: WalkHeaderInput,
    kit: FactoryKit,
  ): HTMLElement;
  findingItem?(
    parent: HTMLElement,
    input: FindingItemInput,
    kit: FactoryKit,
  ): HTMLElement;
  card?(parent: HTMLElement, input: CardInput, kit: CardKit): HTMLElement;
  evidence?(
    parent: HTMLElement,
    input: EvidenceInput,
    kit: FactoryKit,
  ): HTMLElement;
  decision?(
    parent: HTMLElement,
    input: DecisionInput,
    kit: DecisionKit,
  ): HTMLElement;
  summary?(
    parent: HTMLElement,
    input: SummaryInput,
    kit: FactoryKit,
  ): HTMLElement;
  bottomBar?(
    parent: HTMLElement,
    input: BottomBarInput,
    kit: FactoryKit,
  ): HTMLElement;
  confirmSheet?(
    parent: HTMLElement,
    input: ConfirmSheetInput,
    kit: FactoryKit,
  ): HTMLElement;
  applySheet?(
    parent: HTMLElement,
    input: ApplySheetInput,
    kit: FactoryKit,
  ): HTMLElement;
}

// A layout with every part defined, as `default` is.
export interface CompleteFactoryLayout extends Required<FactoryLayout> {}
