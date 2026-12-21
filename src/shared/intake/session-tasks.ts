import { isJsonObject, isNonEmptyString, jsonKind } from '../json';

const SESSION_TASK_STATES = [
  'pending',
  'in progress',
  'done',
  'dropped',
] as const;

// One item of a session's task ledger, as `intake task show --json` prints it.
export interface SessionTask {
  id: string;
  text: string;
  state: (typeof SESSION_TASK_STATES)[number];
  note: string | null;
  // UTC ISO times, whole seconds: the task's last change and its `add`.
  updated: string;
  added: string;
  // The run the task belongs to (`R<n>`); null before the ledger's first run.
  run: string | null;
}

// Runs `intake` with `args`; built from a process runner and `PlatformPrograms.intake`.
export type IntakeRun = (
  args: readonly string[],
) => Promise<{ code: number; stdout: string; stderr: string }>;

const SHOW_VERSION = 1;
const SESSION_KIND = 'session';

// The items of `intake task show --json` output for row `rowId`, in order; throws naming the bad field.
export function parseSessionTasks(json: string, rowId: string): SessionTask[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    throw new Error(`intake task show: output is not JSON: ${String(error)}`, {
      cause: error,
    });
  }
  if (!isJsonObject(parsed)) {
    throw new Error(
      `intake task show: output is ${jsonKind(parsed)}, not an object`,
    );
  }
  if (parsed.version !== SHOW_VERSION) {
    throw new Error(
      `intake task show: version is ${JSON.stringify(parsed.version)}, not ${SHOW_VERSION}`,
    );
  }
  if (parsed.kind !== SESSION_KIND) {
    throw new Error(
      `intake task show: kind is ${JSON.stringify(parsed.kind)}, not "${SESSION_KIND}"`,
    );
  }
  if (parsed.ledger !== rowId) {
    throw new Error(
      `intake task show: ledger is ${JSON.stringify(parsed.ledger)}, not ${JSON.stringify(rowId)}`,
    );
  }
  const { items } = parsed;
  if (!Array.isArray(items)) {
    throw new Error(
      `intake task show: items is ${jsonKind(items)}, not an array`,
    );
  }
  return items.map((item, index) => sessionTaskOf(item, `items[${index}]`));
}

// The session's task ledger items (none when not written yet); rejects on a non-zero exit or refused output.
export async function readSessionTasks(
  run: IntakeRun,
  rowId: string,
): Promise<SessionTask[]> {
  const stdout = await runIntake(run, [
    'task',
    'show',
    '--session',
    rowId,
    '--json',
  ]);
  return parseSessionTasks(stdout, rowId);
}

// The absolute path of the session's task ledger, which may not exist yet; rejects on a non-zero exit or empty output.
export async function sessionLedgerPath(
  run: IntakeRun,
  rowId: string,
): Promise<string> {
  const stdout = await runIntake(run, ['task', 'path', '--session', rowId]);
  const path = stdout.trim();
  if (path === '') {
    throw new Error('intake task path printed no path');
  }
  return path;
}

// Starts a run labelled `label` in the row's ledger, which closes the earlier
// run's open tasks and carries each task added at or after `carrySince` (epoch
// ms, floored to the second); rejects on a non-zero exit.
export async function startRun(
  run: IntakeRun,
  rowId: string,
  label: string,
  carrySince: number,
): Promise<void> {
  await runIntake(run, [
    'task',
    'run',
    '--session',
    rowId,
    '--label',
    label,
    '--carry-since',
    wholeSecondIso(carrySince),
  ]);
}

// Whether a run started with `carrySince` carries `task`, as `intake task run`
// decides it.
export function carriedSince(task: SessionTask, carrySince: number): boolean {
  return Date.parse(task.added) >= wholeSecondOf(carrySince);
}

// `ms` floored to the second: the ledger's `at` times have whole seconds.
export function wholeSecondOf(ms: number): number {
  return Math.floor(ms / 1000) * 1000;
}

// `YYYY-MM-DDTHH:MM:SSZ`.
function wholeSecondIso(ms: number): string {
  return `${new Date(wholeSecondOf(ms)).toISOString().slice(0, 19)}Z`;
}

async function runIntake(
  run: IntakeRun,
  args: readonly string[],
): Promise<string> {
  const { code, stdout, stderr } = await run(args);
  if (code !== 0) {
    const reason = stderr.trim();
    throw new Error(reason === '' ? `intake exited ${code}` : reason);
  }
  return stdout;
}

function sessionTaskOf(item: unknown, at: string): SessionTask {
  if (!isJsonObject(item)) {
    throw new Error(
      `intake task show: ${at} is ${jsonKind(item)}, not an object`,
    );
  }
  const { id, text, state, note, updated, added, run } = item;
  if (!isNonEmptyString(id)) {
    throw fieldError(at, 'id', id, 'a non-empty string');
  }
  if (typeof text !== 'string') {
    throw fieldError(at, 'text', text, 'a string');
  }
  if (!isSessionTaskState(state)) {
    throw fieldError(at, 'state', state, SESSION_TASK_STATES.join(', '));
  }
  if (note !== null && typeof note !== 'string') {
    throw fieldError(at, 'note', note, 'a string or null');
  }
  if (!isLedgerTime(updated)) {
    throw fieldError(at, 'updated', updated, 'an ISO time');
  }
  if (!isLedgerTime(added)) {
    throw fieldError(at, 'added', added, 'an ISO time');
  }
  if (run !== null && typeof run !== 'string') {
    throw fieldError(at, 'run', run, 'a string or null');
  }
  return { id, text, state, note, updated, added, run };
}

function isSessionTaskState(value: unknown): value is SessionTask['state'] {
  return SESSION_TASK_STATES.some((state) => state === value);
}

function isLedgerTime(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function fieldError(
  at: string,
  field: string,
  value: unknown,
  expected: string,
): Error {
  const shown = value === undefined ? 'missing' : JSON.stringify(value);
  return new Error(
    `intake task show: ${at}.${field} is ${shown}, not ${expected}`,
  );
}
