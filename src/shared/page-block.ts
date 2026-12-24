import { closesFence, fenceOpenedBy } from './fences';

// An html block's language: the first word after its fence marker.
const PAGE_LANGUAGE = 'html';

// A full path, `~` included, to an `.html` or `.htm` file. A network path
// (`//server/share`, `\\server\share`) is none: opening one on Windows signs
// in to the server it names.
const PAGE_PATH =
  /^(?:\/(?![\\/])|~[\\/]|[A-Za-z]:[\\/](?![\\/]))[^\r\n]*\.html?$/i;

// The file an html block whose text is `source` names, when its only line is
// the full path of a page file; null when the block holds a page itself.
export function pagePathOf(source: string): string | null {
  const text = source.trim();
  return PAGE_PATH.test(text) ? text : null;
}

// `text` with each closed html block that names a page naming what `rename`
// returns for its path instead; every other line as it was.
function renamedPages(text: string, rename: (path: string) => string): string {
  const lines = text.split('\n');
  let start = 0;
  while (start < lines.length) {
    const fence = fenceOpenedBy(lines[start]);
    if (fence !== null) {
      const from = start + 1;
      const end = lines.findIndex(
        (line, index) => index >= from && closesFence(line, fence),
      );
      if (end === -1) {
        break;
      }
      if (fence.info.split(/\s+/)[0].toLowerCase() === PAGE_LANGUAGE) {
        renameInBody(lines, from, end, rename);
      }
      start = end;
    }
    start += 1;
  }
  return lines.join('\n');
}

// Renames the page the block body `lines[start..end)` names, in place; a body
// that names none stays. Its lines may carry a quote's `>` markers.
function renameInBody(
  lines: string[],
  start: number,
  end: number,
  rename: (path: string) => string,
): void {
  const texts = lines
    .slice(start, end)
    .map((line) => line.replace(/^[\s>]*/, ''));
  const path = pagePathOf(texts.join('\n'));
  if (path === null) {
    return;
  }
  const at = start + texts.findIndex((text) => text !== '');
  const line = lines[at];
  const from = line.indexOf(path);
  lines[at] =
    line.slice(0, from) + rename(path) + line.slice(from + path.length);
}

// `value`, plain JSON data, with every string in it, at any depth, put through
// `change`.
function withStrings(
  value: unknown,
  change: (text: string) => string,
): unknown {
  if (typeof value === 'string') {
    return change(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => withStrings(item, change));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        withStrings(item, change),
      ]),
    );
  }
  return value;
}

// Every page file the html blocks in the strings of `value`, plain JSON data,
// name: each path once, as written, in text order.
export function pagePathsIn(value: unknown): string[] {
  const found = new Set<string>();
  withStrings(value, (text) =>
    renamedPages(text, (path) => {
      found.add(path);
      return path;
    }),
  );
  return [...found];
}

// `value`, plain JSON data, with each html block that names a page in `copies`
// naming its copy instead. `value` itself when `copies` is empty.
export function withPageCopies<T>(
  value: T,
  copies: Readonly<Record<string, string>>,
): T {
  if (Object.keys(copies).length === 0) {
    return value;
  }
  return withStrings(value, (text) =>
    renamedPages(text, (path) =>
      Object.hasOwn(copies, path) ? copies[path] : path,
    ),
  ) as T;
}
