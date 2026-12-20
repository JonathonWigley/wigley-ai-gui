// Python difflib's SequenceMatcher with no junk and no autojunk, so a diff the
// app draws matches one a Python script draws from the same two sequences.

export type OpcodeTag = 'equal' | 'replace' | 'delete' | 'insert';

// `[tag, aStart, aEnd, bStart, bEnd]`, as difflib's `get_opcodes` gives.
export type Opcode = readonly [OpcodeTag, number, number, number, number];

// `[aStart, bStart, size]`, ending on difflib's `[a.length, b.length, 0]`.
export type MatchingBlock = readonly [number, number, number];

export interface SequenceMatch {
  readonly blocks: readonly MatchingBlock[];
  readonly opcodes: readonly Opcode[];
  // `2 * matched / (a.length + b.length)`, 1 for two empty sequences.
  readonly ratio: number;
}

export function matchSequences(
  a: readonly string[],
  b: readonly string[],
): SequenceMatch {
  const blocks = matchingBlocks(a, b);
  const matched = blocks.reduce((sum, [, , size]) => sum + size, 0);
  const total = a.length + b.length;
  return {
    blocks,
    opcodes: opcodesOf(blocks),
    ratio: total === 0 ? 1 : (2 * matched) / total,
  };
}

function matchingBlocks(
  a: readonly string[],
  b: readonly string[],
): MatchingBlock[] {
  const bIndexes = new Map<string, number[]>();
  b.forEach((item, index) => {
    const indexes = bIndexes.get(item);
    if (indexes === undefined) {
      bIndexes.set(item, [index]);
    } else {
      indexes.push(index);
    }
  });
  const found: MatchingBlock[] = [];
  const queue: [number, number, number, number][] = [
    [0, a.length, 0, b.length],
  ];
  for (let range = queue.pop(); range !== undefined; range = queue.pop()) {
    const [aLow, aHigh, bLow, bHigh] = range;
    const [i, j, size] = longestMatch(a, b, bIndexes, range);
    if (size === 0) {
      continue;
    }
    found.push([i, j, size]);
    if (aLow < i && bLow < j) {
      queue.push([aLow, i, bLow, j]);
    }
    if (i + size < aHigh && j + size < bHigh) {
      queue.push([i + size, aHigh, j + size, bHigh]);
    }
  }
  found.sort((left, right) => left[0] - right[0] || left[1] - right[1]);
  return [...joinedAdjacent(found), [a.length, b.length, 0]];
}

// The longest run of equal items inside the range, earliest in `a` first,
// then earliest in `b`: difflib's `find_longest_match`.
function longestMatch(
  a: readonly string[],
  b: readonly string[],
  bIndexes: ReadonlyMap<string, readonly number[]>,
  [aLow, aHigh, bLow, bHigh]: readonly [number, number, number, number],
): MatchingBlock {
  let bestI = aLow;
  let bestJ = bLow;
  let bestSize = 0;
  let runs = new Map<number, number>();
  for (let i = aLow; i < aHigh; i += 1) {
    const nextRuns = new Map<number, number>();
    for (const j of bIndexes.get(a[i]) ?? []) {
      if (j < bLow) {
        continue;
      }
      if (j >= bHigh) {
        break;
      }
      const size = (runs.get(j - 1) ?? 0) + 1;
      nextRuns.set(j, size);
      if (size > bestSize) {
        bestI = i - size + 1;
        bestJ = j - size + 1;
        bestSize = size;
      }
    }
    runs = nextRuns;
  }
  return [bestI, bestJ, bestSize];
}

function joinedAdjacent(blocks: readonly MatchingBlock[]): MatchingBlock[] {
  const joined: [number, number, number][] = [];
  for (const [i, j, size] of blocks) {
    const last = joined.at(-1);
    if (
      last !== undefined &&
      last[0] + last[2] === i &&
      last[1] + last[2] === j
    ) {
      last[2] += size;
    } else {
      joined.push([i, j, size]);
    }
  }
  return joined;
}

function opcodesOf(blocks: readonly MatchingBlock[]): Opcode[] {
  const codes: Opcode[] = [];
  let i = 0;
  let j = 0;
  for (const [aStart, bStart, size] of blocks) {
    const tag = gapTag(i < aStart, j < bStart);
    if (tag !== null) {
      codes.push([tag, i, aStart, j, bStart]);
    }
    i = aStart + size;
    j = bStart + size;
    if (size > 0) {
      codes.push(['equal', aStart, i, bStart, j]);
    }
  }
  return codes;
}

function gapTag(hasA: boolean, hasB: boolean): OpcodeTag | null {
  if (hasA && hasB) {
    return 'replace';
  }
  if (hasA) {
    return 'delete';
  }
  return hasB ? 'insert' : null;
}
