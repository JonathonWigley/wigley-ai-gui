import { clockTime, dayText } from '../../../shared/clock-text';
import type { MailMessage, MailView, ReceiptState, RowMail } from '../contract';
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
  const isOwnSend =
    'agent' in message.from && message.from.agent.rowId === rowId;
  if (isOwnSend) {
    return 'sent';
  }
  if (message.to.includes(rowId)) {
    return 'received';
  }
  return message.copies.includes(rowId) ? 'copied' : 'between';
}

function senderText(message: MailMessage): string {
  return 'agent' in message.from
    ? message.from.agent.title
    : `app:${message.from.app}`;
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
function isNotTakenIn(entry: RowMail, rowId: string, direction: Direction) {
  const isDeliveredToRow = direction === 'received' || direction === 'copied';
  const last = entry.receipts.findLast((receipt) => receipt.rowId === rowId);
  return (
    isDeliveredToRow &&
    last !== undefined &&
    NOT_TAKEN_IN_STATES.has(last.state)
  );
}

function tagsOf(message: MailMessage): string[] {
  return [
    ...message.refs.map(({ type, value }) => `${type} ${value}`),
    ...(message.replyTo === null ? [] : [`re #${message.replyTo}`]),
    ...(message.forwardOf === null ? [] : [`fwd #${message.forwardOf}`]),
  ];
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
  const senderRowId = 'agent' in message.from ? message.from.agent.rowId : null;
  const isSenderShown =
    senderRowId !== null && input.titleOf(senderRowId) !== null;
  const isOpen = input.expanded === message.id;
  return {
    id: message.id,
    time: clockTime(message.at),
    day: dayText(message.at, input.now),
    side: direction === 'sent' ? 'right' : 'left',
    from: isOverheard
      ? `${senderText(message)} → ${recipientsText(message, input.titleOf)}`
      : senderText(message),
    fromRowId: isSenderShown ? senderRowId : null,
    kind: message.kind,
    warn: WARNING_KINDS.has(message.kind) && !answered.has(message.id),
    dim: 'app' in message.from || message.kind === 'progress',
    notTakenIn: isNotTakenIn(entry, input.rowId, direction),
    subject: message.subject,
    open: isOpen,
    body: isOpen ? message.body : null,
    tags: isOpen ? tagsOf(message) : [],
    reply: Object.hasOwn(input.view.replies, String(message.id))
      ? input.view.replies[String(message.id)]
      : null,
    replyBy,
  };
}

// A row's mailbox view as its Messages section shows it: every message as an
// item, oldest first, then the newest `MESSAGES_SHOWN` of them unless
// `showAll`. A `question` or `blocker` is answered once any message of the
// view names it in `replyTo`.
export function messagesModel(input: MessagesModelInput): MessagesInput {
  const answered = new Set(
    input.view.mail.flatMap(({ message }) =>
      message.replyTo === null ? [] : [message.replyTo],
    ),
  );
  const replyBy = input.titleOf(input.rowId) ?? input.rowId;
  const all = input.view.mail.map((entry) =>
    itemOf(entry, input, answered, replyBy),
  );
  const items = input.showAll ? all : all.slice(-MESSAGES_SHOWN);
  return {
    items,
    earlier: all.length - items.length,
    firstNotTakenIn: items.find(({ notTakenIn }) => notTakenIn)?.id ?? null,
    notTakenIn: all.filter(({ notTakenIn }) => notTakenIn).length,
  };
}
