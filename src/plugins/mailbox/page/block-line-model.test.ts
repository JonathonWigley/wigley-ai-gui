import { describe, expect, it } from 'vitest';
import type { TurnBlock } from '../../../contracts/agent';
import { blockInput } from './block-line-model';

const NOW = new Date(2026, 11, 9, 20, 0).getTime();
const FOUR_AM = new Date(2026, 11, 10, 4, 0).getTime();

describe('blockInput', () => {
  it.each<{
    block: Pick<TurnBlock, 'reason' | 'resetsAt'>;
    waiting: number;
    expected: { text: string; short: string; tone: string };
  }>([
    {
      block: { reason: 'limit', resetsAt: FOUR_AM },
      waiting: 2,
      expected: {
        text: 'Resets Dec 10, 4:00 AM · 2 messages waiting',
        short: 'Limit resets Dec 10, 4:00 AM',
        tone: 'warning',
      },
    },
    {
      block: { reason: 'limit', resetsAt: NOW + 60_000 },
      waiting: 1,
      expected: {
        text: 'Resets 8:01 PM · 1 message waiting',
        short: 'Limit resets 8:01 PM',
        tone: 'warning',
      },
    },
    {
      block: { reason: 'limit', resetsAt: NOW + 60_000 },
      waiting: 0,
      expected: {
        text: 'Resets 8:01 PM',
        short: 'Limit resets 8:01 PM',
        tone: 'warning',
      },
    },
    {
      block: { reason: 'limit', resetsAt: null },
      waiting: 2,
      expected: {
        text: 'Limit reached · send a message to try again',
        short: 'Limit reached',
        tone: 'attention',
      },
    },
    {
      block: { reason: 'contextFull', resetsAt: null },
      waiting: 2,
      expected: {
        text: 'Context full · compact or clear to go on',
        short: 'Context full',
        tone: 'attention',
      },
    },
    {
      block: { reason: 'signIn', resetsAt: null },
      waiting: 0,
      expected: {
        text: 'Signed out · sign in to go on',
        short: 'Signed out',
        tone: 'attention',
      },
    },
  ])(
    '$block.reason, $waiting waiting → $expected.text',
    ({ block, waiting, expected }) => {
      expect(blockInput({ message: 'x', ...block }, waiting, NOW)).toEqual(
        expected,
      );
    },
  );
});
