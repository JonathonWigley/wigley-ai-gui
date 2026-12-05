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
import { deliveryOf } from './policy';

// When each row's owed mail reaches its agent. `owe` adds a message the row
// is owed, in send order; `hold` and `release` are the stop hold (`release`
// resolves with the count that was waiting, null for a row not held);
// `heldCount` is the row's owed count while held, else null; `read` takes the
// owed mail of a row with no transport and no hold, marked `read`; `drop`
// ends a row: its owed mail `dropped` with `reason`, its hold ended; `kick`
// tries every row with owed mail.
export interface DeliveryQueue {
  owe(rowId: string, mail: OwedMail): void;
  hold(rowId: string): void;
  release(rowId: string): Promise<number | null>;
  heldCount(rowId: string): number | null;
  read(rowId: string): readonly OwedMail[];
  drop(rowId: string, reason: string): void;
  kick(): void;
}

// `holds` are the rows held at start, from `holds.json`; `writeReceipt`
// stores, emits and shows each receipt the queue makes.
export interface DeliveryQueueDeps {
  transport: Transport;
  store: Pick<MailStore, 'writeHolds'>;
  holds: readonly string[];
  clock: Clock;
  writeReceipt(receipt: Receipt): void;
  log: PluginLog;
}

// One row's mail. `owed` is what waits, in send order, returned mail at its
// front; `inFlight` the one batch out, by `deliver` or as a lead. A trigger
// that finds a batch in flight sets `isRetryOwed`, tried once it settles.
interface RowMailState {
  owed: OwedMail[];
  inFlight: readonly OwedMail[] | null;
  isAttemptQueued: boolean;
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

// Each row's owed mail, held per row with one batch in flight at a time:
// interrupt mail goes into a running turn, starts an idle or resting row, and
// waits on a user-stopped row; next-turn mail joins any batch and leads the
// row's next turn-starting write; a held row and a row with no transport
// send nothing. A batch not taken goes back to the front with `returned`
// receipts and waits for the row's next trigger.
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
    if (isDisposed || row.isDropped || held.has(rowId)) {
      return;
    }
    if (row.inFlight !== null) {
      row.isRetryOwed = true;
      return;
    }
    const mode = modeFor(transport.stateOf(rowId), row.owed);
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
    if (row === undefined || isDisposed) {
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
