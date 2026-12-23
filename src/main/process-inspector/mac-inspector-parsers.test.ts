import { describe, expect, it } from 'vitest';
import { parseMainThreadCall, parseOpenFiles } from './mac-inspector-parsers';

const MAIN_THREAD =
  '    10 Thread_178205322   DispatchQueue_1: com.apple.main-thread  (serial)';

function callGraph(...frames: string[]): string {
  return [
    'Call graph:',
    MAIN_THREAD,
    ...frames,
    '',
    'Total number in stack (recursive counted multiple, when >=5):',
  ].join('\n');
}

describe('mac-inspector-parsers', () => {
  it.each([
    { type: 'unix', name: '->0xa787aca0dcc4df2b', kind: 'unixSocket' },
    { type: 'PIPE', name: '->0x5c1e7a2b9d0f4e11', kind: 'pipe' },
    { type: 'FIFO', name: '/work/status.fifo', kind: 'pipe' },
    { type: 'REG', name: '/work/out file.log', kind: 'regularFile' },
    { type: 'DIR', name: '/work', kind: 'folder' },
    { type: 'CHR', name: '/dev/null', kind: 'nullDevice' },
    { type: 'CHR', name: '/dev/ttys001', kind: 'other' },
    { type: 'KQUEUE', name: 'count=0, state=0xa', kind: 'other' },
  ])('parseOpenFiles_$type_$name_Reads$kind', ({ type, name, kind }) => {
    expect(parseOpenFiles(`p41\nf3\nt${type}\nn${name}\n`)).toEqual([
      { pid: 41, fd: 3, kind, name },
    ]);
  });

  it('parseOpenFiles_TwoPids_GivesEachFileItsPid', () => {
    const stdout = [
      'p41',
      'f0',
      'tunix',
      'n->0xa787aca0dcc4df2b',
      'f1',
      'tREG',
      'n/work/out.log',
      'p42',
      'f0',
      'tPIPE',
      'n->0x5c1e7a2b9d0f4e11',
      '',
    ].join('\n');

    expect(parseOpenFiles(stdout)).toEqual([
      { pid: 41, fd: 0, kind: 'unixSocket', name: '->0xa787aca0dcc4df2b' },
      { pid: 41, fd: 1, kind: 'regularFile', name: '/work/out.log' },
      { pid: 42, fd: 0, kind: 'pipe', name: '->0x5c1e7a2b9d0f4e11' },
    ]);
  });

  it.each([
    {
      given: 'ACatOnASocket',
      stdout: callGraph(
        '      10 start  (in dyld) + 6992  [0x18c6754e4]',
        '        10 ???  (in cat)  load address 0x102ae8000 + 0x738  [0x102ae8738]',
        '          10 read  (in libsystem_kernel.dylib) + 8  [0x18c9fe7fc]',
      ),
      call: 'read',
    },
    {
      given: 'ACatOnANamedPipe',
      stdout: callGraph(
        '      10 start  (in dyld) + 6992  [0x18c6754e4]',
        '        10 ???  (in cat)  load address 0x102ae8000 + 0x738  [0x102ae8738]',
        '          10 open  (in libsystem_kernel.dylib) + 64  [0x18ca088f0]',
        '            10 __open  (in libsystem_kernel.dylib) + 8  [0x18c9fd694]',
      ),
      call: 'open',
    },
    {
      given: 'ASleep',
      stdout: callGraph(
        '    + 10 start  (in dyld) + 6992  [0x18c6754e4]',
        '    +   10 nanosleep  (in libsystem_c.dylib) + 220  [0x18c8e1b14]',
        '    +     10 __semwait_signal  (in libsystem_kernel.dylib) + 8  [0x18ca00a1c]',
      ),
      call: 'semwait_signal',
    },
    {
      given: 'ANocancelRead',
      stdout: callGraph(
        '      10 __read_nocancel  (in libsystem_kernel.dylib) + 8  [0x18c9fe7fc]',
      ),
      call: 'read',
    },
    {
      given: 'ASecondThread',
      stdout: callGraph(
        '      10 read  (in libsystem_kernel.dylib) + 8  [0x18c9fe7fc]',
        '    10 Thread_178205323',
        '      10 __workq_kernreturn  (in libsystem_kernel.dylib) + 8  [0x18c9ff8b0]',
      ),
      call: 'read',
    },
    {
      given: 'ASplitGraph',
      stdout: callGraph(
        '      10 start  (in dyld) + 6992  [0x18c6754e4]',
        '        + 7 read  (in libsystem_kernel.dylib) + 8  [0x18c9fe7fc]',
        '        + 3 write  (in libsystem_kernel.dylib) + 8  [0x18c9fe9a0]',
      ),
      call: null,
    },
    { given: 'AnEmptyText', stdout: '', call: null },
  ])('parseMainThreadCall_$given_Answers$call', ({ stdout, call }) => {
    expect(parseMainThreadCall(stdout)).toBe(call);
  });
});
