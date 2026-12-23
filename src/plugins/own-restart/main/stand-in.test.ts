import { describe, expect, it, vi } from 'vitest';
import type { ProgramName } from '../../../contracts/platform';
import { FakeProcesses } from '../../../shared/fake-processes';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { withStandInCarryOver, writeStandIn } from './stand-in';

const SCRIPT = '/home/dev/own-restart-fixture/carry-over';
const REAL = { command: '/bin/carry-over', args: [] };
const PYTHON = { command: 'py', args: ['-3'] };
const STAND_IN = { command: 'py', args: ['-3', SCRIPT] };

describe('withStandInCarryOver', () => {
  it.each<{
    given: string;
    name: ProgramName;
    prefersReal: boolean;
    real: typeof REAL | null;
    python: typeof PYTHON | null;
    expected: { command: string; args: string[] } | null;
  }>([
    {
      given: 'a real one not preferred',
      name: 'carry-over',
      prefersReal: false,
      real: REAL,
      python: PYTHON,
      expected: STAND_IN,
    },
    {
      given: 'a preferred real one',
      name: 'carry-over',
      prefersReal: true,
      real: REAL,
      python: PYTHON,
      expected: REAL,
    },
    {
      given: 'no real one',
      name: 'carry-over',
      prefersReal: true,
      real: null,
      python: PYTHON,
      expected: STAND_IN,
    },
    {
      given: 'no Python',
      name: 'carry-over',
      prefersReal: false,
      real: REAL,
      python: null,
      expected: null,
    },
    {
      given: 'another program',
      name: 'intake',
      prefersReal: false,
      real: REAL,
      python: PYTHON,
      expected: { command: 'intake', args: [] },
    },
  ])(
    'withStandInCarryOver_Resolve_PicksTheProgram: $given',
    async ({ name, prefersReal, real, python, expected }) => {
      const processes = new FakeProcesses();
      processes.scriptProgram('carry-over', real);
      processes.scriptProgram('python', python);
      const wrapped = withStandInCarryOver(
        processes,
        Promise.resolve(SCRIPT),
        () => prefersReal,
      );

      expect(await wrapped.resolveProgram(name)).toEqual(expected);
    },
  );
});

describe('writeStandIn', () => {
  it('writeStandIn_Home_WritesUnderIt', async () => {
    const files = createMemoryFiles();
    const write = vi.spyOn(files, 'write');

    const path = await writeStandIn({ files, paths: posixPaths }, '/home');

    expect(path).toBe(SCRIPT);
    expect(write.mock.calls.map(([written]) => written)).toEqual([SCRIPT]);
  });
});
