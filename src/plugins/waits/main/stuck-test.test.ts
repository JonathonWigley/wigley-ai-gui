import { describe, expect, it } from 'vitest';
import type {
  OpenFile,
  OpenFileKind,
  ProcessInspector,
} from '../../../contracts/process-inspector';
import type { ProcessSample } from '../../../contracts/system-stats';
import { stuckCauseOf, treeOf, type StuckCause } from './stuck-test';

const SHELL = 10;
const SHELL_SOCKET = '->0xa787aca0dcc4df2b';

interface Probed {
  pid: number;
  ppid: number;
  name: string;
  files: OpenFile[];
  call: string | null;
  pipe: string | null;
}

function file(
  pid: number,
  fd: number,
  kind: OpenFileKind,
  name: string,
): OpenFile {
  return { pid, fd, kind, name };
}

function onShellSocket(pid: number): OpenFile {
  return file(pid, 0, 'unixSocket', SHELL_SOCKET);
}

function onPipe(pid: number): OpenFile {
  return file(pid, 0, 'pipe', '->0x51f0c2');
}

function child(
  pid: number,
  name: string,
  call: string | null,
  files: OpenFile[] = [onShellSocket(pid)],
  pipe: string | null = null,
): Probed {
  return { pid, ppid: SHELL, name, files, call, pipe };
}

const shell: Probed = {
  pid: SHELL,
  ppid: 1,
  name: 'zsh',
  files: [onShellSocket(SHELL)],
  call: 'sigsuspend',
  pipe: null,
};

function sampleOf({ pid, ppid, name }: Probed): ProcessSample {
  return {
    pid,
    ppid,
    name,
    path: `/bin/${name}`,
    cpuTimeMs: 3,
    rssBytes: 1024,
    gpuTimeNs: null,
  };
}

function inspectorOf(probed: readonly Probed[]): ProcessInspector {
  const byPid = (pid: number) => probed.find((one) => one.pid === pid);
  return {
    async openFiles(pids, lastFd) {
      return pids
        .flatMap((pid) => byPid(pid)?.files ?? [])
        .filter((one) => one.fd <= lastFd);
    },
    async mainThreadCall(pid) {
      return byPid(pid)?.call ?? null;
    },
    async pipeMetByGrep(pid) {
      return byPid(pid)?.pipe ?? null;
    },
  };
}

function reading(program: string): StuckCause {
  return { how: 'reading', program };
}

const stuckCat = child(11, 'cat', 'read');

describe('stuckCauseOf', () => {
  it.each<{ name: string; probed: Probed[]; expected: StuckCause | null }>([
    {
      name: 'cat reading the shell socket',
      probed: [shell, stuckCat],
      expected: reading('cat'),
    },
    {
      name: 'eza with a folder and /dev/null open and files on 1 and 2',
      probed: [
        shell,
        child(11, 'eza', 'read', [
          onShellSocket(11),
          file(11, 1, 'regularFile', '/tmp/task.output'),
          file(11, 2, 'regularFile', '/tmp/task.output'),
          file(11, 3, 'folder', '/tmp/project'),
          file(11, 4, 'nullDevice', '/dev/null'),
        ]),
      ],
      expected: reading('eza'),
    },
    {
      name: 'python3 reading the shell socket',
      probed: [shell, child(11, 'python3', 'read')],
      expected: reading('python3'),
    },
    {
      name: 'a shell with no child and /dev/null at 10',
      probed: [
        {
          ...shell,
          call: 'read',
          files: [
            onShellSocket(SHELL),
            file(SHELL, 10, 'nullDevice', '/dev/null'),
          ],
        },
      ],
      expected: reading('zsh'),
    },
    {
      name: 'cat under a bash parent',
      probed: [
        shell,
        child(11, 'bash', 'wait4'),
        { ...child(12, 'cat', 'read'), ppid: 11 },
      ],
      expected: reading('cat'),
    },
    {
      name: 'cat under a parent that is not a shell',
      probed: [
        shell,
        child(11, 'timeout', 'sigsuspend'),
        { ...child(12, 'cat', 'read'), ppid: 11 },
      ],
      expected: null,
    },
    {
      name: 'a childless bash in read',
      probed: [shell, child(11, 'bash', 'read')],
      expected: null,
    },
    {
      name: 'grep opening with a pipe found',
      probed: [
        shell,
        child(
          11,
          'grep',
          'open',
          [
            onShellSocket(11),
            file(11, 3, 'folder', '/tmp/project'),
            file(11, 4, 'regularFile', '/tmp/project/notes.txt'),
          ],
          '/tmp/project/done.fifo',
        ),
      ],
      expected: {
        how: 'opening',
        program: 'grep',
        pipe: '/tmp/project/done.fifo',
      },
    },
    {
      name: 'cat on the shell socket piped into grep',
      probed: [shell, stuckCat, child(12, 'grep', 'read', [onPipe(12)])],
      expected: reading('cat'),
    },
    {
      name: 'two stuck processes, naming the first',
      probed: [shell, stuckCat, child(12, 'eza', 'read')],
      expected: reading('cat'),
    },
    {
      name: 'grep opening with no pipe found',
      probed: [shell, stuckCat, child(12, 'grep', 'open')],
      expected: null,
    },
    {
      name: 'a network socket at 3',
      probed: [
        shell,
        child(11, 'ssh', 'read', [
          onShellSocket(11),
          file(11, 3, 'other', '10.0.0.2:50122->10.0.0.9:22'),
        ]),
      ],
      expected: null,
    },
    {
      name: 'a regular file at 3',
      probed: [
        shell,
        child(11, 'cat', 'read', [
          onShellSocket(11),
          file(11, 3, 'regularFile', '/Volumes/share/big.log'),
        ]),
      ],
      expected: null,
    },
    {
      name: 'a stuck cat beside a neighbour reader with a regular file at 3',
      probed: [
        shell,
        stuckCat,
        child(12, 'sort', 'read', [
          onPipe(12),
          file(12, 3, 'regularFile', '/tmp/sort.tmp'),
        ]),
      ],
      expected: null,
    },
    {
      name: 'a Node child reading its own socket',
      probed: [
        shell,
        stuckCat,
        child(12, 'node', 'read', [
          file(12, 0, 'unixSocket', '->0x1b2c3d4e5f'),
        ]),
      ],
      expected: null,
    },
    {
      name: 'a socket name the shell holds as another kind',
      probed: [
        { ...shell, files: [file(SHELL, 0, 'other', SHELL_SOCKET)] },
        stuckCat,
      ],
      expected: null,
    },
    {
      name: 'a Node server in kevent',
      probed: [shell, child(11, 'node', 'kevent')],
      expected: null,
    },
    {
      name: 'nc in accept',
      probed: [shell, child(11, 'nc', 'accept')],
      expected: null,
    },
    {
      name: 'sleep',
      probed: [shell, child(11, 'sleep', 'semwait_signal')],
      expected: null,
    },
    {
      name: 'tail in kevent',
      probed: [shell, child(11, 'tail', 'kevent')],
      expected: null,
    },
    {
      name: 'a stuck cat beside a sleep',
      probed: [shell, stuckCat, child(12, 'sleep', 'semwait_signal')],
      expected: null,
    },
    {
      name: 'every process waiting on a neighbour',
      probed: [
        shell,
        child(11, 'sort', 'read', [onPipe(11)]),
        child(12, 'uniq', 'read', [onPipe(12)]),
      ],
      expected: null,
    },
    {
      name: 'a process with no descriptor 0',
      probed: [shell, stuckCat, child(12, 'grep', 'open', [], '/tmp/a.fifo')],
      expected: null,
    },
    {
      name: 'a null main thread call',
      probed: [shell, stuckCat, child(12, 'cat', null)],
      expected: null,
    },
    { name: 'an empty tree', probed: [], expected: null },
  ])('answers for $name', async ({ probed, expected }) => {
    const tree = probed.map(sampleOf);

    await expect(
      stuckCauseOf(SHELL, tree, inspectorOf(probed)),
    ).resolves.toEqual(expected);
  });

  it('answers null when the open files cannot be read', async () => {
    const probed = [shell, stuckCat];
    const inspector: ProcessInspector = {
      ...inspectorOf(probed),
      openFiles: () => Promise.reject(new Error('lsof timed out')),
    };

    await expect(
      stuckCauseOf(SHELL, probed.map(sampleOf), inspector),
    ).resolves.toBeNull();
  });
});

describe('treeOf', () => {
  const stranger = sampleOf({ ...shell, pid: 90 });
  const grandchild = sampleOf({ ...stuckCat, pid: 12, ppid: 11 });
  const processes = [grandchild, stranger, sampleOf(stuckCat), sampleOf(shell)];

  it('answers the root and every process below it', () => {
    expect(treeOf(SHELL, processes)).toEqual([
      sampleOf(shell),
      sampleOf(stuckCat),
      grandchild,
    ]);
  });

  it('answers nothing when the root is not listed', () => {
    expect(treeOf(77, processes)).toEqual([]);
  });
});
