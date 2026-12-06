import { describe, expect, it } from 'vitest';
import { WORKER_RULES, workerRulesBlock } from './worker-rules';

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

describe('WORKER_RULES', () => {
  // Breaks if the node is read through another command, or an unknown domain keeps a stale block instead of none.
  it('WORKER_RULES_ReadsShowForTheNode', () => {
    expect({
      program: WORKER_RULES.program,
      args: WORKER_RULES.args('tiki-smash'),
      unknownDomainExit: WORKER_RULES.unknownDomainExit,
      block: WORKER_RULES.block('tiki-smash', `${FIRST_RULE}\n`),
    }).toEqual({
      program: 'decision',
      args: ['worker-rules', 'tiki-smash', '--show'],
      unknownDomainExit: 2,
      block: `Rules from tiki-smash:\n${FIRST_RULE}`,
    });
  });
});
