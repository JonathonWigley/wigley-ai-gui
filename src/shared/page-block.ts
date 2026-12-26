import { fencedBlocks } from './fences';

// An html block's language: the first word after its fence marker.
const PAGE_LANGUAGE = 'html';

// A full path, `~` included, to an `.html` or `.htm` file. A network path
// (`//server/share`, `\\server\share`) is none: opening one on Windows signs
// in to the server it names.
const PAGE_PATH =
  /^(?:\/(?![\\/])|~[\\/]|[A-Za-z]:[\\/](?![\\/]))[^\r\n\t]*\.html?$/i;

// Whether `path` names an html file by its ending.
export function isPageFile(path: string): boolean {
  return /\.html?$/i.test(path);
}

// The file an html block whose text is `source` names, when its only line is
// the full path of a page file; null when the block holds a page itself.
export function pagePathOf(source: string): string | null {
  const text = source.trim();
  return PAGE_PATH.test(text) ? text : null;
}

// A closed html block: its text, the page file it names (null when it holds the
// page itself), and its fence lines, `start` and `end`, by index.
export interface PageBlock {
  text: string;
  path: string | null;
  start: number;
  end: number;
}

// The html blocks of `text`, in order.
export function pageBlocksIn(text: string): PageBlock[] {
  return fencedBlocks(text.split('\n')).flatMap((block) =>
    block.closed && block.info.split(/\s+/)[0].toLowerCase() === PAGE_LANGUAGE
      ? [
          {
            text: block.text,
            path: pagePathOf(block.text),
            start: block.start,
            end: block.end,
          },
        ]
      : [],
  );
}

// `text` with each closed html block that names a page naming what `rename`
// returns for its path instead; every other line as it was.
function renamedPages(text: string, rename: (path: string) => string): string {
  const lines = text.split('\n');
  for (const { path, start, end } of pageBlocksIn(text)) {
    if (path !== null) {
      const at = lines.findIndex(
        (line, index) => index > start && index < end && line.includes(path),
      );
      lines[at] = lines[at].replace(path, () => rename(path));
    }
  }
  return lines.join('\n');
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

// The html blocks in the strings of `value`, plain JSON data, at any depth.
export function pageBlocksOf(value: unknown): PageBlock[] {
  const found: PageBlock[] = [];
  withStrings(value, (text) => {
    found.push(...pageBlocksIn(text));
    return text;
  });
  return found;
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
