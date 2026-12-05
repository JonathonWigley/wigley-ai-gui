import type { ProcessResult } from '../contracts/processes';

// The message a thrown value carries, for a log line.
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// `ProcessRunner.run`'s rejection for a run its `signal` aborted.
export function isStoppedRun(error: unknown): boolean {
  return errorText(error).startsWith('Stopped ');
}

// The last line of `text` holding more than whitespace, trimmed; null when
// none does. A failed program's stderr puts its cause there.
export function lastNonEmptyLine(text: string): string | null {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  return lines.at(-1) ?? null;
}

// `timed out`, or `exited <code>` with the last stderr line, which carries a failed program's cause.
export function exitText(result: ProcessResult): string {
  if (result.timedOut) {
    return 'timed out';
  }
  const cause = lastNonEmptyLine(result.stderr);
  return cause === null
    ? `exited ${result.code}`
    : `exited ${result.code}: ${cause}`;
}
