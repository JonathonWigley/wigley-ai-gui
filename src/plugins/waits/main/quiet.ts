import type { ProcessSample } from '../../../contracts/system-stats';

const CANDIDATE_INTERVALS = 3;

export interface QuietSpell {
  reading: string;
  intervals: number;
  isTested: boolean;
}

export function readingOf(
  tree: readonly ProcessSample[],
  outputAt: number | null,
): string {
  const cpuTimes = [...tree]
    .sort((left, right) => left.pid - right.pid)
    .map((process) => [process.pid, process.cpuTimeMs]);
  return JSON.stringify({ cpuTimes, outputAt });
}

export function withReading(
  spell: QuietSpell | null,
  reading: string,
): QuietSpell {
  return spell?.reading === reading
    ? { ...spell, intervals: spell.intervals + 1 }
    : { reading, intervals: 0, isTested: false };
}

export function isCandidate(spell: QuietSpell): boolean {
  return spell.intervals >= CANDIDATE_INTERVALS && !spell.isTested;
}
