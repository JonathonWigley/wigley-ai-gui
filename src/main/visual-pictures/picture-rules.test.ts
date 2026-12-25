import { describe, expect, it } from 'vitest';
import {
  drawnProblem,
  isOneColour,
  MAX_HEIGHT,
  partsOf,
} from './picture-rules';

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
