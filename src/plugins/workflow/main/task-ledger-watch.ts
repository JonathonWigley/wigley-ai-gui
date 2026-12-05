import type { Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { Files, FileWatch } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import type { ProcessRunner } from '../../../contracts/processes';
import { errorText } from '../../../shared/error-text';
import {
  carriedSince,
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

// One read of a ledger's current run.
export interface TaskLedgerRead {
  // Dropped items left out.
  items: readonly ChecklistItem[];
  // The latest `updated` of any task, dropped ones included, epoch ms; null
  // with no task.
  lastUpdated: number | null;
}

// Each session's `intake` task ledger, read as checklist items.
export interface TaskLedgerWatch {
  // Watches the ledger's folder and reads once, closing an earlier watch.
  watch(sessionId: string): Disposable;
  // Reads after any read in flight, watching again first while none is held.
  refresh(sessionId: string): Promise<void>;
  // Reads as `refresh` does and resolves the current run whole, folding
  // nothing; null for a session not watched, a closed watch, or a failed path
  // or read.
  read(sessionId: string): Promise<TaskLedgerRead | null>;
  // False from a failed path or read until a read succeeds; true if not watched.
  readable(sessionId: string): boolean;
}

type FailureKind = 'path' | 'read' | 'watch';

const FAILURE_TEXT: Record<FailureKind, string> = {
  path: 'task ledger path not read',
  read: 'task ledger not read',
  watch: 'task ledger not watched',
};

interface Watched {
  fileWatch: FileWatch | null;
  debounce: number | null;
  // Every read, the opening one first, runs after the one before it settled.
  reads: Promise<void>;
  closed: boolean;
  readable: boolean;
}

export function createTaskLedgerWatch(deps: {
  run: IntakeRun;
  files: Pick<Files, 'watch'>;
  paths: Pick<Paths, 'parent' | 'base'>;
  timers: Timers;
  log: PluginLog;
  taskLedgerOf(sessionId: string): readonly ChecklistItem[] | null;
  // The carry time of the flow's run switch while it is unwritten: a folded
  // read keeps only the tasks that switch carries. Null once written.
  carrySinceOf(sessionId: string): number | null;
  fold(sessionId: string, items: readonly ChecklistItem[], live: boolean): void;
}): TaskLedgerWatch {
  const { run, files, paths, timers, log } = deps;
  const watched = new Map<string, Watched>();
  // One entry per session and failure kind, cleared once that kind recovers.
  const failureLogged = new Set<string>();

  const failureKey = (sessionId: string, kind: FailureKind) =>
    `${sessionId}\0${kind}`;

  const logFailure = (sessionId: string, kind: FailureKind, error: unknown) => {
    const key = failureKey(sessionId, kind);
    if (failureLogged.has(key)) {
      return;
    }
    failureLogged.add(key);
    log(`${FAILURE_TEXT[kind]} for ${sessionId}: ${errorText(error)}`);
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

  const armRead = (sessionId: string, entry: Watched) => {
    clearDebounce(entry);
    entry.debounce = timers.set(() => {
      entry.debounce = null;
      void queueRead(sessionId, entry, true);
    }, TASK_LEDGER_DEBOUNCE_MS);
  };

  // Watches the ledger's folder; false when its path is not read or the watch closed.
  const watchLedger = async (sessionId: string, entry: Watched) => {
    let ledger: string;
    try {
      ledger = await sessionLedgerPath(run, sessionId);
    } catch (error) {
      entry.readable = false;
      logFailure(sessionId, 'path', error);
      return false;
    }
    if (entry.closed) {
      return false;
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
            log(
              `task ledger watch failed for ${sessionId}: ${errorText(error)}`,
            );
          },
        },
      );
    } catch (error) {
      logFailure(sessionId, 'watch', error);
    }
    return true;
  };

  // The ledger's tasks; null for a closed watch or a failed path or read.
  const readTasks = async (
    sessionId: string,
    entry: Watched,
  ): Promise<SessionTask[] | null> => {
    if (entry.closed) {
      return null;
    }
    if (entry.fileWatch === null && !(await watchLedger(sessionId, entry))) {
      return null;
    }
    let tasks: SessionTask[];
    try {
      tasks = await readSessionTasks(run, sessionId);
    } catch (error) {
      entry.readable = false;
      logFailure(sessionId, 'read', error);
      return null;
    }
    entry.readable = true;
    failureLogged.delete(failureKey(sessionId, 'path'));
    failureLogged.delete(failureKey(sessionId, 'read'));
    if (entry.fileWatch !== null) {
      failureLogged.delete(failureKey(sessionId, 'watch'));
    }
    return entry.closed ? null : tasks;
  };

  // A write that failed leaves intake's earlier run current.
  const readNow = async (sessionId: string, entry: Watched, live: boolean) => {
    const tasks = await readTasks(sessionId, entry);
    if (tasks === null) {
      return;
    }
    const carrySince = deps.carrySinceOf(sessionId);
    const items = itemsOf(
      carrySince === null
        ? tasks
        : tasks.filter((task) => carriedSince(task, carrySince)),
    );
    if (sameChecklist(deps.taskLedgerOf(sessionId), items)) {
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

  const queueRunRead = (sessionId: string, entry: Watched) => {
    const tasks = entry.reads.then(() => readTasks(sessionId, entry));
    entry.reads = tasks.then(() => undefined, logFoldFailure(sessionId));
    return tasks.then(
      (read) => (read === null ? null : ledgerReadOf(read)),
      () => null,
    );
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
        readable: true,
      };
      watched.set(sessionId, entry);
      void queueRead(sessionId, entry, false);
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
    read(sessionId) {
      const entry = watched.get(sessionId);
      if (entry === undefined) {
        return Promise.resolve(null);
      }
      clearDebounce(entry);
      return queueRunRead(sessionId, entry);
    },
    readable(sessionId) {
      return watched.get(sessionId)?.readable ?? true;
    },
  };
}

// Runs the `intake` program `processes` resolves, with no shell.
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

function itemsOf(tasks: readonly SessionTask[]): ChecklistItem[] {
  return tasks.filter((task) => task.state !== 'dropped').map(checklistItemOf);
}

function ledgerReadOf(tasks: readonly SessionTask[]): TaskLedgerRead {
  const updated = tasks.map((task) => Date.parse(task.updated));
  return {
    items: itemsOf(tasks),
    lastUpdated: updated.length === 0 ? null : Math.max(...updated),
  };
}

// Only `intake task start` makes an item run. `run` is left out: `show` prints
// the current run alone.
function checklistItemOf(task: SessionTask): ChecklistItem {
  const item: ChecklistItem = {
    id: task.id,
    text: task.text,
    done: task.state === 'done',
    running: task.state === 'in progress',
  };
  return task.note === null ? item : { ...item, note: task.note };
}
