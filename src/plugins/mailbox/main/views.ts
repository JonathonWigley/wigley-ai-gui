import {
  type LinesState,
  type MailMessage,
  type Receipt,
  type RowMail,
  senderRowOf,
} from '../contract';
import { isManager, managerOf } from './reporting-lines';

// The most messages one row's Messages section holds.
export const VIEW_MAIL_MAX = 200;

// The rows that sent, were sent or were copied `message`.
export function involvedRows(message: MailMessage): string[] {
  const sender = senderRowOf(message);
  return [
    ...(sender === null ? [] : [sender]),
    ...message.to,
    ...message.copies,
  ];
}

// Whether `rowId` may see `message`: the row is involved in it, or manages a
// row that is.
export function isInView(
  message: MailMessage,
  rowId: string,
  lines: LinesState,
): boolean {
  const rows = involvedRows(message);
  const isAboutOwnWorker =
    isManager(rowId, lines) &&
    rows.some((row) => managerOf(row, lines) === rowId);
  return rows.includes(rowId) || isAboutOwnWorker;
}

// The rows that may see `message`: each involved row and its manager.
export function rowsShowing(message: MailMessage, lines: LinesState): string[] {
  const rows = involvedRows(message);
  const managers = rows.flatMap((rowId) => managerOf(rowId, lines) ?? []);
  return [...new Set([...rows, ...managers])];
}

// The newest `VIEW_MAIL_MAX` messages `rowId` may see, oldest first, each with
// all its receipts in log order.
export function viewMailOf(
  rowId: string,
  messages: readonly MailMessage[],
  receipts: readonly Receipt[],
  lines: LinesState,
): readonly RowMail[] {
  const shown = messages
    .filter((message) => isInView(message, rowId, lines))
    .toSorted((a, b) => a.id - b.id)
    .slice(-VIEW_MAIL_MAX);
  const receiptsById = new Map<number, Receipt[]>(
    shown.map((message) => [message.id, []]),
  );
  for (const receipt of receipts) {
    receiptsById.get(receipt.messageId)?.push(receipt);
  }
  return shown.map((message) => ({
    message,
    receipts: receiptsById.get(message.id) ?? [],
  }));
}
