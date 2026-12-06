import type { PluginLog } from '../../../contracts/log';
import type { MailboxMainExports } from '../../mailbox/contract';
import type { ManagersState } from '../contract';
import { sendEvent } from './send-event';
import { releaseLine, workerNote } from './worker-note';

export interface LinkNotesDeps {
  mailbox: Pick<MailboxMainExports, 'send'>;
  // Whether the row's process runs: false for a resting worker.
  processRuns(rowId: string): boolean;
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

// A note a worker is owed: its text, and the manager it names, null with the old manager's title for a release.
interface LinkNote {
  text: string;
  managerRowId: string | null;
  managerTitle: string;
}

function managerOf(state: ManagersState, rowId: string): string | null {
  return Object.hasOwn(state.workers, rowId) ? state.workers[rowId] : null;
}

// Tells each worker whose process runs of a change to its link once, as a `link-changed` event through the mailbox,
// which leads the worker's next turn and never wakes it: the new manager's note on a new link or a move, the old
// manager's release line on a dropped link, and the note again when its manager's rules changed. Each note is worked
// out from what the worker was last told, its newest note the mailbox has not refused, else its link in the state
// before the change, so a link that goes back to what the worker was last told sends nothing. A note the mailbox
// refuses or a send that fails is not what the worker was told: the note before it is, and the next change, to any
// row, sends the worker what it is still owed. A resting worker is sent nothing, and what it was told is forgotten,
// since its next process start carries its current note in its row instructions; a note still owed at that start the
// mailbox drops. The row `quietRowId` hears nothing of the change: a launch's row, whose start carried the note, or a
// closed row. `forget` drops what a row was told: a closed row, or one whose process ended and whose next process
// start carries the note.
export function createLinkNotes(deps: LinkNotesDeps): {
  changed(
    before: ManagersState,
    after: ManagersState,
    quietRowId: string | null,
  ): void;
  forget(rowId: string): void;
} {
  const { log } = deps;
  // Row id → what the worker knows of its link (`told` null for no link): `known`, from the newest note the mailbox
  // took, else from before its first note, and `pending`, each note sent and not yet taken or refused, by send order.
  // A forget or a rest drops the record, so a send settling later leaves the next record alone.
  const records = new Map<
    string,
    {
      known: { seq: number; told: Told | null };
      pending: Map<number, Told | null>;
    }
  >();
  let nextSeq = 1;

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

  // The note a worker told `told` is owed under `state`, or null for none.
  const noteOf = (
    told: Told | null,
    state: ManagersState,
    workerId: string,
  ): LinkNote | null => {
    const managerId = managerOf(state, workerId);
    if (managerId === null) {
      return told === null
        ? null
        : {
            text: releaseLine(told.title),
            managerRowId: null,
            managerTitle: told.title,
          };
    }
    const { workerRules } = state.managers[managerId];
    const isToldAlready =
      told !== null &&
      told.managerId === managerId &&
      told.rules === workerRules;
    if (isToldAlready) {
      return null;
    }
    const managerTitle = deps.title(managerId);
    return {
      text: workerNote(
        { title: managerTitle, rowId: managerId, rules: workerRules },
        deps.pinnedRules(),
        deps.researchIndex(managerId),
      ),
      managerRowId: managerId,
      managerTitle,
    };
  };

  // What the worker was last told: its newest note still pending or taken, else what `before` linked it to.
  const lastTold = (before: ManagersState, workerId: string): Told | null => {
    const record = records.get(workerId);
    if (record === undefined) {
      return toldOf(before, workerId);
    }
    let newest = record.known;
    for (const [seq, told] of record.pending) {
      if (seq > newest.seq) {
        newest = { seq, told };
      }
    }
    return newest.told;
  };

  // Sends `note` telling `told` to a worker last told `prior`. A taken note becomes what the worker knows unless a
  // newer one was taken first; a refused one drops out, so the worker counts as told the note before it.
  const send = (
    workerId: string,
    note: LinkNote,
    told: Told | null,
    prior: Told | null,
  ): void => {
    let record = records.get(workerId);
    if (record === undefined) {
      record = { known: { seq: 0, told: prior }, pending: new Map() };
      records.set(workerId, record);
    }
    const seq = nextSeq++;
    record.pending.set(seq, told);
    const ownRecord = record;
    const isOwn = () => records.get(workerId) === ownRecord;
    const workerTitle = deps.title(workerId);
    log(`link note: ${workerTitle}`);
    sendEvent(
      deps.mailbox,
      workerId,
      note.text,
      {
        kind: 'link-changed',
        managerRowId: note.managerRowId,
        managerTitle: note.managerTitle,
      },
      (reason) => {
        log(`link note not sent to ${workerTitle}: ${reason}`);
        ownRecord.pending.delete(seq);
      },
      () => {
        if (!isOwn() || seq < ownRecord.known.seq) {
          return;
        }
        ownRecord.known = { seq, told };
        for (const pendingSeq of ownRecord.pending.keys()) {
          if (pendingSeq <= seq) {
            ownRecord.pending.delete(pendingSeq);
          }
        }
      },
    );
  };

  return {
    changed(before, after, quietRowId) {
      const workerIds = new Set([
        ...Object.keys(before.workers),
        ...Object.keys(after.workers),
        // A worker unlinked in both states may still be owed the release a refused note left.
        ...records.keys(),
      ]);
      if (quietRowId !== null) {
        workerIds.delete(quietRowId);
      }
      for (const workerId of workerIds) {
        if (!deps.processRuns(workerId)) {
          records.delete(workerId);
          continue;
        }
        const prior = lastTold(before, workerId);
        const note = noteOf(prior, after, workerId);
        if (note !== null) {
          send(workerId, note, toldOf(after, workerId), prior);
        }
      }
    },
    forget(rowId) {
      records.delete(rowId);
    },
  };
}
