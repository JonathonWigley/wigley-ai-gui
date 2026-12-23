import { isJsonObject } from '../../../shared/json';
import type { PinnedBlock } from '../contract';
import { isNotShownBlock, isStatusBlock, pinnedChanges } from './pinned-units';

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

// The conversation now holds `current`: a note carrying what changed reached it.
export function pinsTaken(pins: RowPins, current: readonly string[]): RowPins {
  return { held: current, launch: pins.launch, due: false };
}

export function pinsUnchanged(
  pins: RowPins,
  current: readonly string[],
): RowPins {
  return { held: pins.held ?? current, launch: pins.launch, due: false };
}

export function pinnedTexts(
  blocks: readonly PinnedBlock[],
  held: readonly string[] | null,
): string[] {
  const kept = new Set<string>();
  return blocks.flatMap((block) => {
    if (typeof block === 'string') {
      return [block];
    }
    const standing = (held ?? []).filter((heldBlock) =>
      firstLineOf(heldBlock).startsWith(block.unread),
    );
    if (standing.length === 0) {
      return block.text === null ? [] : [block.text];
    }
    const added = standing.filter((heldBlock) => !kept.has(heldBlock));
    for (const heldBlock of added) {
      kept.add(heldBlock);
    }
    return added;
  });
}

const LEAD_LINE =
  'Pinned instructions changed since your system prompt was written. A whole block below replaces the block of the same heading. Under `Changed in "…":`, each entry replaces the one with the same record id or opening, or is new. An entry under `No longer in this block:` was withdrawn or is no longer listed there; a decision that was only unpinned is still in force. Everything not named still holds.';

const UNKNOWN_LEAD_LINE =
  'Your system prompt may hold older pinned instructions. The blocks below are in force now and replace the blocks of the same heading there.';

const GONE_LINE =
  'No longer in force: the blocks of your system prompt that open with these lines.';

const GONE_UNITS_LINE = 'No longer in this block:';

// The note telling a conversation holding `held` what differs in the `current` blocks, blocks matched by their first
// line: a block under a first line not held whole, one under a held first line as its changed and gone units
// (`pinned-units.ts`) or whole when that is no longer, and each held first line with no current block, a block of
// `Not shown:` or `Not read:` lines alone left out. Null when
// nothing differs but `Not shown:` lines, which go only beside another part. An unknown `held` gets every current block.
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
  const sections = [...currentByHead].map(([head, blocks]) => {
    const heldBlocks = heldByHead.get(head);
    return heldBlocks === undefined
      ? { texts: blocks, isQuiet: blocks.every(isNotShownBlock) }
      : changedParts(head, heldBlocks, blocks);
  });
  const goneLines = [...heldByHead]
    .filter(
      ([head, blocks]) =>
        !currentByHead.has(head) && !blocks.every(isStatusBlock),
    )
    .map(([head]) => `- ${head}`);
  if (goneLines.length === 0 && sections.every(({ isQuiet }) => isQuiet)) {
    return null;
  }
  const parts = sections.flatMap(({ texts }) => texts);
  if (goneLines.length > 0) {
    parts.push([GONE_LINE, ...goneLines].join('\n'));
  }
  return [LEAD_LINE, ...parts].join('\n\n');
}

interface NoteParts {
  texts: readonly string[];
  isQuiet: boolean;
}

function changedParts(
  head: string,
  held: readonly string[],
  current: readonly string[],
): NoteParts {
  const { changed, gone, isOnlyNotShown } = pinnedChanges(held, current);
  if (changed === '' && gone.length === 0) {
    return { texts: [], isQuiet: true };
  }
  const goneSection =
    gone.length === 0
      ? ''
      : [GONE_UNITS_LINE, ...gone.map((name) => `- ${name}`)].join('\n');
  const body = [changed, goneSection]
    .filter((section) => section !== '')
    .join('\n\n');
  const part = `Changed in "${head}":\n${body}`;
  return {
    texts: part.length < current.join('\n\n').length ? [part] : current,
    isQuiet: isOnlyNotShown,
  };
}

function firstLineOf(block: string): string {
  return block.trimStart().split('\n', 1)[0].trimEnd();
}

function byFirstLine(blocks: readonly string[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const block of blocks) {
    const head = firstLineOf(block);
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
