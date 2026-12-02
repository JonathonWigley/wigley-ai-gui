import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import type { ChatMainExports } from '../../chat/contract';
import type { ManagersState } from '../contract';
import { sendIntoTurnOrSend } from './send-into-turn-or-send';
import { releaseLine, workerNote } from './worker-note';

export interface LinkNotesDeps {
  chat: Pick<ChatMainExports, 'send' | 'sendIntoTurn'>;
  // The real state, read at a resting worker's turn start.
  state(): ManagersState;
  // Whether a turn runs on the row now: false for a resting worker and for an idle one whose process runs.
  turnRuns(rowId: string): boolean;
  // The row's title, asked before the change commits, so a manager that ends keeps its name.
  title(rowId: string): string;
  // Calls `listener` with the row of each turn that starts, until the handle is disposed.
  onTurnStarted(listener: (rowId: string) => void): Disposable;
  log: PluginLog;
}

// What a worker was told of its link: its manager, that manager's title then, and its rules.
interface Told {
  managerId: string;
  title: string;
  rules: string;
}

function managerOf(state: ManagersState, rowId: string): string | null {
  return Object.hasOwn(state.workers, rowId) ? state.workers[rowId] : null;
}

// Tells each worker of a change to its link once: the new manager's note on a new link or a move, the old manager's
// release line on a dropped link, and the note again when its manager's rules changed. A worker whose turn runs gets
// it into that turn at once, worked out from what it was last told: the state before the change, or what a spell
// without a turn left it owed against. A worker with no turn running, resting or idle with its process up, gets it at
// its next turn start, never as a new message that would wake it and send its stop report to the manager; a resume
// keeps the system prompt of the conversation's first request. It is worked out from what it was last told against
// the state then, so a worker whose link went back to what it was told hears nothing. Sends by `sendIntoTurn`, else
// `send`. The row `quietRowId` hears nothing of the change: a launch's row, whose start carried the note, or a closed
// row. `forget` drops what a closed row is owed. `dispose` stops hearing turn starts.
export function createLinkNotes(deps: LinkNotesDeps): {
  changed(
    before: ManagersState,
    after: ManagersState,
    quietRowId: string | null,
  ): void;
  forget(rowId: string): void;
  dispose(): void;
} {
  const { chat, log } = deps;
  // Row id → what a worker with no turn was last told, null for no link, while it is owed a message at its next turn
  // start.
  const pending = new Map<string, Told | null>();

  // What `state` links the worker to, as it would be told; null for no link.
  const toldOf = (state: ManagersState, workerId: string): Told | null => {
    const managerId = managerOf(state, workerId);
    if (managerId === null) {
      return null;
    }
    return {
      managerId,
      title: deps.title(managerId),
      rules: state.managers[managerId].workerRules,
    };
  };

  // The message a worker told `told` is owed under `state`, or null for none.
  const messageOf = (
    told: Told | null,
    state: ManagersState,
    workerId: string,
  ): string | null => {
    const managerId = managerOf(state, workerId);
    if (managerId === null) {
      return told === null ? null : releaseLine(told.title);
    }
    const { workerRules } = state.managers[managerId];
    const isToldAlready =
      told !== null &&
      told.managerId === managerId &&
      told.rules === workerRules;
    if (isToldAlready) {
      return null;
    }
    return workerNote({
      title: deps.title(managerId),
      rowId: managerId,
      rules: workerRules,
    });
  };

  const sendNote = (workerId: string, text: string): void => {
    const workerTitle = deps.title(workerId);
    log(`link note: ${workerTitle}`);
    sendIntoTurnOrSend(chat, workerId, text, (reason) =>
      log(`link note not sent to ${workerTitle}: ${reason}`),
    );
  };

  // What the worker was last told: what it is still owed against, else what `before` linked it to.
  const lastTold = (before: ManagersState, workerId: string): Told | null =>
    pending.has(workerId)
      ? (pending.get(workerId) ?? null)
      : toldOf(before, workerId);

  // Keeps what a worker with no turn was last told while the change leaves it owed a message, and drops it once not.
  const owe = (
    before: ManagersState,
    after: ManagersState,
    workerId: string,
  ): void => {
    const told = lastTold(before, workerId);
    if (messageOf(told, after, workerId) === null) {
      pending.delete(workerId);
    } else {
      pending.set(workerId, told);
    }
  };

  const turnsHeard = deps.onTurnStarted((rowId) => {
    if (!pending.has(rowId)) {
      return;
    }
    const told = pending.get(rowId) ?? null;
    pending.delete(rowId);
    const text = messageOf(told, deps.state(), rowId);
    if (text !== null) {
      sendNote(rowId, text);
    }
  });

  return {
    changed(before, after, quietRowId) {
      const workerIds = new Set([
        ...Object.keys(before.workers),
        ...Object.keys(after.workers),
      ]);
      if (quietRowId !== null) {
        workerIds.delete(quietRowId);
      }
      for (const workerId of workerIds) {
        if (!deps.turnRuns(workerId)) {
          owe(before, after, workerId);
          continue;
        }
        const told = lastTold(before, workerId);
        pending.delete(workerId);
        const text = messageOf(told, after, workerId);
        if (text !== null) {
          sendNote(workerId, text);
        }
      }
    },
    forget(rowId) {
      pending.delete(rowId);
    },
    dispose() {
      turnsHeard.dispose();
    },
  };
}
