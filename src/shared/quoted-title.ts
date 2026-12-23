// A session title between quotes, as a message line names it.

export const QUOTED_TITLE = String.raw`"(?:[^"\\]|\\.)*"`;

export function quoted(title: string): string {
  return `"${title.replace(/[\\"]/g, '\\$&')}"`;
}

export function unquoted(title: string): string {
  return title.slice(1, -1).replace(/\\(.)/g, '$1');
}
