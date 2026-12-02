import type { Files, FileStat } from '../../../contracts/files';
import type { ProcessRunner } from '../../../contracts/processes';
import { isJsonObject, type JsonObject } from '../../../shared/json';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import {
  type AnswerValue,
  BAD_REASONS,
  type BadReason,
  type CriterionStatus,
  type EvidenceAction,
  type EvidenceCall,
  type EvidenceChoice,
  type EvidenceFormItem,
  type EvidenceItem,
  type EvidenceKind,
  type LabelCounts,
  type LabelsCriterion,
  type LabelsExample,
  type LabelsExampleRow,
  type LabelsExampleView,
  type LabelValue,
  type ReadsQueue,
  type ReadsQueueRow,
  type ReadVerdict,
  type ReadView,
  type StaleReason,
} from '../contract';

// One `label` write: an answer, a bad answer with its reason, a keep of the
// current label, or an undo of the example's newest answer row.
export type LabelWrite =
  | { kind: 'answer'; value: AnswerValue; note: string }
  | { kind: 'bad'; reason: BadReason; note: string }
  | { kind: 'keep' }
  | { kind: 'undo' };

// The calls Labels makes of doc-trial, each one run of its script. Every
// rejection's message is a fixed text naming the verb, or doc-trial's own
// refusal line: none quotes stdout, stderr or a parse error, which can hold
// record text.
export interface DocTrialCli {
  criteria(signal?: AbortSignal): Promise<{
    watch: string[];
    need: number;
    criteria: LabelsCriterion[];
  }>;
  examples(criterion: string): Promise<LabelsExampleRow[]>;
  show(criterion: string, example: string): Promise<LabelsExampleView>;
  label(criterion: string, example: string, write: LabelWrite): Promise<void>;
  // A reason drops the example; null undrops it.
  setDropped(example: string, reason: string | null): Promise<void>;
  readQueue(): Promise<ReadsQueue>;
  readShow(example: string): Promise<ReadView>;
  readNote(example: string, verdict: ReadVerdict, note: string): Promise<void>;
  // Resolves with the example the undo stepped back, or null when doc-trial
  // held no read to undo (it exits 0 then).
  readUndo(): Promise<string | null>;
}

// doc-trial's refusal, its exit 4: the message is its last non-empty stderr
// line, or `doc-trial <verb> refused` when it wrote none.
export class DocTrialRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DocTrialRefusal';
  }
}

export interface DocTrialCliDeps {
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  files: Pick<Files, 'stat'>;
}

type Verb =
  | 'labels criteria'
  | 'labels examples'
  | 'labels show'
  | 'label'
  | 'example drop'
  | 'example undrop'
  | 'read queue'
  | 'read show'
  | 'read note'
  | 'read undo';

const REFUSAL_EXIT = 4;

const CRITERIA_TIMEOUT_MS = 60_000;
const EXAMPLES_TIMEOUT_MS = 60_000;
const SHOW_TIMEOUT_MS = 30_000;
const WRITE_TIMEOUT_MS = 30_000;
const READ_QUEUE_TIMEOUT_MS = 60_000;

const CRITERIA_SCHEMA = 'doc-trial.labels.criteria/2';
const EXAMPLES_SCHEMA = 'doc-trial.labels.examples/2';
const SHOW_SCHEMA = 'doc-trial.labels.show/2';
const WRITTEN_SCHEMA = 'doc-trial.labels.written/2';
const READS_QUEUE_SCHEMA = 'doc-trial.reads.queue/1';
const READS_SHOW_SCHEMA = 'doc-trial.reads.show/1';
const READS_WRITTEN_SCHEMA = 'doc-trial.reads.written/1';

const LABEL_VALUES: readonly LabelValue[] = ['yes', 'no', 'na', 'bad'];
const SPLITS: readonly ('test' | 'dev')[] = ['test', 'dev'];
const STATUSES: readonly CriterionStatus[] = ['active', 'draft', 'parked'];
const STALE_REASONS: readonly StaleReason[] = ['criterion', 'evidence'];
const EVIDENCE_KINDS: readonly EvidenceKind[] = [
  'user',
  'message',
  'call',
  'question',
  'final',
];
const EVIDENCE_ACTIONS: readonly EvidenceAction[] = [
  'fix_now',
  'follow_up',
  'leave_it',
];
const ACTION_REASON_KEYS: readonly ('follow_up' | 'leave_it')[] = [
  'follow_up',
  'leave_it',
];
const FORM_ITEM_KINDS: readonly EvidenceFormItem['kind'][] = [
  'question',
  'notice',
];
const VERDICTS: readonly ReadVerdict[] = ['wrong', 'fine'];

// The one place the app runs doc-trial: `<python> -X utf8 <script> <args>`
// with the Python `resolveProgram('python')` gives, its own args leading, no
// shell and no working folder; `script` has `~` already expanded. No Python,
// or no file at `script`, runs nothing and rejects.
export function docTrialCli(
  deps: DocTrialCliDeps,
  script: string,
): DocTrialCli {
  const run = (
    verb: Verb,
    args: string[],
    timeoutMs: number,
    signal?: AbortSignal,
  ) => runDocTrial(deps, script, verb, args, timeoutMs, signal);
  return {
    async criteria(signal) {
      const verb = 'labels criteria';
      const stdout = await run(
        verb,
        ['labels', 'criteria', '--json'],
        CRITERIA_TIMEOUT_MS,
        signal,
      );
      return readReply(stdout, verb, CRITERIA_SCHEMA, readCriteria);
    },
    async examples(criterion) {
      const verb = 'labels examples';
      const stdout = await run(
        verb,
        ['labels', 'examples', criterion, '--json'],
        EXAMPLES_TIMEOUT_MS,
      );
      return readReply(stdout, verb, EXAMPLES_SCHEMA, readExamples);
    },
    async show(criterion, example) {
      const verb = 'labels show';
      const stdout = await run(
        verb,
        ['labels', 'show', criterion, example, '--json'],
        SHOW_TIMEOUT_MS,
      );
      return readReply(stdout, verb, SHOW_SCHEMA, readShow);
    },
    async label(criterion, example, write) {
      const verb = 'label';
      const stdout = await run(
        verb,
        ['label', criterion, example, ...labelArgs(write), '--json'],
        WRITE_TIMEOUT_MS,
      );
      readReply(stdout, verb, WRITTEN_SCHEMA, readWritten);
    },
    async setDropped(example, reason) {
      if (reason === null) {
        await run(
          'example undrop',
          ['example', 'undrop', example],
          WRITE_TIMEOUT_MS,
        );
        return;
      }
      await run(
        'example drop',
        ['example', 'drop', example, `--reason=${reason}`],
        WRITE_TIMEOUT_MS,
      );
    },
    async readQueue() {
      const verb = 'read queue';
      const stdout = await run(
        verb,
        ['read', 'queue', '--json'],
        READ_QUEUE_TIMEOUT_MS,
      );
      return readReply(stdout, verb, READS_QUEUE_SCHEMA, readReadsQueue);
    },
    async readShow(example) {
      const verb = 'read show';
      const stdout = await run(
        verb,
        ['read', 'show', example, '--json'],
        SHOW_TIMEOUT_MS,
      );
      return readReply(stdout, verb, READS_SHOW_SCHEMA, readReadView);
    },
    async readNote(example, verdict, note) {
      const verb = 'read note';
      const stdout = await run(
        verb,
        ['read', 'note', example, verdict, ...noteArgs(note), '--json'],
        WRITE_TIMEOUT_MS,
      );
      readReply(stdout, verb, READS_WRITTEN_SCHEMA, readReadWritten);
    },
    async readUndo() {
      const verb = 'read undo';
      const stdout = await run(
        verb,
        ['read', 'undo', '--json'],
        WRITE_TIMEOUT_MS,
      );
      return readReply(stdout, verb, READS_WRITTEN_SCHEMA, readReadWritten);
    },
  };
}

function labelArgs(write: LabelWrite): string[] {
  switch (write.kind) {
    case 'answer':
      return [write.value, ...noteArgs(write.note)];
    case 'bad':
      return ['bad', `--reason=${write.reason}`, ...noteArgs(write.note)];
    case 'keep':
      return ['--keep'];
    case 'undo':
      return ['--undo'];
  }
}

// The note rides glued to its flag, and only when it holds text: argparse
// refuses a separate value that starts with `-`.
function noteArgs(note: string): string[] {
  return note === '' ? [] : [`--note=${note}`];
}

// Resolves with stdout on exit 0. A run that cannot start, or one `signal`
// stopped, rejects with the runner's own error.
async function runDocTrial(
  deps: DocTrialCliDeps,
  script: string,
  verb: Verb,
  args: string[],
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<string> {
  const python = await deps.processes.resolveProgram('python');
  if (python === null) {
    throw new Error(programNotFoundMessage('python'));
  }
  await requireScript(deps.files, script);
  const result = await deps.processes.run(
    python.command,
    [...python.args, '-X', 'utf8', script, ...args],
    { timeoutMs, signal },
  );
  if (result.timedOut) {
    throw new Error(`doc-trial ${verb} timed out`);
  }
  if (result.code === REFUSAL_EXIT) {
    throw new DocTrialRefusal(
      lastNonEmptyLine(result.stderr) ?? `doc-trial ${verb} refused`,
    );
  }
  if (result.code !== 0) {
    throw new Error(`doc-trial ${verb} exited ${result.code}`);
  }
  return result.stdout;
}

async function requireScript(
  files: Pick<Files, 'stat'>,
  script: string,
): Promise<void> {
  let found: FileStat | null;
  try {
    found = await files.stat(script);
  } catch {
    throw new Error(`doc-trial script could not be checked at ${script}`);
  }
  if (found === null || found.isFolder) {
    throw new Error(`No doc-trial script at ${script}`);
  }
}

function lastNonEmptyLine(text: string): string | null {
  const lines = text.split('\n').map((line) => line.trim());
  return lines.findLast((line) => line !== '') ?? null;
}

// A field a reply lacks or holds in the wrong type; its message is the field's
// path, never its value.
class MissingField extends Error {}

// The value `read` builds from stdout's one JSON object, once its `schema` is
// `schema`.
function readReply<T>(
  stdout: string,
  verb: Verb,
  schema: string,
  read: (reply: JsonObject) => T,
): T {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`doc-trial ${verb} printed no JSON`);
  }
  if (!isJsonObject(parsed)) {
    throw new Error(`doc-trial ${verb} printed no JSON`);
  }
  if (parsed.schema !== schema) {
    const shown = typeof parsed.schema === 'string' ? parsed.schema : 'none';
    throw new Error(`doc-trial ${verb} printed schema ${shown}, not ${schema}`);
  }
  try {
    return read(parsed);
  } catch (error) {
    if (error instanceof MissingField) {
      throw new Error(
        `doc-trial ${verb} printed a reply missing ${error.message}`,
      );
    }
    throw error;
  }
}

function readCriteria(reply: JsonObject) {
  return {
    watch: requireStrings(reply.watch, 'watch'),
    need: requireNumber(reply.need, 'need'),
    criteria: requireArray(reply.criteria, 'criteria').map((criterion, index) =>
      readCriterion(criterion, `criteria[${index}]`),
    ),
  };
}

// `question` is checked and not kept: a draft's question can come from the
// user's private read notes, and these criteria reach the slot.
function readCriterion(value: unknown, at: string): LabelsCriterion {
  const criterion = requireRecord(value, at);
  const id = requireString(criterion.id, `${at}.id`);
  requireString(criterion.question, `${at}.question`);
  const pool = requireRecord(criterion.pool, `${at}.pool`);
  const labels = requireRecord(criterion.labels, `${at}.labels`);
  return {
    id,
    status: requireWord(criterion.status, `${at}.status`, STATUSES),
    pool: {
      test: requireNumber(pool.test, `${at}.pool.test`),
      dev: requireNumber(pool.dev, `${at}.pool.dev`),
    },
    labels: {
      test: readCounts(labels.test, `${at}.labels.test`),
      dev: readCounts(labels.dev, `${at}.labels.dev`),
    },
    stale: requireNumber(criterion.stale, `${at}.stale`),
    dropped: requireNumber(criterion.dropped, `${at}.dropped`),
    bad: readBadCounts(criterion.bad, `${at}.bad`),
    reconfirm: requireNumber(criterion.reconfirm, `${at}.reconfirm`),
    calibration: readCalibration(criterion.calibration, `${at}.calibration`),
  };
}

function readCounts(value: unknown, at: string): LabelCounts {
  const counts = requireRecord(value, at);
  return {
    yes: requireNumber(counts.yes, `${at}.yes`),
    no: requireNumber(counts.no, `${at}.no`),
    na: requireNumber(counts.na, `${at}.na`),
    bad: requireNumber(counts.bad, `${at}.bad`),
  };
}

function readBadCounts(value: unknown, at: string): LabelsCriterion['bad'] {
  const bad = requireRecord(value, at);
  const byReason = requireRecord(bad.by_reason, `${at}.by_reason`);
  return {
    total: requireNumber(bad.total, `${at}.total`),
    byReason: {
      instruction: requireNumber(
        byReason.instruction,
        `${at}.by_reason.instruction`,
      ),
      'no-moment': requireNumber(
        byReason['no-moment'],
        `${at}.by_reason.no-moment`,
      ),
      cut: requireNumber(byReason.cut, `${at}.by_reason.cut`),
      other: requireNumber(byReason.other, `${at}.by_reason.other`),
    },
  };
}

function readCalibration(
  value: unknown,
  at: string,
): LabelsCriterion['calibration'] {
  if (value === null) {
    return null;
  }
  const calibration = requireRecord(value, at);
  return {
    decisive: requireBoolean(calibration.decisive, `${at}.decisive`),
    judgeModel: requireString(calibration.judge_model, `${at}.judge_model`),
    at: requireString(calibration.at, `${at}.at`),
  };
}

function readExamples(reply: JsonObject): LabelsExampleRow[] {
  requireString(reply.criterion, 'criterion');
  return requireArray(reply.examples, 'examples').map((row, index) =>
    readRow(row, `examples[${index}]`),
  );
}

function readRow(value: unknown, at: string): LabelsExampleRow {
  const row = requireRecord(value, at);
  const flags = requireRecord(row.flags, `${at}.flags`);
  return {
    id: requireString(row.id, `${at}.id`),
    private: requireBoolean(row.private, `${at}.private`),
    split: requireWord(row.split, `${at}.split`, SPLITS),
    label: nullableWord(row.label, `${at}.label`, LABEL_VALUES),
    stale: requireBoolean(row.stale, `${at}.stale`),
    staleReason: nullableWord(
      row.stale_reason,
      `${at}.stale_reason`,
      STALE_REASONS,
    ),
    reconfirm: requireBoolean(row.reconfirm, `${at}.reconfirm`),
    flags: {
      noMoment: requireBoolean(flags.no_moment, `${at}.flags.no_moment`),
      override: requireBoolean(flags.override, `${at}.flags.override`),
    },
    dropped: nullableString(row.dropped, `${at}.dropped`),
    task: requireString(row.task, `${at}.task`),
  };
}

function readShow(reply: JsonObject): LabelsExampleView {
  return {
    criterion: readShownCriterion(reply.criterion, 'criterion'),
    example: readExample(reply.example, 'example'),
    evidence: readEvidence(reply.evidence, 'evidence'),
    flags: readShownFlags(reply.flags, 'flags'),
    text: requireString(reply.text, 'text'),
    textSha: requireString(reply.text_sha, 'text_sha'),
    label: readShownLabel(reply.label, 'label'),
  };
}

function readShownCriterion(
  value: unknown,
  at: string,
): LabelsExampleView['criterion'] {
  const criterion = requireRecord(value, at);
  return {
    id: requireString(criterion.id, `${at}.id`),
    body: requireString(criterion.body, `${at}.body`),
    question: requireString(criterion.question, `${at}.question`),
    yesWhen: requireStrings(criterion.yes_when, `${at}.yes_when`),
    noWhen: requireStrings(criterion.no_when, `${at}.no_when`),
    lookAt: nullableString(criterion.look_at, `${at}.look_at`),
    notFor: nullableString(criterion.not_for, `${at}.not_for`),
    focus: requireStrings(criterion.focus, `${at}.focus`),
    status: requireWord(criterion.status, `${at}.status`, STATUSES),
    previousBody: nullableString(
      criterion.previous_body,
      `${at}.previous_body`,
    ),
  };
}

function readExample(value: unknown, at: string): LabelsExample {
  const example = requireRecord(value, at);
  return {
    id: requireString(example.id, `${at}.id`),
    private: requireBoolean(example.private, `${at}.private`),
    split: requireWord(example.split, `${at}.split`, SPLITS),
    dropped: nullableString(example.dropped, `${at}.dropped`),
    task: requireString(example.task, `${at}.task`),
  };
}

// `override.quote` must be present; null there is a flag with no quote.
function readShownFlags(
  value: unknown,
  at: string,
): LabelsExampleView['flags'] {
  const flags = requireRecord(value, at);
  const override =
    flags.override === null
      ? null
      : requireRecord(flags.override, `${at}.override`);
  return {
    noMoment: requireBoolean(flags.no_moment, `${at}.no_moment`),
    override:
      override === null
        ? null
        : { quote: nullableString(override.quote, `${at}.override.quote`) },
  };
}

function readShownLabel(
  value: unknown,
  at: string,
): LabelsExampleView['label'] {
  if (value === null) {
    return null;
  }
  const label = requireRecord(value, at);
  return {
    value: requireWord(label.value, `${at}.value`, LABEL_VALUES),
    reason: nullableWord(label.reason, `${at}.reason`, BAD_REASONS),
    note: requireString(label.note, `${at}.note`),
    at: requireString(label.at, `${at}.at`),
    stale: requireBoolean(label.stale, `${at}.stale`),
    staleReason: nullableWord(
      label.stale_reason,
      `${at}.stale_reason`,
      STALE_REASONS,
    ),
    reconfirm: requireBoolean(label.reconfirm, `${at}.reconfirm`),
  };
}

function readEvidence(value: unknown, at: string): EvidenceItem[] {
  return requireArray(value, at).map((item, index) =>
    readEvidenceItem(item, `${at}[${index}]`),
  );
}

function readEvidenceItem(value: unknown, at: string): EvidenceItem {
  const item = requireRecord(value, at);
  return {
    n: requireNumber(item.n, `${at}.n`),
    turn: requireNumber(item.turn, `${at}.turn`),
    kind: requireWord(item.kind, `${at}.kind`, EVIDENCE_KINDS),
    judged: requireBoolean(item.judged, `${at}.judged`),
    focus: requireBoolean(item.focus, `${at}.focus`),
    task: requireBoolean(item.task, `${at}.task`),
    text: nullableString(item.text, `${at}.text`),
    call: readEvidenceCall(item.call, `${at}.call`),
    form: readEvidenceForm(item.form, `${at}.form`),
  };
}

function readEvidenceCall(value: unknown, at: string): EvidenceCall | null {
  if (value === null) {
    return null;
  }
  const call = requireRecord(value, at);
  return {
    name: requireString(call.name, `${at}.name`),
    summary: requireString(call.summary, `${at}.summary`),
    ok: requireBoolean(call.ok, `${at}.ok`),
    result: nullableString(call.result, `${at}.result`),
    edit: readEvidenceEdit(call.edit, `${at}.edit`),
  };
}

function readEvidenceEdit(value: unknown, at: string): EvidenceCall['edit'] {
  if (value === null) {
    return null;
  }
  const edit = requireRecord(value, at);
  return {
    path: requireString(edit.path, `${at}.path`),
    old: nullableString(edit.old, `${at}.old`),
    new: requireString(edit.new, `${at}.new`),
  };
}

function readEvidenceForm(value: unknown, at: string): EvidenceItem['form'] {
  if (value === null) {
    return null;
  }
  const form = requireRecord(value, at);
  return {
    items: requireArray(form.items, `${at}.items`).map((item, index) =>
      readFormItem(item, `${at}.items[${index}]`),
    ),
  };
}

function readFormItem(value: unknown, at: string): EvidenceFormItem {
  const item = requireRecord(value, at);
  const kind = requireWord(item.kind, `${at}.kind`, FORM_ITEM_KINDS);
  if (kind === 'notice') {
    return {
      kind,
      badge: requireString(item.badge, `${at}.badge`),
      title: requireString(item.title, `${at}.title`),
      context: requireString(item.context, `${at}.context`),
    };
  }
  return {
    kind,
    summary: requireString(item.summary, `${at}.summary`),
    context: requireString(item.context, `${at}.context`),
    rationale: nullableString(item.rationale, `${at}.rationale`),
    recommendAction: nullableWord(
      item.recommend_action,
      `${at}.recommend_action`,
      EVIDENCE_ACTIONS,
    ),
    actionReasons: readActionReasons(
      item.action_reasons,
      `${at}.action_reasons`,
    ),
    choices: requireArray(item.choices, `${at}.choices`).map((choice, index) =>
      readChoice(choice, `${at}.choices[${index}]`),
    ),
  };
}

// Each of the two keys is optional, and any other key is not carried.
function readActionReasons(
  value: unknown,
  at: string,
): Partial<Record<'follow_up' | 'leave_it', string>> | null {
  if (value === null) {
    return null;
  }
  const reasons = requireRecord(value, at);
  const read: Partial<Record<'follow_up' | 'leave_it', string>> = {};
  for (const key of ACTION_REASON_KEYS) {
    if (reasons[key] !== undefined) {
      read[key] = requireString(reasons[key], `${at}.${key}`);
    }
  }
  return read;
}

function readChoice(value: unknown, at: string): EvidenceChoice {
  const choice = requireRecord(value, at);
  return {
    label: requireString(choice.label, `${at}.label`),
    recommended: requireBoolean(choice.recommended, `${at}.recommended`),
    reason: nullableString(choice.reason, `${at}.reason`),
    action: nullableWord(choice.action, `${at}.action`, EVIDENCE_ACTIONS),
  };
}

// A write's reply is checked and nothing of it kept.
function readWritten(reply: JsonObject): void {
  requireString(reply.example, 'example');
  nullableWord(reply.label, 'label', LABEL_VALUES);
  nullableWord(reply.reason, 'reason', BAD_REASONS);
  requireWord(reply.split, 'split', SPLITS);
}

function readReadsQueue(reply: JsonObject): ReadsQueue {
  const kinds = requireRecord(reply.kinds, 'kinds');
  return {
    target: requireNumber(reply.target, 'target'),
    read: requireNumber(reply.read, 'read'),
    kinds: {
      count: requireNumber(kinds.count, 'kinds.count'),
      groupedAt: nullableString(kinds.grouped_at, 'kinds.grouped_at'),
      addedInLast10: nullableNumber(
        kinds.added_in_last_10,
        'kinds.added_in_last_10',
      ),
    },
    examples: requireArray(reply.examples, 'examples').map((row, index) =>
      readQueueRow(row, `examples[${index}]`),
    ),
  };
}

function readQueueRow(value: unknown, at: string): ReadsQueueRow {
  const row = requireRecord(value, at);
  return {
    id: requireString(row.id, `${at}.id`),
    private: requireBoolean(row.private, `${at}.private`),
    task: requireString(row.task, `${at}.task`),
    read: readQueuedRead(row.read, `${at}.read`),
  };
}

function readQueuedRead(value: unknown, at: string): ReadsQueueRow['read'] {
  if (value === null) {
    return null;
  }
  const read = requireRecord(value, at);
  return {
    verdict: requireWord(read.verdict, `${at}.verdict`, VERDICTS),
    at: requireString(read.at, `${at}.at`),
  };
}

function readReadView(reply: JsonObject): ReadView {
  return {
    example: readExample(reply.example, 'example'),
    evidence: readEvidence(reply.evidence, 'evidence'),
    read: readShownRead(reply.read, 'read'),
  };
}

function readShownRead(value: unknown, at: string): ReadView['read'] {
  if (value === null) {
    return null;
  }
  const read = requireRecord(value, at);
  return {
    verdict: requireWord(read.verdict, `${at}.verdict`, VERDICTS),
    note: requireString(read.note, `${at}.note`),
    at: requireString(read.at, `${at}.at`),
  };
}

// A read write's reply: the example written or undone, null when an undo
// found no read. The verdict is checked and not kept.
function readReadWritten(reply: JsonObject): string | null {
  const example = nullableString(reply.example, 'example');
  nullableWord(reply.verdict, 'verdict', VERDICTS);
  return example;
}

function requireRecord(value: unknown, at: string): JsonObject {
  if (!isJsonObject(value)) {
    throw new MissingField(at);
  }
  return value;
}

function requireArray(value: unknown, at: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new MissingField(at);
  }
  return value;
}

function requireStrings(value: unknown, at: string): string[] {
  return requireArray(value, at).map((item, index) =>
    requireString(item, `${at}[${index}]`),
  );
}

function requireString(value: unknown, at: string): string {
  if (typeof value !== 'string') {
    throw new MissingField(at);
  }
  return value;
}

function nullableString(value: unknown, at: string): string | null {
  return value === null ? null : requireString(value, at);
}

function requireNumber(value: unknown, at: string): number {
  if (typeof value !== 'number') {
    throw new MissingField(at);
  }
  return value;
}

function nullableNumber(value: unknown, at: string): number | null {
  return value === null ? null : requireNumber(value, at);
}

function requireBoolean(value: unknown, at: string): boolean {
  if (typeof value !== 'boolean') {
    throw new MissingField(at);
  }
  return value;
}

function requireWord<T extends string>(
  value: unknown,
  at: string,
  words: readonly T[],
): T {
  const word = words.find((each) => each === value);
  if (word === undefined) {
    throw new MissingField(at);
  }
  return word;
}

function nullableWord<T extends string>(
  value: unknown,
  at: string,
  words: readonly T[],
): T | null {
  return value === null ? null : requireWord(value, at, words);
}
