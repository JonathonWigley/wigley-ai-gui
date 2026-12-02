import { describe, expect, it } from 'vitest';
import type { RowActivitySource } from '../../sessions/contract';
import { topActivity } from './top-activity';

function source(
  sourceId: string,
  word: string,
  rank: number,
): RowActivitySource {
  return { sourceId, activity: { word, tone: 'idle', rank } };
}

describe('topActivity', () => {
  // Breaks if a lower rank set later wins, a tie keeps the earlier source, or no source reads as an activity.
  it.each<{ given: string; sources: RowActivitySource[]; word: string | null }>(
    [
      { given: 'no source', sources: [], word: null },
      {
        given: 'a lower rank set later',
        sources: [source('managers', 'at manager', 25), source('chat', 'working', 20)],
        word: 'at manager',
      },
      {
        given: 'sources tied at the top rank',
        sources: [
          source('a', 'error', 30),
          source('b', 'stuck', 30),
          source('c', 'working', 20),
        ],
        word: 'stuck',
      },
    ],
  )('topActivity_HighestRankLaterWinsATie: $given', ({ sources, word }) => {
    expect(topActivity(sources)?.word ?? null).toBe(word);
  });
});
