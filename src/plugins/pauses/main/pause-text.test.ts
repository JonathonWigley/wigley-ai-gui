import { describe, expect, it } from 'vitest';
import { blockWhy, pauseLine, sleepWhy } from './pause-text';

it('calls no other computer a Mac', () => {
  expect(sleepWhy('windows')).toBe('the computer was asleep');
});

describe('pauseLine', () => {
  it.each([
    [
      'a reset later the same day',
      'usage limit reached\nmore of it',
      new Date(2026, 0, 5, 16, 5).getTime(),
      'Paused 15m 25s: a limit was reached ("usage limit reached"), which resets at 4:05 PM.',
    ],
    [
      'no reset',
      'spend limit reached',
      null,
      'Paused 15m 25s: a limit was reached ("spend limit reached").',
    ],
  ])('says why and when the limit lifts: %s', (_, message, resetsAt, line) => {
    const why = blockWhy({ reason: 'limit', message, resetsAt });

    expect(
      pauseLine(
        { reason: 'limit', why, startedAt: 1, ms: 925_400, resetsAt },
        new Date(2026, 0, 5, 9, 0).getTime(),
      ),
    ).toBe(line);
  });
});
