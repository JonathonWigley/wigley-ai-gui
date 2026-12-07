// A note a plugin writes ahead of a row's message for the agent alone: the agent reads it in full, and chat's page
// leaves it out of the message it draws.

const NOTE_OPEN_LINE = /^\[note from app:[a-z0-9-]+\]$/;

export const APP_NOTE_END_LINE = '[end of note]';

// `text` between `[note from app:<plugin>]` and `APP_NOTE_END_LINE`.
export function appNoteBlock(plugin: string, text: string): string {
  return `[note from app:${plugin}]\n${text}\n${APP_NOTE_END_LINE}`;
}

// `text` with each closed note block taken out, trimmed; a note with no end line stays, so nothing the agent got is
// hidden by a malformed block.
export function withoutAppNotes(text: string): string {
  const lines = text.split('\n');
  const kept: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const end = NOTE_OPEN_LINE.test(lines[index])
      ? lines.indexOf(APP_NOTE_END_LINE, index + 1)
      : -1;
    if (end === -1) {
      kept.push(lines[index]);
      index++;
    } else {
      index = end + 1;
    }
  }
  return kept.join('\n').trim();
}
