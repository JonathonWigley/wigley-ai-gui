import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { wholeSecondOf } from '../../../shared/intake/session-tasks';
import type {
  ChecklistItem,
  RunStart,
  SessionFlow,
  WorkflowSignal,
} from '../contract';
import type { TaskLedgerRead } from './task-ledger-watch';

// Writes each run switch the fold decides to the session's task ledger, then
// hands main the ledger's re-read to fold as `runWritten`.
export interface RunWriter {
  // After a fold: writes a switch it just decided, or one still unwritten at a
  // turn's start or end, so a failed write retries there and never on every
  // agent event.
  folded(
    sessionId: string,
    before: SessionFlow,
    after: SessionFlow,
    signal: WorkflowSignal,
  ): void;
  // Writes the flow's unwritten switch unless one of the session's is in
  // flight; a switch decided while it runs is written after it.
  write(sessionId: string): void;
  // Resolves once no write of the session is in flight, a newer one included.
  settled(sessionId: string): Promise<void>;
  // From the `startRun` call until its re-read is handed back: a ledger read
  // then may predate the write, and the write's own re-read follows.
  writing(sessionId: string): boolean;
}

export function createRunWriter(deps: {
  flowOf(sessionId: string): SessionFlow | null;
  startRun(sessionId: string, label: string, carrySince: number): Promise<void>;
  read(sessionId: string): Promise<TaskLedgerRead | null>;
  // `items` is the re-read, null when it failed; `listChanged` when a task in
  // it changed since the turn started.
  written(
    sessionId: string,
    seq: number,
    items: readonly ChecklistItem[] | null,
    listChanged: boolean,
  ): void;
  log: PluginLog;
  isStopped(): boolean;
}): RunWriter {
  const { flowOf, log, isStopped } = deps;
  const writes = new Map<string, Promise<void>>();

  const unwrittenOf = (sessionId: string) => {
    const runStart = flowOf(sessionId)?.runStart ?? null;
    return runStart === null || runStart.written ? null : runStart;
  };

  async function writeNow(
    sessionId: string,
    runStart: RunStart,
  ): Promise<void> {
    try {
      await deps.startRun(sessionId, runStart.label, runStart.carrySince);
    } catch (error) {
      log(`task run not written for ${sessionId}: ${errorText(error)}`);
      return;
    }
    if (isStopped()) {
      return;
    }
    const read = await deps.read(sessionId);
    if (isStopped()) {
      return;
    }
    const turnStartedAt = flowOf(sessionId)?.turnStartedAt ?? null;
    deps.written(
      sessionId,
      runStart.seq,
      read?.items ?? null,
      read !== null && changedSince(read, turnStartedAt),
    );
  }

  function write(sessionId: string): void {
    const runStart = unwrittenOf(sessionId);
    if (isStopped() || runStart === null || writes.has(sessionId)) {
      return;
    }
    const pending = writeNow(sessionId, runStart).finally(() => {
      writes.delete(sessionId);
      const newer = unwrittenOf(sessionId);
      if (newer !== null && newer.seq !== runStart.seq) {
        write(sessionId);
      }
    });
    writes.set(sessionId, pending);
  }

  return {
    folded(sessionId, before, after, signal) {
      const unwritten = after.runStart !== null && !after.runStart.written;
      const justDecided = after.runStart?.seq !== before.runStart?.seq;
      const atATurnEdge =
        signal.type === 'turnStarted' || signal.type === 'turnEnded';
      if (unwritten && (justDecided || atATurnEdge)) {
        write(sessionId);
      }
    },
    write,
    async settled(sessionId) {
      for (
        let pending = writes.get(sessionId);
        pending !== undefined;
        pending = writes.get(sessionId)
      ) {
        await pending;
      }
    },
    writing: (sessionId) => writes.has(sessionId),
  };
}

// `intake task run` keeps each carried task's `updated`.
function changedSince(
  read: TaskLedgerRead,
  turnStartedAt: number | null,
): boolean {
  return (
    read.lastUpdated !== null &&
    turnStartedAt !== null &&
    read.lastUpdated >= wholeSecondOf(turnStartedAt)
  );
}
