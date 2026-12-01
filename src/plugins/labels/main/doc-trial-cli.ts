import type { Files, FileStat } from '../../../contracts/files';
import type { ProcessRunner } from '../../../contracts/processes';
import { isJsonObject, type JsonObject } from '../../../shared/json';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import type {
  LabelCounts,
  LabelsCriterion,
  LabelsExampleRow,
  LabelsExampleView,
  LabelValue,
} from '../contract';

// The five calls Labels makes of doc-trial, each one run of its script. Every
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
  label(
    criterion: string,
    example: string,
    value: LabelValue | 'undo',
    note: string,
  ): Promise<void>;
  // A reason drops the example; null undrops it.
  setDropped(example: string, reason: string | null): Promise<void>;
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
  | 'example undrop';

const REFUSAL_EXIT = 4;

const CRITERIA_TIMEOUT_MS = 60_000;
const EXAMPLES_TIMEOUT_MS = 60_000;
const SHOW_TIMEOUT_MS = 30_000;
const WRITE_TIMEOUT_MS = 30_000;

const CRITERIA_SCHEMA = 'doc-trial.labels.criteria/1';
const EXAMPLES_SCHEMA = 'doc-trial.labels.examples/1';
const SHOW_SCHEMA = 'doc-trial.labels.show/1';
const WRITTEN_SCHEMA = 'doc-trial.labels.written/1';

const LABEL_VALUES: readonly LabelValue[] = ['yes', 'no', 'na'];
const SPLITS: readonly ('test' | 'dev')[] = ['test', 'dev'];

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
    async label(criterion, example, value, note) {
      const verb = 'label';
      const stdout = await run(
        verb,
        ['label', criterion, example, ...labelArgs(value, note), '--json'],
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
  };
}

// The note rides glued to its flag: argparse refuses a separate value that
// starts with `-`.
function labelArgs(value: LabelValue | 'undo', note: string): string[] {
  if (value === 'undo') {
    return ['--undo'];
  }
  return note === '' ? [value] : [value, `--note=${note}`];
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

function readCriterion(value: unknown, at: string): LabelsCriterion {
  const criterion = requireRecord(value, at);
  const id = requireString(criterion.id, `${at}.id`);
  const pool = requireRecord(criterion.pool, `${at}.pool`);
  const labels = requireRecord(criterion.labels, `${at}.labels`);
  return {
    id,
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
    calibration: readCalibration(criterion.calibration, `${at}.calibration`),
  };
}

function readCounts(value: unknown, at: string): LabelCounts {
  const counts = requireRecord(value, at);
  return {
    yes: requireNumber(counts.yes, `${at}.yes`),
    no: requireNumber(counts.no, `${at}.no`),
    na: requireNumber(counts.na, `${at}.na`),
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
  return {
    id: requireString(row.id, `${at}.id`),
    private: requireBoolean(row.private, `${at}.private`),
    split: requireWord(row.split, `${at}.split`, SPLITS),
    label: nullableWord(row.label, `${at}.label`, LABEL_VALUES),
    stale: requireBoolean(row.stale, `${at}.stale`),
    dropped: nullableString(row.dropped, `${at}.dropped`),
    task: requireString(row.task, `${at}.task`),
  };
}

function readShow(reply: JsonObject): LabelsExampleView {
  const criterion = requireRecord(reply.criterion, 'criterion');
  const example = requireRecord(reply.example, 'example');
  return {
    criterion: {
      id: requireString(criterion.id, 'criterion.id'),
      body: requireString(criterion.body, 'criterion.body'),
    },
    example: {
      id: requireString(example.id, 'example.id'),
      private: requireBoolean(example.private, 'example.private'),
      split: requireWord(example.split, 'example.split', SPLITS),
      dropped: nullableString(example.dropped, 'example.dropped'),
      task: requireString(example.task, 'example.task'),
    },
    text: requireString(reply.text, 'text'),
    label: readShownLabel(reply.label, 'label'),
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
    note: requireString(label.note, `${at}.note`),
    at: requireString(label.at, `${at}.at`),
    stale: requireBoolean(label.stale, `${at}.stale`),
  };
}

// A write's reply is checked and nothing of it kept.
function readWritten(reply: JsonObject): void {
  requireString(reply.example, 'example');
  nullableWord(reply.label, 'label', LABEL_VALUES);
  requireWord(reply.split, 'split', SPLITS);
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
