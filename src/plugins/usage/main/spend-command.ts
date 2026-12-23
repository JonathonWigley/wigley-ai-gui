import type { Paths } from '../../../contracts/paths';
import type { ProcessRunner } from '../../../contracts/processes';
import { lastNonEmptyLine } from '../../../shared/error-text';
import type { SpendReport } from '../contract';
import { parseSpendReport } from './spend-report';

const SPEND_COMMAND_TIMEOUT_MS = 60_000;
const SPEND_COMMAND_MAX_OUTPUT_BYTES = 1_000_000;
const MAX_ERROR_CHARS = 300;

export interface SpendCommandDeps {
  processes: ProcessRunner;
  paths: Paths;
  homeDir: string;
}

export async function readSpendCommand(
  deps: SpendCommandDeps,
  command: string,
  args: readonly string[],
): Promise<SpendReport> {
  const program = deps.paths.expandTilde(command, deps.homeDir);
  const result = await deps.processes.run(program, [...args], {
    timeoutMs: SPEND_COMMAND_TIMEOUT_MS,
    maxOutputBytes: SPEND_COMMAND_MAX_OUTPUT_BYTES,
  });
  if (result.timedOut) {
    throw new Error(
      `${command} timed out after ${SPEND_COMMAND_TIMEOUT_MS / 1000}s`,
    );
  }
  if (result.code !== 0) {
    const cause = lastNonEmptyLine(result.stderr)?.slice(0, MAX_ERROR_CHARS);
    throw new Error(cause ?? `${command} exited with code ${result.code}`);
  }
  if (result.truncated) {
    throw new Error(
      `${command} printed more than ${SPEND_COMMAND_MAX_OUTPUT_BYTES / 1_000_000} MB`,
    );
  }
  return parseSpendReport(result.stdout);
}
