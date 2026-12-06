import type { Clock } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type {
  LeadBatch,
  OwedMail,
  Receipt,
  ReceiptState,
  RecipientState,
  Transport,
  TransportOutcome,
} from '../contract';
import type { MailStore } from './mail-store';
import { deliveryOf, isProcessScoped } from './policy';

// The `reason` of process-scoped mail dropped at a new process's start.
export const NEW_PROCESS_REASON = 'new-process';

export interface DeliveryQueue {
  // Adds a message the row is owed, after the ones owed before it.
  owe(rowId: string, mail: OwedMail): void;
  hold(rowId: string): void;
  // Resolves with the count that was waiting, null for a row not held.
  release(rowId: string): Promise<number | null>;
  // The row's owed count while held, else null.
  heldCount(rowId: string): number | null;
  // Takes the owed mail of a row with no transport and no hold, marked `read`.
  read(rowId: string): readonly OwedMail[];
  // Ends a row: its owed mail `dropped` with `reason`, its hold ended.
  drop(rowId: string, reason: string): void;
  // Tries every row with owed mail.
  kick(): void;
}

export interface DeliveryQueueDeps {
  transport: Transport;
  store: Pick<MailStore, 'writeHolds'>;
  // The rows held at start, from `holds.json`.
  holds: readonly string[];
  clock: Clock;
  writeReceipt(receipt: Receipt): void;
  log: PluginLog;
}

interface RowMailState {
  // Returned mail goes back to the front.
  owed: OwedMail[];
  inFlight: readonly OwedMail[] | null;
  isAttemptQueued: boolean;
  // A trigger came while a batch was in flight.
  isRetryOwed: boolean;
  isDropped: boolean;
  dropReason: string;
  // Process starts heard for the row, and their count when the batch in
  // flight went out.
  processStarts: number;
  inFlightStarts: number;
  // Message id → turn, for in-flight mail a replay showed taken in after a
  // let-go handed it back.
  takenLate: Map<number, number>;
}

function hasInterrupt(owed: readonly OwedMail[]): boolean {
  return owed.some(
    (mail) => deliveryOf(mail.message, mail.copy) === 'interrupt',
  );
}

// Whether `owed` goes out to a row in `state` now: interrupt mail reaches a
// row in a turn, idle or resting, never one the user stopped.
function isSendable(
  state: RecipientState | null,
  owed: readonly OwedMail[],
): boolean {
  const isReachable =
    state === 'in-turn' || state === 'idle' || state === 'resting';
  return isReachable && hasInterrupt(owed);
}

// Whether a write to a row in `state` starts a new process.
function startsProcess(state: RecipientState | null): boolean {
  return state === 'resting' || state === 'user-stopped';
}

// Each row's owed mail, delivered with one batch in flight per row.
export function createDeliveryQueue(
  deps: DeliveryQueueDeps,
): DeliveryQueue & Disposable {
  const { transport, clock, log } = deps;
  const rows = new Map<string, RowMailState>();
  const held = new Set(deps.holds);
  let isDisposed = false;

  const stateOf = (rowId: string): RowMailState => {
    const existing = rows.get(rowId);
    if (existing !== undefined) {
      return existing;
    }
    const created: RowMailState = {
      owed: [],
      inFlight: null,
      isAttemptQueued: false,
      isRetryOwed: false,
      isDropped: false,
      dropReason: '',
      processStarts: 0,
      inFlightStarts: 0,
      takenLate: new Map(),
    };
    rows.set(rowId, created);
    return created;
  };

  const writeReceipts = (
    rowId: string,
    mail: readonly OwedMail[],
    state: ReceiptState,
    fields: { turn?: number; reason?: string } = {},
  ): void => {
    const at = clock.now();
    for (const { message, copy } of mail) {
      deps.writeReceipt({
        messageId: message.id,
        rowId,
        state,
        at,
        turn: fields.turn ?? null,
        copy,
        reason: fields.reason ?? null,
      });
    }
  };

  const dropProcessScoped = (rowId: string, row: RowMailState): void => {
    const stale = row.owed.filter(({ message }) => isProcessScoped(message));
    if (stale.length > 0) {
      row.owed = row.owed.filter(({ message }) => !isProcessScoped(message));
      writeReceipts(rowId, stale, 'dropped', { reason: NEW_PROCESS_REASON });
    }
  };

  const writeHolds = (): void => {
    deps.store.writeHolds([...held]).catch((error: unknown) => {
      log(`holds not written: ${errorText(error)}`);
    });
  };

  // A batch that came back unread goes to the front of the row's queue, but
  // for mail a replay showed taken in after all, `delivered` with its turn, and
  // process-scoped mail of a process that has ended since it went out.
  const returnBatch = (
    rowId: string,
    row: RowMailState,
    batch: readonly OwedMail[],
    takenLate: ReadonlyMap<number, number>,
  ): void => {
    const isFromEndedProcess = row.processStarts !== row.inFlightStarts;
    const back: OwedMail[] = [];
    const stale: OwedMail[] = [];
    for (const mail of batch) {
      const lateTurn = takenLate.get(mail.message.id);
      if (lateTurn !== undefined) {
        writeReceipts(rowId, [mail], 'delivered', { turn: lateTurn });
      } else if (isFromEndedProcess && isProcessScoped(mail.message)) {
        stale.push(mail);
      } else {
        back.push(mail);
      }
    }
    row.owed = [...back, ...row.owed];
    writeReceipts(rowId, stale, 'dropped', { reason: NEW_PROCESS_REASON });
    writeReceipts(rowId, back, 'returned');
  };

  const settle = (
    rowId: string,
    row: RowMailState,
    batch: readonly OwedMail[],
    outcome: TransportOutcome,
  ): void => {
    if (isDisposed) {
      return;
    }
    row.inFlight = null;
    const takenLate = new Map(row.takenLate);
    row.takenLate.clear();
    if (outcome.taken) {
      writeReceipts(rowId, batch, 'delivered', { turn: outcome.turn });
    } else if (row.isDropped) {
      writeReceipts(rowId, batch, 'dropped', { reason: row.dropReason });
      return;
    } else {
      returnBatch(rowId, row, batch, takenLate);
    }
    if (row.isRetryOwed) {
      row.isRetryOwed = false;
      trigger(rowId);
    }
  };

  const deliverBatch = async (
    rowId: string,
    batch: readonly OwedMail[],
  ): Promise<TransportOutcome> => {
    try {
      return await transport.deliver(rowId, batch);
    } catch (error) {
      log(`mail not delivered to ${rowId}: ${errorText(error)}`);
      return { taken: false };
    }
  };

  const attempt = async (rowId: string, row: RowMailState): Promise<void> => {
    row.isAttemptQueued = false;
    const isClosedToDelivery = isDisposed || row.isDropped || held.has(rowId);
    if (isClosedToDelivery) {
      return;
    }
    if (row.inFlight !== null) {
      row.isRetryOwed = true;
      return;
    }
    const state = transport.stateOf(rowId);
    if (!isSendable(state, row.owed)) {
      return;
    }
    if (startsProcess(state)) {
      dropProcessScoped(rowId, row);
    }
    const batch = row.owed;
    row.owed = [];
    row.inFlight = batch;
    row.inFlightStarts = row.processStarts;
    settle(rowId, row, batch, await deliverBatch(rowId, batch));
  };

  // Tries the row once the current task's owes are in, so one write carries
  // them all.
  const trigger = (rowId: string): void => {
    const row = rows.get(rowId);
    const isUntriable = row === undefined || isDisposed;
    if (isUntriable) {
      return;
    }
    if (row.inFlight !== null) {
      row.isRetryOwed = true;
      return;
    }
    if (row.isAttemptQueued) {
      return;
    }
    row.isAttemptQueued = true;
    void Promise.resolve()
      .then(() => attempt(rowId, row))
      .catch((error: unknown) => {
        log(`delivery to ${rowId} failed: ${errorText(error)}`);
      });
  };

  // Read by chat at a turn-starting write into a running process.
  const leadFor = (rowId: string): LeadBatch | null => {
    const row = rows.get(rowId);
    const isLeadable =
      row !== undefined &&
      !isDisposed &&
      !held.has(rowId) &&
      row.owed.length > 0 &&
      row.inFlight === null;
    if (!isLeadable) {
      return null;
    }
    const batch = row.owed;
    row.owed = [];
    row.inFlight = batch;
    row.inFlightStarts = row.processStarts;
    let isSettled = false;
    const settleOnce = (outcome: TransportOutcome): void => {
      if (!isSettled) {
        isSettled = true;
        settle(rowId, row, batch, outcome);
      }
    };
    return {
      mail: batch,
      taken: (turn) => settleOnce({ taken: true, turn }),
      returned: () => settleOnce({ taken: false }),
    };
  };

  const registrations: Disposable[] = [
    transport.addLead(leadFor),
    // A rested end tries too, so interrupt mail restarts a process that ended
    // on its own; a row the user stopped is not sendable.
    transport.onTurnEnd((rowId) => {
      trigger(rowId);
    }),
    // A start no mailbox write made: a clear, a restart, a user's own send.
    // Chat reads the start's lead after this. A batch the mailbox's own
    // starting write carries is in flight, not owed, so it stays.
    transport.onProcessStart((rowId) => {
      const row = rows.get(rowId);
      if (row !== undefined && !isDisposed) {
        row.processStarts += 1;
        dropProcessScoped(rowId, row);
      }
    }),
    // Owed mail is delivered at `turn` and goes out no more; mail in flight
    // settles at its return, or as delivered again when the write takes it.
    transport.onTakenLate((rowId, ids, turn) => {
      const row = rows.get(rowId);
      if (row === undefined || isDisposed) {
        return;
      }
      const idSet = new Set(ids);
      const isTaken = (mail: OwedMail) => idSet.has(mail.message.id);
      const taken = row.owed.filter(isTaken);
      row.owed = row.owed.filter((mail) => !isTaken(mail));
      writeReceipts(rowId, taken, 'delivered', { turn });
      for (const mail of row.inFlight?.filter(isTaken) ?? []) {
        row.takenLate.set(mail.message.id, turn);
      }
    }),
  ];

  return {
    owe(rowId, mail) {
      stateOf(rowId).owed.push(mail);
      trigger(rowId);
    },
    hold(rowId) {
      if (held.has(rowId)) {
        return;
      }
      held.add(rowId);
      writeHolds();
      writeReceipts(rowId, rows.get(rowId)?.owed ?? [], 'held');
    },
    async release(rowId) {
      if (!held.delete(rowId)) {
        return null;
      }
      writeHolds();
      const waiting = rows.get(rowId)?.owed.length ?? 0;
      if (transport.stateOf(rowId) !== 'in-turn') {
        trigger(rowId);
      }
      return waiting;
    },
    heldCount(rowId) {
      return held.has(rowId) ? (rows.get(rowId)?.owed.length ?? 0) : null;
    },
    read(rowId) {
      const row = rows.get(rowId);
      const isReadable =
        row !== undefined &&
        !held.has(rowId) &&
        transport.stateOf(rowId) === null;
      if (!isReadable) {
        return [];
      }
      const taken = row.owed;
      row.owed = [];
      writeReceipts(rowId, taken, 'read');
      return taken;
    },
    drop(rowId, reason) {
      const row = rows.get(rowId);
      if (row !== undefined) {
        rows.delete(rowId);
        row.isDropped = true;
        row.dropReason = reason;
        writeReceipts(rowId, row.owed, 'dropped', { reason });
        row.owed = [];
      }
      if (held.delete(rowId)) {
        writeHolds();
      }
    },
    kick() {
      for (const [rowId, row] of rows) {
        if (row.owed.length > 0) {
          trigger(rowId);
        }
      }
    },
    dispose() {
      isDisposed = true;
      for (const registration of registrations) {
        registration.dispose();
      }
    },
  };
}
