import { describe, expect, it } from 'vitest';
import type { KeyedSlotReader } from '../../../contracts/state';
import type { HeldRound } from '../../forms/contract';
import { ownsOpenForm } from './owns-open-form';

const ROUND: HeldRound = {
  roundId: 'round-1',
  presentIn: 'row-m',
  stop: 'before-user',
  heading: 'Pick a name',
  handedOffTurn: null,
};

function keyedReader<V>(values: Record<string, V>): KeyedSlotReader<V> {
  return {
    get: (key) => values[key],
    all: () => new Map(Object.entries(values)),
    on: () => ({ dispose: () => undefined }),
  };
}

describe('ownsOpenForm', () => {
  // Breaks if a held round or a close guard's refusal is missed, an empty held list counts, or another row's form
  // counts.
  it.each<{
    given: string;
    held: Record<string, readonly HeldRound[]>;
    refusalOf?: string;
    owns: boolean;
  }>([
    { given: 'no round and no refusal', held: {}, owns: false },
    { given: 'an empty held list', held: { 'row-w': [] }, owns: false },
    {
      given: 'a round held under the row',
      held: { 'row-w': [ROUND] },
      owns: true,
    },
    {
      given: 'a round held under another row',
      held: { 'row-x': [ROUND] },
      owns: false,
    },
    {
      given: "a close guard's refusal",
      held: {},
      refusalOf: 'row-w',
      owns: true,
    },
    {
      given: "a close guard's refusal of another row",
      held: {},
      refusalOf: 'row-x',
      owns: false,
    },
  ])('ownsOpenForm_HeldOrShown: $given', ({ held, refusalOf, owns }) => {
    expect(
      ownsOpenForm(
        keyedReader(held),
        {
          closeRefusal: (rowId) =>
            rowId === refusalOf ? 'Docs audit shows a form' : null,
        },
        'row-w',
      ),
    ).toBe(owns);
  });
});
