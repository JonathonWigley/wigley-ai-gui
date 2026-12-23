import { describe, expect, it } from 'vitest';
import type { ProcessResult } from '../../../contracts/processes';
import { FakeProcesses } from '../../../shared/fake-processes';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { readSpendCommand } from './spend-command';
import { spendReportFixture } from './spend-line-fixture';

const REPORT = spendReportFixture(1_000);
const STDOUT = JSON.stringify({ schema: 1, ...REPORT });

function result(overrides: Partial<ProcessResult>): ProcessResult {
  return {
    code: 0,
    stdout: STDOUT,
    stderr: '',
    timedOut: false,
    ...overrides,
  } as ProcessResult;
}

function read(answer: ProcessResult) {
  const processes = new FakeProcesses();
  processes.script('/home/me/bin/cost', ['--json'], answer);
  return readSpendCommand(
    { processes, paths: posixPaths, homeDir: '/home/me' },
    '~/bin/cost',
    ['--json'],
  );
}

describe('readSpendCommand', () => {
  it('readSpendCommand_TildeCommand_RunsUnderHomeAndReadsTheReport', async () => {
    await expect(read(result({}))).resolves.toEqual(REPORT);
  });

  it.each([
    {
      case: 'FailureGivesItsLastStderrLine',
      answer: { code: 1, stderr: 'warning: x\ncost: no host\n' },
      names: /^cost: no host$/,
    },
    {
      case: 'SilentFailureNamesTheCode',
      answer: { code: 3 },
      names: /cost exited with code 3/,
    },
    {
      case: 'TimeoutWinsOverItsExit',
      answer: { code: null, timedOut: true, stderr: 'killed' },
      names: /timed out/,
    },
    {
      case: 'CutOutputSaysItIsTooLong',
      answer: { stdout: '{"schema": 1', truncated: true },
      names: /more than 1 MB/,
    },
    {
      case: 'LongStderrLineIsClipped',
      answer: { code: 1, stderr: 'x'.repeat(5_000) },
      names: /^x{300}$/,
    },
  ])('readSpendCommand_$case', async ({ answer, names }) => {
    await expect(
      read(result(answer as Partial<ProcessResult>)),
    ).rejects.toThrow(names);
  });
});
