import { describe, expect, it } from 'vitest';
import { workerRulesBlock } from './worker-rules';

const FIRST_RULE = '1. Send every form with ask_round.';
const SECOND_RULE = '2. Never post to a closed predecessor manager row.';

describe('workerRulesBlock', () => {
  // Breaks if a node loses its heading, the output keeps its trailing newline, or an empty file pins a bare heading.
  it.each<{ case: string; output: string; block: string | null }>([
    {
      case: 'the stored form, one final newline',
      output: `${FIRST_RULE}\n${SECOND_RULE}\n`,
      block: `Rules from n:\n${FIRST_RULE}\n${SECOND_RULE}`,
    },
    {
      case: 'trailing newlines trimmed',
      output: `${FIRST_RULE}\n\n\n`,
      block: `Rules from n:\n${FIRST_RULE}`,
    },
    { case: 'empty output', output: '', block: null },
    { case: 'whitespace output', output: ' \n\t\n', block: null },
  ])('workerRulesBlock_HeadingThenOutput ($case)', ({ output, block }) => {
    expect(workerRulesBlock('n', output)).toBe(block);
  });
});
