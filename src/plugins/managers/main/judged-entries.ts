import { finalResultFields } from '../../../shared/final-result';
import {
  type CardId,
  type CardVerdict,
  cardRefOf,
  isVerdictKind,
  VERDICT_KINDS,
} from '../contract';

// One entry of a result's `Judged:` line, as written.
export interface JudgedEntry {
  card: CardId;
  verdict: CardVerdict;
  text: string;
}

// An entry that does not read, and why.
export interface UnreadEntry {
  text: string;
  reason: string;
}

export interface JudgedRead {
  entries: readonly JudgedEntry[];
  unread: readonly UnreadEntry[];
}

const NONE: JudgedRead = { entries: [], unread: [] };
// The dash between the verdict word and the measured value: an em dash, an en dash or a spaced hyphen.
const DASH = /^\s*(?:—|–|-\s)\s*/;
const SHAPE = `<ledger>/I<n> ${VERDICT_KINDS.join('|')} — <measured> (<source>)`;

// `none` alone or leading a reason (`none — no proof ran`), but not a ledger named `none`.
const NONE_LINE = /^none(?![\w/-])/i;

// The entries of the result's `Judged:` line, separated by `;`: none for no line, an empty one or one led by `none`.
export function judgedEntriesOf(text: string): JudgedRead {
  const line = finalResultFields(text).get('Judged:');
  if (line === undefined || line === '' || NONE_LINE.test(line)) {
    return NONE;
  }
  const entries: JudgedEntry[] = [];
  const unread: UnreadEntry[] = [];
  for (const each of line.split(';')) {
    const entry = each.trim();
    if (entry === '') {
      continue;
    }
    const read = readEntry(entry);
    if (typeof read === 'string') {
      unread.push({ text: entry, reason: read });
    } else {
      entries.push(read);
    }
  }
  return { entries, unread };
}

// The entry, or why it does not read. The id may sit in backticks, and the word may meet its dash with no space.
function readEntry(text: string): JudgedEntry | string {
  const written = /^\S*/.exec(text)?.[0] ?? '';
  const card = written.replace(/^`(.*)`$/, '$1');
  if (cardRefOf(card) === null) {
    return `"${card}" is no card id (${SHAPE})`;
  }
  const after = text.slice(written.length).trimStart();
  const word = /^[^\s—–]*/.exec(after)?.[0] ?? '';
  if (!isVerdictKind(word)) {
    return `"${word}" is not ${VERDICT_KINDS.join(', ')} (${SHAPE})`;
  }
  const rest = after.slice(word.length);
  const dash = DASH.exec(rest);
  if (dash === null) {
    return `no dash after "${word}" (${SHAPE})`;
  }
  const tail = rest.slice(dash[0].length).trimEnd();
  const open = lastGroupStart(tail);
  if (open === null) {
    return `no source in parentheses at its end (${SHAPE})`;
  }
  const measured = tail.slice(0, open).trim();
  const source = tail.slice(open + 1, -1).trim();
  if (measured === '') {
    return `no measured value (${SHAPE})`;
  }
  if (source === '') {
    return `an empty source (${SHAPE})`;
  }
  return { card, verdict: { kind: word, measured, source }, text };
}

// Where the parenthesised group that ends `text` opens, nested groups inside it kept; null when `text` ends in none.
function lastGroupStart(text: string): number | null {
  if (!text.endsWith(')')) {
    return null;
  }
  let depth = 0;
  for (let at = text.length - 1; at >= 0; at -= 1) {
    if (text[at] === ')') {
      depth += 1;
    } else if (text[at] === '(') {
      depth -= 1;
      if (depth === 0) {
        return at;
      }
    }
  }
  return null;
}
