import { describe, expect, it } from 'vitest';
import { createSectionOrders } from './section-order';
import { fakeUiState } from './session-fakes';

describe('createSectionOrders', () => {
  // Breaks on a drop landing at the wrong place, a row not yet placed left out
  // of the saved order, an unshown row losing its place or another section's
  // order touched.
  it.each<{
    case: string;
    saved: Record<string, string[]>;
    rowId: string;
    index: number;
    shown: string[];
    after: string[];
  }>([
    {
      case: 'a first drop saves every shown row in its new place',
      saved: {},
      rowId: 'c',
      index: 0,
      shown: ['a', 'b', 'c'],
      after: ['c', 'a', 'b'],
    },
    {
      case: 'a drop past the last row lands at the end',
      saved: { m: ['a', 'b', 'c'] },
      rowId: 'a',
      index: 2,
      shown: ['a', 'b', 'c'],
      after: ['b', 'c', 'a'],
    },
    {
      case: 'an index past the list clamps to the end',
      saved: { m: ['a', 'b'] },
      rowId: 'a',
      index: 9,
      shown: ['a', 'b'],
      after: ['b', 'a'],
    },
    {
      case: 'a row not yet placed takes its drawn place',
      saved: { m: ['a', 'b'] },
      rowId: 'a',
      index: 1,
      shown: ['a', 'b', 'new'],
      after: ['b', 'a', 'new'],
    },
    {
      case: 'an unshown row keeps its place after the row it followed',
      saved: { m: ['gone', 'a', 'hidden', 'b'] },
      rowId: 'b',
      index: 0,
      shown: ['a', 'b'],
      after: ['gone', 'b', 'a', 'hidden'],
    },
  ])('sectionOrders_place: $case', ({ saved, rowId, index, shown, after }) => {
    const uiState = fakeUiState([
      ['section-orders', { ...saved, other: ['x'] }],
    ]);

    createSectionOrders(uiState).place('m', rowId, index, shown);

    expect(uiState.get('section-orders')).toEqual({ m: after, other: ['x'] });
    expect(createSectionOrders(uiState).orderOf('m')).toEqual(after);
  });

  // Breaks on an id of a row main still holds dropped, a gone id kept, or a
  // save when nothing dropped.
  it('sectionOrders_keepOnly_dropsOnlyIdsNotHeld', () => {
    const uiState = fakeUiState([
      ['section-orders', { m: ['a', 'gone', 'b'], other: ['x'] }],
    ]);
    const orders = createSectionOrders(uiState);

    orders.keepOnly((id) => id !== 'gone');
    expect(uiState.get('section-orders')).toEqual({
      m: ['a', 'b'],
      other: ['x'],
    });

    uiState.set('section-orders', 'untouched');
    orders.keepOnly((id) => id !== 'gone');
    expect(uiState.get('section-orders')).toBe('untouched');
  });

  it.each([
    { case: 'nothing saved', saved: undefined },
    { case: 'not a record', saved: ['a'] },
    { case: 'an entry of other values', saved: { m: ['a', 3] } },
  ])('sectionOrders_orderOf_readsBadSavesAsNoOrder: $case', ({ saved }) => {
    const uiState = fakeUiState(
      saved === undefined ? [] : [['section-orders', saved]],
    );

    expect(createSectionOrders(uiState).orderOf('m')).toEqual([]);
  });
});
