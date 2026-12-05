import { describe, expect, it } from 'vitest';
import {
  RESEARCH_INDEX_MAX_CHARS,
  researchIndexBlock,
} from './research-index';

const HEADING = 'Research index (harness)';
const POINTER = 'More reports: run research cards --domain harness.';

const THREE_LINES =
  'R12 2026-12-04 Instruction scopes and workstreams\nR11 2026-12-02 Pool clone leases\nR10 2026-11-30 Look critic\n';

function codePoints(text: string): number {
  return [...text].length;
}

// Output of distinct 99-character report lines, cut so its block is `blockLength` characters long.
function outputForBlockOf(blockLength: number): string {
  const bodyLength = blockLength - HEADING.length - 1;
  const body = Array.from(
    { length: Math.ceil(bodyLength / 100) + 1 },
    (_, index) => `R${index} `.padEnd(99, '.'),
  ).join('\n');
  return `${body.slice(0, bodyLength - 1)}.`;
}

// Output of 400 lines of 50 emoji each, past the cap in code points.
const ASTRAL_OUTPUT = Array.from(
  { length: 400 },
  (_, index) => `R${index} ${'📄'.repeat(50)}`,
).join('\n');

describe('researchIndexBlock', () => {
  // A `cut` row's block holds the heading, the output's leading lines and the pointer line, within the cap, and the
  // next line would not have fitted.
  // Breaks if empty output pins a bare heading, a block at the cap gains the pointer, a block past it is not cut, is
  // cut by UTF-16 units or past the cap, drops a line that fits, keeps other than the newest lines, or loses the
  // heading or the pointer.
  it.each<{
    case: string;
    output: string;
    expected: { kind: 'block'; block: string | null } | { kind: 'cut' };
  }>([
    {
      case: 'blank output',
      output: ' \n',
      expected: { kind: 'block', block: null },
    },
    {
      case: 'three lines',
      output: THREE_LINES,
      expected: {
        kind: 'block',
        block: `${HEADING}\n${THREE_LINES.trimEnd()}`,
      },
    },
    {
      case: 'a block of exactly the cap',
      output: outputForBlockOf(RESEARCH_INDEX_MAX_CHARS),
      expected: {
        kind: 'block',
        block: `${HEADING}\n${outputForBlockOf(RESEARCH_INDEX_MAX_CHARS)}`,
      },
    },
    {
      case: 'a block one character past the cap',
      output: outputForBlockOf(RESEARCH_INDEX_MAX_CHARS + 1),
      expected: { kind: 'cut' },
    },
    {
      case: 'a first line past the cap alone',
      output: `${'x'.repeat(RESEARCH_INDEX_MAX_CHARS)}\nR1 short`,
      expected: { kind: 'block', block: `${HEADING}\n${POINTER}` },
    },
    {
      case: 'astral characters past the cap',
      output: ASTRAL_OUTPUT,
      expected: { kind: 'cut' },
    },
  ])('researchIndexBlock_CapsTheBlock ($case)', ({ output, expected }) => {
    const block = researchIndexBlock('harness', output);

    if (expected.kind === 'block') {
      expect(block).toBe(expected.block);
      return;
    }
    const lines = output.trimEnd().split('\n');
    const blockLines = (block ?? '').split('\n');
    const kept = blockLines.slice(1, -1);
    expect({
      heading: blockLines[0],
      kept,
      pointer: blockLines[blockLines.length - 1],
      isWithinCap: codePoints(block ?? '') <= RESEARCH_INDEX_MAX_CHARS,
      nextLineFits:
        codePoints(block ?? '') + codePoints(lines[kept.length]) + 1 <=
        RESEARCH_INDEX_MAX_CHARS,
    }).toEqual({
      heading: HEADING,
      kept: lines.slice(0, kept.length),
      pointer: POINTER,
      isWithinCap: true,
      nextLineFits: false,
    });
  });
});
