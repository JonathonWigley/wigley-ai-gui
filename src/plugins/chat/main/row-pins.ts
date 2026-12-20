import { isJsonObject } from '../../../shared/json';

// The pinned instruction blocks of a row's conversation: a resumed Claude Code process keeps its conversation's system
// prompt, and a compaction rewrites it from the blocks its process started with (R36.1, R36.2).
// `held`: the blocks the conversation holds, from its system prompt and the notes posted since; null when unknown.
// `launch`: the blocks the row's last process start passed; null before the first.
// `due`: the conversation may hold older blocks than the current ones, so the row's next turn compares them.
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

// The conversation now holds `current`: a note carrying the changed blocks reached it, or none differed.
export function pinsTaken(pins: RowPins, current: readonly string[]): RowPins {
  return { held: current, launch: pins.launch, due: false };
}

const LEAD_LINE =
  'Pinned instructions changed since your system prompt was written. Each block below is in force now and replaces the block of the same heading in your system prompt.';

const UNKNOWN_LEAD_LINE =
  'Your system prompt may hold older pinned instructions. The blocks below are in force now and replace the blocks of the same heading there.';

const GONE_LINE =
  'No longer in force: the blocks of your system prompt that open with these lines.';

// The note telling a conversation holding `held` which of the `current` blocks it lacks, and the opening line of each
// held block gone with no current block opening on the same line; null when the two hold the same blocks. An unknown
// `held` gets every current block.
export function pinsChangedNote(
  held: readonly string[] | null,
  current: readonly string[],
): string | null {
  const heldSet = new Set(held ?? []);
  const currentSet = new Set(current);
  const added = current.filter((block) => !heldSet.has(block));
  const addedHeads = new Set(added.map(firstLineOf));
  const gone = (held ?? []).filter(
    (block) => !currentSet.has(block) && !addedHeads.has(firstLineOf(block)),
  );
  if (added.length === 0 && gone.length === 0) {
    return null;
  }
  const goneLines = gone.map((block) => `- ${firstLineOf(block)}`);
  return [
    held === null ? UNKNOWN_LEAD_LINE : LEAD_LINE,
    ...added,
    ...(goneLines.length === 0 ? [] : [[GONE_LINE, ...goneLines].join('\n')]),
  ].join('\n\n');
}

function firstLineOf(block: string): string {
  return block.trimStart().split('\n', 1)[0];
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
