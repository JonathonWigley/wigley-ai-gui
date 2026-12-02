// `text` cut to `max` code points, its last one replaced by `…`, when longer;
// `max` is at least 1.
export function cutToCodePoints(text: string, max: number): string {
  const points = Array.from(text);
  if (points.length <= max) {
    return text;
  }
  return `${points.slice(0, max - 1).join('')}…`;
}
