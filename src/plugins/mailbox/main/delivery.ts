import type { Clock, Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type {
  LeadBatch,
  MailMessage,
  OutgoingMail,
  OwedMail,
  Receipt,
  ReceiptState,
  RecipientState,
  Transport,
  TransportOutcome,
} from '../contract';
import type { MailStore } from './mail-store';
import { deliveryOf, isConversationScoped, isProcessScoped } from './policy';

// The `reason` of process-scoped mail dropped at a new process's start.
export const NEW_PROCESS_REASON = 'new-process';
export const NEW_CONVERSATION_REASON = 'new-conversation';
export const SUPERSEDED_REASON = 'superseded';

// How long a row's mail waits after a batch came back unread, doubled for each
// batch that came back in a row.
export const FIRST_RETRY_WAIT_MS = 30_000;
export const MAX_RETRY_WAIT_MS = 15 * 60_000;

export interface DeliveryQueue {
  // Adds a message the row is owed, after the ones owed before it.
  owe(rowId: string, mail: OwedMail): void;
  hold(rowId: string): void;
  // Resolves with the count that was waiting, null for a row not held.
  release(rowId: string): Promise<number | null>;
  // Ends the row's hold and tries nothing: a write about to start a turn takes
  // the mail as its lead.
  releaseToNextTurn(rowId: string): void;
  // The row's owed count while held, else null.
  heldCount(rowId: string): number | null;
  // Takes the owed mail of a row with no transport and no hold, marked `read`,
  // each `suffix` added under its body.
  read(rowId: string): readonly OwedMail[];
  // Ends a row: its owed mail `dropped` with `reason`, its hold ended.
  drop(rowId: string, reason: string): void;
  dropKind(rowId: string, kind: string): void;
  // Tries every row with owed mail.
  kick(): void;
}

export interface DeliveryQueueDeps {
  transport: Transport;
  store: Pick<MailStore, 'writeHolds'>;
  // The rows held at start, from `holds.json`.
  holds: readonly string[];
  clock: Clock;
  // Times the wait after a batch came back unread.
  timers: Timers;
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
  newConversations: number;
  inFlightNewConversations: number;
  inFlightDroppedKinds: Set<string>;
  // Message id → turn, for in-flight mail a replay showed taken in after a
  // let-go or a relaunch handed it back.
  takenLate: Map<number, number>;
  // The ids of the mail the row's conversation holds whole though no turn
  // answered it.
  inConversation: Set<number>;
  // Batches that came back unread since one was taken, and the wait the last
  // one started, during which the queue tries nothing; null once it ran out.
  returns: number;
  retryWait: number | null;
}

function hasInterrupt(owed: readonly OwedMail[]): boolean {
  return owed.some(
    (mail) => deliveryOf(mail.message, mail.copy) === 'interrupt',
  );
}

// Whether `owed` goes out to a row in `state` now: interrupt mail reaches a
// row in a turn, idle or resting, never one the user stopped or one blocked.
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

// The wait after the `returns`th batch in a row came back.
function retryWaitMs(returns: number): number {
  return Math.min(FIRST_RETRY_WAIT_MS * 2 ** (returns - 1), MAX_RETRY_WAIT_MS);
}

// `mail` as its recipient reads it: a `suffix` added under the body after a
// blank line.
function suffixed(mail: OwedMail): OwedMail {
  const { suffix, ...rest } = mail;
  if (suffix === undefined) {
    return mail;
  }
  const body = `${mail.message.body}\n\n${suffix}`;
  return { ...rest, message: { ...mail.message, body } };
}

function outgoing(
  batch: readonly OwedMail[],
  inConversation: ReadonlySet<number>,
): OutgoingMail[] {
  return batch.map((mail) => ({
    ...suffixed(mail),
    inConversation: inConversation.has(mail.message.id),
  }));
}

// Each row's owed mail, delivered with one batch in flight per row.
export function createDeliveryQueue(
  deps: DeliveryQueueDeps,
): DeliveryQueue & Disposable {
  const { transport, clock, timers, log } = deps;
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
      newConversations: 0,
      inFlightNewConversations: 0,
      inFlightDroppedKinds: new Set(),
      takenLate: new Map(),
      inConversation: new Set(),
      returns: 0,
      retryWait: null,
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

  const dropOwed = (
    rowId: string,
    row: RowMailState,
    isStale: (message: MailMessage) => boolean,
    reason: string,
  ): void => {
    const stale = row.owed.filter(({ message }) => isStale(message));
    if (stale.length > 0) {
      row.owed = row.owed.filter(({ message }) => !isStale(message));
      writeReceipts(rowId, stale, 'dropped', { reason });
    }
  };

  const dropProcessScoped = (rowId: string, row: RowMailState): void => {
    dropOwed(rowId, row, isProcessScoped, NEW_PROCESS_REASON);
  };

  const sendOut = (row: RowMailState): OwedMail[] => {
    const batch = row.owed;
    row.owed = [];
    row.inFlight = batch;
    row.inFlightStarts = row.processStarts;
    row.inFlightNewConversations = row.newConversations;
    return batch;
  };

  const writeHolds = (): void => {
    deps.store.writeHolds([...held]).catch((error: unknown) => {
      log(`holds not written: ${errorText(error)}`);
    });
  };

  const endRetryWait = (row: RowMailState): void => {
    if (row.retryWait !== null) {
      timers.clear(row.retryWait);
      row.retryWait = null;
    }
  };

  const startRetryWait = (rowId: string, row: RowMailState): void => {
    endRetryWait(row);
    row.returns += 1;
    row.retryWait = timers.set(() => {
      row.retryWait = null;
      trigger(rowId);
    }, retryWaitMs(row.returns));
  };

  const forgetReturns = (row: RowMailState): void => {
    row.returns = 0;
    endRetryWait(row);
  };

  // What held the row's turns back is over: its mail goes out at once.
  const tryAfresh = (rowId: string, row: RowMailState): void => {
    forgetReturns(row);
    trigger(rowId);
  };

  // A batch that came back unread goes to the front of the row's queue, but
  // for mail a replay showed taken in after all, `delivered` with its turn,
  // process-scoped mail of a process that has ended since it went out,
  // conversation-scoped mail of a conversation a new one has replaced since,
  // and mail of a kind dropped since.
  const returnBatch = (
    rowId: string,
    row: RowMailState,
    batch: readonly OwedMail[],
    takenLate: ReadonlyMap<number, number>,
    droppedKinds: ReadonlySet<string>,
  ): void => {
    const isFromEndedProcess = row.processStarts !== row.inFlightStarts;
    const isFromReplacedConversation =
      row.newConversations !== row.inFlightNewConversations;
    const back: OwedMail[] = [];
    const staleByProcess: OwedMail[] = [];
    const staleByConversation: OwedMail[] = [];
    const superseded: OwedMail[] = [];
    for (const mail of batch) {
      const lateTurn = takenLate.get(mail.message.id);
      if (lateTurn !== undefined) {
        writeReceipts(rowId, [mail], 'delivered', { turn: lateTurn });
      } else if (droppedKinds.has(mail.message.kind)) {
        superseded.push(mail);
      } else if (isFromEndedProcess && isProcessScoped(mail.message)) {
        staleByProcess.push(mail);
      } else if (
        isFromReplacedConversation &&
        isConversationScoped(mail.message)
      ) {
        staleByConversation.push(mail);
      } else {
        back.push(mail);
      }
    }
    row.owed = [...back, ...row.owed];
    writeReceipts(rowId, staleByProcess, 'dropped', {
      reason: NEW_PROCESS_REASON,
    });
    writeReceipts(rowId, staleByConversation, 'dropped', {
      reason: NEW_CONVERSATION_REASON,
    });
    writeReceipts(rowId, superseded, 'dropped', { reason: SUPERSEDED_REASON });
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
    const droppedKinds = new Set(row.inFlightDroppedKinds);
    row.inFlightDroppedKinds.clear();
    if (outcome.taken) {
      forgetReturns(row);
      for (const { message } of batch) {
        row.inConversation.delete(message.id);
      }
      writeReceipts(rowId, batch, 'delivered', { turn: outcome.turn });
    } else if (row.isDropped) {
      writeReceipts(rowId, batch, 'dropped', { reason: row.dropReason });
      return;
    } else {
      const isPartlyTaken = batch.some(({ message }) =>
        takenLate.has(message.id),
      );
      if (!isPartlyTaken) {
        startRetryWait(rowId, row);
      }
      returnBatch(rowId, row, batch, takenLate, droppedKinds);
      if (isPartlyTaken) {
        trigger(rowId);
      }
    }
    if (row.isRetryOwed) {
      row.isRetryOwed = false;
      trigger(rowId);
    }
  };

  const deliverBatch = async (
    rowId: string,
    batch: readonly OutgoingMail[],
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
    const isClosedToDelivery =
      isDisposed || row.isDropped || row.retryWait !== null || held.has(rowId);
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
    const batch = sendOut(row);
    const sent = outgoing(batch, row.inConversation);
    settle(rowId, row, batch, await deliverBatch(rowId, sent));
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

  // Read by chat at a turn-starting write into a running process. A write chat
  // makes anyway takes the mail along during a retry wait too, but a blocked
  // row's only once the user's own message ended the block.
  const leadFor = (rowId: string): LeadBatch | null => {
    const row = rows.get(rowId);
    const isLeadable =
      row !== undefined &&
      !isDisposed &&
      !held.has(rowId) &&
      transport.stateOf(rowId) !== 'blocked' &&
      row.owed.length > 0 &&
      row.inFlight === null;
    if (!isLeadable) {
      return null;
    }
    const batch = sendOut(row);
    let isSettled = false;
    const settleOnce = (outcome: TransportOutcome): void => {
      if (!isSettled) {
        isSettled = true;
        settle(rowId, row, batch, outcome);
      }
    };
    return {
      mail: outgoing(batch, row.inConversation),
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
    transport.onKept((rowId, ids) => {
      const row = rows.get(rowId);
      ids.forEach((id) => row?.inConversation.add(id));
    }),
    transport.onContextReset((rowId, isNewConversation) => {
      const row = rows.get(rowId);
      if (row !== undefined) {
        row.inConversation.clear();
        if (isNewConversation) {
          row.newConversations += 1;
          dropOwed(rowId, row, isConversationScoped, NEW_CONVERSATION_REASON);
        }
        tryAfresh(rowId, row);
      }
    }),
    transport.onUnblocked((rowId) => {
      const row = rows.get(rowId);
      if (row !== undefined) {
        tryAfresh(rowId, row);
      }
    }),
  ];

  // Whether a hold was up.
  const endHold = (rowId: string): boolean => {
    const wasHeld = held.delete(rowId);
    if (wasHeld) {
      writeHolds();
    }
    return wasHeld;
  };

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
      if (!endHold(rowId)) {
        return null;
      }
      const row = rows.get(rowId);
      if (row === undefined) {
        return 0;
      }
      forgetReturns(row);
      if (transport.stateOf(rowId) !== 'in-turn') {
        trigger(rowId);
      }
      return row.owed.length;
    },
    releaseToNextTurn(rowId) {
      endHold(rowId);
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
      return taken.map(suffixed);
    },
    drop(rowId, reason) {
      const row = rows.get(rowId);
      if (row !== undefined) {
        rows.delete(rowId);
        endRetryWait(row);
        row.isDropped = true;
        row.dropReason = reason;
        writeReceipts(rowId, row.owed, 'dropped', { reason });
        row.owed = [];
      }
      endHold(rowId);
    },
    dropKind(rowId, kind) {
      const row = rows.get(rowId);
      if (row === undefined) {
        return;
      }
      dropOwed(
        rowId,
        row,
        (message) => message.kind === kind,
        SUPERSEDED_REASON,
      );
      if (row.inFlight !== null) {
        row.inFlightDroppedKinds.add(kind);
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
      [...rows.values()].forEach(endRetryWait);
      for (const registration of registrations) {
        registration.dispose();
      }
    },
  };
}
