import { describe, expect, it } from 'vitest';
import { cutToCodePoints } from './cut-to-code-points';

// Breaks: an off-by-one at `max`, a cut counted in UTF-16 units that splits a
// surrogate pair, or a cut text missing its `…`.
describe('cutToCodePoints', () => {
  it.each([
    { case: 'shorter than max', text: 'abc', max: 5, cut: 'abc' },
    { case: 'exactly max', text: 'abcde', max: 5, cut: 'abcde' },
    { case: 'one past max', text: 'abcdef', max: 5, cut: 'abcd…' },
    { case: 'astral code points', text: '😀😁😂😃', max: 3, cut: '😀😁…' },
    { case: 'max of one', text: 'abc', max: 1, cut: '…' },
  ])('$case', ({ text, max, cut }) => {
    expect(cutToCodePoints(text, max)).toBe(cut);
  });
});
