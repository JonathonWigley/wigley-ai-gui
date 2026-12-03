import { cutToCodePoints } from './cut-to-code-points';

// The first line of `text` that is not blank, trimmed and cut to `max` code
// points; '' when every line is blank.
export function firstLine(text: string, max: number): string {
  const line = text.split(/\r?\n/).find((each) => each.trim() !== '') ?? '';
  return cutToCodePoints(line.trim(), max);
}
