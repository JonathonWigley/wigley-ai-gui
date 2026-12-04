import type {
  LinesState,
  MailMessage,
  Receipt,
  RowMail,
} from '../contract';
import { isManager, managerOf } from './reporting-lines';

// The most messages one row's Messages section holds.
export const VIEW_MAIL_MAX = 200;

function senderRowOf(message: MailMessage): string | null {
  return 'agent' in message.from ? message.from.agent.rowId : null;
}

function involvedRows(message: MailMessage): string[] {
  const sender = senderRowOf(message);
  return [
    ...(sender === null ? [] : [sender]),
    ...message.to,
    ...message.copies,
  ];
}

// Whether `message` shows in `rowId`'s section: the row sent it, was sent it
// or was copied, or the row manages a row that sent or was sent it.
function isInView(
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

// `rowId`'s mail: every message it sent, was sent or was copied, and for a
// manager every message to or from one of its workers; the newest
// `VIEW_MAIL_MAX`, oldest first, each with all its receipts in log order.
export function viewMailOf(
  rowId: string,
  messages: readonly MailMessage[],
  receipts: readonly Receipt[],
  lines: LinesState,
): readonly RowMail[] {
  const shown = messages
    .filter((message) => isInView(message, rowId, lines))
    .sort((a, b) => a.id - b.id)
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
