import { describe, expect, it } from 'vitest';
import type { ProcessResult } from '../../../contracts/processes';
import { FakeProcesses } from '../../../shared/fake-processes';
import {
  createMemoryFiles,
  type MemoryFiles,
} from '../../../shared/memory-files';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import { FACTORY_REPORT_SCHEMA, type FactoryReport } from '../contract';
import { memoryReview } from '../factory-card.test-support';
import {
  readReport,
  REPORT_TIMEOUT_MS,
  type ReportOutcome,
  runReport,
} from './report-run';

const SCRIPT = '/plugins/acme/scripts/factory/report.py';
const REPORT_ARGS = ['-X', 'utf8', SCRIPT, 'report'];

const REPORT: FactoryReport = {
  schema: FACTORY_REPORT_SCHEMA,
  generated: '2026-11-30T08:00:00Z',
  week_start: '2026-11-30',
  watch: ['/home/factories/retro'],
  factories: [
    {
      name: 'retro',
      task: 'Retro weekly',
      kind: 'retro',
      report: null,
      runs: [],
      candidates: [],
    },
  ],
  blockers: [{ text: 'doc-trial is not signed in', factories: ['retro'] }],
};

function result(overrides: Partial<ProcessResult>): ProcessResult {
  return { code: 0, stdout: '', stderr: '', timedOut: false, ...overrides };
}

const failed = (error: string): ReportOutcome => ({ ok: false, error });

async function runWith(
  setup: (processes: FakeProcesses, files: MemoryFiles) => Promise<void>,
  signal: AbortSignal = new AbortController().signal,
) {
  const processes = new FakeProcesses();
  const files = createMemoryFiles();
  await files.write(SCRIPT, 'print()');
  const logs: string[] = [];
  await setup(processes, files);
  const outcome = runReport(
    { files, processes, log: (line) => logs.push(line), signal },
    SCRIPT,
  );
  return { outcome, logs, processes };
}

describe('runReport', () => {
  it.each<{
    case: string;
    setup: (processes: FakeProcesses, files: MemoryFiles) => Promise<void>;
    expected: ReportOutcome;
  }>([
    {
      case: 'exit 0 with a report',
      setup: async (processes) =>
        processes.script(
          'python3',
          REPORT_ARGS,
          result({ stdout: JSON.stringify(REPORT) }),
        ),
      expected: { ok: true, report: REPORT },
    },
    {
      case: 'no Python found',
      setup: async (processes) => processes.scriptProgram('python', null),
      expected: failed(programNotFoundMessage('python')),
    },
    {
      case: 'no script',
      setup: async (_processes, files) => files.remove(SCRIPT),
      expected: failed(`report.py not found: ${SCRIPT}`),
    },
    {
      case: 'a folder where the script should be',
      setup: async (_processes, files) => {
        files.remove(SCRIPT);
        await files.write(`${SCRIPT}/inner.txt`, '');
      },
      expected: failed(`report.py not found: ${SCRIPT}`),
    },
    {
      case: 'a timeout',
      setup: async (processes) =>
        processes.script(
          'python3',
          REPORT_ARGS,
          result({ code: -1, timedOut: true, stderr: 'partial' }),
        ),
      expected: failed(
        `report.py timed out after ${REPORT_TIMEOUT_MS / 1000} s`,
      ),
    },
    {
      case: "the script's refusal",
      setup: async (processes) =>
        processes.script(
          'python3',
          REPORT_ARGS,
          result({ code: 2, stderr: 'doc-trial is not signed in\n\n' }),
        ),
      expected: failed('doc-trial is not signed in'),
    },
    {
      case: 'a refusal with no reason',
      setup: async (processes) =>
        processes.script(
          'python3',
          REPORT_ARGS,
          result({ code: 2, stderr: '  \n' }),
        ),
      expected: failed('report.py refused with no reason'),
    },
    {
      case: 'a traceback exit',
      setup: async (processes) =>
        processes.script(
          'python3',
          REPORT_ARGS,
          result({
            code: 1,
            stderr: 'Traceback (most recent call last):\nKeyError: runs\n',
          }),
        ),
      expected: failed('KeyError: runs'),
    },
    {
      case: 'a failing exit with no stderr',
      setup: async (processes) =>
        processes.script('python3', REPORT_ARGS, result({ code: 3 })),
      expected: failed('report.py exited 3'),
    },
    {
      case: 'exit 0 with no JSON',
      setup: async (processes) =>
        processes.script(
          'python3',
          REPORT_ARGS,
          result({ stdout: 'not json' }),
        ),
      expected: failed('report.py printed no JSON'),
    },
    {
      case: 'a run that cannot start',
      setup: async (processes) =>
        processes.script(
          'python3',
          REPORT_ARGS,
          new Error('Could not run python3: spawn EACCES'),
        ),
      expected: failed('Could not run python3: spawn EACCES'),
    },
  ])('runReport_Outcome: $case', async ({ setup, expected }) => {
    const run = await runWith(setup);
    await expect(run.outcome).resolves.toEqual(expected);
    expect(run.logs).toEqual(
      expected.ok ? [] : [`report.py: ${expected.error}`],
    );
  });

  it('runs the resolved Python, its args leading, with the timeout', async () => {
    const run = await runWith(async (processes) => {
      processes.scriptProgram('python', { command: 'py', args: ['-3'] });
      processes.script(
        'py',
        ['-3', ...REPORT_ARGS],
        result({ stdout: JSON.stringify(REPORT) }),
      );
    });
    await run.outcome;
    expect(run.processes.runs).toEqual([
      expect.objectContaining({
        command: 'py',
        args: ['-3', ...REPORT_ARGS],
        timeoutMs: REPORT_TIMEOUT_MS,
      }),
    ]);
  });

  it('rejects, logging nothing, when its signal stops the run', async () => {
    const stop = new AbortController();
    let finish: (value: ProcessResult) => void = () => undefined;
    const held = new Promise<ProcessResult>((resolve) => {
      finish = resolve;
    });
    const run = await runWith(
      async (processes) => processes.script('python3', REPORT_ARGS, held),
      stop.signal,
    );
    await new Promise((settle) => setImmediate(settle));
    stop.abort();
    finish(result({ stdout: JSON.stringify(REPORT) }));
    await expect(run.outcome).rejects.toThrow('Stopped python3');
    expect(run.logs).toEqual([]);
  });
});

describe('readReport', () => {
  const printed = (value: unknown) => JSON.stringify(value);
  // The three fields `readReport` checks of a candidate.
  const CANDIDATE = { slug: 'plan-reader-renames', queue: 'notice', card: {} };
  const withCandidate = {
    ...REPORT,
    factories: [{ ...REPORT.factories[0], candidates: [CANDIDATE] }],
  };
  const withMemoryReview = {
    ...REPORT,
    factories: [
      {
        ...REPORT.factories[0],
        candidates: [
          {
            ...CANDIDATE,
            memory_review: memoryReview({
              replacement: 'New words.',
              sources: 'managers/D9',
            }),
          },
        ],
      },
    ],
  };
  const withTrack = {
    ...REPORT,
    factories: [{ ...REPORT.factories[0], name: 'hill', kind: 'track' }],
  };
  it.each<{ case: string; stdout: string; expected: ReportOutcome }>([
    {
      case: 'a track factory, which the hill-climb loop reports',
      stdout: printed(withTrack),
      expected: { ok: true, report: withTrack as FactoryReport },
    },
    {
      case: 'a whole report',
      stdout: printed(REPORT),
      expected: { ok: true, report: REPORT },
    },
    {
      case: 'a candidate with its slug, queue and card',
      stdout: printed(withCandidate),
      expected: {
        ok: true,
        report: withCandidate as unknown as FactoryReport,
      },
    },
    {
      case: 'a candidate with a memory_review holding replacement and sources',
      stdout: printed(withMemoryReview),
      expected: {
        ok: true,
        report: withMemoryReview as unknown as FactoryReport,
      },
    },
    {
      case: 'text that is no JSON',
      stdout: 'Traceback',
      expected: failed('report.py printed no JSON'),
    },
    {
      case: 'JSON that is no object',
      stdout: printed([REPORT]),
      expected: failed('report.py printed no JSON'),
    },
    {
      case: 'another schema',
      stdout: printed({ ...REPORT, schema: 'factory.report/1' }),
      expected: failed(
        'report.py printed schema factory.report/1, not factory.report/2',
      ),
    },
    {
      case: 'no schema',
      stdout: printed({ ...REPORT, schema: undefined }),
      expected: failed('report.py printed schema none, not factory.report/2'),
    },
    {
      case: 'a generated that is no string',
      stdout: printed({ ...REPORT, generated: 5 }),
      expected: failed('report.py printed a report missing generated'),
    },
    {
      case: 'no week_start',
      stdout: printed({ ...REPORT, week_start: undefined }),
      expected: failed('report.py printed a report missing week_start'),
    },
    {
      case: 'a watch holding a number',
      stdout: printed({ ...REPORT, watch: ['/a', 1] }),
      expected: failed('report.py printed a report missing watch'),
    },
    {
      case: 'factories as an object',
      stdout: printed({ ...REPORT, factories: {} }),
      expected: failed('report.py printed a report missing factories'),
    },
    {
      case: 'no blockers',
      stdout: printed({ ...REPORT, blockers: undefined }),
      expected: failed('report.py printed a report missing blockers'),
    },
    {
      case: 'a factory that is no object',
      stdout: printed({ ...REPORT, factories: [...REPORT.factories, 'x'] }),
      expected: failed('report.py printed a report missing factories[1]'),
    },
    {
      case: 'a factory with no name',
      stdout: printed({
        ...REPORT,
        factories: [{ ...REPORT.factories[0], name: null }],
      }),
      expected: failed('report.py printed a report missing factories[0].name'),
    },
    {
      case: 'a factory with candidates as a string',
      stdout: printed({
        ...REPORT,
        factories: [{ ...REPORT.factories[0], candidates: 'none' }],
      }),
      expected: failed(
        'report.py printed a report missing factories[0].candidates',
      ),
    },
    {
      case: 'a factory with no runs',
      stdout: printed({
        ...REPORT,
        factories: [{ ...REPORT.factories[0], runs: undefined }],
      }),
      expected: failed('report.py printed a report missing factories[0].runs'),
    },
    {
      case: 'a candidate that is no object',
      stdout: printed({
        ...REPORT,
        factories: [{ ...REPORT.factories[0], candidates: [CANDIDATE, null] }],
      }),
      expected: failed(
        'report.py printed a report missing factories[0].candidates[1]',
      ),
    },
    {
      case: 'a candidate with no slug',
      stdout: printed({
        ...REPORT,
        factories: [
          {
            ...REPORT.factories[0],
            candidates: [{ ...CANDIDATE, slug: undefined }],
          },
        ],
      }),
      expected: failed(
        'report.py printed a report missing factories[0].candidates[0].slug',
      ),
    },
    {
      case: 'a candidate queued neither as card nor notice',
      stdout: printed({
        ...REPORT,
        factories: [
          {
            ...REPORT.factories[0],
            candidates: [{ ...CANDIDATE, queue: 'later' }],
          },
        ],
      }),
      expected: failed(
        'report.py printed a report missing factories[0].candidates[0].queue',
      ),
    },
    ...[
      { case: 'no card', card: undefined },
      { case: 'card: null', card: null },
      { case: 'card: []', card: [] },
    ].map(({ case: name, card }) => ({
      case: `a candidate with ${name}`,
      stdout: printed({
        ...REPORT,
        factories: [
          { ...REPORT.factories[0], candidates: [{ ...CANDIDATE, card }] },
        ],
      }),
      expected: failed(
        'report.py printed a report missing factories[0].candidates[0].card',
      ),
    })),
    ...[
      {
        case: 'a field that is no string',
        review: { ...memoryReview(), rule: 4 },
      },
      {
        case: 'a replacement that is no string',
        review: { ...memoryReview(), replacement: 4 },
      },
      {
        case: 'no evidence',
        review: { ...memoryReview(), evidence: undefined },
      },
      {
        case: 'an evidence item missing its text',
        review: { ...memoryReview(), evidence: [{ lead: 'Built' }] },
      },
      { case: 'no object', review: 'none' },
    ].map(({ case: name, review }) => ({
      case: `a candidate with a memory_review of ${name}`,
      stdout: printed({
        ...REPORT,
        factories: [
          {
            ...REPORT.factories[0],
            candidates: [{ ...CANDIDATE, memory_review: review }],
          },
        ],
      }),
      expected: failed(
        'report.py printed a report missing factories[0].candidates[0].memory_review',
      ),
    })),
  ])('readReport_TopLevel: $case', ({ stdout, expected }) => {
    expect(readReport(stdout)).toEqual(expected);
  });
});
