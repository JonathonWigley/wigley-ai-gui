// The block a notice's text is written in, so the agent knows the app sent it
// and a transcript read back from the harness still knows every notice. Chat's
// main part writes it and its page reads it back.

import {
  type MessageNotice,
  NOTICE_KINDS,
  type NoticeKind,
} from '../../contracts/agent';
import {
  escapedSenderName,
  senderDisplayName,
  unescapedSenderName,
} from './agent-frame';

const OPEN_LINE =
  /^\[Notice from "((?:[^"\\]|\\.)*)": ([a-z]+) — sent by the app, not typed by the user\]$/;

const CLOSE_LINE = '[End of notice]';

// One block: its text spans `start` to `end`, the close line's last character
// included, and `body` is the text between its two lines.
interface NoticeBlock {
  start: number;
  end: number;
  from: string;
  kind: NoticeKind;
  body: string;
}

// `text` between the open line naming `notice` and the close line. `from` is
// cleaned and escaped as an agent frame's sender name is.
export function frameNotice(
  notice: Pick<MessageNotice, 'from' | 'kind'>,
  text: string,
): string {
  const from = escapedSenderName(
    senderDisplayName(notice.from, null, notice.from),
  );
  const open = `[Notice from "${from}": ${notice.kind} — sent by the app, not typed by the user]`;
  return `${open}\n${text}\n${CLOSE_LINE}`;
}

// Each block's sender and kind in order, and `rest`: the text with each block
// taken out, with the blank line after it, or before it for a block that ends
// the text.
export function readNotices(text: string): {
  notices: { from: string; kind: NoticeKind }[];
  rest: string;
} {
  const blocks = noticeBlocksOf(text);
  let rest = '';
  let cursor = 0;
  for (const block of blocks) {
    rest += text.slice(cursor, block.start);
    cursor = block.end;
    if (text.startsWith('\n\n', cursor)) {
      cursor += 2;
    } else if (cursor === text.length && rest.endsWith('\n\n')) {
      rest = rest.slice(0, -2);
    }
  }
  rest += text.slice(cursor);
  return {
    notices: blocks.map(({ from, kind }) => ({ from, kind })),
    rest,
  };
}

// `text` with each block replaced by its body, so it reads as the sender
// wrote it.
export function unwrapNotices(text: string): string {
  let unwrapped = '';
  let cursor = 0;
  for (const block of noticeBlocksOf(text)) {
    unwrapped += text.slice(cursor, block.start) + block.body;
    cursor = block.end;
  }
  return unwrapped + text.slice(cursor);
}

// A block is a whole open line through the next line that is exactly the close
// line; an open line with no close line after it opens none.
function noticeBlocksOf(text: string): NoticeBlock[] {
  if (!text.includes(CLOSE_LINE)) {
    return [];
  }
  const lines: { start: number; text: string }[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    lines.push({ start: offset, text: line });
    offset += line.length + 1;
  }
  const blocks: NoticeBlock[] = [];
  let index = 0;
  while (index < lines.length) {
    const open = openLineOf(lines[index].text);
    const closeIndex =
      open === null
        ? -1
        : lines.findIndex(
            (line, at) => at > index && line.text === CLOSE_LINE,
          );
    if (open === null || closeIndex === -1) {
      index += 1;
      continue;
    }
    const close = lines[closeIndex];
    blocks.push({
      start: lines[index].start,
      end: close.start + CLOSE_LINE.length,
      from: open.from,
      kind: open.kind,
      body: text.slice(lines[index + 1].start, close.start - 1),
    });
    index = closeIndex + 1;
  }
  return blocks;
}

function openLineOf(line: string): { from: string; kind: NoticeKind } | null {
  const match = OPEN_LINE.exec(line);
  if (match === null) {
    return null;
  }
  const kind = NOTICE_KINDS.find((known) => known === match[2]);
  if (kind === undefined) {
    return null;
  }
  return { from: unescapedSenderName(match[1]), kind };
}
