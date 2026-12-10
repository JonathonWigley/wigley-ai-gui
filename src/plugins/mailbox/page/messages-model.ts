import { clockTime, dayText } from '../../../shared/clock-text';
import { senderLabelOf } from '../../../shared/mail-envelope';
import {
  type MailMessage,
  type MailView,
  type ReceiptState,
  type RowMail,
  senderRowOf,
} from '../contract';
import type { MessageItem, MessagesInput } from '../layouts/layout';

// How many of the newest messages the section shows until the user asks for all.
export const MESSAGES_SHOWN = 5;

// `rowId` is the section's session; `titleOf` a row's title while the side bar
// holds it, else null; `expanded` the open message's id, null for none;
// `showAll` whether every message of the view shows; `now` (epoch ms) dates
// the day lines.
export interface MessagesModelInput {
  rowId: string;
  view: MailView;
  titleOf(rowId: string): string | null;
  expanded: number | null;
  showAll: boolean;
  now: number;
}

// How a message reaches the section's row: its own send, sent to it, copied
// to it, or an exchange between others it sees as their manager.
type Direction = 'sent' | 'received' | 'copied' | 'between';

const WARNING_KINDS: ReadonlySet<string> = new Set(['question', 'blocker']);
const NOT_TAKEN_IN_STATES: ReadonlySet<ReceiptState> = new Set([
  'queued',
  'held',
  'returned',
]);

function directionOf(message: MailMessage, rowId: string): Direction {
  if (senderRowOf(message) === rowId) {
    return 'sent';
  }
  if (message.to.includes(rowId)) {
    return 'received';
  }
  return message.copies.includes(rowId) ? 'copied' : 'between';
}

// Each recipient's title while the side bar holds it, else its title at send
// time.
function recipientsText(
  message: MailMessage,
  titleOf: (rowId: string) => string | null,
): string {
  return message.to
    .map((rowId, index) => titleOf(rowId) ?? message.toTitles[index] ?? rowId)
    .join(', ');
}

// A message sent or copied to `rowId` whose last receipt for the row leaves it
// owed: queued, held or handed back.
function isNotTakenIn(entry: RowMail, rowId: string): boolean {
  const direction = directionOf(entry.message, rowId);
  const isDeliveredToRow = direction === 'received' || direction === 'copied';
  const last = entry.receipts.findLast((receipt) => receipt.rowId === rowId);
  return (
    isDeliveredToRow &&
    last !== undefined &&
    NOT_TAKEN_IN_STATES.has(last.state)
  );
}

export function notTakenInCount(
  mail: readonly RowMail[],
  rowId: string,
): number {
  return mail.filter((entry) => isNotTakenIn(entry, rowId)).length;
}

// The body under its subject: the body after its first line when that line is
// the subject, so an opened bubble draws the subject once; else the whole body.
function bodyUnderSubject(message: MailMessage): string {
  const lines = message.body.split(/\r?\n/);
  const isText = (line: string) => line.trim() !== '';
  const first = lines.findIndex(isText);
  const isSubjectLine = first !== -1 && lines[first].trim() === message.subject;
  if (!isSubjectLine) {
    return message.body;
  }
  const rest = lines.slice(first + 1);
  const next = rest.findIndex(isText);
  return next === -1 ? '' : rest.slice(next).join('\n');
}

function tagsOf(message: MailMessage): string[] {
  const tags = message.refs.map(({ type, value }) => `${type} ${value}`);
  if (message.replyTo !== null) {
    tags.push(`re #${message.replyTo}`);
  }
  if (message.forwardOf !== null) {
    tags.push(`fwd #${message.forwardOf}`);
  }
  return tags;
}

function itemOf(
  entry: RowMail,
  input: MessagesModelInput,
  answered: ReadonlySet<number>,
  replyBy: string,
): MessageItem {
  const { message } = entry;
  const direction = directionOf(message, input.rowId);
  const isOverheard = direction === 'copied' || direction === 'between';
  const senderRowId = senderRowOf(message);
  const isSenderShown =
    senderRowId !== null && input.titleOf(senderRowId) !== null;
  const isOpen = input.expanded === message.id;
  return {
    id: message.id,
    time: clockTime(message.at),
    day: dayText(message.at, input.now),
    side: direction === 'sent' ? 'right' : 'left',
    from: isOverheard
      ? `${senderLabelOf(message.from)} → ${recipientsText(message, input.titleOf)}`
      : senderLabelOf(message.from),
    fromRowId: isSenderShown ? senderRowId : null,
    kind: message.kind,
    warn: WARNING_KINDS.has(message.kind) && !answered.has(message.id),
    dim: 'app' in message.from || message.kind === 'progress',
    notTakenIn: isNotTakenIn(entry, input.rowId),
    subject: message.subject,
    open: isOpen,
    body: isOpen ? bodyUnderSubject(message) : null,
    tags: isOpen ? tagsOf(message) : [],
    reply: Object.hasOwn(input.view.replies, String(message.id))
      ? input.view.replies[String(message.id)]
      : null,
    replyBy,
  };
}

// A row's mailbox view as its Messages section shows it: the newest
// `MESSAGES_SHOWN` messages as items, oldest first, or every one when
// `showAll`. A `question` or `blocker` is answered once any message of the
// view names it in `replyTo`.
export function messagesModel(input: MessagesModelInput): MessagesInput {
  const { mail } = input.view;
  const answered = new Set(
    mail.flatMap(({ message }) =>
      message.replyTo === null ? [] : [message.replyTo],
    ),
  );
  const replyBy = input.titleOf(input.rowId) ?? input.rowId;
  const shown = input.showAll ? mail : mail.slice(-MESSAGES_SHOWN);
  const items = shown.map((entry) => itemOf(entry, input, answered, replyBy));
  return {
    items,
    earlier: mail.length - items.length,
    firstNotTakenIn: items.find(({ notTakenIn }) => notTakenIn)?.id ?? null,
    notTakenIn: notTakenInCount(mail, input.rowId),
  };
}
