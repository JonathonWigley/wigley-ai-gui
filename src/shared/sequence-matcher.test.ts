import { describe, expect, it } from 'vitest';
import { matchSequences } from './sequence-matcher';

// Each case's opcodes and ratio are what Python's
// `difflib.SequenceMatcher(None, list(a), list(b), autojunk=False)` gives.
describe('matchSequences', () => {
  it.each([
    {
      a: 'qabxcd',
      b: 'abycdf',
      opcodes: [
        ['delete', 0, 1, 0, 0],
        ['equal', 1, 3, 0, 2],
        ['replace', 3, 4, 2, 3],
        ['equal', 4, 6, 3, 5],
        ['insert', 6, 6, 5, 6],
      ],
      ratio: 2 / 3,
    },
    { a: '', b: 'abc', opcodes: [['insert', 0, 0, 0, 3]], ratio: 0 },
    { a: 'abc', b: '', opcodes: [['delete', 0, 3, 0, 0]], ratio: 0 },
    { a: '', b: '', opcodes: [], ratio: 1 },
    {
      a: 'abab',
      b: 'baba',
      opcodes: [
        ['insert', 0, 0, 0, 1],
        ['equal', 0, 3, 1, 4],
        ['delete', 3, 4, 4, 4],
      ],
      ratio: 0.75,
    },
    {
      a: 'aaaa',
      b: 'aa',
      opcodes: [
        ['equal', 0, 2, 0, 2],
        ['delete', 2, 4, 2, 2],
      ],
      ratio: 2 / 3,
    },
  ])('matchSequences_MatchesDifflib: $a to $b', ({ a, b, opcodes, ratio }) => {
    const match = matchSequences([...a], [...b]);

    expect(match.opcodes).toEqual(opcodes);
    expect(match.ratio).toBeCloseTo(ratio);
  });
});
