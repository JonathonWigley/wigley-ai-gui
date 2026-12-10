// The mailbox layout contract: what a layout in `layouts/mailbox/<name>/layout.js` draws a session's messages with. In
// the session hub's Messages section (chat's side part `mailbox.messages`), the app draws one `messages` while the
// session's mailbox view holds any message, and nothing otherwise, which hides the section. On a side-bar row whose
// agent's turns are refused (sessions' row part `mailbox.block`) it draws one `blockLine` under the title of a card,
// a manager's included, and one `blockTag` on the title line of a slim row, and nothing on any other row. The app sets
// `data-layout-owner="mailbox"` and `data-layout="<name>"` on the element the part returns, `<name>` being the layout
// that drew it, so `[data-layout-owner="mailbox"][data-layout="<name>"] …` in a layout's CSS selects only its own part.
//
// The app keeps:
// - the section's frame, its title, its summary (the count of messages the agent has not taken in) and its fold, which
//   are chat's;
// - no keys and no focus: the part takes neither;
// - every redraw: on each change of the session's mailbox view, of a row's title and of the layouts, and on a
//   message's toggle and a show-all, and for a row also of what blocks it. There is no timer, so times and day lines change only at a redraw.
import type { BaseKit } from '../../../shared/page/layout-host/kit';

// One message as the section shows it. `time` is the local `HH:MM` it was sent; `day` its day line (`Today`,
// `Yesterday`, else `Dec 1`). `side` is `right` for the session's own sends. `from` is the sender (an agent's title at
// send time, an app's `app:<plugin>`), or `<sender> → <recipients>` for a copy of an exchange between others and for an
// exchange the session only watches as their manager; `fromRowId` the sender's row while the side bar holds it, else
// null. `warn` marks an unanswered `question` or `blocker`; `dim` an app event or a `progress` message; `notTakenIn` a
// message sent or copied to the session that its agent has not taken in. `body` (markdown: the text under the subject,
// the first line left out when it is the subject, which the bubble already shows) and `tags`
// (each ref as `<type> <value>`, then `re #<id>` and `fwd #<id>`) are set only while `open`, null and empty otherwise.
// `reply` is the session's reply in a turn mail alone started that took this message in, null for none; `replyBy` the
// session's title.
export interface MessageItem {
  id: number;
  time: string;
  day: string;
  side: 'left' | 'right';
  from: string;
  fromRowId: string | null;
  kind: string;
  warn: boolean;
  dim: boolean;
  notTakenIn: boolean;
  subject: string;
  open: boolean;
  body: string | null;
  tags: readonly string[];
  reply: string | null;
  replyBy: string;
}

// What a row shows while its agent's turns are refused: `text` the whole line, `short` the same in a tag's room, and
// `tone` `warning` for a limit that resets by itself, `attention` for what only the user ends.
export interface BlockInput {
  text: string;
  short: string;
  tone: 'warning' | 'attention';
}

// The messages shown, oldest first: the newest few until the user asks for all. `earlier` counts the messages held back
// above them; `firstNotTakenIn` is the id of the oldest shown message not taken in, null for none; `notTakenIn` counts
// every message of the session's view not taken in, the held-back ones included.
export interface MessagesInput {
  items: readonly MessageItem[];
  earlier: number;
  firstNotTakenIn: number | null;
  notTakenIn: number;
}

// `toggle` makes a click on `element` open message `id`'s body, or close it when open, except a click on a link inside
// it or one that ends a text selection; `showAll` makes a click show every held-back message; `openRow` makes a click
// select row `rowId` in the side bar.
export interface MessagesKit extends BaseKit {
  toggle(element: HTMLElement, id: number): void;
  showAll(element: HTMLElement): void;
  openRow(element: HTMLElement, rowId: string): void;
}

// What a part returns: its root, appended to `parent`.
export interface MailboxPart {
  element: HTMLElement;
}

// Each part comes from the first layout that defines it among the `mailbox.layout` setting and `default`; a part that
// throws, returns no element appended to `parent`, or appends other nodes beside it is drawn by `default` instead.
export interface Layout {
  messages?(
    parent: HTMLElement,
    input: MessagesInput,
    kit: MessagesKit,
  ): MailboxPart;
  blockLine?(parent: HTMLElement, input: BlockInput, kit: BaseKit): MailboxPart;
  blockTag?(parent: HTMLElement, input: BlockInput, kit: BaseKit): MailboxPart;
}
// Every member of Layout, required: the built-in `default` defines them all.
export interface CompleteLayout extends Required<Layout> {}
