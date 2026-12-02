import { describe, expect, it } from 'vitest';
import { readFactoryLayout } from './read-layout';

const taskRow = () => ({}) as HTMLElement;

describe('readFactoryLayout', () => {
  it.each([
    { case: 'no default export', module: {}, throws: 'default export' },
    {
      case: 'a key that is no part',
      module: { default: { rows: {} } },
      throws: 'rows is not a layout part',
    },
    {
      case: 'the old contract evidence part',
      module: { default: { evidence: taskRow } },
      throws: 'evidence is not a layout part',
    },
    {
      case: 'a part that is not a function',
      module: { default: { taskRow: 1 } },
      throws: 'taskRow is not a function',
    },
    {
      case: 'one row part',
      module: { default: { taskRow } },
      throws: null,
    },
  ])('reads $case', ({ module, throws }) => {
    if (throws === null) {
      expect(readFactoryLayout(module, 'mine').taskRow).toBe(taskRow);
    } else {
      expect(() => readFactoryLayout(module, 'mine')).toThrow(throws);
    }
  });
});
