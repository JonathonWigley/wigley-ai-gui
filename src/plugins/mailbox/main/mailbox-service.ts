import type { Clock } from '../../../contracts/ambient';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { finalResultRefusal } from '../../../shared/final-result';
import { mailSubject } from '../../../shared/mail-envelope';
import { createSerialQueue } from '../../../shared/serial-queue';
import {
  FINAL_RECEIPT_STATES,
  type LinesState,
  type MailMessage,
  type MailView,
  type MessageSuffix,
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
import { owedOf, type Recipient, recipientsOf } from './owed';
import { deliveryOf } from './policy';
import { openDeadlines, type QuestionDeadline } from './question-deadlines';
import { managerCopiesOf, managerOf, refusalOf } from './reporting-lines';
import { involvedRows, isInView, rowsShowing, viewMailOf } from './views';

// The mailbox the tools call.
export interface MailboxService {
  send(request: SendRequest): Promise<SendResult>;
  // The id the sender's `key` first stored.
  byKey(sender: Sender, key: string): number | null;
  message(id: number): MailMessage | null;
  // Whether the row may see the message.
  visibleTo(rowId: string, id: number): boolean;
  // The reply chain holding the message, oldest first.
  conversation(id: number): readonly MailMessage[];
  // Takes the row's mail no transport delivered, marked read.
  read(rowId: string): readonly OwedMail[];
  // What `from.rowId`'s main agent, or with `subagents` `rowId`'s own
  // subagents, sent `rowId`: newest first, at most `max`, none marked read.
  latestFrom(
    rowId: string,
    from: { rowId: string; subagents: boolean },
    max: number,
  ): readonly MailMessage[];
  // Every message the row is involved in, at or before `until`, oldest first.
  messagesOf(rowId: string, until: number): readonly RowMail[];
  view(rowId: string): MailView;
  // The one title every recipient list and envelope uses.
  titleOf(rowId: string): string;
  // The rows in `sessions.rows`.
  liveRows(): readonly string[];
}

export interface MailboxCore extends MailboxService {
  // Stores, emits and shows a receipt the delivery made.
  writeReceipt(receipt: Receipt): void;
  // Owes a message `holdsBack` took at its send, `suffix.text` added at
  // delivery for the recipient `suffix.rowId`; a recipient no longer live gets
  // it `dropped`. Nothing for a message not held.
  releaseMessage(id: number, suffix: MessageSuffix | null): void;
  // Every message still held back, owed with no suffix.
  releaseHeld(): void;
  // Owes the loaded mail again once chat's restore settled, but a message
  // still held back, which its release owes.
  restore(): void;
  openDeadlines(): readonly QuestionDeadline[];
  // The days holding a message owed to a live row.
  owedDays(): ReadonlySet<string>;
}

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
  // Hears every receipt once it is appended.
  emitReceipt(receipt: Receipt): void;
  viewsChanged(rowIds: readonly string[]): void;
  // Hears each message once it is stored and owed.
  sent(message: MailMessage): void;
  // Whether a message just stored is held back from delivery until
  // `releaseMessage`: its recipients get `held` and are owed nothing yet.
  holdsBack(message: MailMessage): boolean;
  log: PluginLog;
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

function isFinal(state: ReceiptState): boolean {
  return FINAL_RECEIPT_STATES.includes(state);
}

// The id of the first message of `message`'s reply chain loaded.
function chainRootOf(
  message: MailMessage,
  byId: ReadonlyMap<number, MailMessage>,
): number {
  const seen = new Set<number>();
  let current = message;
  while (!seen.has(current.id)) {
    seen.add(current.id);
    const parent =
      current.replyTo === null ? undefined : byId.get(current.replyTo);
    if (parent === undefined) {
      break;
    }
    current = parent;
  }
  return current.id;
}

// The mailbox over its loaded logs, its sends run in one serial order.
export function createMailboxService(deps: MailboxServiceDeps): MailboxCore {
  const { store, delivery, clock, log } = deps;
  const messages: MailMessage[] = [...deps.loaded.messages];
  const receipts: Receipt[] = [...deps.loaded.receipts];
  const byId = new Map(messages.map((message) => [message.id, message]));
  const receiptsById = new Map<number, Receipt[]>();
  const keys = new Map<string, number>();
  const waiters = new Map<number, FinalsWaiter[]>();
  // Each message `holdsBack` took, by id, with the recipients it is owed to
  // once released.
  const heldBack = new Map<
    number,
    { message: MailMessage; recipients: readonly Recipient[] }
  >();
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

  const finalReceiptsOf = (message: MailMessage): Promise<readonly Receipt[]> =>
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
    const canSettleWaiters = waiting !== undefined && isFinal(receipt.state);
    if (!canSettleWaiters) {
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

  const owedMailOf = (
    message: MailMessage,
    copy: boolean,
    suffix: string | null = null,
  ): OwedMail => ({
    message,
    copy,
    forwarded:
      message.forwardOf === null ? null : (byId.get(message.forwardOf) ?? null),
    ...(suffix === null ? {} : { suffix }),
  });

  // The first receipt a recipient gets at the send; `isHeldBack` for a message
  // `holdsBack` took.
  const sendStateOf = (
    message: MailMessage,
    { rowId, copy }: Recipient,
    live: ReadonlySet<string>,
    isHeldBack: boolean,
  ): ReceiptState => {
    if (deliveryOf(message, copy) === 'record') {
      return 'recorded';
    }
    if (!live.has(rowId)) {
      return 'dropped';
    }
    const isHeld = isHeldBack || delivery.heldCount(rowId) !== null;
    return isHeld ? 'held' : 'queued';
  };

  const refusalFor = (
    request: SendRequest,
    now: number,
    lines: LinesState,
  ): string | null => {
    if ('agent' in request.from) {
      const { rowId, agentId } = request.from.agent;
      const isWorkersResult =
        request.kind === 'result' &&
        agentId === null &&
        managerOf(rowId, lines) !== null;
      const refusal =
        refusalOf(request.from.agent, request.to, lines, deps.titleOf) ??
        guardRefusal(request, messages, now, deps.limits()) ??
        (isWorkersResult ? finalResultRefusal(request.body) : null);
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
      subject: mailSubject(request.body),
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
    const isHeldBack = deps.holdsBack(message);
    const heldRecipients: Recipient[] = [];
    for (const recipient of recipientsOf(message)) {
      const state = sendStateOf(message, recipient, live, isHeldBack);
      appendReceipt(receiptFor(message, recipient, state));
      const isOwed = state === 'queued' || state === 'held';
      if (isOwed && isHeldBack) {
        heldRecipients.push(recipient);
      } else if (isOwed) {
        delivery.owe(recipient.rowId, owedMailOf(message, recipient.copy));
      }
    }
    if (heldRecipients.length > 0) {
      heldBack.set(message.id, { message, recipients: heldRecipients });
    }
    deps.viewsChanged(rowsShowing(message, lines));
    deps.sent(message);
    return { ok: true, id: message.id, receipts: finalReceiptsOf(message) };
  };

  const releaseMessage = (id: number, suffix: MessageSuffix | null): void => {
    const held = heldBack.get(id);
    if (held === undefined) {
      return;
    }
    heldBack.delete(id);
    const { message, recipients } = held;
    const live = new Set(deps.liveRows());
    for (const recipient of recipients) {
      const isSuffixed = suffix !== null && suffix.rowId === recipient.rowId;
      if (live.has(recipient.rowId)) {
        delivery.owe(
          recipient.rowId,
          owedMailOf(message, recipient.copy, isSuffixed ? suffix.text : null),
        );
      } else {
        appendReceipt(receiptFor(message, recipient, 'dropped'));
      }
    }
    deps.viewsChanged(rowsShowing(message, deps.lines()));
  };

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
      return message !== undefined && isInView(message, rowId, deps.lines());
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
        .toReversed()
        .slice(0, Math.max(0, max));
    },
    messagesOf(rowId, until) {
      return messages
        .filter(
          (message) =>
            message.at <= until && involvedRows(message).includes(rowId),
        )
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
    releaseMessage,
    releaseHeld() {
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
      for (const id of [...heldBack.keys()]) {
        releaseMessage(id, null);
      }
    },
    restore() {
      const live = new Set(deps.liveRows());
      for (const [rowId, owed] of owedOf(messages, receipts)) {
        for (const { message, copy } of owed) {
          if (heldBack.has(message.id)) {
            continue;
          }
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
