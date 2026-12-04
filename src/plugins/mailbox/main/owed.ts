import type {
  MailMessage,
  OwedMail,
  Receipt,
  ReceiptState,
} from '../contract';

// The states that leave a message owed to its recipient.
const OWED_STATES: readonly ReceiptState[] = ['queued', 'held', 'returned'];

function receiptKey(messageId: number, rowId: string): string {
  return `${messageId}\n${rowId}`;
}

// Each recipient's last receipt for each message, in log order, keyed
// `<messageId>\n<rowId>`.
export function lastReceipts(
  receipts: readonly Receipt[],
): ReadonlyMap<string, Receipt> {
  const last = new Map<string, Receipt>();
  for (const receipt of receipts) {
    last.set(receiptKey(receipt.messageId, receipt.rowId), receipt);
  }
  return last;
}

// Each row's owed mail, in id order: a recipient in `to`, or a manager in
// `copies`, is owed a message while it has no receipt for it or its last one
// is `queued`, `held` or `returned`.
export function owedOf(
  messages: readonly MailMessage[],
  receipts: readonly Receipt[],
): ReadonlyMap<string, readonly OwedMail[]> {
  const last = lastReceipts(receipts);
  const byId = new Map(messages.map((message) => [message.id, message]));
  const owed = new Map<string, OwedMail[]>();
  const sorted = [...messages].sort((a, b) => a.id - b.id);
  for (const message of sorted) {
    const recipients = [
      ...message.to.map((rowId) => ({ rowId, copy: false })),
      ...message.copies.map((rowId) => ({ rowId, copy: true })),
    ];
    for (const { rowId, copy } of recipients) {
      const receipt = last.get(receiptKey(message.id, rowId));
      if (receipt !== undefined && !OWED_STATES.includes(receipt.state)) {
        continue;
      }
      const forwarded =
        message.forwardOf === null
          ? null
          : (byId.get(message.forwardOf) ?? null);
      const rowOwed = owed.get(rowId) ?? [];
      rowOwed.push({ message, copy, forwarded });
      owed.set(rowId, rowOwed);
    }
  }
  return owed;
}
