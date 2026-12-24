// The quote marks, list markers and indent before a line's fence marker, then
// the marker and the text after it.
const OPENING = /^((?:\s*(?:>|[-*+]\s|\d+[.)]\s))*\s*)(`{3,}|~{3,})(.*?)\r?$/;
// The quote marks and the indent before a line's text, then the text.
const MARGIN = /^((?:\s*>)*)(\s*)([^\n]*)$/;
const LIST_MARKER = /(?:[-*+]|\d+[.)])\s/;
const CLOSING = /^(`{3,}|~{3,})\s*$/;

// A code fence's opening line: its marker run, the text after it, the quotes it
// sits in, its marker's column after the last quote mark, and whether a list
// item starts on its line.
interface Fence {
  marker: string;
  info: string;
  quotes: number;
  column: number;
  startsItem: boolean;
}

// A fenced block of `lines`: `lines[start]` opens it, and its body ends before
// `end`, the line that closes it when `closed`; otherwise the first line past
// the quote or list item that held it, or the end of the text.
export interface FencedBlock {
  info: string;
  start: number;
  end: number;
  closed: boolean;
}

function quoteCount(prefix: string): number {
  return prefix.split('>').length - 1;
}

function fenceOpenedBy(line: string): Fence | null {
  const match = OPENING.exec(line);
  if (match === null) {
    return null;
  }
  const [, prefix, marker, rest] = match;
  if (marker[0] === '`' && rest.includes('`')) {
    return null;
  }
  const inner = prefix.slice(prefix.lastIndexOf('>') + 1);
  return {
    marker,
    info: rest.trim(),
    quotes: quoteCount(prefix),
    column: inner.length,
    startsItem: LIST_MARKER.test(inner),
  };
}

// What `line` does to the open `fence`: closes it, ends it by leaving the quote
// or list item that holds it, or neither. A closing line starts no list item
// and sits less than four columns past the opening one.
function effectOn(fence: Fence, line: string): 'closes' | 'leaves' | null {
  const [, quoted = '', indent = '', text = ''] = MARGIN.exec(line) ?? [];
  const quotes = quoteCount(quoted);
  const isPastItem =
    fence.startsItem &&
    quotes === fence.quotes &&
    text !== '' &&
    indent.length < fence.column;
  if (quotes < fence.quotes || isPastItem) {
    return 'leaves';
  }
  const marker = CLOSING.exec(text)?.[1];
  const closes =
    marker !== undefined &&
    quotes === fence.quotes &&
    indent.length < fence.column + 4 &&
    marker[0] === fence.marker[0] &&
    marker.length >= fence.marker.length;
  return closes ? 'closes' : null;
}

// The fenced code blocks of `lines`, in order, any list or quote prefix passed
// over.
export function fencedBlocks(lines: readonly string[]): FencedBlock[] {
  const blocks: FencedBlock[] = [];
  let at = 0;
  while (at < lines.length) {
    const start = at;
    const fence = fenceOpenedBy(lines[start]);
    at += 1;
    if (fence === null) {
      continue;
    }
    let effect: 'closes' | 'leaves' | null = null;
    while (at < lines.length) {
      effect = effectOn(fence, lines[at]);
      if (effect !== null) {
        break;
      }
      at += 1;
    }
    const closed = effect === 'closes';
    blocks.push({ info: fence.info, start, end: at, closed });
    if (closed) {
      at += 1;
    }
  }
  return blocks;
}

// The lines of `text` in no fenced block, and the body lines of each block
// whose info `keepsFence` holds for.
export function linesOutsideFences(
  text: string,
  keepsFence: (info: string) => boolean = () => false,
): string[] {
  const lines = text.split('\n');
  const kept: string[] = [];
  let at = 0;
  for (const { info, start, end, closed } of fencedBlocks(lines)) {
    kept.push(...lines.slice(at, start));
    if (keepsFence(info)) {
      kept.push(...lines.slice(start + 1, end));
    }
    at = closed ? end + 1 : end;
  }
  return [...kept, ...lines.slice(at)];
}
