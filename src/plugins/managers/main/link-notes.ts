import type { PluginLog } from '../../../contracts/log';
import type { MailboxMainExports } from '../../mailbox/contract';
import type { ManagersState } from '../contract';
import { sendEvent } from './send-event';
import {
  releaseLine,
  type WorkerPacket,
  workerNote,
  workerRereadNote,
} from './worker-note';

export interface LinkNotesDeps {
  mailbox: Pick<MailboxMainExports, 'send'>;
  // The real state, whose links `checkRules` reads.
  state(): ManagersState;
  // Whether the row's process runs: false for a resting worker.
  processRuns(rowId: string): boolean;
  // Whether the row's running process was already running when chat attached to it, not one this app run started.
  attached(rowId: string): boolean;
  // The row's title, asked before the change commits, so a manager that ends keeps its name.
  title(rowId: string): string;
  // The app's pinned worker rules as last read, null when unread; the note carries them.
  pinnedRules(): string | null;
  // The manager's worker rules as composed over `state`, and whether every node they are read from has been read; the
  // note carries the text.
  rulesOf(
    state: ManagersState,
    managerId: string,
  ): { text: string; settled: boolean };
  // The research index blocks of the manager's domains as last read, root first, null for none; the note carries it.
  researchIndex(managerId: string): string | null;
  // The worker's cards line, cards block and decisions blocks as last read, and whether every read they come from has ended; the
  // note carries the packet.
  packetOf(workerId: string): { packet: WorkerPacket; settled: boolean };
  log: PluginLog;
}

// What a worker was told of its link: its manager, that manager's title then, its rules, and its own packet, whose
// cards block is not compared, so a change to it alone sends nothing.
interface Told {
  managerId: string;
  title: string;
  rules: string;
  packet: WorkerPacket;
}

function isSamePacket(a: WorkerPacket, b: WorkerPacket): boolean {
  return (
    a.cards === b.cards &&
    a.decisions.length === b.decisions.length &&
    a.decisions.every((block, index) => block === b.decisions[index])
  );
}

// A note a worker is owed: its text, a worker note's blocks whole, and the manager it names, null with the old
// manager's title for a release.
interface LinkNote {
  text: string;
  managerRowId: string | null;
  managerTitle: string;
}

// What a worker knows of its link (`told` null for no link): `known`, from the newest note the mailbox took, else from
// before its first note or its process start, and `pending`, each note sent and not yet taken or refused, by send
// order. `isPinUnread`: the record came from a pin that no settled read or taken note has followed yet.
interface WorkerRecord {
  known: { seq: number; told: Told | null };
  pending: Map<number, Told | null>;
  isPinUnread: boolean;
}

function managerOf(state: ManagersState, rowId: string): string | null {
  return Object.hasOwn(state.workers, rowId) ? state.workers[rowId] : null;
}

// The record's newest note still pending or taken.
function newestTold(record: WorkerRecord): Told | null {
  let newest = record.known;
  for (const [seq, told] of record.pending) {
    if (seq > newest.seq) {
      newest = { seq, told };
    }
  }
  return newest.told;
}

// Tells each worker whose process runs of a change to its link once, as a `link-changed` event through the mailbox,
// which leads the worker's next turn and never wakes it: the new manager's note on a new link or a move, the old
// manager's release line on a dropped link, and the note again when its manager's composed rules, its own cards line or
// its decisions blocks changed and every read they come from has ended. Each note is worked out from what the worker was last told, its newest note the mailbox
// has not refused, else what its process start carried (`pinned`), else its link in the state before the change, so a
// link that goes back to what the worker was last told sends nothing. A note the mailbox refuses or a send that fails
// is not what the worker was told: the note before it is, and the next change, to any row, sends the worker what it is
// still owed. A resting worker is sent nothing, and what it was told is forgotten, since its next process start
// carries its current note in its row instructions; a note still owed at that start the mailbox drops. The row
// `quietRowId` hears nothing of the change: a launch's row, whose start carried the note, or a closed row. `checkRules`
// sends the note to each running worker whose recorded rules, cards line or decisions blocks differ from the settled ones now, leaving
// link moves to `changed`; the first settled read after the pin of an `attached` worker is worded as its current
// rules re-read after an app restart, since that pin holds rules not read yet, and still sent, so a change made while
// the app was down reaches the worker. `forget` drops what a row was told: a closed row, or one whose process ended
// and whose next process start carries the note.
export function createLinkNotes(deps: LinkNotesDeps): {
  changed(
    before: ManagersState,
    after: ManagersState,
    quietRowId: string | null,
  ): void;
  pinned(
    workerId: string,
    managerId: string,
    rules: string,
    packet: WorkerPacket,
  ): void;
  checkRules(): void;
  forget(rowId: string): void;
} {
  const { log } = deps;
  // Row id → what the worker knows of its link. A forget or a rest drops the record, so a send settling later leaves
  // the next record alone.
  const records = new Map<string, WorkerRecord>();
  let nextSeq = 1;

  // What `state` links the worker to, as it would be told, with whether its rules and packet are settled; null for no
  // link.
  const toldOf = (
    state: ManagersState,
    workerId: string,
  ): { told: Told; settled: boolean } | null => {
    const managerId = managerOf(state, workerId);
    if (managerId === null) {
      return null;
    }
    const rules = deps.rulesOf(state, managerId);
    const packet = deps.packetOf(workerId);
    return {
      told: {
        managerId,
        title: deps.title(managerId),
        rules: rules.text,
        packet: packet.packet,
      },
      settled: rules.settled && packet.settled,
    };
  };

  // The note a worker last told `prior` is owed for `now`, or null for none. A rules or packet change alone is owed
  // only once both are settled, so a note never goes out with a node's rules or decisions missing.
  const noteOf = (
    prior: Told | null,
    now: { told: Told; settled: boolean } | null,
  ): LinkNote | null => {
    if (now === null) {
      return prior === null
        ? null
        : {
            text: releaseLine(prior.title),
            managerRowId: null,
            managerTitle: prior.title,
          };
    }
    const { told } = now;
    const isSameManager = prior !== null && prior.managerId === told.managerId;
    const isSameText =
      isSameManager &&
      prior.rules === told.rules &&
      isSamePacket(prior.packet, told.packet);
    const isToldAlready = isSameManager && (isSameText || !now.settled);
    if (isToldAlready) {
      return null;
    }
    return {
      text: workerNote(
        { title: told.title, rowId: told.managerId, rules: told.rules },
        deps.pinnedRules(),
        deps.researchIndex(told.managerId),
        told.packet,
      ).join('\n\n'),
      managerRowId: told.managerId,
      managerTitle: told.title,
    };
  };

  // What the worker was last told: its newest note still pending or taken, else what `before` linked it to.
  const lastTold = (before: ManagersState, workerId: string): Told | null => {
    const record = records.get(workerId);
    return record === undefined
      ? (toldOf(before, workerId)?.told ?? null)
      : newestTold(record);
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
      record = {
        known: { seq: 0, told: prior },
        pending: new Map(),
        isPinUnread: false,
      };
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
        ownRecord.isPinUnread = false;
        for (const pendingSeq of ownRecord.pending.keys()) {
          if (pendingSeq <= seq) {
            ownRecord.pending.delete(pendingSeq);
          }
        }
      },
    );
  };

  // Sends the worker last told `prior` the note `state` owes it, when one is owed.
  const sendOwed = (
    workerId: string,
    prior: Told | null,
    state: ManagersState,
  ): void => {
    const now = toldOf(state, workerId);
    const note = noteOf(prior, now);
    if (note !== null) {
      send(workerId, note, now?.told ?? null, prior);
    }
  };

  // `sendOwed` for a rules check: the first settled read after an attached worker's pin is sent as a re-read.
  const sendRulesOwed = (
    workerId: string,
    record: WorkerRecord,
    state: ManagersState,
  ): void => {
    const prior = newestTold(record);
    const now = toldOf(state, workerId);
    const note = noteOf(prior, now);
    const isReread = record.isPinUnread && deps.attached(workerId);
    if (now?.settled === true && note === null) {
      record.isPinUnread = false;
    }
    if (note === null) {
      return;
    }
    send(
      workerId,
      isReread ? { ...note, text: workerRereadNote(note.text) } : note,
      now?.told ?? null,
      prior,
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
        sendOwed(workerId, lastTold(before, workerId), after);
      }
    },
    pinned(workerId, managerId, rules, packet) {
      records.set(workerId, {
        known: {
          seq: 0,
          told: { managerId, title: deps.title(managerId), rules, packet },
        },
        pending: new Map(),
        isPinUnread: true,
      });
    },
    checkRules() {
      const state = deps.state();
      for (const workerId of Object.keys(state.workers)) {
        if (!deps.processRuns(workerId)) {
          records.delete(workerId);
          continue;
        }
        const record = records.get(workerId);
        if (record === undefined) {
          continue;
        }
        const isLinkMove =
          newestTold(record)?.managerId !== state.workers[workerId];
        if (!isLinkMove) {
          sendRulesOwed(workerId, record, state);
        }
      }
    },
    forget(rowId) {
      records.delete(rowId);
    },
  };
}
