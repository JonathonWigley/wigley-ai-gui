import { describe, expect, it } from 'vitest';
import { readExplainLayout } from './read-explain-layout';

const part = () => null;

describe('readExplainLayout', () => {
  it.each([
    { module: {}, part: null, error: 'default export' },
    { module: { default: { footer: part } }, part: null, error: 'footer' },
    { module: { default: { lens: 3 } }, part: null, error: 'lens' },
    { module: { default: { lens: part } }, part: 'lens', error: null },
    { module: { default: { diagram: part } }, part: 'diagram', error: null },
  ] as const)(
    'readExplainLayout_Shapes_AcceptsOrNamesTheFirstBadKey $error $part',
    (row) => {
      const read = () => readExplainLayout(row.module, 'x');

      if (row.part === null) {
        expect(read).toThrow(row.error);
      } else {
        expect(read()[row.part]).toBe(part);
      }
    },
  );
});
