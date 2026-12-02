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
  updated: string;
}

// Runs the `intake` program with `args` and settles with how it exited; the
// caller builds it from its process runner and `PlatformPrograms.intake`.
export type IntakeRun = (
  args: readonly string[],
) => Promise<{ code: number; stdout: string; stderr: string }>;

const SHOW_VERSION = 1;
const SESSION_KIND = 'session';

// The items of `intake task show --json` output, in its order. Throws naming
// the field when the version is not 1, the kind is not `session`, or an item is
// malformed.
export function parseSessionTasks(json: string): SessionTask[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    throw new Error(`intake task show: output is not JSON: ${String(error)}`);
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
  const { items } = parsed;
  if (!Array.isArray(items)) {
    throw new Error(
      `intake task show: items is ${jsonKind(items)}, not an array`,
    );
  }
  return items.map((item, index) => sessionTaskOf(item, `items[${index}]`));
}

// The session's task ledger items; a ledger not written yet reads as none.
// Rejects on a non-zero exit with intake's stderr, or on output
// `parseSessionTasks` refuses.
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
  return parseSessionTasks(stdout);
}

// The absolute path of the session's task ledger, which may not exist yet.
// Rejects on a non-zero exit with intake's stderr, or on empty output.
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
  const { id, text, state, note, updated } = item;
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
  if (typeof updated !== 'string') {
    throw fieldError(at, 'updated', updated, 'a string');
  }
  return { id, text, state, note, updated };
}

function isSessionTaskState(value: unknown): value is SessionTask['state'] {
  return SESSION_TASK_STATES.some((state) => state === value);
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
