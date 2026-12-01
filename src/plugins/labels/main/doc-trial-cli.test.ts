import { describe, expect, it } from 'vitest';
import type { FileStat, Files } from '../../../contracts/files';
import type { ProcessResult } from '../../../contracts/processes';
import { FakeProcesses } from '../../../shared/fake-processes';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import {
  type DocTrialCli,
  DocTrialRefusal,
  docTrialCli,
} from './doc-trial-cli';

const SCRIPT = '/home/tools/doc-trial/doc-trial';
const PYTHON = { command: '/opt/python/bin/python3', args: ['-B'] };
const SCRIPT_FILE: FileStat = { isFolder: false, isLink: false };

function result(overrides: Partial<ProcessResult>): ProcessResult {
  return { code: 0, stdout: '', stderr: '', timedOut: false, ...overrides };
}

// The whole argument list doc-trial runs with, `args` its own.
function pythonArgs(args: string[]): string[] {
  return [...PYTHON.args, '-X', 'utf8', SCRIPT, ...args];
}

const CRITERION_JSON = {
  id: 'settles-or-asks',
  pool: { test: 7, dev: 5 },
  labels: {
    test: { yes: 3, no: 2, na: 1 },
    dev: { yes: 1, no: 4, na: 0 },
  },
  stale: 2,
  dropped: 1,
  calibration: null,
};
const CRITERIA_REPLY = {
  schema: 'doc-trial.labels.criteria/1',
  watch: ['/suite/criteria', '/suite/examples'],
  need: 30,
  criteria: [CRITERION_JSON],
};
const ROW_JSON = {
  id: 'e1',
  private: true,
  split: 'test',
  label: 'yes',
  stale: false,
  dropped: null,
  task: 'Fix the flaky test',
};
const EXAMPLES_REPLY = {
  schema: 'doc-trial.labels.examples/1',
  criterion: 'settles-or-asks',
  examples: [ROW_JSON],
};
const SHOW_REPLY = {
  schema: 'doc-trial.labels.show/1',
  criterion: { id: 'settles-or-asks', body: 'Settles it or asks.' },
  example: {
    id: 'e9',
    private: false,
    split: 'dev',
    dropped: null,
    task: 'Fix the flaky test',
  },
  text: 'The judge reads this.',
  label: {
    value: 'no',
    note: 'asked twice',
    at: '2026-11-30T10:00:00Z',
    stale: false,
  },
};
const WRITTEN_REPLY = {
  schema: 'doc-trial.labels.written/1',
  example: 'e1',
  label: 'yes',
  split: 'test',
};

const stdoutOf = (reply: unknown) => result({ stdout: JSON.stringify(reply) });

const CRITERIA_ARGS = ['labels', 'criteria', '--json'];
const EXAMPLES_ARGS = ['labels', 'examples', 'settles-or-asks', '--json'];
const SHOW_ARGS = ['labels', 'show', 'settles-or-asks', 'e9', '--json'];
const LABEL_ARGS = ['label', 'settles-or-asks', 'e1', 'yes', '--json'];
const DROP_ARGS = ['example', 'drop', 'e1', '--reason=dup'];

const callCriteria = (cli: DocTrialCli) => cli.criteria();
const callExamples = (cli: DocTrialCli) => cli.examples('settles-or-asks');
const callShow = (cli: DocTrialCli) => cli.show('settles-or-asks', 'e9');
const callLabel = (cli: DocTrialCli) =>
  cli.label('settles-or-asks', 'e1', 'yes', '');
const callDrop = (cli: DocTrialCli) => cli.setDropped('e1', 'dup');

function cliOver(
  processes: FakeProcesses,
  stat: Files['stat'] = () => Promise.resolve(SCRIPT_FILE),
): DocTrialCli {
  processes.scriptProgram('python', PYTHON);
  return docTrialCli({ processes, files: { stat } }, SCRIPT);
}

describe('docTrialCli', () => {
  // The args are the protocol doc-trial parses, so each is pinned in full.
  it.each([
    {
      name: 'criteria',
      call: callCriteria,
      args: CRITERIA_ARGS,
      reply: stdoutOf(CRITERIA_REPLY),
    },
    {
      name: 'examples',
      call: callExamples,
      args: EXAMPLES_ARGS,
      reply: stdoutOf(EXAMPLES_REPLY),
    },
    {
      name: 'show',
      call: callShow,
      args: SHOW_ARGS,
      reply: stdoutOf(SHOW_REPLY),
    },
    {
      name: 'label with a note',
      call: (cli: DocTrialCli) =>
        cli.label('settles-or-asks', 'e1', 'yes', 'checked'),
      args: [
        'label',
        'settles-or-asks',
        'e1',
        'yes',
        '--note=checked',
        '--json',
      ],
      reply: stdoutOf(WRITTEN_REPLY),
    },
    {
      name: 'label with no note',
      call: callLabel,
      args: LABEL_ARGS,
      reply: stdoutOf(WRITTEN_REPLY),
    },
    {
      name: 'label with a note that starts with a dash',
      call: (cli: DocTrialCli) =>
        cli.label('settles-or-asks', 'e1', 'no', '-1 early'),
      args: [
        'label',
        'settles-or-asks',
        'e1',
        'no',
        '--note=-1 early',
        '--json',
      ],
      reply: stdoutOf(WRITTEN_REPLY),
    },
    {
      name: 'undo',
      call: (cli: DocTrialCli) =>
        cli.label('settles-or-asks', 'e1', 'undo', 'ignored'),
      args: ['label', 'settles-or-asks', 'e1', '--undo', '--json'],
      reply: stdoutOf({ ...WRITTEN_REPLY, label: null }),
    },
    { name: 'drop', call: callDrop, args: DROP_ARGS, reply: result({}) },
    {
      name: 'drop with a reason that starts with a dash',
      call: (cli: DocTrialCli) => cli.setDropped('e1', '- dup'),
      args: ['example', 'drop', 'e1', '--reason=- dup'],
      reply: result({}),
    },
    {
      name: 'undrop',
      call: (cli: DocTrialCli) => cli.setDropped('e1', null),
      args: ['example', 'undrop', 'e1'],
      reply: result({}),
    },
  ])('runs $name with its args', async ({ call, args, reply }) => {
    const processes = new FakeProcesses();
    processes.script(PYTHON.command, pythonArgs(args), reply);

    await call(cliOver(processes));

    expect(
      processes.runs.map(({ command, args: runArgs, cwd }) => ({
        command,
        args: runArgs,
        cwd,
      })),
    ).toEqual([
      { command: PYTHON.command, args: pythonArgs(args), cwd: undefined },
    ]);
  });

  const stopped = new AbortController();
  stopped.abort();

  it.each([
    {
      name: 'a refusal',
      call: callShow,
      args: SHOW_ARGS,
      answer: result({ code: 4, stderr: 'warn\nexample e9 not found\n' }),
      kind: DocTrialRefusal,
      message: 'example e9 not found',
    },
    {
      name: 'a refusal with no stderr',
      call: callShow,
      args: SHOW_ARGS,
      answer: result({ code: 4 }),
      kind: DocTrialRefusal,
      message: 'doc-trial labels show refused',
    },
    {
      name: 'a refused drop',
      call: callDrop,
      args: DROP_ARGS,
      answer: result({ code: 4, stderr: 'no such example' }),
      kind: DocTrialRefusal,
      message: 'no such example',
    },
    {
      name: 'another exit',
      call: callShow,
      args: SHOW_ARGS,
      answer: result({
        code: 1,
        stderr: 'Traceback\nValueError: secret task text',
      }),
      kind: Error,
      message: 'doc-trial labels show exited 1',
      hidden: 'secret',
    },
    {
      name: 'a timeout',
      call: callCriteria,
      args: CRITERIA_ARGS,
      answer: result({ code: -1, timedOut: true }),
      kind: Error,
      message: 'doc-trial labels criteria timed out',
    },
    {
      name: 'no Python',
      call: callCriteria,
      args: CRITERIA_ARGS,
      findsPython: false,
      kind: Error,
      message: programNotFoundMessage('python'),
      runsNothing: true,
    },
    {
      name: 'no script',
      call: callCriteria,
      args: CRITERIA_ARGS,
      stat: () => Promise.resolve(null),
      kind: Error,
      message: `No doc-trial script at ${SCRIPT}`,
      runsNothing: true,
    },
    {
      name: 'a folder at the script path',
      call: callCriteria,
      args: CRITERIA_ARGS,
      stat: () => Promise.resolve({ isFolder: true, isLink: false }),
      kind: Error,
      message: `No doc-trial script at ${SCRIPT}`,
      runsNothing: true,
    },
    {
      name: 'a script that cannot be checked',
      call: callCriteria,
      args: CRITERIA_ARGS,
      stat: () => Promise.reject(new Error('EACCES secret')),
      kind: Error,
      message: `doc-trial script could not be checked at ${SCRIPT}`,
      hidden: 'EACCES',
      runsNothing: true,
    },
    {
      name: 'stdout that is not JSON',
      call: callShow,
      args: SHOW_ARGS,
      answer: result({ stdout: 'not json {"task": "secret"}' }),
      kind: Error,
      message: 'doc-trial labels show printed no JSON',
      hidden: 'secret',
    },
    {
      name: 'JSON that is not an object',
      call: callExamples,
      args: EXAMPLES_ARGS,
      answer: result({ stdout: '[]' }),
      kind: Error,
      message: 'doc-trial labels examples printed no JSON',
    },
    {
      name: 'another schema',
      call: callShow,
      args: SHOW_ARGS,
      answer: stdoutOf({ ...SHOW_REPLY, schema: 'doc-trial.labels.show/2' }),
      kind: Error,
      message:
        'doc-trial labels show printed schema doc-trial.labels.show/2, not doc-trial.labels.show/1',
    },
    {
      name: 'no schema',
      call: callLabel,
      args: LABEL_ARGS,
      answer: stdoutOf({ ...WRITTEN_REPLY, schema: undefined }),
      kind: Error,
      message:
        'doc-trial label printed schema none, not doc-trial.labels.written/1',
    },
    {
      name: 'a row with an unknown split',
      call: callExamples,
      args: EXAMPLES_ARGS,
      answer: stdoutOf({
        ...EXAMPLES_REPLY,
        examples: [{ ...ROW_JSON, split: 'train' }],
      }),
      kind: Error,
      message:
        'doc-trial labels examples printed a reply missing examples[0].split',
    },
    {
      name: 'a count of the wrong type',
      call: callCriteria,
      args: CRITERIA_ARGS,
      answer: stdoutOf({
        ...CRITERIA_REPLY,
        criteria: [
          {
            ...CRITERION_JSON,
            labels: {
              ...CRITERION_JSON.labels,
              dev: { yes: 1, no: 4, na: '0' },
            },
          },
        ],
      }),
      kind: Error,
      message:
        'doc-trial labels criteria printed a reply missing criteria[0].labels.dev.na',
    },
    {
      name: 'an unknown label value',
      call: callShow,
      args: SHOW_ARGS,
      answer: stdoutOf({
        ...SHOW_REPLY,
        label: { ...SHOW_REPLY.label, value: 'maybe' },
      }),
      kind: Error,
      message: 'doc-trial labels show printed a reply missing label.value',
    },
    {
      name: 'a run that cannot start',
      call: callShow,
      args: SHOW_ARGS,
      answer: new Error('Could not run /x/python: ENOENT'),
      kind: Error,
      message: 'Could not run /x/python: ENOENT',
    },
    {
      name: 'a run its signal stopped',
      call: (cli: DocTrialCli) => cli.criteria(stopped.signal),
      args: CRITERIA_ARGS,
      answer: stdoutOf(CRITERIA_REPLY),
      kind: Error,
      message: `Stopped ${PYTHON.command}`,
    },
  ])(
    'rejects on $name',
    async ({
      call,
      args,
      answer,
      findsPython,
      stat,
      kind,
      message,
      hidden,
      runsNothing,
    }) => {
      const processes = new FakeProcesses();
      const cli = cliOver(processes, stat);
      if (findsPython === false) {
        processes.scriptProgram('python', null);
      }
      if (answer !== undefined) {
        processes.script(PYTHON.command, pythonArgs(args), answer);
      }

      const error = await call(cli).then(
        () => null,
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).constructor).toBe(kind);
      expect((error as Error).message).toBe(message);
      if (hidden !== undefined) {
        expect((error as Error).message).not.toContain(hidden);
      }
      if (runsNothing === true) {
        expect(processes.runs).toEqual([]);
      }
    },
  );

  // A cast of the parsed reply would carry a field doc-trial adds later, such
  // as a transcript, into the slot or the page.
  it.each([
    {
      name: 'criteria',
      call: callCriteria,
      args: CRITERIA_ARGS,
      reply: {
        ...CRITERIA_REPLY,
        criteria: [
          {
            ...CRITERION_JSON,
            transcript: 'secret',
            calibration: {
              decisive: true,
              judge_model: 'judge-7',
              at: '2026-11-29T09:00:00Z',
            },
          },
        ],
      },
      value: {
        watch: ['/suite/criteria', '/suite/examples'],
        need: 30,
        criteria: [
          {
            id: 'settles-or-asks',
            pool: { test: 7, dev: 5 },
            labels: {
              test: { yes: 3, no: 2, na: 1 },
              dev: { yes: 1, no: 4, na: 0 },
            },
            stale: 2,
            dropped: 1,
            calibration: {
              decisive: true,
              judgeModel: 'judge-7',
              at: '2026-11-29T09:00:00Z',
            },
          },
        ],
      },
    },
    {
      name: 'examples',
      call: callExamples,
      args: EXAMPLES_ARGS,
      reply: {
        ...EXAMPLES_REPLY,
        examples: [{ ...ROW_JSON, transcript: 'secret' }],
      },
      value: [
        {
          id: 'e1',
          private: true,
          split: 'test',
          label: 'yes',
          stale: false,
          dropped: null,
          task: 'Fix the flaky test',
        },
      ],
    },
  ])(
    "builds $name's value from the checked fields only",
    async ({ call, args, reply, value }) => {
      const processes = new FakeProcesses();
      processes.script(PYTHON.command, pythonArgs(args), stdoutOf(reply));

      expect(await call(cliOver(processes))).toEqual(value);
    },
  );
});
