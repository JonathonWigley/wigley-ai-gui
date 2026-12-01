import { describe, expect, it } from 'vitest';
import { readLabelsLayout } from './read-layout';

const exampleRow = () => ({}) as HTMLElement;

describe('readLabelsLayout', () => {
  it.each([
    { case: 'no default export', module: {}, throws: 'default export' },
    {
      case: 'a key that is no part',
      module: { default: { cards: {} } },
      throws: 'cards is not a layout part',
    },
    {
      case: 'a part that is not a function',
      module: { default: { exampleRow: 1 } },
      throws: 'exampleRow is not a function',
    },
    {
      case: 'one row part',
      module: { default: { exampleRow } },
      throws: null,
    },
  ])('reads $case', ({ module, throws }) => {
    if (throws === null) {
      expect(readLabelsLayout(module, 'mine').exampleRow).toBe(exampleRow);
    } else {
      expect(() => readLabelsLayout(module, 'mine')).toThrow(throws);
    }
  });
});
