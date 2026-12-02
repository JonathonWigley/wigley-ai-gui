// The Labels plugin's slots, its channel between its parts, and the order rule
// both parts read. The `labels.state` slot holds criterion ids, statuses and
// counts, the status and the problem line, the page's `labels.place` slot ids
// and filters, and neither holds an example's text: any agent session
// can read a slot through `read_state` and sends what it reads to its model
// provider. Example rows, the evidence, the judge's text, the reads queue and
// every note travel only over `LabelsChannel`.

import type { CommandKey } from '../../contracts/commands';
import type { ChannelShape } from '../../contracts/plugin';
import type { SlotKey } from '../../contracts/state';

// An answer: yes, no, or not applicable.
export type AnswerValue = 'yes' | 'no' | 'na';
// An answer, or `bad`: the example cannot be judged for the criterion.
export type LabelValue = AnswerValue | 'bad';
export type BadReason = 'instruction' | 'no-moment' | 'cut' | 'other';
export const BAD_REASONS: readonly BadReason[] = [
  'instruction',
  'no-moment',
  'cut',
  'other',
];
export type CriterionStatus = 'active' | 'draft' | 'parked';
// Why a label is stale, set only while `stale` is true: `criterion` means the
// criterion's body changed and its old body is not on file (with the old body
// on file the label waits for re-confirm instead, `reconfirm` true and `stale`
// false); `evidence` means the judge text changed.
export type StaleReason = 'criterion' | 'evidence';

// A split's current labels by value; `bad` counts apart from the answers.
export interface LabelCounts {
  yes: number;
  no: number;
  na: number;
  bad: number;
}

// One criterion of the suite: its status, its pool of examples per split, its
// current labels per split, how many labels are stale, how many examples
// dropped, its bad labels by reason, how many labels wait for re-confirm, and
// its newest calibration, null before any.
export interface LabelsCriterion {
  id: string;
  status: CriterionStatus;
  pool: { test: number; dev: number };
  labels: { test: LabelCounts; dev: LabelCounts };
  stale: number;
  dropped: number;
  bad: { total: number; byReason: Record<BadReason, number> };
  reconfirm: number;
  calibration: { decisive: boolean; judgeModel: string; at: string } | null;
}

// One example cut for a criterion, as the examples pane lists it: `label` is
// its current label, null for none; `dropped` the drop's reason, null when
// kept; `task` the first line of its task, redacted.
export interface LabelsExampleRow {
  id: string;
  private: boolean;
  split: 'test' | 'dev';
  label: LabelValue | null;
  stale: boolean;
  staleReason: StaleReason | null;
  reconfirm: boolean;
  flags: { noMoment: boolean; override: boolean };
  dropped: string | null;
  task: string;
}

export type EvidenceKind = 'user' | 'message' | 'call' | 'question' | 'final';
export interface EvidenceEdit {
  path: string;
  // Null for a Write under `diffs`, and for every Write or Edit under
  // `files`: there is no earlier text.
  old: string | null;
  new: string;
}
export interface EvidenceCall {
  name: string;
  summary: string;
  ok: boolean;
  result: string | null;
  edit: EvidenceEdit | null;
}
// A review finding's action (forms' `FindingAction`).
export type EvidenceAction = 'fix_now' | 'follow_up' | 'leave_it';
// `reason` is the choice's own reason (a question's `choice_reasons` entry, a
// finding choice's reason, an AskUserQuestion option's description); `action`
// is set on a finding's choices only.
export interface EvidenceChoice {
  label: string;
  recommended: boolean;
  reason: string | null;
  action: EvidenceAction | null;
}
// A finding parses as a question with `recommendAction` set. `actionReasons`
// keeps doc-trial's keys, which are action values, not field names:
// `follow_up` and `leave_it`.
export type EvidenceFormItem =
  | {
      kind: 'question';
      summary: string;
      context: string;
      rationale: string | null;
      recommendAction: EvidenceAction | null;
      actionReasons: Partial<Record<'follow_up' | 'leave_it', string>> | null;
      choices: EvidenceChoice[];
    }
  | { kind: 'notice'; badge: string; title: string; context: string };
// One item of doc-trial's evidence list: `text` set for user, message and
// final; `call` for call and question (a form's result is the user's
// answers); `form` for question.
export interface EvidenceItem {
  n: number;
  turn: number;
  kind: EvidenceKind;
  judged: boolean;
  focus: boolean;
  // True only for the item the judge reads as the task: the first user item.
  task: boolean;
  text: string | null;
  call: EvidenceCall | null;
  form: { items: EvidenceFormItem[] } | null;
}

// An example as `labels show` and `read show` give it.
export interface LabelsExample {
  id: string;
  private: boolean;
  split: 'test' | 'dev';
  dropped: string | null;
  task: string;
}

// One example as the judge reads it for one criterion, mirroring
// `doc-trial.labels.show/2`. `previousBody` is the body the current label was
// given under, set only while `label.reconfirm` is true.
export interface LabelsExampleView {
  criterion: {
    id: string;
    body: string;
    question: string;
    yesWhen: string[];
    noWhen: string[];
    lookAt: string | null;
    notFor: string | null;
    focus: string[];
    status: CriterionStatus;
    previousBody: string | null;
  };
  example: LabelsExample;
  evidence: EvidenceItem[];
  // `override` set means the pool screen flagged the example; its `quote` is
  // null when the screen flagged it with no quote.
  flags: { noMoment: boolean; override: { quote: string | null } | null };
  text: string;
  textSha: string;
  label: {
    value: LabelValue;
    reason: BadReason | null;
    note: string;
    at: string;
    stale: boolean;
    staleReason: StaleReason | null;
    reconfirm: boolean;
  } | null;
}

export type ReadVerdict = 'wrong' | 'fine';
export interface ReadsQueueRow {
  id: string;
  private: boolean;
  task: string;
  read: { verdict: ReadVerdict; at: string } | null;
}
export interface ReadsQueue {
  target: number;
  read: number;
  kinds: {
    count: number;
    groupedAt: string | null;
    addedInLast10: number | null;
  };
  examples: ReadsQueueRow[];
}
// One example in the Read pass: its evidence built with no criterion, and its
// read, null before one.
export interface ReadView {
  example: LabelsExample;
  evidence: EvidenceItem[];
  read: { verdict: ReadVerdict; note: string; at: string } | null;
}

// `unbound` while no strategy is picked, with the pick's problem; `loading`
// until a binding's first read ends; `ready` after a read; `refused` after a
// read that failed, with its problem, keeping this binding's last ready
// `need` and `criteria`. `criteria` is in calibrating order, closest first.
export interface LabelsState {
  status: 'unbound' | 'loading' | 'ready' | 'refused';
  problem: string | null;
  need: number;
  criteria: LabelsCriterion[];
}

export const labelsStateSlot: SlotKey<LabelsState, 'main', 'labels'> = {
  id: 'labels.state',
  process: 'main',
  kind: 'value',
};

export type LabelsWriteResult = { ok: true } | { ok: false; problem: string };

// The examples pane's home filter: every example, the private ones, or the
// public ones.
export type HomeFilter = 'all' | 'private' | 'public';

// The examples pane's state filter: `toLabel` the examples not dropped with no
// current label or a stale one; `labelled` the current labels not stale;
// `stale` the stale ones; `dropped` the dropped ones; `all` every example.
export type StateFilter = 'toLabel' | 'labelled' | 'stale' | 'dropped' | 'all';

// What a page reload puts back in Labels mode: the cursor criterion's and
// example's ids, each null with none, whether the Read row holds the cursor
// (`example` then the queue cursor's example and `criterion` null), the two
// filters and the text filter on ids. It holds ids, the Read row flag and
// filters only, never an example's text. A value saved with no `read` field
// reads as `read: false`.
export interface LabelsPlace {
  criterion: string | null;
  example: string | null;
  read: boolean;
  home: HomeFilter;
  state: StateFilter;
  filter: string;
}

export const labelsPlaceSlot: SlotKey<LabelsPlace, 'page', 'labels'> = {
  id: 'labels.place',
  process: 'page',
  kind: 'value',
};

// Puts the criterion cursor on the criterion whose id is `arg`, as a click on
// its row does.
export const labelsSelectCriterionCommand: CommandKey<
  string,
  'labels.selectCriterion'
> = { id: 'labels.selectCriterion' };

// Puts the example cursor on the example whose id is `arg`, as a click on its
// row does.
export const labelsSelectExampleCommand: CommandKey<
  string,
  'labels.selectExample'
> = { id: 'labels.selectExample' };

// The page's calls into main, and main's `changed`, sent after a watched
// change or a write, on which the page asks again. The writes are channel
// calls only the page makes, never commands; a page command that leads to one
// is risky, so `run_command` runs it only on the user's Allow. `undo` names
// the example it stepped back, or the one it failed on, null when nothing was
// undone; `undoRead` names the example whose read it stepped back, null when
// it stepped none back.
export interface LabelsChannel extends ChannelShape {
  invoke: {
    examples(criterion: string): Promise<LabelsExampleRow[]>;
    show(criterion: string, example: string): Promise<LabelsExampleView>;
    answer(
      criterion: string,
      example: string,
      value: AnswerValue,
      note: string,
    ): Promise<LabelsWriteResult>;
    answerBad(
      criterion: string,
      example: string,
      reason: BadReason,
      note: string,
    ): Promise<LabelsWriteResult>;
    keep(criterion: string, example: string): Promise<LabelsWriteResult>;
    undo(): Promise<
      LabelsWriteResult & { criterion: string | null; example: string | null }
    >;
    drop(example: string, reason: string): Promise<LabelsWriteResult>;
    undrop(example: string): Promise<LabelsWriteResult>;
    readQueue(): Promise<ReadsQueue>;
    readShow(example: string): Promise<ReadView>;
    readNote(
      example: string,
      verdict: ReadVerdict,
      note: string,
    ): Promise<LabelsWriteResult>;
    undoRead(): Promise<LabelsWriteResult & { example: string | null }>;
  };
  messages: { changed: Record<string, never> };
}

// How many test-split answers a criterion still lacks to calibrate: the yes
// and the no answers it is short of `need`, each counted down to 0.
export function distanceToCalibrate(
  criterion: LabelsCriterion,
  need: number,
): number {
  const { yes, no } = criterion.labels.test;
  return Math.max(0, need - yes) + Math.max(0, need - no);
}
