import type { ChatEntry } from '../contracts/agent';

export const CARRIED_TEXT_MARKER_START = '[carry-over v1 row ';
export const CARRIED_TEXT_END_LINE = '[end of the carried text]';

export function withoutCarriedText(text: string): string {
  if (!text.startsWith(CARRIED_TEXT_MARKER_START)) {
    return text;
  }
  const lines = text.split('\n');
  const end = lines.indexOf(CARRIED_TEXT_END_LINE);
  if (end === -1) {
    return text;
  }
  const following = lines.slice(end + 1);
  const firstWritten = following.findIndex((line) => line.trim() !== '');
  return firstWritten === -1 ? '' : following.slice(firstWritten).join('\n');
}

export function withoutCarriedEntry(entry: ChatEntry): ChatEntry | null {
  if (entry.kind !== 'user') {
    return entry;
  }
  const text = withoutCarriedText(entry.text);
  if (text === entry.text) {
    return entry;
  }
  const isEmptied = text === '' && entry.images.length === 0;
  return isEmptied ? null : { ...entry, text };
}

export function carriedTextBody(text: string): string {
  const lines = text.split('\n');
  const start = lines[0].startsWith(CARRIED_TEXT_MARKER_START) ? 1 : 0;
  const end = lines.indexOf(CARRIED_TEXT_END_LINE);
  return lines.slice(start, end === -1 ? lines.length : end).join('\n');
}
