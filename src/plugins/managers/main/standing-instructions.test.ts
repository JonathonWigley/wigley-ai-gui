import { describe, expect, it } from 'vitest';
import {
  BEYOND_STANDING,
  PASSED_DOWN_BEYOND_STANDING,
} from './decisions-beyond-standing';
import type { DomainBlockSource } from './domain-blocks';
import {
  PASSED_DOWN_INSTRUCTIONS,
  STANDING_INSTRUCTIONS,
  standingBlock,
} from './standing-instructions';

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

describe('decision sources', () => {
  // Breaks if an ancestor is read without `--passed-down`, an owned node without `--own`, a standing read takes other
  // kinds or a beyond read takes `process` ones (so a record shows twice), ids lose their domain, a source counts no
  // unpinned records, or a source heads its block wrongly.
  it.each<{
    case: string;
    source: DomainBlockSource;
    args: string[];
    heading: string;
  }>([
    {
      case: 'standing, owned',
      source: STANDING_INSTRUCTIONS,
      args: [
        'show',
        'managers',
        '--own',
        '--kind',
        'process',
        '--brief',
        '--qualified',
      ],
      heading: 'Standing instructions',
    },
    {
      case: 'standing, passed down',
      source: PASSED_DOWN_INSTRUCTIONS,
      args: [
        'show',
        'managers',
        '--own',
        '--passed-down',
        '--kind',
        'process',
        '--brief',
        '--qualified',
      ],
      heading: 'Standing instructions',
    },
    {
      case: 'beyond standing, owned',
      source: BEYOND_STANDING,
      args: [
        'show',
        'managers',
        '--own',
        '--not-kind',
        'process',
        '--brief',
        '--qualified',
      ],
      heading: 'Pinned and open decisions',
    },
    {
      case: 'beyond standing, passed down',
      source: PASSED_DOWN_BEYOND_STANDING,
      args: [
        'show',
        'managers',
        '--own',
        '--passed-down',
        '--not-kind',
        'process',
        '--brief',
        '--qualified',
      ],
      heading: 'Pinned and open decisions',
    },
  ])('sources_ArgsAndHeading ($case)', ({ source, args, heading }) => {
    expect({
      program: source.program,
      args: source.args('managers'),
      everyRecordFlag: source.everyRecordFlag,
      block: source.block('managers', `${PUSH_LINE}\n`),
    }).toEqual({
      program: 'decision',
      args,
      everyRecordFlag: '--unpinned',
      block: `${heading} (managers)\n${PUSH_LINE}`,
    });
  });
});
