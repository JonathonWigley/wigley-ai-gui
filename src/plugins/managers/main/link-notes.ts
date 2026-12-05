import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { ChatMainExports } from '../../chat/contract';
import type { ManagersState } from '../contract';
import { releaseLine, workerNote } from './worker-note';

export interface LinkNotesDeps {
  chat: Pick<ChatMainExports, 'sendIntoTurn' | 'addSendPrefix'>;
  // The real state, read when a write asks for a worker's owed note.
  state(): ManagersState;
  // Whether the row's process runs: false for a resting worker.
  processRuns(rowId: string): boolean;
  // Whether a turn runs on the row now: false for a resting worker and for an idle one whose process runs.
  turnRuns(rowId: string): boolean;
  // The row's title, asked before the change commits, so a manager that ends keeps its name.
  title(rowId: string): string;
  // The app's pinned worker rules as last read, null when unread; the note carries them.
  pinnedRules(): string | null;
  // The research index block of the manager's domain as last read, null for none; the note carries it.
  researchIndex(managerId: string): string | null;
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

function generationOf(
  generations: ReadonlyMap<string, number>,
  rowId: string,
): number {
  return generations.get(rowId) ?? 0;
}

function raiseGeneration(
  generations: Map<string, number>,
  rowId: string,
): void {
  generations.set(rowId, generationOf(generations, rowId) + 1);
}

// Tells each worker of a change to its link once: the new manager's note on a new link or a move, the old manager's
// release line on a dropped link, and the note again when its manager's rules changed. A worker whose turn runs gets
// it into that turn at once by `sendIntoTurn`, worked out from what it was last told: the state before the change, or
// what it was still owed against. A worker idle with its process up, and one whose running turn did not take the
// note, is owed it instead: the note leads the worker's next turn-starting message through chat's send prefix, never
// a message of its own that would wake it and send its stop report to the manager. A resting worker is owed nothing,
// since its next process start carries its current note in its row instructions.
// It is worked out at that write from what the worker was last told against the state then, so a worker whose link
// went back to what it was told hears nothing. The row `quietRowId` hears nothing of the change: a launch's row, whose
// start carried the note, or a closed row. `forget` drops what a row is owed: a closed row, or one whose process ended
// and whose next process start carries the note. `dispose` removes the send prefix reader.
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
  // Row id → what a worker owed a note was last told, null for no link, until a write delivers the note.
  const pending = new Map<string, Told | null>();
  // Row id → raised by each change that gives the worker a newer note and by each forget: a `sendIntoTurn` that
  // settles untaken re-owes its note only while the generation it began at holds.
  const noteGenerations = new Map<string, number>();
  // Row id → raised by each forget: a note that returns to the box is owed again only while the generation it was
  // read at holds.
  const forgetGenerations = new Map<string, number>();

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
    return workerNote(
      { title: deps.title(managerId), rowId: managerId, rules: workerRules },
      deps.pinnedRules(),
      deps.researchIndex(managerId),
    );
  };

  // Writes `text` into the worker's running turn; a turn that does not take it leaves the worker owed against `told`,
  // unless a newer note or a forget came while the write was unsettled.
  const sendIntoTurn = (
    workerId: string,
    told: Told | null,
    text: string,
  ): void => {
    const workerTitle = deps.title(workerId);
    const generationAtSend = generationOf(noteGenerations, workerId);
    const oweUnlessSuperseded = (): void => {
      if (generationOf(noteGenerations, workerId) === generationAtSend) {
        pending.set(workerId, told);
      }
    };
    chat.sendIntoTurn(workerId, { text, images: [] }).then(
      (joined) => {
        if (joined) {
          log(`link note: ${workerTitle}`);
          return;
        }
        oweUnlessSuperseded();
      },
      (error: unknown) => {
        log(`link note not sent to ${workerTitle}: ${errorText(error)}`);
        oweUnlessSuperseded();
      },
    );
  };

  // What the worker was last told: what it is still owed against, else what `before` linked it to.
  const lastTold = (before: ManagersState, workerId: string): Told | null =>
    pending.has(workerId)
      ? (pending.get(workerId) ?? null)
      : toldOf(before, workerId);

  // Keeps what an idle worker was last told while the change leaves it owed a message, and drops it once not.
  const owe = (
    before: ManagersState,
    after: ManagersState,
    workerId: string,
  ): void => {
    const told = lastTold(before, workerId);
    if (messageOf(told, after, workerId) === null) {
      pending.delete(workerId);
      return;
    }
    pending.set(workerId, told);
    raiseGeneration(noteGenerations, workerId);
  };

  const prefixes = chat.addSendPrefix(({ rowId }) => {
    if (!pending.has(rowId)) {
      return null;
    }
    const told = pending.get(rowId) ?? null;
    const text = messageOf(told, deps.state(), rowId);
    if (text === null) {
      pending.delete(rowId);
      return null;
    }
    const forgetGenerationAtRead = generationOf(forgetGenerations, rowId);
    return {
      text,
      delivered() {
        pending.delete(rowId);
        log(`link note: ${deps.title(rowId)}`);
      },
      returned() {
        const isForgottenSinceRead =
          generationOf(forgetGenerations, rowId) !== forgetGenerationAtRead;
        if (!isForgottenSinceRead) {
          pending.set(rowId, told);
        }
      },
    };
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
        if (!deps.processRuns(workerId)) {
          pending.delete(workerId);
          raiseGeneration(noteGenerations, workerId);
          continue;
        }
        if (!deps.turnRuns(workerId)) {
          owe(before, after, workerId);
          continue;
        }
        const told = lastTold(before, workerId);
        pending.delete(workerId);
        const text = messageOf(told, after, workerId);
        if (text !== null) {
          raiseGeneration(noteGenerations, workerId);
          sendIntoTurn(workerId, told, text);
        }
      }
    },
    forget(rowId) {
      pending.delete(rowId);
      raiseGeneration(noteGenerations, rowId);
      raiseGeneration(forgetGenerations, rowId);
    },
    dispose() {
      prefixes.dispose();
    },
  };
}
