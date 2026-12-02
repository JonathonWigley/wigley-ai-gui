import { describe, expect, it } from 'vitest';
import type { RowActivitySource } from '../../sessions/contract';
import { managerFoot } from './manager-foot';

function source(
  sourceId: string,
  word: string,
  rank: number,
): RowActivitySource {
  return { sourceId, activity: { word, tone: 'idle', rank } };
}

describe('managerFoot', () => {
  it.each<{
    given: string;
    workers: Record<string, readonly RowActivitySource[]>;
    text: string;
    states: { word: string; count: number }[];
  }>([
    {
      given: 'no workers',
      workers: {},
      text: '0 workers',
      states: [],
    },
    {
      given: 'one worker with no activity',
      workers: { w1: [] },
      text: '1 worker',
      states: [],
    },
    {
      given: 'needs you, working and none',
      workers: {
        w1: [source('chat', 'working', 20)],
        w2: [source('forms', 'needs you', 40)],
        w3: [],
      },
      text: '3 workers · 1 needs you · 1 working',
      states: [
        { word: 'needs you', count: 1 },
        { word: 'working', count: 1 },
      ],
    },
    {
      given: 'two words at one rank',
      workers: {
        w1: [source('b', 'waiting', 12)],
        w2: [source('a', 'done', 12)],
        w3: [source('b', 'waiting', 12)],
      },
      text: '3 workers · 1 done · 2 waiting',
      states: [
        { word: 'done', count: 1 },
        { word: 'waiting', count: 2 },
      ],
    },
    {
      given: 'a worker whose sources tie at the top rank',
      workers: {
        w1: [
          source('a', 'error', 30),
          source('b', 'stuck', 30),
          source('c', 'working', 20),
        ],
      },
      text: '1 worker · 1 stuck',
      states: [{ word: 'stuck', count: 1 }],
    },
    {
      given: 'at manager over working',
      workers: {
        w1: [source('chat', 'working', 20), source('managers', 'at manager', 25)],
        w2: [source('chat', 'working', 20)],
      },
      text: '2 workers · 1 at manager · 1 working',
      states: [
        { word: 'at manager', count: 1 },
        { word: 'working', count: 1 },
      ],
    },
  ])(
    'managerFoot_RollsUpWorkerStates: $given',
    ({ workers, text, states }) => {
      const foot = managerFoot(
        Object.keys(workers),
        (rowId) => workers[rowId] ?? [],
      );

      expect({ text: foot.text, states: foot.states }).toEqual({
        text,
        states,
      });
    },
  );
});
