import { describe, expect, it } from 'vitest';
import {
  drawnProblem,
  isOneColour,
  MAX_AREA,
  MAX_HEIGHT,
  MAX_WIDTH,
  partsOf,
  startWidthOf,
} from './picture-rules';

describe('startWidthOf', () => {
  it.each([
    { width: 669.6, expected: 670 },
    { width: MAX_WIDTH + 800, expected: MAX_WIDTH },
  ])('startWidthOf_StaysDrawable $width', ({ width, expected }) => {
    expect(startWidthOf(width)).toBe(expected);
  });
});

describe('drawnProblem', () => {
  const size = { width: 640, height: 300, brokenImages: [] as string[] };

  it.each([
    { case: 'content', drawn: size, says: null },
    { case: 'no height', drawn: { ...size, height: 1 }, says: 'draws nothing' },
    {
      case: 'the tallest taken',
      drawn: { ...size, height: MAX_HEIGHT },
      says: null,
    },
    {
      case: 'one pixel past it',
      drawn: { ...size, height: MAX_HEIGHT + 1 },
      says: `${MAX_HEIGHT + 1} px tall`,
    },
    {
      case: 'the widest taken',
      drawn: { ...size, width: MAX_WIDTH },
      says: null,
    },
    {
      case: 'one pixel wider',
      drawn: { ...size, width: MAX_WIDTH + 1 },
      says: `${MAX_WIDTH + 1} px wide`,
    },
    {
      case: 'the largest area',
      drawn: { ...size, width: MAX_AREA / 4000, height: 4000 },
      says: null,
    },
    {
      case: 'one row past it',
      drawn: { ...size, width: MAX_AREA / 4000, height: 4001 },
      says: `${MAX_AREA / 4000} by 4001 px`,
    },
    {
      case: 'an image that did not load',
      drawn: { ...size, brokenImages: ['/a/logo.png'] },
      says: '/a/logo.png',
    },
  ])('drawnProblem_NamesWhatIsWrong $case', ({ drawn, says }) => {
    const problem = drawnProblem(drawn);

    if (says === null) {
      expect(problem).toBeNull();
    } else {
      expect(problem).toContain(says);
    }
  });
});

describe('isOneColour', () => {
  it.each([
    { case: 'one colour', bytes: [1, 2, 3, 4, 1, 2, 3, 4], expected: true },
    {
      case: 'the last differs',
      bytes: [1, 2, 3, 4, 1, 2, 9, 4],
      expected: false,
    },
  ])('isOneColour_ComparesWholePixels $case', ({ bytes, expected }) => {
    expect(isOneColour(new Uint8Array(bytes))).toBe(expected);
  });
});

describe('partsOf', () => {
  it.each([
    { height: 1000, expected: [] },
    {
      height: 2101,
      expected: [
        { y: 0, height: 701 },
        { y: 701, height: 701 },
        { y: 1402, height: 699 },
      ],
    },
  ])('partsOf_CoversTheHeight $height', ({ height, expected }) => {
    expect(partsOf(height)).toEqual(expected);
  });
});
