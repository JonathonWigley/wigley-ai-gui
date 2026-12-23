// The mark on text the app or an agent writes into a session as a message: it
// names the writer in the text itself, so it survives a history read.

import { QUOTED_TITLE, quoted, unquoted } from './quoted-title';

export type TextWriter = { app: string } | { session: string };

const WRITTEN_BY_LINE = new RegExp(
  String.raw`^\[written by (?:app:([a-z0-9-]+)|(${QUOTED_TITLE}))\]$`,
);

// A bare slash command and its mark share a line: the agent may end a command's
// name at a space alone.
const MARKED_COMMAND_LINE = /^(\/\S+) (.*)$/;

const LINE_BREAKS = /[\r\n\u2028\u2029]+/g;

// The agent expands a slash command only when the text starts with it.
function isSlashText(text: string): boolean {
  return text.trimStart().startsWith('/');
}

function markOf(writer: TextWriter): string {
  const label =
    'app' in writer
      ? `app:${writer.app}`
      : quoted(writer.session.replace(LINE_BREAKS, ' '));
  return `[written by ${label}]`;
}

function writerOf(line: string): TextWriter | null {
  const match = WRITTEN_BY_LINE.exec(line);
  if (match === null) {
    return null;
  }
  const [, app, title] = match;
  return app === undefined ? { session: unquoted(title) } : { app };
}

export function isWrittenByLine(line: string): boolean {
  return WRITTEN_BY_LINE.test(line);
}

// `text` marked with its writer: the mark leads ordinary text and trails slash
// text, a blank line between, but follows a bare command on its line.
export function writtenBy(writer: TextWriter, text: string): string {
  const mark = markOf(writer);
  if (!isSlashText(text)) {
    return `${mark}\n\n${text}`;
  }
  const command = text.trim();
  return /\s/.test(command) ? `${text}\n\n${mark}` : `${command} ${mark}`;
}

// The writer a mark at the start or end of `text`, or after a bare command,
// names, and `text` without that mark, trimmed; a null writer and `text` as is
// when it holds none.
export function readWrittenBy(text: string): {
  writer: TextWriter | null;
  text: string;
} {
  const marked = MARKED_COMMAND_LINE.exec(text.trim());
  const commandWriter = marked === null ? null : writerOf(marked[2]);
  if (marked !== null && commandWriter !== null) {
    return { writer: commandWriter, text: marked[1] };
  }
  const lines = text.trim().split('\n');
  const leading = writerOf(lines[0]);
  if (leading !== null) {
    return { writer: leading, text: lines.slice(1).join('\n').trim() };
  }
  const trailing = writerOf(lines[lines.length - 1]);
  const rest = lines.slice(0, -1).join('\n').trim();
  if (trailing !== null && isSlashText(rest)) {
    return { writer: trailing, text: rest };
  }
  return { writer: null, text };
}
