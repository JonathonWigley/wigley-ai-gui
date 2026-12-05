import type { Clock } from '../../../contracts/ambient';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { firstLine } from '../../../shared/first-line';
import { createSerialQueue } from '../../../shared/serial-queue';
import {
  FINAL_RECEIPT_STATES,
  type LinesState,
  type MailMessage,
  type MailView,
  type OwedMail,
  type Receipt,
  type ReceiptState,
  type RowMail,
  type SendRequest,
  type SendResult,
  type Sender,
} from '../contract';
import type { DeliveryQueue } from './delivery';
import { type GuardLimits, guardRefusal } from './guards';
import { dayOf, type MailStore } from './mail-store';
import { owedOf } from './owed';
import { deliveryOf } from './policy';
import { openDeadlines, type QuestionDeadline } from './question-deadlines';
import { managerCopiesOf, managerOf, refusalOf } from './reporting-lines';
import { viewMailOf } from './views';

// The most code points of a message's subject.
const SUBJECT_MAX = 200;

// The mailbox the tools call. `byKey` is the id a sender's `key` first
// stored; `visibleTo` whether the message shows in the row's Messages
// section; `conversation` the reply chain holding the message, oldest first;
// `read` takes the row's mail no transport delivered, marked read;
// `latestFrom` the messages `from.rowId`'s main agent (or, with `subagents`,
// `rowId`'s own subagents) sent `rowId`, newest first, at most `max`, marking
// nothing read; `messagesOf` every message the row sent, was sent or was
// copied at or before `until`, oldest first, with all its receipts;
// `titleOf` the one title every recipient list and envelope uses;
// `liveRows` the rows in `sessions.rows`.
export interface MailboxService {
  send(request: SendRequest): Promise<SendResult>;
  byKey(sender: Sender, key: string): number | null;
  message(id: number): MailMessage | null;
  visibleTo(rowId: string, id: number): boolean;
  conversation(id: number): readonly MailMessage[];
  read(rowId: string): readonly OwedMail[];
  latestFrom(
    rowId: string,
    from: { rowId: string; subagents: boolean },
    max: number,
  ): readonly MailMessage[];
  messagesOf(rowId: string, until: number): readonly RowMail[];
  view(rowId: string): MailView;
  titleOf(rowId: string): string;
  liveRows(): readonly string[];
}

// What `start.ts` wires beyond the tools' service: `writeReceipt` stores,
// emits and shows a receipt the delivery made; `restore` owes the loaded mail
// again once chat's restore settled, writing `dropped` for a row no longer
// live and `recorded` for a `record` message with no receipt;
// `openDeadlines` the open questions' deadlines; `owedDays` the days holding
// a message owed to a live row.
export interface MailboxCore extends MailboxService {
  writeReceipt(receipt: Receipt): void;
  restore(): void;
  openDeadlines(): readonly QuestionDeadline[];
  owedDays(): ReadonlySet<string>;
}

// `loaded` is the store's load. `emitReceipt` hears every receipt once it is
// appended; `viewsChanged` the rows whose Messages section changed; `sent`
// each message once it is stored and owed.
export interface MailboxServiceDeps {
  store: Pick<MailStore, 'nextId' | 'appendMessage' | 'appendReceipt'>;
  loaded: {
    messages: readonly MailMessage[];
    receipts: readonly Receipt[];
  };
  delivery: Pick<DeliveryQueue, 'owe' | 'heldCount' | 'read'>;
  clock: Clock;
  limits(): GuardLimits;
  lines(): LinesState;
  titleOf(rowId: string): string;
  liveRows(): readonly string[];
  emitReceipt(receipt: Receipt): void;
  viewsChanged(rowIds: readonly string[]): void;
  sent(message: MailMessage): void;
  log: PluginLog;
}

interface Recipient {
  rowId: string;
  copy: boolean;
}

// A sender's `receipts` promise not yet settled.
interface FinalsWaiter {
  recipients: readonly Recipient[];
  resolve(receipts: readonly Receipt[]): void;
}

function senderKeyOf(sender: Sender): string {
  return 'app' in sender
    ? `app:${sender.app}`
    : `agent:${sender.agent.rowId}:${sender.agent.agentId ?? ''}`;
}

function keyIndexOf(sender: Sender, key: string): string {
  return `${senderKeyOf(sender)}\n${key}`;
}

function recipientsOf(message: MailMessage): Recipient[] {
  return [
    ...message.to.map((rowId) => ({ rowId, copy: false })),
    ...message.copies.map((rowId) => ({ rowId, copy: true })),
  ];
}

function senderRowOf(message: MailMessage): string | null {
  return 'agent' in message.from ? message.from.agent.rowId : null;
}

function isFinal(state: ReceiptState): boolean {
  return FINAL_RECEIPT_STATES.includes(state);
}

// The rows whose Messages section shows `message`: its sender, recipients and
// copies, and the manager of each.
function rowsShowing(message: MailMessage, lines: LinesState): string[] {
  const sender = senderRowOf(message);
  const rows = [
    ...(sender === null ? [] : [sender]),
    ...message.to,
    ...message.copies,
  ];
  const managers = rows.flatMap((rowId) => managerOf(rowId, lines) ?? []);
  return [...new Set([...rows, ...managers])];
}

// The id of the first message of `message`'s reply chain loaded.
function chainRootOf(
  message: MailMessage,
  byId: ReadonlyMap<number, MailMessage>,
): number {
  const seen = new Set<number>();
  let current = message;
  while (current.replyTo !== null && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = byId.get(current.replyTo);
    if (parent === undefined) {
      break;
    }
    current = parent;
  }
  return current.id;
}

// The mailbox over its loaded logs: sends checked, stored, given their first
// receipts and owed in one serial order; reads, views and the key index from
// memory; every receipt appended, emitted and settled against the senders
// waiting on it.
export function createMailboxService(deps: MailboxServiceDeps): MailboxCore {
  const { store, delivery, clock, log } = deps;
  const messages: MailMessage[] = [...deps.loaded.messages];
  const receipts: Receipt[] = [...deps.loaded.receipts];
  const byId = new Map(messages.map((message) => [message.id, message]));
  const receiptsById = new Map<number, Receipt[]>();
  const keys = new Map<string, number>();
  const waiters = new Map<number, FinalsWaiter[]>();
  const sends = createSerialQueue();

  const indexReceipt = (receipt: Receipt): void => {
    const list = receiptsById.get(receipt.messageId) ?? [];
    list.push(receipt);
    receiptsById.set(receipt.messageId, list);
  };

  const indexMessage = (message: MailMessage): void => {
    byId.set(message.id, message);
    if (message.key === null) {
      return;
    }
    const index = keyIndexOf(message.from, message.key);
    if (!keys.has(index)) {
      keys.set(index, message.id);
    }
  };

  receipts.forEach(indexReceipt);
  messages.forEach(indexMessage);

  const firstFinalOf = (
    messageId: number,
    { rowId, copy }: Recipient,
  ): Receipt | undefined =>
    receiptsById
      .get(messageId)
      ?.find(
        (receipt) =>
          receipt.rowId === rowId &&
          receipt.copy === copy &&
          isFinal(receipt.state),
      );

  // Resolves `waiter` when each of its recipients has a final receipt.
  const settleWaiter = (messageId: number, waiter: FinalsWaiter): boolean => {
    const finals = waiter.recipients.map((recipient) =>
      firstFinalOf(messageId, recipient),
    );
    if (finals.some((receipt) => receipt === undefined)) {
      return false;
    }
    waiter.resolve(finals as Receipt[]);
    return true;
  };

  const finalReceiptsOf = (
    message: MailMessage,
  ): Promise<readonly Receipt[]> =>
    new Promise((resolve) => {
      const waiter = { recipients: recipientsOf(message), resolve };
      if (!settleWaiter(message.id, waiter)) {
        waiters.set(message.id, [...(waiters.get(message.id) ?? []), waiter]);
      }
    });

  const appendReceipt = (receipt: Receipt): void => {
    receipts.push(receipt);
    indexReceipt(receipt);
    store.appendReceipt(receipt).catch((error: unknown) => {
      log(
        `receipt of #${receipt.messageId} for ${receipt.rowId} not stored: ${errorText(error)}`,
      );
    });
    deps.emitReceipt(receipt);
    const waiting = waiters.get(receipt.messageId);
    if (waiting === undefined || !isFinal(receipt.state)) {
      return;
    }
    const left = waiting.filter(
      (waiter) => !settleWaiter(receipt.messageId, waiter),
    );
    if (left.length === 0) {
      waiters.delete(receipt.messageId);
    } else {
      waiters.set(receipt.messageId, left);
    }
  };

  const receiptFor = (
    message: MailMessage,
    { rowId, copy }: Recipient,
    state: ReceiptState,
  ): Receipt => ({
    messageId: message.id,
    rowId,
    state,
    at: clock.now(),
    turn: null,
    copy,
    reason: state === 'dropped' ? 'closed' : null,
  });

  const owedMailOf = (message: MailMessage, copy: boolean): OwedMail => ({
    message,
    copy,
    forwarded:
      message.forwardOf === null ? null : (byId.get(message.forwardOf) ?? null),
  });

  // The first receipt a recipient gets at the send.
  const sendStateOf = (
    message: MailMessage,
    { rowId, copy }: Recipient,
    live: ReadonlySet<string>,
  ): ReceiptState => {
    if (deliveryOf(message, copy) === 'record') {
      return 'recorded';
    }
    if (!live.has(rowId)) {
      return 'dropped';
    }
    return delivery.heldCount(rowId) !== null ? 'held' : 'queued';
  };

  const refusalFor = (
    request: SendRequest,
    now: number,
    lines: LinesState,
  ): string | null => {
    if ('agent' in request.from) {
      const refusal =
        refusalOf(request.from.agent, request.to, lines, deps.titleOf) ??
        guardRefusal(request, messages, now, deps.limits());
      if (refusal !== null) {
        return refusal;
      }
    }
    const missing = [request.replyTo, request.forwardOf].find(
      (id) => id !== null && !byId.has(id),
    );
    return missing === undefined ? null : `no message #${missing}`;
  };

  const storeMessage = async (
    request: SendRequest,
    now: number,
    lines: LinesState,
  ): Promise<MailMessage> => {
    const id = await store.nextId();
    const message: MailMessage = {
      id,
      at: now,
      from: request.from,
      to: request.to,
      toTitles: request.to.map(deps.titleOf),
      copies:
        'agent' in request.from
          ? managerCopiesOf(request.from.agent, request.to, lines)
          : [],
      kind: request.kind,
      subject: firstLine(request.body, SUBJECT_MAX),
      body: request.body,
      refs: request.refs,
      important: request.important,
      replyTo: request.replyTo,
      forwardOf: request.forwardOf,
      answerBy: request.answerBy,
      onNoAnswer: request.onNoAnswer,
      key: request.key,
      data: request.data,
    };
    await store.appendMessage(message);
    return message;
  };

  const sendNow = async (request: SendRequest): Promise<SendResult> => {
    const firstId =
      request.key === null
        ? undefined
        : keys.get(keyIndexOf(request.from, request.key));
    const first = firstId === undefined ? undefined : byId.get(firstId);
    if (first !== undefined) {
      return { ok: true, id: first.id, receipts: finalReceiptsOf(first) };
    }
    const now = clock.now();
    const lines = deps.lines();
    const refusal = refusalFor(request, now, lines);
    if (refusal !== null) {
      return { ok: false, refusal };
    }
    let message: MailMessage;
    try {
      message = await storeMessage(request, now, lines);
    } catch (error) {
      log(`message not stored: ${errorText(error)}`);
      return { ok: false, refusal: `not stored: ${errorText(error)}` };
    }
    messages.push(message);
    indexMessage(message);
    const live = new Set(deps.liveRows());
    for (const recipient of recipientsOf(message)) {
      const state = sendStateOf(message, recipient, live);
      appendReceipt(receiptFor(message, recipient, state));
      if (state === 'queued' || state === 'held') {
        delivery.owe(recipient.rowId, owedMailOf(message, recipient.copy));
      }
    }
    deps.viewsChanged(rowsShowing(message, lines));
    deps.sent(message);
    return { ok: true, id: message.id, receipts: finalReceiptsOf(message) };
  };

  const isOfRow = (message: MailMessage, rowId: string): boolean =>
    senderRowOf(message) === rowId ||
    message.to.includes(rowId) ||
    message.copies.includes(rowId);

  const isFromSender = (
    message: MailMessage,
    rowId: string,
    from: { rowId: string; subagents: boolean },
  ): boolean => {
    if (!('agent' in message.from)) {
      return false;
    }
    const { agent } = message.from;
    return from.subagents
      ? agent.rowId === rowId && agent.agentId !== null
      : agent.rowId === from.rowId && agent.agentId === null;
  };

  return {
    send: (request) => sends.run(() => sendNow(request)),
    byKey: (sender, key) => keys.get(keyIndexOf(sender, key)) ?? null,
    message: (id) => byId.get(id) ?? null,
    visibleTo(rowId, id) {
      const message = byId.get(id);
      return (
        message !== undefined &&
        viewMailOf(rowId, [message], [], deps.lines()).length > 0
      );
    },
    conversation(id) {
      const message = byId.get(id);
      if (message === undefined) {
        return [];
      }
      const root = chainRootOf(message, byId);
      return messages.filter((each) => chainRootOf(each, byId) === root);
    },
    read: (rowId) => delivery.read(rowId),
    latestFrom(rowId, from, max) {
      return messages
        .filter(
          (message) =>
            message.to.includes(rowId) && isFromSender(message, rowId, from),
        )
        .reverse()
        .slice(0, Math.max(0, max));
    },
    messagesOf(rowId, until) {
      return messages
        .filter((message) => message.at <= until && isOfRow(message, rowId))
        .map((message) => ({
          message,
          receipts: receiptsById.get(message.id) ?? [],
        }));
    },
    view(rowId) {
      return {
        mail: viewMailOf(rowId, messages, receipts, deps.lines()),
        held: delivery.heldCount(rowId),
        replies: {},
      };
    },
    titleOf: (rowId) => deps.titleOf(rowId),
    liveRows: () => deps.liveRows(),
    writeReceipt(receipt) {
      appendReceipt(receipt);
      const message = byId.get(receipt.messageId);
      if (message !== undefined) {
        deps.viewsChanged(rowsShowing(message, deps.lines()));
      }
    },
    restore() {
      const live = new Set(deps.liveRows());
      for (const [rowId, owed] of owedOf(messages, receipts)) {
        for (const { message, copy } of owed) {
          const recipient = { rowId, copy };
          if (deliveryOf(message, copy) === 'record') {
            appendReceipt(receiptFor(message, recipient, 'recorded'));
          } else if (!live.has(rowId)) {
            appendReceipt(receiptFor(message, recipient, 'dropped'));
          } else {
            delivery.owe(rowId, owedMailOf(message, copy));
          }
        }
      }
    },
    openDeadlines: () => openDeadlines(messages),
    owedDays() {
      const live = new Set(deps.liveRows());
      const days = new Set<string>();
      for (const [rowId, owed] of owedOf(messages, receipts)) {
        if (live.has(rowId)) {
          owed.forEach(({ message }) => days.add(dayOf(message.at)));
        }
      }
      return days;
    },
  };
}
