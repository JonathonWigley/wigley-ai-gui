import type {
  BaseKit,
  KitNoticeLine,
  KitQuestionCardInput,
  KitQuestionChoice,
  KitRowOptions,
  KitToolCall,
  PromptActionInput,
} from '../../../shared/page/layout-host/kit';

// The contract of a Labels layout. Each part appends its root element to `parent` and returns it; the app sets
// `data-layout="<name>"` and `data-layout-owner="labels"` on that root. A layout's `layout.css` restyles under
// `[data-layout-owner="labels"][data-layout="<name>"]`.
//
// Slots. A slot member places an element the app owns or fills:
// - `rows` (criteria) → `ol.labels-criteria-rows`; the app replaces its children with the `readRow`, then
//   `li.labels-status-slot`, which takes no box of its own and holds the `status` part, then the `criterionRow`s.
// - `filterBar` → `div.labels-filter-bar`; the app draws the `filters` part into it on each render, or in Read mode
//   the `queueHeader` once the queue was read.
// - `filterBox` places the app's filter frame (`labels-filter`) and returns it; the app keeps the one frame and its
//   input across every redraw.
// - `rows` (examples) → `ol.labels-example-rows`; the app replaces its children with the `exampleRow`s, or in Read
//   mode the `queueRow`s, or the `empty` part, on each draw.
// - `body` → `div.labels-judge-body`; the app draws `judgeHead`, `gradingBlock`, `conversation`, `answers` and
//   `judgeText` into it, in that order; in Read mode `judgeHead`, `conversation` and `readAnswers`.
// - `noteBox`, `dropBox` and `badBox` (the `answers` and `readAnswers` parts') place the app's note, drop-reason and
//   bad-note frames (`labels-note`, `labels-drop`, `labels-bad`) and return them; the app keeps each `hidden` while its
//   box is closed. While neither part draws, the app places them at the end of the judge body.
// Each slot places once per draw: a slot called twice throws `<slot> placed twice`, which fails the part, so it
// draws with `default`. A slot a part leaves out is appended at the end of the part's root.
// The app sets the click on each `readRow`, `criterionRow`, `exampleRow` and `queueRow` root and toggles `is-selected`
// and `is-cursor` there, so a row gives `kit.row` no click.
//
// The class names `labels-example-task` (an example or queue row's task line) and `labels-judge-text` (the judge text's one
// `pre`, present only while its fold is open) are part of this contract: the self-test reads them, so a layout keeps
// them. So is the class `labels-entry` with `data-n="<n>"` on each conversation entry's root but a `divider`'s: the
// app scrolls to a moment and toggles `is-cursor` on it through `[data-n]`.

// A pane's root, appended to `parent`. The `criteria` and `examples` roots fill their pane, a grid of one
// `minmax(0, 1fr)` cell, and lay out their own children; the `judge` root sits in the pane that scrolls.
export interface LabelsPane {
  element: HTMLElement;
}

// An answer: yes, no, not applicable, or bad (the example cannot be judged).
export type LabelValue = 'yes' | 'no' | 'na' | 'bad';

// Why an example cannot be judged: the task told the agent otherwise, nothing in it where this could happen, the cut
// leaves out what deciding needs, or another reason.
export type BadReason = 'instruction' | 'no-moment' | 'cut' | 'other';

// The examples pane's filters: `home` every example, the private or the public ones; `state` the ones to label (no
// current label, a stale one or one waiting to be re-confirmed, not dropped), the labelled, stale or dropped ones, or
// all.
export type HomeFilter = 'all' | 'private' | 'public';
export type StateFilter = 'toLabel' | 'labelled' | 'stale' | 'dropped' | 'all';

// The criteria pane's status, under the Read row: `unbound` while no plugin binds Labels, `problem` saying why when
// main knows; `loading` until the first read ends; `refused` after a failed read, `problem` its line, over the last
// criteria read; `ready` after a read. `isEmpty` is true when no criterion shows. Ready and not empty draws nothing
// visible.
export interface StatusInput {
  status: 'unbound' | 'loading' | 'ready' | 'refused';
  problem: string | null;
  isEmpty: boolean;
}

// The Read row, first in the criteria pane: `read` of `target` examples read once the queue was read, both 0 before;
// `isSelected` while it holds the criteria cursor.
export interface ReadRowInput {
  read: number;
  target: number;
  isSelected: boolean;
}

// One criterion's row. `status` is `draft` for a criterion drafted from reads, `parked` for one no read supports,
// `active` otherwise; `need` is the test answers of each value calibration needs; `testYes` and `testNo` the
// test-split answers it holds; `na` the not-applicable answers of both splits; `bad.total` its bad answers and
// `bad.line` the whole second detail line, `bad <total>: <code> <n>, …` in reason order with each code above 0, null
// at 0; `reconfirm` the answers waiting to be re-confirmed; `stale` and `dropped` its stale labels and dropped
// examples; `distance` the answers it still lacks (0 when ready); `poolShort` how many more unlabelled test examples
// it needs than it has (0 when the pool holds enough); `isCalibrated` whether its newest calibration was decisive.
export interface CriterionRowInput {
  id: string;
  status: 'active' | 'draft' | 'parked';
  need: number;
  testYes: number;
  testNo: number;
  na: number;
  bad: { total: number; line: string | null };
  reconfirm: number;
  stale: number;
  dropped: number;
  distance: number;
  poolShort: number;
  isCalibrated: boolean;
}

// The examples pane: `isReading` while it holds the Read queue.
export interface ExamplesPaneInput {
  isReading: boolean;
}

// The examples pane's filters as set now; `filter` is the text filter on ids, `''` for none. A layout's filter
// buttons run `labels.setHomeFilter` and `labels.setStateFilter` with a value as their arg.
export interface FiltersInput {
  home: HomeFilter;
  state: StateFilter;
  filter: string;
}

// One example's row. `label` is its current answer, null for none; `isStale` true when that answer was given to
// another version of the criterion or record; `isReconfirm` true when it waits to be re-confirmed under a reworded
// criterion; `isOverride` true when the task holds an instruction that overrides the criterion; `isNoMoment` true when
// nothing in the example matches where the criterion looks; `dropped` the drop's reason, null when kept; `task` the
// first line of its task. `prompt` is the actions that act on the row while it is the cursor row, in order, each
// drawn with `kit.keyHint(parent, action.command, { label: action.label })`; empty on every other row.
export interface ExampleRowInput {
  id: string;
  isPrivate: boolean;
  split: 'test' | 'dev';
  label: LabelValue | null;
  isStale: boolean;
  isReconfirm: boolean;
  isOverride: boolean;
  isNoMoment: boolean;
  dropped: string | null;
  task: string;
  prompt: readonly PromptActionInput[];
}

// Why the examples pane shows no rows: its examples being read, a read that failed (`problem` its line), none cut
// for `criterion`, or filters that match none; in Read mode the queue being read, its read failed (`problem` its
// line), or an empty queue.
export interface EmptyInput {
  reason:
    | 'reading'
    | 'failed'
    | 'noExamples'
    | 'filtered'
    | 'queueReading'
    | 'queueFailed'
    | 'queueEmpty';
  criterion: string | null;
  problem: string | null;
}

// The Read queue's header: `read` of `target` examples read, `kinds` the failure kinds grouped so far, and
// `addedInLast10` the kinds the last 10 reads added, null before the first grouping.
export interface QueueHeaderInput {
  read: number;
  target: number;
  kinds: number;
  addedInLast10: number | null;
}

// One Read queue row: its id, the first line of its task (null for a private example, whose task never shows), its
// read's verdict (null before one), and `prompt` the actions on the cursor row, each drawn with
// `kit.keyHint(parent, action.command, { label: action.label })`; empty on every other row.
export interface QueueRowInput {
  id: string;
  task: string | null;
  isPrivate: boolean;
  verdict: 'wrong' | 'fine' | null;
  prompt: readonly PromptActionInput[];
}

// The read view's answers: the current read's verdict (null before one), its note (`''` for none), the note waiting
// to go with the next read (null for none), and `prompt` the key row's actions.
export interface ReadAnswersInput {
  verdict: 'wrong' | 'fine' | null;
  note: string;
  pendingNote: string | null;
  prompt: readonly PromptActionInput[];
}

// The judge view's head. `kind` is `none` with no example under the cursor, `reading` while it is read, `failed`
// when the read failed (`problem` its line), and `shown` with `example` and `label` (its current answer, null for
// none) filled; both are null otherwise. While `kind` is not `shown`, no other judge part draws. `isReading` in the
// read view, whose example has no answer.
export interface JudgeHeadInput {
  kind: 'none' | 'reading' | 'failed' | 'shown';
  isReading: boolean;
  problem: string | null;
  example: {
    id: string;
    isPrivate: boolean;
    split: 'test' | 'dev';
    dropped: string | null;
  } | null;
  label: { value: LabelValue; isStale: boolean; isReconfirm: boolean } | null;
}

// One run of a word diff: text both bodies hold, or text only the old or only the new one holds.
export interface DiffSegment {
  kind: 'same' | 'removed' | 'added';
  text: string;
}

// A Where to look pin: its text, and the moment it goes to, the `labels.goToMoment` arg.
export interface MomentPin {
  label: string;
  index: number;
}

// What the example is graded on. `pins` are the first moments and `morePins` how many more there are; `moment.index`
// is the moment the cursor is on, null before a step, of `moment.count`. `isNoMoment` says nothing in the example
// matches where the criterion looks; `override` is set when the task holds an instruction that overrides the
// criterion, its `quote` null when none was stored. `reworded` is the old body against the new while the answer
// waits to be re-confirmed, null otherwise.
export interface GradingBlockInput {
  criterion: {
    id: string;
    question: string;
    yesWhen: readonly string[];
    noWhen: readonly string[];
    lookAt: string | null;
  };
  pins: readonly MomentPin[];
  morePins: number;
  moment: { index: number | null; count: number };
  isNoMoment: boolean;
  override: { quote: string | null } | null;
  reworded: readonly DiffSegment[] | null;
}

// A form the agent sent: each question with its fields as `kit.questionCard` takes them, and the form's notices.
export interface FormInput {
  questions: readonly {
    headline: string;
    context: string;
    choices: readonly KitQuestionChoice[];
    rationale: KitQuestionCardInput['rationale'];
    recommendAction: KitQuestionCardInput['recommendAction'];
    actionReasons: KitQuestionCardInput['actionReasons'];
  }[];
  notices: readonly KitNoticeLine[];
}

// One conversation entry, `n` its evidence item's order (a `steps` entry's first call's) and `turn` its user turn.
// `isJudged` is false for what the judge does not read; `isFocus` marks a moment where the criterion looks, which a
// `call` entry always is. A `divider` comes before the final message, `steps` counting its turn's calls and forms.
export type ConversationEntry =
  | {
      kind: 'user' | 'message' | 'final';
      n: number;
      turn: number;
      text: string;
      isJudged: boolean;
      isFocus: boolean;
    }
  | {
      kind: 'steps';
      n: number;
      turn: number;
      calls: readonly KitToolCall[];
      isJudged: boolean;
    }
  | {
      kind: 'call';
      n: number;
      turn: number;
      call: KitToolCall;
      isJudged: boolean;
    }
  | {
      kind: 'question';
      n: number;
      turn: number;
      form: FormInput;
      isJudged: boolean;
      isFocus: boolean;
    }
  | { kind: 'divider'; turn: number; steps: number };

export interface ConversationInput {
  entries: readonly ConversationEntry[];
}

// One answer row: its value, its one-line meaning, and whether it is the current answer.
export interface AnswerRowInput {
  value: LabelValue;
  meaning: string;
  isSelected: boolean;
}

// The answer rows and what sits under them. `badReason` is the current bad answer's reason, null otherwise;
// `isReconfirm` is true while the selected row's answer waits to be re-confirmed; `isBadPickOpen` while the
// bad-example reason pick is open; `badReasons` the pick's reasons in order, the nth running `labels.pickBadReason`
// with n; `dropped` the drop's reason, null when kept; `pendingNote` the note waiting to go with the next answer,
// null for none; `note` the current answer's note, `''` for none. `prompt` is the key row's actions, each drawn with
// `kit.keyHint(parent, action.command, { label: action.label })`.
export interface AnswersInput {
  rows: readonly AnswerRowInput[];
  badReason: BadReason | null;
  isReconfirm: boolean;
  isBadPickOpen: boolean;
  badReasons: readonly BadReason[];
  dropped: string | null;
  pendingNote: string | null;
  note: string;
  prompt: readonly PromptActionInput[];
}

// What the judge reads, exactly, shown only while `isShown`.
export interface JudgeTextInput {
  text: string;
  isShown: boolean;
}

// The kit every Labels part draws with: the base kit, its keys in the part's scope.
export interface LabelsKit extends BaseKit {}
export interface CriteriaKit extends LabelsKit {
  rows(parent: HTMLElement): HTMLElement;
}
export interface ExamplesKit extends LabelsKit {
  filterBar(parent: HTMLElement): HTMLElement;
  filterBox(parent: HTMLElement): HTMLElement;
  rows(parent: HTMLElement): HTMLElement;
}
export interface JudgeKit extends LabelsKit {
  body(parent: HTMLElement): HTMLElement;
}
export interface AnswersKit extends LabelsKit {
  noteBox(parent: HTMLElement): HTMLElement;
  dropBox(parent: HTMLElement): HTMLElement;
  badBox(parent: HTMLElement): HTMLElement;
}
export interface RowKit extends LabelsKit {}

// A user layout defines only the parts it changes; `default` draws the rest. The `criteria`, `examples` and `judge`
// panes are drawn into app-owned containers once per layout set, and the `examples` and `judge` panes again each time
// Read mode starts or ends; `readRow`, `criterionRow`, `filters`, `exampleRow`, `queueHeader`, `queueRow` and `empty`
// on every render, one call per item; `status` on every render that changes its input, and again after each layout
// set. Each judge part draws again only when its own input changed: `conversation` once per example view read, and
// `judgeText` when the fold opens or closes or the text changed. Kit scopes: `criteria`, `status`, `readRow` and
// `criterionRow` `labels.criteria`; `examples`, `filters`, `exampleRow` and `empty` `labels.examples`; `judge` and the
// five judge parts `labels.judge`. In Read mode the `examples` pane, `queueHeader`, `queueRow` and `empty` take
// `labels.queue`, and the `judge` pane, `judgeHead`, `conversation` and `readAnswers` take `labels.read`. A user
// layout draws the hints of its keys that are not vim keys itself: `rescan` and `undo` in the criteria pane;
// `filter`, `rescan`, `cycleHome` and `cycleState` in the examples pane; `rescan` in `queueHeader`; the moment edge
// prompts (`prevMoment`, `nextMoment`) in `gradingBlock`; in `answers` each row's answer key (`answerYes`,
// `answerNo`, `answerNa`, `answerBad`), `keep` on the selected row while it waits to be re-confirmed, and the prompt's
// actions; in `readAnswers` each row's key (`readWrong`, `readFine`) and the prompt's actions; `toggleJudgeText` in
// `judgeText`; and the prompt's actions on an `exampleRow` and a `queueRow`. The pick's `pickBadReason` keys live in
// the pushed `labels.badReason` scope, which no part draws in, so the pick draws its numbers 1 to 4 as text.
export interface LabelsLayout {
  criteria?(parent: HTMLElement, kit: CriteriaKit): LabelsPane;
  status?(parent: HTMLElement, input: StatusInput, kit: LabelsKit): HTMLElement;
  readRow?(parent: HTMLElement, input: ReadRowInput, kit: RowKit): HTMLElement;
  criterionRow?(
    parent: HTMLElement,
    input: CriterionRowInput,
    kit: RowKit,
  ): HTMLElement;
  examples?(
    parent: HTMLElement,
    input: ExamplesPaneInput,
    kit: ExamplesKit,
  ): LabelsPane;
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
  queueHeader?(
    parent: HTMLElement,
    input: QueueHeaderInput,
    kit: LabelsKit,
  ): HTMLElement;
  queueRow?(
    parent: HTMLElement,
    input: QueueRowInput,
    kit: RowKit,
  ): HTMLElement;
  judge?(parent: HTMLElement, kit: JudgeKit): LabelsPane;
  judgeHead?(
    parent: HTMLElement,
    input: JudgeHeadInput,
    kit: LabelsKit,
  ): HTMLElement;
  gradingBlock?(
    parent: HTMLElement,
    input: GradingBlockInput,
    kit: LabelsKit,
  ): HTMLElement;
  conversation?(
    parent: HTMLElement,
    input: ConversationInput,
    kit: LabelsKit,
  ): HTMLElement;
  answers?(
    parent: HTMLElement,
    input: AnswersInput,
    kit: AnswersKit,
  ): HTMLElement;
  judgeText?(
    parent: HTMLElement,
    input: JudgeTextInput,
    kit: LabelsKit,
  ): HTMLElement;
  readAnswers?(
    parent: HTMLElement,
    input: ReadAnswersInput,
    kit: AnswersKit,
  ): HTMLElement;
}

// A layout with every part defined, as `default` is.
export interface CompleteLabelsLayout extends Required<LabelsLayout> {}

export type { KitRowOptions };
