// Finds a text's code fences the way the app's markdown parser does, by the
// CommonMark rules for the quotes and list items a line sits in.

const TAB_WIDTH = 4;
// The indent at which a line is indented code, or runs on a paragraph, and
// starts nothing else.
const CODE_INDENT = 4;
const FENCE = /^(`{3,}|~{3,})(.*)$/;
const CLOSING = /^(`{3,}|~{3,})\s*$/;
const LIST_MARKER = /^(?:[-*+]|(\d{1,9})[.)])(?=\s|$)/;
const RULE = /^(?:(?:\* *){3,}|(?:- *){3,}|(?:_ *){3,})$/;
const HEADING = /^#{1,6}(?:\s|$)/;
const HEADING_UNDERLINE = /^(?:-+|=+) *$/;

// A quote, or a list item whose text starts `width` columns past its holder's.
type Container = { kind: 'quote' } | { kind: 'item'; width: number };

// A fenced block of `lines`: `lines[start]` opens it, and its body ends before
// `end`, the line that closes it when `closed`; otherwise the first line past
// the quote or list item that held it, or the end of the text. `text` is that
// body without the quote marks and list indent around it, its tabs as spaces.
export interface FencedBlock {
  info: string;
  start: number;
  end: number;
  closed: boolean;
  text: string;
}

interface OpenFence {
  marker: string;
  info: string;
  start: number;
  body: string[];
}

// `line` with each tab as the spaces to its next stop, so an index is a column.
function withoutTabs(line: string): string {
  let text = '';
  for (const char of line.replace(/\r$/, '')) {
    text +=
      char === '\t' ? ' '.repeat(TAB_WIDTH - (text.length % TAB_WIDTH)) : char;
  }
  return text;
}

function indentOf(text: string): number {
  return text.length - text.trimStart().length;
}

// The text past a quote mark that starts `text`, and one space after it.
function pastQuoteMark(text: string): string | null {
  const indent = indentOf(text);
  return indent < CODE_INDENT && text[indent] === '>'
    ? text.slice(indent + 1).replace(/^ /, '')
    : null;
}

// How many of `containers`, from the outermost, `line` still sits in, and its
// text past them.
function insideContainers(
  containers: readonly Container[],
  line: string,
): { depth: number; text: string } {
  let text = line;
  for (const [depth, container] of containers.entries()) {
    let rest: string | null;
    if (container.kind === 'quote') {
      rest = pastQuoteMark(text);
    } else if (text.trim() === '' || indentOf(text) >= container.width) {
      rest = text.slice(container.width);
    } else {
      rest = null;
    }
    if (rest === null) {
      return { depth, text };
    }
    text = rest;
  }
  return { depth: containers.length, text };
}

// The quote or list item `text` starts, and the text inside it. A list item
// that would cut into a paragraph starts only with text, and at number one.
function containerStartedBy(
  text: string,
  cutsParagraph: boolean,
): { container: Container; text: string } | null {
  const quoted = pastQuoteMark(text);
  if (quoted !== null) {
    return { container: { kind: 'quote' }, text: quoted };
  }
  const indent = indentOf(text);
  const marked = text.slice(indent);
  const marker = LIST_MARKER.exec(marked);
  if (indent >= CODE_INDENT || marker === null || RULE.test(marked)) {
    return null;
  }
  const after = marked.slice(marker[0].length);
  const isEmpty = after.trim() === '';
  if (cutsParagraph && (isEmpty || Number(marker[1] ?? 1) !== 1)) {
    return null;
  }
  // Five spaces or more after the marker are one, then indented code.
  const gap = isEmpty || indentOf(after) > CODE_INDENT ? 1 : indentOf(after);
  const width = indent + marker[0].length + gap;
  return { container: { kind: 'item', width }, text: text.slice(width) };
}

function fenceOpenedBy(text: string, start: number): OpenFence | null {
  const [, marker, rest] = FENCE.exec(text.trimStart()) ?? [];
  const isFence =
    marker !== undefined &&
    indentOf(text) < CODE_INDENT &&
    !(marker[0] === '`' && rest.includes('`'));
  return isFence ? { marker, info: rest.trim(), start, body: [] } : null;
}

function blockOf(fence: OpenFence, end: number, closed: boolean): FencedBlock {
  const { info, start, body } = fence;
  return { info, start, end, closed, text: body.join('\n') };
}

function closesFence(text: string, fence: OpenFence): boolean {
  const marker = CLOSING.exec(text.trimStart())?.[1];
  return (
    marker !== undefined &&
    indentOf(text) < CODE_INDENT &&
    marker[0] === fence.marker[0] &&
    marker.length >= fence.marker.length
  );
}

// Whether `text`, which opens no fence, is a paragraph's; `runsOn` when it
// follows a paragraph's line, `staysInside` in the same quote or list item.
function isParagraph(
  text: string,
  runsOn: boolean,
  staysInside: boolean,
): boolean {
  const plain = text.trim();
  if (plain === '' || indentOf(text) >= CODE_INDENT) {
    return plain !== '' && runsOn;
  }
  const underlines = runsOn && staysInside && HEADING_UNDERLINE.test(plain);
  return !HEADING.test(plain) && !RULE.test(plain) && !underlines;
}

// The fenced code blocks of `lines`, in order, those in lists and quotes
// included.
export function fencedBlocks(lines: readonly string[]): FencedBlock[] {
  const blocks: FencedBlock[] = [];
  const containers: Container[] = [];
  let fence: OpenFence | null = null;
  let inParagraph = false;
  for (const [at, line] of lines.entries()) {
    const inside = insideContainers(containers, withoutTabs(line));
    const staysInside = inside.depth === containers.length;
    let { text } = inside;
    if (fence !== null) {
      const closed = staysInside && closesFence(text, fence);
      if (staysInside && !closed) {
        fence.body.push(text);
        continue;
      }
      blocks.push(blockOf(fence, at, closed));
      fence = null;
      if (closed) {
        continue;
      }
    }
    const started: Container[] = [];
    let next = containerStartedBy(text, inParagraph && staysInside);
    while (next !== null) {
      started.push(next.container);
      ({ text } = next);
      next = containerStartedBy(text, false);
    }
    fence = fenceOpenedBy(text, at);
    const runsOn: boolean = inParagraph && started.length === 0;
    inParagraph = fence === null && isParagraph(text, runsOn, staysInside);
    // A paragraph may run on outside the quote or list item it started in.
    if (!(runsOn && inParagraph)) {
      containers.splice(inside.depth, containers.length, ...started);
    }
  }
  if (fence !== null) {
    blocks.push(blockOf(fence, lines.length, false));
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
