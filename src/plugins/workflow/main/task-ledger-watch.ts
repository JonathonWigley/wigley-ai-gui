import type { Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { Files, FileWatch } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import type { ProcessRunner } from '../../../contracts/processes';
import { errorText } from '../../../shared/error-text';
import {
  type IntakeRun,
  readSessionTasks,
  type SessionTask,
  sessionLedgerPath,
} from '../../../shared/intake/session-tasks';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import type { ChecklistItem } from '../contract';
import { sameChecklist } from '../flow';

// How long a change waits for the rest of its burst before the ledger is read.
export const TASK_LEDGER_DEBOUNCE_MS = 200;

const INTAKE_TIMEOUT_MS = 10_000;

// Each session's `intake` task ledger, read as checklist items. `watch` opens
// the session's watch, disposing any earlier one for that id: it resolves the
// ledger's path once, watches its folder for that file, reads once (not live)
// and reads again (live) `TASK_LEDGER_DEBOUNCE_MS` after the last change of a
// burst. A read folds only when its items differ from `taskLedgerOf`. `refresh`
// drops an armed read, then reads now (live) after any read in flight, and
// does nothing for a session with no watch. An `intake` that is missing or
// exits non-zero is logged once per session, and nothing folds.
export interface TaskLedgerWatch {
  watch(sessionId: string): Disposable;
  refresh(sessionId: string): Promise<void>;
}

interface Watched {
  fileWatch: FileWatch | null;
  debounce: number | null;
  // Every read, the opening one first, runs after the one before it settled.
  reads: Promise<void>;
  closed: boolean;
}

export function createTaskLedgerWatch(deps: {
  run: IntakeRun;
  files: Pick<Files, 'watch'>;
  paths: Pick<Paths, 'parent' | 'base'>;
  timers: Timers;
  log: PluginLog;
  taskLedgerOf(sessionId: string): readonly ChecklistItem[] | null;
  fold(sessionId: string, items: readonly ChecklistItem[], live: boolean): void;
}): TaskLedgerWatch {
  const { run, files, paths, timers, log } = deps;
  const watched = new Map<string, Watched>();
  const failureLogged = new Set<string>();

  const logFailure = (sessionId: string, failed: string, error: unknown) => {
    if (failureLogged.has(sessionId)) {
      return;
    }
    failureLogged.add(sessionId);
    log(`${failed} for ${sessionId}: ${errorText(error)}`);
  };

  const logFoldFailure = (sessionId: string) => (error: unknown) => {
    log(`task ledger not folded for ${sessionId}: ${errorText(error)}`);
  };

  const clearDebounce = (entry: Watched) => {
    if (entry.debounce !== null) {
      timers.clear(entry.debounce);
      entry.debounce = null;
    }
  };

  const close = (sessionId: string, entry: Watched) => {
    entry.closed = true;
    clearDebounce(entry);
    entry.fileWatch?.dispose();
    entry.fileWatch = null;
    if (watched.get(sessionId) === entry) {
      watched.delete(sessionId);
    }
  };

  const readNow = async (sessionId: string, entry: Watched, live: boolean) => {
    let tasks: SessionTask[];
    try {
      tasks = await readSessionTasks(run, sessionId);
    } catch (error) {
      logFailure(sessionId, 'task ledger not read', error);
      return;
    }
    const items = tasks
      .filter((task) => task.state !== 'dropped')
      .map(checklistItemOf);
    if (entry.closed || sameChecklist(deps.taskLedgerOf(sessionId), items)) {
      return;
    }
    deps.fold(sessionId, items, live);
  };

  const queueRead = (sessionId: string, entry: Watched, live: boolean) => {
    entry.reads = entry.reads
      .then(() => readNow(sessionId, entry, live))
      .catch(logFoldFailure(sessionId));
    return entry.reads;
  };

  const armRead = (sessionId: string, entry: Watched) => {
    clearDebounce(entry);
    entry.debounce = timers.set(() => {
      entry.debounce = null;
      void queueRead(sessionId, entry, true);
    }, TASK_LEDGER_DEBOUNCE_MS);
  };

  const open = async (sessionId: string, entry: Watched) => {
    let ledger: string;
    try {
      ledger = await sessionLedgerPath(run, sessionId);
    } catch (error) {
      logFailure(sessionId, 'task ledger path not read', error);
      return;
    }
    if (entry.closed) {
      return;
    }
    const name = paths.base(ledger);
    try {
      entry.fileWatch = files.watch(
        paths.parent(ledger),
        (changed) => {
          if (changed === name) {
            armRead(sessionId, entry);
          }
        },
        {
          recursive: false,
          onMissed: () => armRead(sessionId, entry),
          onError: (error) => {
            entry.fileWatch = null;
            log(`task ledger watch failed for ${sessionId}: ${errorText(error)}`);
          },
        },
      );
    } catch (error) {
      log(`task ledger not watched for ${sessionId}: ${errorText(error)}`);
    }
    await readNow(sessionId, entry, false);
  };

  return {
    watch(sessionId) {
      const earlier = watched.get(sessionId);
      if (earlier !== undefined) {
        close(sessionId, earlier);
      }
      const entry: Watched = {
        fileWatch: null,
        debounce: null,
        reads: Promise.resolve(),
        closed: false,
      };
      watched.set(sessionId, entry);
      entry.reads = open(sessionId, entry).catch(logFoldFailure(sessionId));
      return { dispose: () => close(sessionId, entry) };
    },
    refresh(sessionId) {
      const entry = watched.get(sessionId);
      if (entry === undefined) {
        return Promise.resolve();
      }
      clearDebounce(entry);
      return queueRead(sessionId, entry, true);
    },
  };
}

// Runs the `intake` program `processes` resolves, with no shell; rejects
// with the not-found text when none is found.
export function intakeRunOf(
  processes: Pick<ProcessRunner, 'resolveProgram' | 'run'>,
): IntakeRun {
  return async (args) => {
    const intake = await processes.resolveProgram('intake');
    if (intake === null) {
      throw new Error(programNotFoundMessage('intake'));
    }
    const { code, stdout, stderr } = await processes.run(
      intake.command,
      [...intake.args, ...args],
      { timeoutMs: INTAKE_TIMEOUT_MS },
    );
    return { code, stdout, stderr };
  };
}

// A pending item is marked not running, so only `intake task start` makes an
// item run.
function checklistItemOf(task: SessionTask): ChecklistItem {
  const item: ChecklistItem = {
    id: task.id,
    text: task.text,
    done: task.state === 'done',
    running: task.state === 'in progress',
  };
  return task.note === null ? item : { ...item, note: task.note };
}
