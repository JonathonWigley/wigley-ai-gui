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

function namedPipes(...operands: string[]): Command {
  return [
    '/usr/bin/find',
    ['-H', '-x', ...operands, '-maxdepth', '0', '-type', 'p', '-print'],
  ];
}

function existingPaths(...paths: string[]): Command {
  return ['/usr/bin/find', ['-H', '-x', ...paths, '-maxdepth', '0', '-print']];
}

function metPipes(...paths: string[]): Command {
  return ['/usr/bin/find', ['-x', ...paths, '-type', 'p', '-print', '-quit']];
}

function exited(stdout: string, code = 0): ProcessResult {
  return { code, stdout, stderr: '', timedOut: false };
}

interface Search {
  pattern: string;
  paths: string[];
}

function grepProcesses(
  commandLine: string,
  { pattern, paths }: Search,
  printed: { named: string; existing?: string; met: string },
): FakeProcesses {
  const processes = new FakeProcesses();
  const existing = printed.existing ?? `${paths.join('\n')}\n`;
  processes.script(...PS, exited(`${commandLine}\n`));
  processes.script(...CWD, exited('p41\nfcwd\nn/work\n'));
  processes.script(...namedPipes(pattern, ...paths), exited(printed.named, 1));
  processes.script(...existingPaths(...paths), exited(existing, 1));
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
    {
      commandLine: '/usr/bin/grep -rn x .',
      pattern: '/work/x',
      paths: ['/work'],
    },
    {
      commandLine: 'egrep --recursive x sub',
      pattern: '/work/x',
      paths: ['/work/sub'],
    },
    {
      commandLine: 'fgrep -R x /other',
      pattern: '/work/x',
      paths: ['/other'],
    },
    { commandLine: 'grep -rn x', pattern: '/work/x', paths: ['/work'] },
    { commandLine: 'grep x sub -r', pattern: '/work/x', paths: ['/work/sub'] },
    {
      commandLine: 'grep -rnE foo\\|bar sub',
      pattern: '/work/foo\\|bar',
      paths: ['/work/sub'],
    },
  ])(
    'pipeMetByGrep_Given$commandLine_AnswersThePipeItMet',
    async ({ commandLine, pattern, paths }) => {
      const processes = grepProcesses(
        commandLine,
        { pattern, paths },
        { named: '', met: '/work/sub/status.fifo\n' },
      );

      const pipe = await createMacProcessInspector(processes).pipeMetByGrep(41);

      expect(pipe).toBe('/work/sub/status.fifo');
      expect(ranCommands(processes)).toEqual([
        ran(PS, 5000),
        ran(CWD, 5000),
        ran(namedPipes(pattern, ...paths), 10_000),
        ran(existingPaths(...paths), 10_000),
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
    { given: 'AnOptionWithAValue', commandLine: 'grep -r --include=*.ts x .' },
    { given: 'AShortenedOption', commandLine: 'grep -r --dev skip x .' },
    { given: 'AValueFlagInACluster', commandLine: 'grep -rD skip x .' },
    { given: 'APatternFlag', commandLine: 'grep -r -e x sub' },
    {
      given: 'APatternFileOption',
      commandLine: 'grep -r --file=done.fifo sub',
    },
    { given: 'AnAttachedPatternFile', commandLine: 'grep -r -fdone.fifo sub' },
    { given: 'AStandardInputOperand', commandLine: 'grep -r x -' },
    { given: 'AnEndOfOptionsMark', commandLine: 'grep -r -- -x sub' },
    { given: 'AnEmptyPattern', commandLine: 'grep -r  sub' },
    { given: 'AnEmptyLastArgument', commandLine: 'grep -r x ' },
    { given: 'ANonBreakingSpacePattern', commandLine: 'grep -r \u00a0 sub' },
    { given: 'NoOperand', commandLine: 'grep -r' },
    { given: 'AParentAfterAFolder', commandLine: 'grep -r x link/../sub' },
  ])(
    'pipeMetByGrep_Given$given_AnswersNullAfterTheCommandLine',
    async ({ commandLine }) => {
      const processes = grepProcesses(
        commandLine,
        { pattern: '/work/x', paths: ['/work'] },
        { named: '', met: '' },
      );

      const pipe = await createMacProcessInspector(processes).pipeMetByGrep(41);

      expect(pipe).toBeNull();
      expect(ranCommands(processes)).toEqual([ran(PS, 5000)]);
    },
  );

  it.each([
    {
      given: 'ACommandThatNamesAPipe',
      commandLine: 'grep -r ready status.fifo',
      pattern: '/work/ready',
      paths: ['/work/status.fifo'],
      printed: { named: '/work/status.fifo\n', met: '/work/status.fifo\n' },
      findRuns: 1,
    },
    {
      given: 'APathThatIsNotOnDisk',
      commandLine: 'grep -rn a b sub',
      pattern: '/work/a',
      paths: ['/work/b', '/work/sub'],
      printed: {
        named: '',
        existing: '/work/sub\n',
        met: '/work/sub/status.fifo\n',
      },
      findRuns: 2,
    },
    {
      given: 'ASearchWithNoPipeUnderIt',
      commandLine: 'grep -r ready sub',
      pattern: '/work/ready',
      paths: ['/work/sub'],
      printed: { named: '', met: '' },
      findRuns: 3,
    },
  ])(
    'pipeMetByGrep_Given$given_AnswersNull',
    async ({ commandLine, pattern, paths, printed, findRuns }) => {
      const processes = grepProcesses(commandLine, { pattern, paths }, printed);

      const pipe = await createMacProcessInspector(processes).pipeMetByGrep(41);

      expect(pipe).toBeNull();
      expect(ranCommands(processes).slice(2)).toEqual(
        [
          ran(namedPipes(pattern, ...paths), 10_000),
          ran(existingPaths(...paths), 10_000),
          ran(metPipes(...paths), 10_000),
        ].slice(0, findRuns),
      );
    },
  );

  it.each([
    { step: 'Ps', command: PS },
    { step: 'Cwd', command: CWD },
    { step: 'NamedPipes', command: namedPipes('/work/x', '/work') },
    { step: 'ExistingPaths', command: existingPaths('/work') },
    { step: 'MetPipes', command: metPipes('/work') },
  ])('pipeMetByGrep_When$stepTimesOut_AnswersNull', async ({ command }) => {
    const processes = grepProcesses(
      'grep -r x .',
      { pattern: '/work/x', paths: ['/work'] },
      { named: '', met: '/work/p\n' },
    );
    processes.script(...command, TIMED_OUT);

    const pipe = await createMacProcessInspector(processes).pipeMetByGrep(41);

    expect(pipe).toBeNull();
  });
});
