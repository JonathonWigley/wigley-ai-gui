import { describe, expect, it } from 'vitest';
import { matchesGlob } from './path-glob';

describe('matchesGlob', () => {
  it.each<{ name: string; pattern: string; path: string; expected: boolean }>(
    [
      {
        name: 'no wildcard, the same path',
        pattern: 'src/a.ts',
        path: 'src/a.ts',
        expected: true,
      },
      {
        name: 'no wildcard, a path below it',
        pattern: 'src',
        path: 'src/a.ts',
        expected: false,
      },
      {
        name: '** over zero segments',
        pattern: 'src/**/a.ts',
        path: 'src/a.ts',
        expected: true,
      },
      {
        name: '** over many segments',
        pattern: 'src/**',
        path: 'src/ui/deep/a.ts',
        expected: true,
      },
      {
        name: '** inside a segment acts as *',
        pattern: 'src/a**.ts',
        path: 'src/abc.ts',
        expected: true,
      },
      {
        name: '* stays inside one segment',
        pattern: 'src/*.ts',
        path: 'src/ui/a.ts',
        expected: false,
      },
      {
        name: '* backs up to match a later suffix',
        pattern: '**/*.test.ts',
        path: 'src/a.test.test.ts',
        expected: true,
      },
      {
        name: '? is one character other than /',
        pattern: 'src/?.ts',
        path: 'src/a.ts',
        expected: true,
      },
      {
        name: '? is not two characters',
        pattern: 'src/?.ts',
        path: 'src/ab.ts',
        expected: false,
      },
    ],
  )('$name', ({ pattern, path, expected }) => {
    expect(matchesGlob(pattern, path)).toBe(expected);
  });
});
