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
}

function hasInterrupt(owed: readonly OwedMail[]): boolean {
  return owed.some(
    (mail) => deliveryOf(mail.message, mail.copy) === 'interrupt',
  );
}

// How a batch goes out to a row in `state`; null when nothing goes now.
function modeFor(
  state: RecipientState | null,
  owed: readonly OwedMail[],
): 'into-turn' | 'start-turn' | null {
  if (!hasInterrupt(owed)) {
    return null;
  }
  if (state === 'in-turn') {
    return 'into-turn';
  }
  return state === 'idle' || state === 'resting' ? 'start-turn' : null;
}

// Whether a turn-starting write to a row in `state` starts a new process.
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
    if (outcome.taken) {
      writeReceipts(rowId, batch, 'delivered', { turn: outcome.turn });
    } else if (row.isDropped) {
      writeReceipts(rowId, batch, 'dropped', { reason: row.dropReason });
      return;
    } else {
      row.owed = [...batch, ...row.owed];
      writeReceipts(rowId, batch, 'returned');
    }
    if (row.isRetryOwed) {
      row.isRetryOwed = false;
      trigger(rowId);
    }
  };

  const deliverBatch = async (
    rowId: string,
    batch: readonly OwedMail[],
    mode: 'into-turn' | 'start-turn',
  ): Promise<TransportOutcome> => {
    try {
      return await transport.deliver(rowId, batch, mode);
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
    const isProcessStart =
      startsProcess(state) && modeFor(state, row.owed) !== null;
    if (isProcessStart) {
      dropProcessScoped(rowId, row);
    }
    const mode = modeFor(state, row.owed);
    if (mode === null) {
      return;
    }
    const batch = row.owed;
    row.owed = [];
    row.inFlight = batch;
    let outcome = await deliverBatch(rowId, batch, mode);
    const isIdleAfterMissedTurn =
      !outcome.taken &&
      mode === 'into-turn' &&
      !isDisposed &&
      !row.isDropped &&
      transport.stateOf(rowId) === 'idle';
    if (isIdleAfterMissedTurn) {
      outcome = await deliverBatch(rowId, batch, 'start-turn');
    }
    settle(rowId, row, batch, outcome);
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

  // Read by chat at a turn-starting write, before the write starts a process.
  const leadFor = (rowId: string): LeadBatch | null => {
    const row = rows.get(rowId);
    const isProcessStart =
      row !== undefined &&
      !isDisposed &&
      startsProcess(transport.stateOf(rowId));
    if (isProcessStart) {
      dropProcessScoped(rowId, row);
    }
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
    transport.onTurnEnd((rowId, how) => {
      if (how === 'idle') {
        trigger(rowId);
      }
    }),
    // A start no mailbox write made: a clear, a restart, a user's own send. The
    // batch a starting write leads is in flight, not owed, so it stays.
    transport.onProcessStart((rowId) => {
      const row = rows.get(rowId);
      if (row !== undefined && !isDisposed) {
        dropProcessScoped(rowId, row);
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
