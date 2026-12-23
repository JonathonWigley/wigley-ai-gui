import type { PluginLog } from '../../../contracts/log';
import type { ProcessRunner } from '../../../contracts/processes';
import { errorText, exitText, isStoppedRun } from '../../../shared/error-text';
import { type JsonObject, parsedObject } from '../../../shared/json';

export const LOCK_READ_TIMEOUT_MS = 5_000;

const LOCK_HOLDER_COMMAND = 'lock-holder';
const UNKNOWN_OWNER = 'unknown';
const UNREADABLE_OUTPUT = 'output is not a JSON object with a string owner';

export interface LockRecord {
  readonly owner: string | null;
  readonly since: number | null;
  readonly row: string | null;
  readonly pid: number | null;
  readonly command: string | null;
}

export interface LockReads {
  read(): Promise<LockRecord | null>;
  stop(): void;
}

export function createLockReads(deps: {
  readonly processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  readonly log: PluginLog;
}): LockReads {
  const { processes, log } = deps;
  const stopReads = new AbortController();
  const logged = new Set<string>();
  let running: Promise<LockRecord | null> | null = null;

  const logFailure = (cause: string): void => {
    const line = `decision ${LOCK_HOLDER_COMMAND} failed: ${cause}`;
    if (!logged.has(line)) {
      logged.add(line);
      log(line);
    }
  };

  const readHolder = async (): Promise<LockRecord | null> => {
    const program = await processes.resolveProgram('decision');
    if (program === null) {
      return null;
    }
    const result = await processes.run(
      program.command,
      [...program.args, LOCK_HOLDER_COMMAND],
      { timeoutMs: LOCK_READ_TIMEOUT_MS, signal: stopReads.signal },
    );
    if (result.timedOut || result.code !== 0) {
      logFailure(exitText(result));
      return null;
    }
    if (result.stdout.trim() === '') {
      return null;
    }
    const record = lockRecordOf(parsedObject(result.stdout));
    if (record === null) {
      logFailure(UNREADABLE_OUTPUT);
    }
    return record;
  };

  return {
    read() {
      running ??= readHolder()
        .catch((error: unknown) => {
          if (!isStoppedRun(error)) {
            logFailure(errorText(error));
          }
          return null;
        })
        .finally(() => {
          running = null;
        });
      return running;
    },
    stop() {
      stopReads.abort();
    },
  };
}

function lockRecordOf(fields: JsonObject | null): LockRecord | null {
  if (fields === null || typeof fields.owner !== 'string') {
    return null;
  }
  return {
    owner: fields.owner === UNKNOWN_OWNER ? null : fields.owner,
    since: epochMsOf(fields.since),
    row: textOf(fields.row),
    pid: pidOf(fields.pid),
    command: textOf(fields.command),
  };
}

function textOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function epochMsOf(value: unknown): number | null {
  const ms = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isNaN(ms) ? null : ms;
}

function pidOf(value: unknown): number | null {
  return typeof value === 'string' && /^\d+$/.test(value)
    ? Number(value)
    : null;
}
