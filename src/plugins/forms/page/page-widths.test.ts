import { describe, expect, it } from 'vitest';
import { pageWidthsOf } from './page-widths';

describe('pageWidthsOf', () => {
  it.each([
    {
      case: 'a wide window, each cap in force',
      parts: { column: 1392, inset: 26, cardCap: 622, proseCap: 670 },
      expected: { reading: 596, readingBesideWide: 670, wide: 1366 },
    },
    {
      case: 'a column narrower than both caps',
      parts: { column: 500, inset: 26, cardCap: 622, proseCap: 670 },
      expected: { reading: 474, readingBesideWide: 474, wide: 474 },
    },
    {
      case: 'no prose to go by',
      parts: { column: 1392, inset: 26, cardCap: 622, proseCap: Infinity },
      expected: null,
    },
  ])('pageWidthsOf_TakesTheNarrowestCap $case', ({ parts, expected }) => {
    expect(pageWidthsOf(parts)).toEqual(expected);
  });
});
