import {
  type BoardRow,
  ENTRY_KINDS,
  type RoomMessage,
  type RoomView,
  sessionThreadRowId,
  type UserPost,
} from '../contract';

function boardNameOf(
  board: readonly BoardRow[],
  rowId: string | null,
): string | null {
  return board.find((row) => row.rowId === rowId)?.name ?? null;
}

// The user's unread posts in a room: its threads' `userUnread` summed.
export function roomUnread(view: RoomView): number {
  return view.threads.reduce((sum, thread) => sum + thread.userUnread, 0);
}

// A thread as the side bar lists it: `label` is a `session:<row id>`
// thread's `<session title> (session)`, else the thread's own name.
export interface ThreadListRow {
  room: string;
  thread: string;
  label: string;
  resolved: boolean;
  lastId: number;
  unread: number;
  mentions: number;
}

export interface ThreadListGroup {
  room: string;
  threads: ThreadListRow[];
}

// The name a thread shows under: a `session:<row id>` thread takes the
// title of that row on the room's board, and its raw name when the board has
// no such row.
export function threadLabel(
  board: readonly BoardRow[],
  thread: string,
): string {
  const rowId = sessionThreadRowId(thread);
  const title = rowId === null ? null : boardNameOf(board, rowId);
  return title === null ? thread : `${title} (session)`;
}

// The side bar's list: rooms by name, each room's open threads newest first
// by `lastId`, then its resolved threads, also newest first.
export function threadList(rooms: readonly RoomView[]): ThreadListGroup[] {
  return [...rooms]
    .sort((a, b) => compareText(a.room, b.room))
    .map((view) => ({
      room: view.room,
      threads: [...view.threads]
        .sort(
          (a, b) =>
            Number(a.resolved) - Number(b.resolved) || b.lastId - a.lastId,
        )
        .map((thread) => ({
          room: view.room,
          thread: thread.thread,
          label: threadLabel(view.board, thread.thread),
          resolved: thread.resolved,
          lastId: thread.lastId,
          unread: thread.userUnread,
          mentions: thread.userMentions,
        })),
    }));
}

function compareText(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

// One key per thread of the side bar: `<room>\n<thread>`, the arg of the
// thread row's click.
export function threadKey(room: string, thread: string): string {
  return `${room}\n${thread}`;
}

// The room and thread of a `threadKey`; null for text that is no key.
export function parseThreadKey(
  key: string,
): { room: string; thread: string } | null {
  const at = key.indexOf('\n');
  if (at <= 0 || at === key.length - 1) {
    return null;
  }
  return { room: key.slice(0, at), thread: key.slice(at + 1) };
}

export type CursorMove = 'down' | 'up' | 'top' | 'bottom';

// The cursor index after `move` over `length` items, held at both ends; 0 for
// no items.
export function movedIndex(
  index: number,
  length: number,
  move: CursorMove,
): number {
  if (length === 0) {
    return 0;
  }
  switch (move) {
    case 'down':
      return Math.min(index + 1, length - 1);
    case 'up':
      return Math.max(index - 1, 0);
    case 'top':
      return 0;
    case 'bottom':
      return length - 1;
  }
}

// What the user writes: a note to the thread, or an answer to `message`.
export type ComposerIntent =
  | { kind: 'note' }
  | { kind: 'reply'; message: RoomMessage };

// Entries and `progress` draw dim in the log.
export function isQuietKind(kind: RoomMessage['kind']): boolean {
  return kind === 'progress' || ENTRY_KINDS.some((entry) => entry === kind);
}

// Whether `r` answers `message`: a question or blocker.
export function canReplyTo(message: RoomMessage): boolean {
  return message.kind === 'question' || message.kind === 'blocker';
}

// The post the composer sends in `thread`, null when the intent has nothing
// to answer. A note in a `session:<row id>` thread is to that row's board
// name; any other note is to the thread. An answer goes to the board name of
// the sender's row, which for a subagent is its lead's, since a post names
// only main agents; empty when the board no longer holds that row.
export function userPostFor(
  intent: ComposerIntent,
  thread: string,
  board: readonly BoardRow[],
  body: string,
): UserPost | null {
  if (intent.kind === 'note') {
    const rowId = sessionThreadRowId(thread);
    const name = rowId === null ? null : boardNameOf(board, rowId);
    return {
      kind: 'note',
      body,
      to: name === null ? [] : [name],
      replyTo: null,
    };
  }
  if (!canReplyTo(intent.message)) {
    return null;
  }
  const name = boardNameOf(board, intent.message.from.rowId);
  return {
    kind: 'answer',
    body,
    to: name === null ? [] : [name],
    replyTo: intent.message.id,
  };
}

// The sender a message shows: `you` for the user's word.
export function senderName(message: RoomMessage): string {
  return message.userWord ? 'you' : message.from.name;
}
