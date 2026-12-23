import { describe, expect, it } from 'vitest';
import type { ProcessResult } from '../../contracts/processes';
import { FakeProcesses } from '../../shared/fake-processes';
import { createMacProcessInspector } from './mac-process-inspector';

type Command = [program: string, args: string[]];

const OPEN_FILES: Command = [
  '/usr/sbin/lsof',
  ['-a', '-p', '41,42', '-d', '0-9', '-Fftn'],
];
const SAMPLE: Command = [
  '/usr/bin/sample',
  ['41', '1', '100', '-mayDie', '-file', '/dev/stdout'],
];
const PS: Command = ['/bin/ps', ['-ww', '-o', 'args=', '-p', '41']];
const CWD: Command = ['/usr/sbin/lsof', ['-a', '-p', '41', '-d', 'cwd', '-Fn']];
const TIMED_OUT: ProcessResult = {
  code: -1,
  stdout: '',
  stderr: '',
  timedOut: true,
};

function namedPipes(...paths: string[]): Command {
  return [
    '/usr/bin/find',
    ['-x', ...paths, '-maxdepth', '0', '-type', 'p', '-print'],
  ];
}

function metPipes(...paths: string[]): Command {
  return ['/usr/bin/find', ['-x', ...paths, '-type', 'p', '-print', '-quit']];
}

function exited(stdout: string, code = 0): ProcessResult {
  return { code, stdout, stderr: '', timedOut: false };
}

// A `grep` in `/work`: its command line, its folder, and what each `find` over
// `paths` prints.
function grepProcesses(
  commandLine: string,
  paths: string[],
  printed: { named: string; met: string },
): FakeProcesses {
  const processes = new FakeProcesses();
  processes.script(...PS, exited(`${commandLine}\n`));
  processes.script(...CWD, exited('p41\nfcwd\nn/work\n'));
  processes.script(...namedPipes(...paths), exited(printed.named, 1));
  processes.script(...metPipes(...paths), exited(printed.met, 1));
  return processes;
}

function ranCommands(processes: FakeProcesses) {
  return processes.runs.map(({ command, args, timeoutMs }) => ({
    command,
    args,
    timeoutMs,
  }));
}

function ran([command, args]: Command, timeoutMs: number) {
  return { command, args, timeoutMs };
}

describe('createMacProcessInspector', () => {
  it('openFiles_WhenLsofExitsOneWithRowsForOnePid_AnswersThoseRows', async () => {
    const processes = new FakeProcesses();
    processes.script(...OPEN_FILES, exited('p41\nf0\ntPIPE\nn->0x1\n', 1));

    const files = await createMacProcessInspector(processes).openFiles(
      [41, 42],
      9,
    );

    expect(files).toEqual([{ pid: 41, fd: 0, kind: 'pipe', name: '->0x1' }]);
    expect(ranCommands(processes)).toEqual([ran(OPEN_FILES, 5000)]);
  });

  it('openFiles_GivenNoPids_AnswersNoneAndRunsNothing', async () => {
    const processes = new FakeProcesses();

    const files = await createMacProcessInspector(processes).openFiles([], 9);

    expect(files).toEqual([]);
    expect(processes.runs).toEqual([]);
  });

  it('openFiles_WhenLsofTimesOut_Rejects', async () => {
    const processes = new FakeProcesses();
    processes.script(...OPEN_FILES, TIMED_OUT);

    const files = createMacProcessInspector(processes).openFiles([41, 42], 9);

    await expect(files).rejects.toThrow('/usr/sbin/lsof');
  });

  it('mainThreadCall_GivenASampledRead_AnswersItFromOneSampleRun', async () => {
    const processes = new FakeProcesses();
    processes.script(
      ...SAMPLE,
      exited(
        [
          'Call graph:',
          '    10 Thread_1   DispatchQueue_1: com.apple.main-thread  (serial)',
          '      10 read  (in libsystem_kernel.dylib) + 8  [0x18c9fe7fc]',
        ].join('\n'),
      ),
    );

    const call = await createMacProcessInspector(processes).mainThreadCall(41);

    expect(call).toBe('read');
    expect(ranCommands(processes)).toEqual([ran(SAMPLE, 10_000)]);
  });

  it.each([
    { given: 'ATimeout', result: TIMED_OUT },
    { given: 'AFailedRun', result: new Error('Could not run sample') },
  ])('mainThreadCall_Given$given_AnswersNull', async ({ result }) => {
    const processes = new FakeProcesses();
    processes.script(...SAMPLE, result);

    const call = await createMacProcessInspector(processes).mainThreadCall(41);

    expect(call).toBeNull();
  });

  it.each([
    { commandLine: '/usr/bin/grep -rn x .', paths: ['/work/x', '/work'] },
    {
      commandLine: 'egrep --recursive x sub',
      paths: ['/work/x', '/work/sub'],
    },
    { commandLine: 'fgrep -R x /other', paths: ['/work/x', '/other'] },
    { commandLine: 'grep -rn x', paths: ['/work'] },
    { commandLine: 'grep -re x', paths: ['/work/x'] },
    { commandLine: 'grep -r --regexp=x sub', paths: ['/work/sub'] },
    { commandLine: 'grep -r --file=list sub', paths: ['/work/sub'] },
  ])(
    'pipeMetByGrep_Given$commandLine_AnswersThePipeItMet',
    async ({ commandLine, paths }) => {
      const processes = grepProcesses(commandLine, paths, {
        named: '',
        met: '/work/sub/status.fifo\n',
      });

      const pipe = await createMacProcessInspector(processes).pipeMetByGrep(41);

      expect(pipe).toBe('/work/sub/status.fifo');
      expect(ranCommands(processes)).toEqual([
        ran(PS, 5000),
        ran(CWD, 5000),
        ran(namedPipes(...paths), 10_000),
        ran(metPipes(...paths), 10_000),
      ]);
    },
  );

  it.each([
    { given: 'AGrepThatIsNotRecursive', commandLine: 'grep x .' },
    { given: 'ACat', commandLine: 'cat p' },
    {
      given: 'AnotherProgramWithARecursiveFlag',
      commandLine: 'python3 serve.py -r .',
    },
    {
      given: 'AShellWhoseTextHoldsAGrep',
      commandLine: '/bin/zsh -c grep -r x .',
    },
    { given: 'AnIncludeFilter', commandLine: 'grep -r --include=*.ts x .' },
    { given: 'AnExcludedFolder', commandLine: 'grep -r --exclude-dir sub x .' },
    { given: 'AShortenedDevicesOption', commandLine: 'grep -r --dev=skip x .' },
    { given: 'ADevicesFlagInACluster', commandLine: 'grep -rD skip x .' },
    { given: 'ADirectoriesFlag', commandLine: 'grep -r -d skip x .' },
    { given: 'ADirectoriesOption', commandLine: 'grep -r --dir=skip x .' },
    { given: 'AStandardInputOperand', commandLine: 'grep -r x -' },
    { given: 'AnEndOfOptionsMark', commandLine: 'grep -r -- -x sub' },
    { given: 'AnEmptyPattern', commandLine: 'grep -r  sub' },
  ])(
    'pipeMetByGrep_Given$given_AnswersNullAfterTheCommandLine',
    async ({ commandLine }) => {
      const processes = grepProcesses(commandLine, [], { named: '', met: '' });

      const pipe = await createMacProcessInspector(processes).pipeMetByGrep(41);

      expect(pipe).toBeNull();
      expect(ranCommands(processes)).toEqual([ran(PS, 5000)]);
    },
  );

  it.each([
    {
      given: 'ACommandThatNamesAPipe',
      named: '/work/status.fifo\n',
      findRuns: 1,
    },
    { given: 'ASearchWithNoPipeUnderIt', named: '', findRuns: 2 },
  ])('pipeMetByGrep_Given$given_AnswersNull', async ({ named, findRuns }) => {
    const paths = ['/work/ready', '/work/status.fifo'];
    const processes = grepProcesses('grep -r ready status.fifo', paths, {
      named,
      met: '',
    });

    const pipe = await createMacProcessInspector(processes).pipeMetByGrep(41);

    expect(pipe).toBeNull();
    expect(ranCommands(processes).slice(2)).toEqual(
      [
        ran(namedPipes(...paths), 10_000),
        ran(metPipes(...paths), 10_000),
      ].slice(0, findRuns),
    );
  });

  it.each([
    { step: 'Ps', command: PS },
    { step: 'Cwd', command: CWD },
    { step: 'NamedPipes', command: namedPipes('/work/x', '/work') },
    { step: 'MetPipes', command: metPipes('/work/x', '/work') },
  ])('pipeMetByGrep_When$stepTimesOut_AnswersNull', async ({ command }) => {
    const processes = grepProcesses('grep -r x .', ['/work/x', '/work'], {
      named: '',
      met: '/work/p\n',
    });
    processes.script(...command, TIMED_OUT);

    const pipe = await createMacProcessInspector(processes).pipeMetByGrep(41);

    expect(pipe).toBeNull();
  });
});
