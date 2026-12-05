import { describe, expect, it } from 'vitest';
import { standingBlock } from './standing-instructions';

const PUSH_LINE =
  'D32 [push] Push only when the user asks — why: pushes reach the team — user 2026-12-01';
const MERGE_LINE =
  'D33 [merge] Merge feature branches with --no-ff — why: keeps the history — user 2026-12-02 (until 2026-12-31)';
const TWO_LINES = `${PUSH_LINE}\n${MERGE_LINE}\n`;
const HARNESS_BLOCK = `Standing instructions (harness)\n${PUSH_LINE}\n${MERGE_LINE}`;

describe('standingBlock', () => {
  // Breaks if the heading loses its domain, the output is reworded or keeps its trailing newline, or an empty read
  // pins a bare heading.
  it.each<{ case: string; output: string; block: string | null }>([
    {
      case: 'two lines',
      output: `${PUSH_LINE}\n${MERGE_LINE}`,
      block: HARNESS_BLOCK,
    },
    {
      case: 'a trailing newline is trimmed',
      output: TWO_LINES,
      block: HARNESS_BLOCK,
    },
    { case: 'empty output', output: '', block: null },
    { case: 'whitespace output', output: ' \n\n', block: null },
    {
      case: 'an until ending kept verbatim',
      output: `${MERGE_LINE}\n`,
      block: `Standing instructions (harness)\n${MERGE_LINE}`,
    },
  ])('standingBlock_HeadingThenOutput ($case)', ({ output, block }) => {
    expect(standingBlock('harness', output)).toBe(block);
  });
});
