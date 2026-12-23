import { describe, expect, it } from 'vitest';
import type { OpenFile } from '../../../contracts/process-inspector';
import { taskShellOf } from './task-shell';

const OUTPUT_PATH = '/tmp/claude-501/proj/tasks/b1x2.output';

function stdoutOf(pid: number, overrides: Partial<OpenFile> = {}): OpenFile {
  return { pid, fd: 1, kind: 'regularFile', name: OUTPUT_PATH, ...overrides };
}

const TOP_DOWN_PIDS = [20, 25, 30, 40];

describe('taskShellOf', () => {
  it.each([
    {
      case: 'the shell over its child',
      files: [stdoutOf(40), stdoutOf(30), stdoutOf(20)],
      expected: { rootPid: 20, outputPath: OUTPUT_PATH },
    },
    {
      case: 'the shell over an inner process listed first',
      files: [stdoutOf(40), stdoutOf(20)],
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
    expect(taskShellOf('b1x2', files, TOP_DOWN_PIDS)).toEqual(expected);
  });
});
