import type { Files } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type {
  ProcessResult,
  ProcessRunner,
} from '../../../contracts/processes';
import {
  errorText,
  isStoppedRun,
  lastNonEmptyLine,
} from '../../../shared/error-text';
import { isJsonObject, isStringArray } from '../../../shared/json';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import { FACTORY_REPORT_SCHEMA, type FactoryReport } from '../contract';

export const REPORT_TIMEOUT_MS = 60_000;

// The exit code of the script's refusal: one stderr line, nothing on stdout.
const REFUSAL_EXIT = 2;

export type ReportOutcome =
  | { ok: true; report: FactoryReport }
  | { ok: false; error: string };

// `signal` aborts the run in flight.
export interface ReportRunDeps {
  files: Pick<Files, 'stat'>;
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  log: PluginLog;
  signal: AbortSignal;
}

const failed = (error: string): ReportOutcome => ({ ok: false, error });

// The first top-level field of contract A that `value` lacks or holds in the wrong shape; null when none.
function missingField(value: Record<string, unknown>): string | null {
  if (typeof value.generated !== 'string') {
    return 'generated';
  }
  if (typeof value.week_start !== 'string') {
    return 'week_start';
  }
  if (!isStringArray(value.watch)) {
    return 'watch';
  }
  if (!Array.isArray(value.factories)) {
    return 'factories';
  }
  if (!Array.isArray(value.blockers)) {
    return 'blockers';
  }
  for (const [index, factory] of value.factories.entries()) {
    const field = missingFactoryField(factory);
    if (field !== null) {
      return `factories[${index}]${field}`;
    }
  }
  return null;
}

function missingFactoryField(factory: unknown): string | null {
  if (!isJsonObject(factory)) {
    return '';
  }
  if (typeof factory.name !== 'string') {
    return '.name';
  }
  if (!Array.isArray(factory.candidates)) {
    return '.candidates';
  }
  if (!Array.isArray(factory.runs)) {
    return '.runs';
  }
  for (const [index, candidate] of factory.candidates.entries()) {
    const field = missingCandidateField(candidate);
    if (field !== null) {
      return `.candidates[${index}]${field}`;
    }
  }
  return null;
}

const QUEUES: readonly unknown[] = ['card', 'notice'];

function missingCandidateField(candidate: unknown): string | null {
  if (!isJsonObject(candidate)) {
    return '';
  }
  if (typeof candidate.slug !== 'string') {
    return '.slug';
  }
  if (!QUEUES.includes(candidate.queue)) {
    return '.queue';
  }
  if (!isJsonObject(candidate.card)) {
    return '.card';
  }
  if (
    candidate.memory_review != null &&
    !isMemoryReview(candidate.memory_review)
  ) {
    return '.memory_review';
  }
  return null;
}

const MEMORY_REVIEW_STRINGS = [
  'title',
  'summary',
  'intro',
  'rule',
  'if_discarded',
  'record',
] as const;

const MEMORY_REVIEW_NULLABLE_STRINGS = ['replacement', 'sources'] as const;

// A `memory_review` the card pane can draw: its text fields strings, its
// proposed wording and sources a string or null, its evidence a list of
// `{lead, text}`. Null or absent is a findings card, left to the caller.
function isMemoryReview(value: unknown): boolean {
  if (!isJsonObject(value)) {
    return false;
  }
  const { evidence } = value;
  return (
    MEMORY_REVIEW_STRINGS.every((key) => typeof value[key] === 'string') &&
    MEMORY_REVIEW_NULLABLE_STRINGS.every(
      (key) => value[key] == null || typeof value[key] === 'string',
    ) &&
    Array.isArray(evidence) &&
    evidence.every(
      (item) =>
        isJsonObject(item) &&
        typeof item.lead === 'string' &&
        typeof item.text === 'string',
    )
  );
}

// `report.py report`'s stdout as a report, checking its top level, each factory's fields and each candidate's `slug`,
// `queue`, `card` object and `memory_review` shape, and trusting the rest of contract A, the card's insides included.
export function readReport(stdout: string): ReportOutcome {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return failed('report.py printed no JSON');
  }
  if (!isJsonObject(parsed)) {
    return failed('report.py printed no JSON');
  }
  const { schema } = parsed;
  if (schema !== FACTORY_REPORT_SCHEMA) {
    const shown =
      typeof schema === 'string' ? schema : (JSON.stringify(schema) ?? 'none');
    return failed(
      `report.py printed schema ${shown}, not ${FACTORY_REPORT_SCHEMA}`,
    );
  }
  const field = missingField(parsed);
  if (field !== null) {
    return failed(`report.py printed a report missing ${field}`);
  }
  return { ok: true, report: parsed as unknown as FactoryReport };
}

// Runs `<python> -X utf8 <script> report` with the Python `resolveProgram('python')` gives, its own args leading,
// and logs each failure as `report.py: <error>`. A run `deps.signal` stopped rejects: it is not a failure.
export async function runReport(
  deps: ReportRunDeps,
  script: string,
): Promise<ReportOutcome> {
  const outcome = await reportOutcome(deps, script);
  if (!outcome.ok) {
    deps.log(`report.py: ${outcome.error}`);
  }
  return outcome;
}

async function reportOutcome(
  deps: ReportRunDeps,
  script: string,
): Promise<ReportOutcome> {
  let result: ProcessResult;
  try {
    const found = await deps.files.stat(script);
    if (found === null || found.isFolder) {
      return failed(`report.py not found: ${script}`);
    }
    const python = await deps.processes.resolveProgram('python');
    if (python === null) {
      return failed(programNotFoundMessage('python'));
    }
    result = await deps.processes.run(
      python.command,
      [...python.args, '-X', 'utf8', script, 'report'],
      { timeoutMs: REPORT_TIMEOUT_MS, signal: deps.signal },
    );
  } catch (error) {
    if (isStoppedRun(error)) {
      throw error;
    }
    return failed(errorText(error));
  }
  if (result.timedOut) {
    return failed(`report.py timed out after ${REPORT_TIMEOUT_MS / 1000} s`);
  }
  if (result.code !== 0) {
    const fallback =
      result.code === REFUSAL_EXIT
        ? 'report.py refused with no reason'
        : `report.py exited ${result.code}`;
    return failed(lastNonEmptyLine(result.stderr) ?? fallback);
  }
  return readReport(result.stdout);
}
