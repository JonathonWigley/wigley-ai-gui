// The parts of a message's text: app notes and mail lead it, then either a
// brief, the text a written-by mark names, or what the user typed. A brief's
// own text is never read for notes, mail or marks.

import { type AppNote, readAppNotes, withoutAppNotes } from './app-note';
import { readEnvelopes } from './mail-envelope';
import {
  isWrittenByLine,
  readWrittenBy,
  type TextWriter,
  writtenBy,
} from './written-by';

export function joinParts(parts: readonly string[]): string {
  return parts.filter((part) => part !== '').join('\n\n');
}

function isNotesAndMail(text: string): boolean {
  const { before, after } = readEnvelopes(withoutAppNotes(text));
  return before.trim() === '' && after.trim() === '';
}

// The brief of `text`, `written` under its `writer`'s mark, and `ahead`, the
// notes and mail before it; with no brief, `ahead` is `text` as is, `writer`
// null and `written` ''. A mark below text of the user's is the user's text.
export function splitWritten(text: string): {
  ahead: string;
  writer: TextWriter | null;
  written: string;
} {
  if (text.trimStart().startsWith('/')) {
    const slash = readWrittenBy(text);
    if (slash.writer !== null) {
      return { ahead: '', writer: slash.writer, written: slash.text };
    }
  }
  const lines = text.split('\n');
  for (const [index, line] of lines.entries()) {
    if (!isWrittenByLine(line)) {
      continue;
    }
    const ahead = lines.slice(0, index).join('\n');
    if (isNotesAndMail(ahead)) {
      const { writer } = readWrittenBy(line);
      const below = lines.slice(index + 1).join('\n');
      return { ahead: ahead.trim(), writer, written: below.trim() };
    }
  }
  return { ahead: text, writer: null, written: '' };
}

// `text` as is with no brief, else what is ahead of it and its own text.
export function withoutMark(text: string): string {
  const { ahead, writer, written } = splitWritten(text);
  return writer === null ? text : joinParts([ahead, written]);
}

// `readAppNotes` over what is ahead of a brief; `rest` keeps the brief, marked.
export function readNotesAhead(text: string): {
  notes: readonly AppNote[];
  rest: string;
} {
  const { ahead, writer, written } = splitWritten(text);
  const { notes, rest } = readAppNotes(ahead);
  const brief = writer === null ? '' : writtenBy(writer, written);
  return { notes, rest: joinParts([rest, brief]) };
}
