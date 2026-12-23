// A note a plugin writes ahead of a row's message for the agent: the agent reads it in full. Chat's page draws each
// note as its own collapsed row above the message, and leaves it out on a chat-only row.

const NOTE_OPEN_LINE = /^\[note from app:([a-z0-9-]+)\]$/;

export const APP_NOTE_END_LINE = '[end of note]';

// `text` between `[note from app:<plugin>]` and `APP_NOTE_END_LINE`.
export function appNoteBlock(plugin: string, text: string): string {
  return `[note from app:${plugin}]\n${text}\n${APP_NOTE_END_LINE}`;
}

export function isAppNoteOpenLine(line: string): boolean {
  return NOTE_OPEN_LINE.test(line);
}

export interface AppNote {
  plugin: string;
  text: string;
}

// The closed note blocks of `text` in order, and `rest`: `text` without them,
// trimmed. A note with no end line stays in `rest`, so nothing the agent got is
// hidden by a malformed block.
export function readAppNotes(text: string): {
  notes: readonly AppNote[];
  rest: string;
} {
  const lines = text.split('\n');
  const notes: AppNote[] = [];
  const kept: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const open = NOTE_OPEN_LINE.exec(lines[index]);
    const end =
      open === null ? -1 : lines.indexOf(APP_NOTE_END_LINE, index + 1);
    if (open === null || end === -1) {
      kept.push(lines[index]);
      index++;
    } else {
      notes.push({
        plugin: open[1],
        text: lines.slice(index + 1, end).join('\n'),
      });
      index = end + 1;
    }
  }
  return { notes, rest: kept.join('\n').trim() };
}

export function withoutAppNotes(text: string): string {
  return readAppNotes(text).rest;
}
