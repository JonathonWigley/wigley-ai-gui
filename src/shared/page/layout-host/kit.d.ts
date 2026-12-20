// The kit types every owner's layout contract shares. The app writes this file to `layouts/kit.d.ts`, beside each
// owner's `layout.d.ts`, which imports it as `'../kit'`.

// The tones a kit tag takes and the variants a kit button takes.
export type TagTone =
  | 'neutral'
  | 'accent'
  | 'accent-outline'
  | 'info'
  | 'running'
  | 'success'
  | 'warning'
  | 'attention'
  | 'error';
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export interface KitButtonOptions {
  arg?: KitCommandArg;
  variant?: ButtonVariant;
  keys?: string | null;
}

// The tones a meter takes.
export type MeterTone = 'normal' | 'warning' | 'critical';

// The states a status dot shows.
export type DotStatus =
  | 'idle'
  | 'running'
  | 'success'
  | 'warning'
  | 'attention'
  | 'error';

// What a command with an argument takes: a command's own declared shape says which.
export type KitCommandArg =
  | number
  | string
  | { readonly [field: string]: number | string };

// `className` is added to the hint's span; `label` draws the command's label after the keys, or the given text in
// its place; `arg` shows the keys of the bind that runs the command with that argument.
export interface KeyHintOptions {
  className?: string;
  label?: boolean | string;
  arg?: KitCommandArg;
}

// A list or tree row: leading, label, detail and trailing on one line. `depth` indents a tree row; `onClick` makes
// the row clickable.
export interface KitRowOptions {
  density: 'list' | 'tree';
  label: string;
  detail?: string | null;
  leading?: HTMLElement | null;
  trailing?: HTMLElement | null;
  depth?: number;
  tag?: 'div' | 'li';
  onClick?: () => void;
}

// An edge prompt's side: `start` draws `<chevron> <keys> <label>`, `end` draws `<keys> <label> <chevron>`. `chevron`
// is `‹` at the start and `›` at the end when left out.
export interface KitEdgeOptions {
  side: 'start' | 'end';
  chevron?: string;
  label?: string;
}

// One slot as a layout reads it, by the slot's kind:
//
//   kind    get()                                   get(key)                  on(listener) passes
//   value   the value                               undefined                 (value)
//   keyed   the [key, value] entries, first-set     the entry, or undefined   (key, value); value undefined is a delete
//   list    the [key, items] entries, first-set     the items, or []          (key, change)
//
// `change` is `{ kind: 'put', item }`, `{ kind: 'replace', items }` or `{ kind: 'delete' }`. An id with no slot reads
// `undefined`, and its listener hears the first write's arguments. A slot owned by a plugin that has stopped keeps its
// last value. `core.mode` reads `''` while no mode shows. `on` calls `listener` on each change and redraws
// nothing; the subscription ends with the draw that made it, when the part is disposed or its attempt fails. Call `on`
// once per draw, while the part builds and outside the listener: each call adds a subscription.
export interface KitSlotReader {
  get(key?: string): unknown;
  on(listener: (...args: unknown[]) => void): void;
}

// What a dialog's frame draws: its title, and whether it has an actions row.
export interface DialogFrameInput {
  title: string;
  hasActions: boolean;
}

// A dialog's frame: `element` is the panel the part appended to its parent; `body` and `actions` are inside it, the
// app fills them, and `actions` is null exactly when `hasActions` is false. The app keeps the scrim, showing and
// hiding, keys and focus. A frame that breaks these rules draws with `default`.
export interface DialogFramePart {
  element: HTMLElement;
  body: HTMLElement;
  actions: HTMLElement | null;
}

// A confirm prompt's own two buttons (label, variant, key anchor in the prompt's scope), each appended to `parent`. A
// button the part leaves out goes at the end of the frame's actions row.
export interface ConfirmButtonsKit {
  keepButton(parent: HTMLElement): HTMLButtonElement;
  confirmButton(parent: HTMLElement): HTMLButtonElement;
}

// One action a cursor row's prompt shows: `command`, a qualified id, and its `label`. Draw it with
// `kit.keyHint(parent, command, { label })`.
export interface PromptActionInput {
  command: string;
  label: string;
}

// `article.ui-finding-card`: one factory or hill-climb finding, in the shape DESIGN.md § Primitives › FindingCard
// settles. An empty string counts as absent in every text field; `before` and `after` are `[passed, runs]`, null for an
// arm with no result.
export interface FindingCardInput {
  shape: FindingCardShape;
  headline: string;
  size: FindingCardSize;
  challenges: readonly FindingChallenge[] | null;
  changes: FindingChanges;
  why: FindingWhy;
  performance: FindingPerformance;
  confidence: FindingConfidence | null;
  risk: string | null;
  sources: FindingSources;
}
// `whole`: a hill-climb track's card. `slim`: every other factory's, What changes, Why, then Proof, its `size`
// setting where the exact edits go; it reads only `stale` from `performance` and ignores `confidence` and `risk`.
export type FindingCardShape = 'whole' | 'slim';
// A slim card's size, `large` past 20 lines added or rewritten in all, as the report's `size` reads: `large` folds
// its exact edits under Proof's every row, `small` shows them and only the failed rows. A whole card ignores it, and
// `challenges` too.
export type FindingCardSize = 'small' | 'large';
// One edit challenge's row; `ok` false when the edit fails it or names a clash, with `caution` when the edit still
// passes it. Each row draws a bar and mark by its result (✓ pass, ! caution, ✗ fail), and Proof's edge takes its
// worst shown row's. Null `challenges`: not checked yet.
export interface FindingChallenge {
  challenge: string;
  ok: boolean;
  note: string;
  caution?: true;
}
// `build` is drawn on a slim card only.
export interface FindingChanges {
  today: readonly string[];
  after: readonly FindingAfterLine[];
  build: string | null;
}
export interface FindingAfterLine {
  text: string;
  isNew: boolean;
}
export interface FindingWhy {
  problem: string;
  seen: string;
}
export type FindingPerformance =
  | { kind: 'trial'; stale: boolean; rows: readonly FindingTrialRow[] }
  | {
      kind: 'untested';
      stale: boolean;
      line: string;
      wouldShow: string | null;
    }
  | {
      kind: 'pairwise';
      stale: boolean;
      line: string;
      rows: readonly FindingPairwiseRow[];
    };
export interface FindingTrialRow {
  case: string;
  model: string | null;
  role: 'improve' | 'hold';
  before: readonly [number, number] | null;
  after: readonly [number, number] | null;
}
export interface FindingPairwiseRow {
  case: string;
  wins: number;
  ties: number;
  n: number;
}
export interface FindingConfidence {
  level: 'low' | 'medium' | 'high';
  why: string;
}
export interface FindingSources {
  decision: string | null;
  edits: readonly FindingEdit[];
  draftText: string | null;
  occurrences: readonly FindingOccurrence[];
  notChecked: readonly string[];
  disprove: string | null;
  counts: readonly string[];
}
export interface FindingEdit {
  path: string;
  section: string;
  old: string;
  new: string;
}
export interface FindingOccurrence {
  date: string;
  note: string;
  isNew: boolean;
}

// `article.ui-memory-review-card`: one recorded rule up for review. `name` is plain text; `summary`, each
// evidence `lead` and `text` inline markdown; `intro`, `rule`, `ifDiscarded`, `replacement` and `sources` block
// markdown. `replacement` null draws no Proposed wording block, `sources` null no Sources.
export interface MemoryReviewCardInput {
  name: string;
  summary: string;
  intro: string;
  rule: string;
  evidence: { lead: string; text: string }[];
  ifDiscarded: string;
  replacement: string | null;
  sources: string | null;
}

// A tool call's state on its row and in a step line: `running` until its result arrives, then `success` or `error`.
export type KitToolStatus = 'running' | 'success' | 'error';
// One tool call, from any harness. `summary` is the call's one-line target ('' draws the name alone); `durationMs`
// left out or null draws no time; `input` left out (`undefined`) draws no Input section, while `null` draws Input
// holding `null`; `result` left out or null draws no Result section.
export interface KitToolCall {
  name: string;
  summary: string;
  status: KitToolStatus;
  durationMs?: number | null;
  input?: unknown;
  result?: string | null;
}
export interface KitToolRow {
  element: HTMLElement;
  update(next: KitToolCall): void;
  isOpen(): boolean;
  setOpen(open: boolean): void;
}
// One step a step line counts: a tool call by its name, or a step that is no call (thinking, a raw event) with
// `name` null. A `KitToolCall` is a `KitStep`.
export interface KitStep {
  name: string | null;
  status: KitToolStatus;
}
// `durationMs` null draws no time.
export interface KitStepLineInput {
  steps: readonly KitStep[];
  durationMs: number | null;
}
// `calls` given: the line toggles a tool row per call under it, built on its first open and kept; left out, the
// line opens nothing and its owner places the rows (Chat's activity line). `open` opens it at once.
export interface KitStepLineOptions {
  calls?: readonly KitToolCall[];
  open?: boolean;
}
export interface KitStepLine {
  element: HTMLElement;
  update(next: KitStepLineInput): void;
  isOpen(): boolean;
  setOpen(open: boolean): void;
}
// A review finding's action, as forms' `FindingAction` names it.
export type KitFindingAction = 'fix_now' | 'follow_up' | 'leave_it';
// `reason` is block markdown, null draws none; `action` set marks a finding's choice, grouped under its action.
export interface KitQuestionChoice {
  label: string;
  recommended: boolean;
  reason: string | null;
  action: KitFindingAction | null;
}
// `headline` is inline markdown, `context` and `rationale` block markdown; an empty string, a null, or an empty
// list draws nothing. `recommendAction` and `actionReasons` are a finding's: the recommended action, and the reason
// given per deferral action.
export interface KitQuestionCardInput {
  headline: string;
  context: string;
  rationale: string | null;
  recommendAction: KitFindingAction | null;
  actionReasons: Readonly<
    Partial<Record<'follow_up' | 'leave_it', string>>
  > | null;
  choices: readonly KitQuestionChoice[];
}

// Every part appends itself to `parent` and returns what it appended, except where its comment says otherwise.
export interface BaseKit {
  el(
    parent: HTMLElement,
    tag: string,
    className?: string,
    text?: string,
  ): HTMLElement;
  // `div` (with `className`) holding `text` as block markdown, each registered fence drawn live; `liveFences: false`
  // keeps every fence that runs its source (an html visual) as code, and still draws one that only formats it
  // (`diff`). A later `markdown` call by the same kit, into the same parent, keeps a fence's view when its language,
  // source and closed flag are unchanged. To keep a visual loaded across a redraw, draw the new markdown before
  // removing the old one.
  markdown(
    parent: HTMLElement,
    text: string,
    className?: string,
    options?: { liveFences?: boolean },
  ): HTMLElement;
  inlineMarkdown(
    parent: HTMLElement,
    text: string,
    className?: string,
  ): HTMLElement;
  // `section.context`: a section header over the text as markdown; nothing and null for blank text.
  section(parent: HTMLElement, label: string, text: string): HTMLElement | null;
  // The keys bound to the owner's command (its short name, as `nextItem`), or to a name holding a `.` read as a
  // qualified id (as `panes.focusLeft`), in the scope of the part drawing, as `keysFor` reads it; null when unbound or
  // for a name no command has. `arg` reads the bind that runs the command with that argument. It reads the keymap once,
  // when called, so text a part draws from it keeps the keys of the part's build after a rebind; draw a hint with
  // `keyHint` for one that follows the keymap.
  keys(command: string, arg?: KitCommandArg): string | null;
  // `span` (with `options.className`): an anchor for the owner's command `command` in the scope of the part drawing;
  // a name holding a `.` names any plugin's command by its qualified id (as `panes.focusLeft`). It shows while that
  // scope is in force and the hints setting is on, and follows keymap changes. `options.label` draws the command's
  // label after the keys, or the given text; `options.arg` shows the bind that runs it with that argument. Empty while
  // unbound or for a short name no command of the owner has. A qualified id no plugin registers yet is empty until one
  // does and binds it.
  keyHint(
    parent: HTMLElement,
    command: string,
    options?: KeyHintOptions,
  ): HTMLElement;
  // A runner for any plugin's command by its qualified id (as `docs.openDoc`), with `arg` when the command declares one:
  // each call runs the command, and getting it runs nothing. It checks the id and `arg` when called, so call it while the
  // part builds: a bad id or `arg` throws, and the part falls back to `default` like any that throws.
  command(qualifiedId: string, arg?: KitCommandArg): () => void;
  // The keys bound to any plugin's command by its qualified id, in the scope of the part drawing; null when unbound.
  // `keys` and `keyHint` read the same scope, and `arg` reads as it does in `keys`. It reads the keymap once, when
  // called, as `keys` does.
  keysFor(qualifiedId: string, arg?: KitCommandArg): string | null;
  // `div.ui-card` with `className` added.
  card(parent: HTMLElement, className?: string): HTMLElement;
  // `span.ui-tag`; tone `neutral` when left out.
  tag(parent: HTMLElement, text: string, tone?: TagTone): HTMLElement;
  // A key hint for `keys` as `keys(command)` returns it, drawn for the platform.
  kbd(parent: HTMLElement, keys: string): HTMLElement;
  // `button.ui-button`, variant `secondary` when left out; never takes focus. `keys` draws its hint after the label. A
  // click runs `command`, a qualified id, with `options.arg`. An id the app does not know, or an `arg` the command does not
  // declare, throws while the part builds, and the part falls back to `default`.
  button(
    parent: HTMLElement,
    label: string,
    command: string,
    options?: KitButtonOptions,
  ): HTMLButtonElement;
  // `h3.ui-section-header`: a sentence-case label over a part of the view.
  sectionHeader(parent: HTMLElement, text: string): HTMLElement;
  // `span.ui-dot` showing `status`.
  statusDot(parent: HTMLElement, status: DotStatus): HTMLElement;
  // Shows `status` on a dot `statusDot` drew; appends nothing.
  setDotStatus(dot: HTMLElement, status: DotStatus): void;
  // `span.ui-meter`: a small bar filled to `percent` (0–100) in `tone`.
  meter(parent: HTMLElement, percent: number, tone: MeterTone): HTMLElement;
  // `span.ui-sparkline`: a line of `values` (0–100, oldest first) in `tone`, the tone of the meter beside it; the line
  // spans the part's width whatever the count. To redraw, call it again in a fresh parent part.
  sparkline(
    parent: HTMLElement,
    values: readonly number[],
    tone: MeterTone,
  ): HTMLElement;
  // `article.ui-finding-card`: one finding's headline, What changes, Why, Performance beside Confidence, Risk and revert,
  // and its Sources folded shut.
  findingCard(parent: HTMLElement, input: FindingCardInput): HTMLElement;
  // `article.ui-memory-review-card`: one recorded rule up for review — its title, summary, intro, The rule, Why it looks
  // stale (a bullet per evidence item), Proposed wording when given, If discarded beside the Record block's Possibly
  // stale tag, and its Sources folded shut. It draws no choices.
  memoryReviewCard(
    parent: HTMLElement,
    input: MemoryReviewCardInput,
  ): HTMLElement;
  // `div.ui-step-line`: a run's step count, each tool's name and count, its failed count and its time. With
  // `options.calls`, its summary toggles a tool row per call under it.
  stepLine(
    parent: HTMLElement,
    input: KitStepLineInput,
    options?: KitStepLineOptions,
  ): KitStepLine;
  // `div.ui-tool-row`: one call's dot, `<name> · <summary>` and time, opening to its Input and Result; flat, with no
  // chevron, while the call has nothing to open. A flat row (nothing to open) that becomes openable on `update` registers its
  // collapsible then, so its place among Chat's expanders follows update order, not DOM order.
  toolRow(parent: HTMLElement, call: KitToolCall): KitToolRow;
  // Each tool's name with its count, most used first, ties in order of first use: `names` is one entry per call, in call
  // order. The step line's own ordering, for any line or dock that counts tools.
  toolCounts(names: readonly string[]): [string, number][];
  // `div.ui-question-card`: a read-only forms question, its headline, context, numbered choices with their reasons; a
  // finding's choices drawn in a group per action.
  questionCard(parent: HTMLElement, input: KitQuestionCardInput): HTMLElement;
  // `1 step` or `<count> steps`: the step line's own count wording, for any line that names a step count.
  stepCount(count: number): string;
  // `.ui-row`: a list or tree row. The app sets `is-selected` and `is-cursor` on the rows it keeps the cursor on.
  row(parent: HTMLElement, options: KitRowOptions): HTMLElement;
  // `p.ui-empty`: one line saying what to do, then `hint`, the key or action that does it.
  emptyState(
    parent: HTMLElement,
    text: string,
    hint?: HTMLElement | null,
  ): HTMLElement;
  // `span.ui-key-prompt`: a static key hint for `keys`, drawn for the platform, with `label` after it.
  keyPrompt(parent: HTMLElement, keys: string, label?: string): HTMLElement;
  // A Codicon named `name` (`chevron-right` draws `codicon-chevron-right`), with each class of `className` added.
  icon(parent: HTMLElement, name: string, className?: string): HTMLElement;
  // `span.ui-key-chevron` reading `text`, placed beside a key hint; it hides and shows with that hint.
  chevron(parent: HTMLElement, text: string): HTMLElement;
  // `span.ui-key-edge`: a focus move's prompt for `command`, named as `keyHint` names it (the core's
  // `panes.focusLeft` or `panes.focusRight` for a move between panes), its hint and chevron as `options` places them.
  edge(
    parent: HTMLElement,
    command: string,
    options: KitEdgeOptions,
  ): HTMLElement;
  // `span.ui-row-trailing` at the end of `row`, for what the row ends with.
  rowTrailing(row: HTMLElement): HTMLElement;
  // How long `ms` lasts, in whole seconds rounded down: `42s` under a minute, `3m 05s` under an hour, else `1h 02m`;
  // a negative span reads `0s`. Appends nothing.
  duration(ms: number): string;
  // Reads the slot `id` (as `core.theme`), any plugin's. It appends nothing.
  state: { read(id: string): KitSlotReader };
}
