import { describe, expect, it } from 'vitest';
import type { OpenFile } from '../../../contracts/process-inspector';
import type { ProcessSample } from '../../../contracts/system-stats';
import { descendantsOf, taskShellOf } from './task-shell';

const OUTPUT_PATH = '/tmp/claude-501/proj/tasks/b1x2.output';

function sampled(pid: number, ppid: number): ProcessSample {
  return {
    pid,
    ppid,
    name: 'zsh',
    path: '/bin/zsh',
    cpuTimeMs: 0,
    rssBytes: 0,
    gpuTimeNs: null,
  };
}

function stdoutOf(pid: number, overrides: Partial<OpenFile> = {}): OpenFile {
  return { pid, fd: 1, kind: 'regularFile', name: OUTPUT_PATH, ...overrides };
}

const PROCESSES = [
  sampled(40, 30),
  sampled(30, 20),
  sampled(20, 10),
  sampled(25, 10),
  sampled(50, 1),
];

describe('taskShellOf', () => {
  it.each([
    {
      case: 'the shell over its child',
      files: [stdoutOf(40), stdoutOf(30), stdoutOf(20)],
      expected: { rootPid: 20, outputPath: OUTPUT_PATH },
    },
    {
      case: "another task's file",
      files: [stdoutOf(20, { name: '/tmp/claude-501/proj/tasks/b9.output' })],
      expected: null,
    },
    {
      case: 'a socket',
      files: [stdoutOf(20, { kind: 'unixSocket', name: '->0x1f' })],
      expected: null,
    },
    {
      case: 'the output file on another descriptor',
      files: [stdoutOf(20, { fd: 0 })],
      expected: null,
    },
  ])('taskShellOf_OpenFiles_FindsTheShell ($case)', ({ files, expected }) => {
    expect(taskShellOf('b1x2', files, PROCESSES)).toEqual(expected);
  });
});

describe('descendantsOf', () => {
  it('descendantsOf_ProcessesTwoLevelsDown_ListsThemWithoutTheRootOrOthers', () => {
    const descendants = descendantsOf(20, PROCESSES);

    expect([...descendants].sort((a, b) => a - b)).toEqual([30, 40]);
  });
});
