import { describe, expect, it } from 'vitest';
import type { ProcessSample } from '../../../contracts/system-stats';
import { isCandidate, readingOf, withReading, type QuietSpell } from './quiet';

function sample(pid: number, cpuTimeMs: number): ProcessSample {
  return {
    pid,
    ppid: 1,
    name: 'cat',
    path: '/bin/cat',
    cpuTimeMs,
    rssBytes: 1024,
    gpuTimeNs: null,
  };
}

const TREE = [sample(41, 7), sample(42, 9)];
const QUIET = readingOf(TREE, 500);

function spellOf(...readings: string[]): QuietSpell {
  const [first, ...rest] = readings;
  return rest.reduce(withReading, withReading(null, first));
}

describe('isCandidate', () => {
  it.each([
    { name: 'two equal readings after the first', equal: 2, expected: false },
    { name: 'three equal readings after the first', equal: 3, expected: true },
  ])('answers $expected for $name', ({ equal, expected }) => {
    const readings = Array.from({ length: equal + 1 }, () => QUIET);

    expect(isCandidate(spellOf(...readings))).toBe(expected);
  });

  it('answers false for a tested spell that stays quiet', () => {
    const tested = { ...spellOf(QUIET, QUIET, QUIET, QUIET), isTested: true };

    expect(isCandidate(withReading(tested, QUIET))).toBe(false);
  });
});

describe('withReading', () => {
  it.each([
    {
      name: 'a changed CPU time',
      reading: readingOf([sample(41, 7), sample(42, 10)], 500),
    },
    {
      name: 'a new pid',
      reading: readingOf([sample(41, 7), sample(43, 9)], 500),
    },
    { name: 'a new output time', reading: readingOf(TREE, 501) },
  ])('starts over on $name', ({ reading }) => {
    const tested = { ...spellOf(QUIET, QUIET, QUIET, QUIET), isTested: true };

    expect(withReading(tested, reading)).toEqual({
      reading,
      intervals: 0,
      isTested: false,
    });
  });
});

describe('readingOf', () => {
  it('reads the same for the same processes listed in another order', () => {
    expect(readingOf([...TREE].reverse(), 500)).toBe(QUIET);
  });
});
