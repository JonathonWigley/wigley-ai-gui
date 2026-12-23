import { isJsonObject } from '../../../shared/json';
import { pinnedChanges } from './pinned-units';

// The pinned instruction blocks of a row's conversation: a resumed Claude Code process keeps its conversation's system
// prompt, and a compaction rewrites it from the blocks its process started with (R36.1, R36.2).
// `held`: the blocks the conversation holds, from its system prompt and the notes posted since; null when unknown.
// `launch`: the blocks the row's last process start passed; null before the first.
// `due`: the conversation may hold older blocks than the current ones, by a resume, a compaction or a `pinsMoved`, so
// the row's next turn compares them.
export interface RowPins {
  held: readonly string[] | null;
  launch: readonly string[] | null;
  due: boolean;
}

export const NO_PINS: RowPins = { held: null, launch: null, due: false };

// A start on a new conversation writes its system prompt from `launch`; a resume keeps the conversation's and is due.
export function pinsAtStart(
  pins: RowPins,
  launch: readonly string[],
  resume: boolean,
): RowPins {
  return resume
    ? { held: pins.held, launch, due: true }
    : { held: launch, launch, due: false };
}

// A finished compaction rewrote the system prompt from the running process's start blocks.
export function pinsAtCompaction(pins: RowPins): RowPins {
  return { held: pins.launch, launch: pins.launch, due: true };
}

// The conversation now holds `current`: a note carrying what changed reached it, or nothing differed.
export function pinsTaken(pins: RowPins, current: readonly string[]): RowPins {
  return { held: current, launch: pins.launch, due: false };
}

const LEAD_LINE =
  'Pinned instructions changed since your system prompt was written. A whole block below replaces the block of the same heading. Under `Changed in "…":`, each entry replaces the one with the same record id or opening, or is new. Everything not named still holds.';

const UNKNOWN_LEAD_LINE =
  'Your system prompt may hold older pinned instructions. The blocks below are in force now and replace the blocks of the same heading there.';

const GONE_LINE =
  'No longer in force: the blocks of your system prompt that open with these lines.';

const GONE_UNITS_LINE = 'No longer in force in this block:';

// The note telling a conversation holding `held` what differs in the `current` blocks, blocks matched by their first
// line: a block under a first line not held whole, one under a held first line as its changed and gone units
// (`pinned-units.ts`) or whole when that is no longer, and each held first line with no current block. Null when
// nothing differs. An unknown `held` gets every current block.
export function pinsChangedNote(
  held: readonly string[] | null,
  current: readonly string[],
): string | null {
  if (held === null) {
    return current.length === 0
      ? null
      : [UNKNOWN_LEAD_LINE, ...current].join('\n\n');
  }
  const heldByHead = byFirstLine(held);
  const currentByHead = byFirstLine(current);
  const parts = [...currentByHead].flatMap(([head, blocks]) => {
    const heldBlocks = heldByHead.get(head);
    return heldBlocks === undefined
      ? blocks
      : changedParts(head, heldBlocks, blocks);
  });
  const goneLines = [...heldByHead.keys()]
    .filter((head) => !currentByHead.has(head))
    .map((head) => `- ${head}`);
  if (goneLines.length > 0) {
    parts.push([GONE_LINE, ...goneLines].join('\n'));
  }
  return parts.length === 0 ? null : [LEAD_LINE, ...parts].join('\n\n');
}

function changedParts(
  head: string,
  held: readonly string[],
  current: readonly string[],
): readonly string[] {
  const { changed, gone } = pinnedChanges(held, current);
  if (changed === '' && gone.length === 0) {
    return [];
  }
  const goneSection =
    gone.length === 0
      ? ''
      : [GONE_UNITS_LINE, ...gone.map((name) => `- ${name}`)].join('\n');
  const body = [changed, goneSection]
    .filter((section) => section !== '')
    .join('\n\n');
  const part = `Changed in "${head}":\n${body}`;
  return part.length < current.join('\n\n').length ? [part] : current;
}

function byFirstLine(blocks: readonly string[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const block of blocks) {
    const head = block.trimStart().split('\n', 1)[0].trimEnd();
    groups.set(head, [...(groups.get(head) ?? []), block]);
  }
  return groups;
}

// Whether `value` is a saved `RowPins`.
export function isRowPins(value: unknown): value is RowPins {
  return (
    isJsonObject(value) &&
    isOptionalBlocks(value.held) &&
    isOptionalBlocks(value.launch) &&
    typeof value.due === 'boolean'
  );
}

function isOptionalBlocks(value: unknown): boolean {
  return (
    value === null ||
    (Array.isArray(value) && value.every((item) => typeof item === 'string'))
  );
}
