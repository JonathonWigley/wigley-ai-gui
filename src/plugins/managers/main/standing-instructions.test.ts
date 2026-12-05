import { describe, expect, it } from 'vitest';
import type { ProcessResult } from '../../../contracts/processes';
import { FakeProcesses } from '../../../shared/fake-processes';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import {
  createStandingInstructions,
  standingBlock,
} from './standing-instructions';

const settled = () => new Promise((settle) => setImmediate(settle));

const showArgs = (domain: string) => [
  'show',
  domain,
  '--kind',
  'process',
  '--brief',
];

const PUSH_LINE =
  'D32 [push] Push only when the user asks — why: pushes reach the team — user 2026-12-01';
const MERGE_LINE =
  'D33 [merge] Merge feature branches with --no-ff — why: keeps the history — user 2026-12-02 (until 2026-12-31)';
const TWO_LINES = `${PUSH_LINE}\n${MERGE_LINE}\n`;
const HARNESS_BLOCK = `Standing instructions (harness)\n${PUSH_LINE}\n${MERGE_LINE}`;
const TWO_RECORDS = 'standing instructions harness: 2 records';

function ok(stdout: string): ProcessResult {
  return { code: 0, stdout, stderr: '', timedOut: false };
}

function exited(code: number, stderr: string): ProcessResult {
  return { code, stdout: '', stderr, timedOut: false };
}

const TIMED_OUT: ProcessResult = {
  code: -1,
  stdout: '',
  stderr: '',
  timedOut: true,
};

function startStanding(processes = new FakeProcesses()) {
  const logs: string[] = [];
  const signals: AbortSignal[] = [];
  const standing = createStandingInstructions({
    processes: {
      resolveProgram: (name) => processes.resolveProgram(name),
      run: (command, args, options) => {
        if (options?.signal !== undefined) {
          signals.push(options.signal);
        }
        return processes.run(command, args, options);
      },
    },
    log: (line) => logs.push(line),
  });
  return {
    standing,
    processes,
    logs,
    runs: () => processes.runs.map(({ args }) => args.join(' ')),
    aborted: () => signals.some((signal) => signal.aborted),
  };
}

describe('standingBlock', () => {
  // Breaks if the heading loses its domain, the output is reworded or keeps its trailing newline, or an empty read
  // pins a bare heading.
  it.each<{ case: string; output: string; block: string | null }>([
    {
      case: 'two lines',
      output: `${PUSH_LINE}\n${MERGE_LINE}`,
      block: HARNESS_BLOCK,
    },
    {
      case: 'a trailing newline is trimmed',
      output: TWO_LINES,
      block: HARNESS_BLOCK,
    },
    { case: 'empty output', output: '', block: null },
    { case: 'whitespace output', output: ' \n\n', block: null },
    {
      case: 'an until ending kept verbatim',
      output: `${MERGE_LINE}\n`,
      block: `Standing instructions (harness)\n${MERGE_LINE}`,
    },
  ])('standingBlock_HeadingThenOutput ($case)', ({ output, block }) => {
    expect(standingBlock('harness', output)).toBe(block);
  });
});

describe('createStandingInstructions', () => {
  // Each entry is one `refresh(['harness'])` answered by that result, or by no `decision` program for null.
  // Breaks if a failed read loses the last good block, exit 2 or a missing program keeps it, or a failure is logged
  // again on each read.
  it.each<{
    case: string;
    reads: (ProcessResult | null)[];
    text: string | null;
    logs: string[];
  }>([
    {
      case: 'exit 0 with lines holds the block',
      reads: [ok(TWO_LINES)],
      text: HARNESS_BLOCK,
      logs: [TWO_RECORDS],
    },
    {
      case: 'exit 0 empty holds nothing',
      reads: [ok('')],
      text: null,
      logs: ['standing instructions harness: 0 records'],
    },
    {
      case: 'exit 2 after a good read drops it',
      reads: [ok(TWO_LINES), exited(2, "decision: unknown domain 'harness'\n")],
      text: null,
      logs: [
        TWO_RECORDS,
        "decision show harness exited 2: decision: unknown domain 'harness'",
      ],
    },
    {
      case: 'exit 1 after a good read keeps it',
      reads: [
        ok(TWO_LINES),
        exited(1, 'Traceback (most recent call last):\nValueError: bad line\n'),
        exited(1, 'Traceback (most recent call last):\nValueError: bad line\n'),
      ],
      text: HARNESS_BLOCK,
      logs: [
        TWO_RECORDS,
        'decision show harness exited 1: ValueError: bad line',
      ],
    },
    {
      case: 'a timeout after a good read keeps it',
      reads: [ok(TWO_LINES), TIMED_OUT],
      text: HARNESS_BLOCK,
      logs: [TWO_RECORDS, 'decision show harness timed out'],
    },
    {
      case: 'no decision program drops it, logged once',
      reads: [ok(TWO_LINES), null, null],
      text: null,
      logs: [TWO_RECORDS, programNotFoundMessage('decision')],
    },
  ])('refresh_Outcomes ($case)', async ({ reads, text, logs }) => {
    const started = startStanding();

    for (const read of reads) {
      if (read === null) {
        started.processes.scriptProgram('decision', null);
      } else {
        started.processes.script('decision', showArgs('harness'), read);
      }
      started.standing.refresh(['harness']);
      await settled();
    }

    expect({
      text: started.standing.textOf('harness'),
      logs: started.logs,
      timeouts: [
        ...new Set(started.processes.runs.map((run) => run.timeoutMs)),
      ],
    }).toEqual({ text, logs, timeouts: [30_000] });
  });

  // Breaks if a domain a manager no longer has keeps pinning its old block.
  it('refresh_ForgetsUnlistedDomains', async () => {
    const started = startStanding();
    started.processes.script('decision', showArgs('harness'), ok(TWO_LINES));
    started.processes.script(
      'decision',
      showArgs('docs'),
      ok(`${PUSH_LINE}\n`),
    );
    started.standing.refresh(['harness', 'docs']);
    await settled();

    started.standing.refresh(['harness']);
    await settled();

    expect({
      harness: started.standing.textOf('harness'),
      docs: started.standing.textOf('docs'),
    }).toEqual({ harness: HARNESS_BLOCK, docs: null });
  });

  // Breaks if every row change reruns domains already read, or misses a domain new to the list.
  it('ensure_RunsOnlyUnreadDomains', async () => {
    const started = startStanding();
    started.processes.script('decision', showArgs('harness'), ok(TWO_LINES));
    started.processes.script(
      'decision',
      showArgs('docs'),
      ok(`${PUSH_LINE}\n`),
    );
    started.standing.refresh(['harness']);
    await settled();
    started.processes.runs.length = 0;

    started.standing.ensure(['harness', 'docs']);
    await settled();

    expect(started.runs()).toEqual(['show docs --kind process --brief']);
  });

  // Breaks if a domain whose first read failed is never read again by `ensure`, or one `decision` does not know is.
  it.each<{
    case: string;
    first: ProcessResult | Error;
    runs: number;
    text: string | null;
  }>([
    {
      case: 'exit 1 retried',
      first: exited(1, 'ValueError: bad line\n'),
      runs: 2,
      text: HARNESS_BLOCK,
    },
    {
      case: 'a timeout retried',
      first: TIMED_OUT,
      runs: 2,
      text: HARNESS_BLOCK,
    },
    {
      case: 'a failed run retried',
      first: new Error('spawn failed'),
      runs: 2,
      text: HARNESS_BLOCK,
    },
    {
      case: 'exit 2 not retried',
      first: exited(2, "decision: unknown domain 'harness'\n"),
      runs: 1,
      text: null,
    },
  ])('ensure_FailedFirstRead ($case)', async ({ first, runs, text }) => {
    const started = startStanding();
    started.processes.script('decision', showArgs('harness'), first);
    started.standing.ensure(['harness']);
    await settled();
    started.processes.script('decision', showArgs('harness'), ok(TWO_LINES));

    started.standing.ensure(['harness']);
    await settled();

    expect({
      runs: started.runs().length,
      text: started.standing.textOf('harness'),
    }).toEqual({ runs, text });
  });

  // Breaks if a burst of requests runs one read each, or a request during a run is lost.
  it('refresh_DuringARun_RunsOnceMoreAfter', async () => {
    const started = startStanding();
    const held = deferred<ProcessResult>();
    started.processes.script('decision', showArgs('harness'), held.promise);
    started.standing.refresh(['harness']);
    started.standing.refresh(['harness']);
    started.standing.refresh(['harness']);
    await settled();
    started.processes.script('decision', showArgs('harness'), ok(TWO_LINES));

    held.resolve(ok(`${PUSH_LINE}\n`));
    await settled();

    expect({
      runs: started.runs(),
      text: started.standing.textOf('harness'),
    }).toEqual({
      runs: [
        'show harness --kind process --brief',
        'show harness --kind process --brief',
      ],
      text: HARNESS_BLOCK,
    });
  });

  // Breaks if dispose leaves a run going, or a run settling after it still holds a block.
  it('dispose_DropsLateResults', async () => {
    const started = startStanding();
    const held = deferred<ProcessResult>();
    started.processes.script('decision', showArgs('harness'), held.promise);
    started.standing.refresh(['harness']);
    await settled();

    started.standing.dispose();
    held.resolve(ok(TWO_LINES));
    await settled();

    expect({
      text: started.standing.textOf('harness'),
      logs: started.logs,
      aborted: started.aborted(),
    }).toEqual({ text: null, logs: [], aborted: true });
  });

  // Breaks if the count includes the heading, or an unchanged read logs again.
  it('refresh_LogsTheRecordCountOnChange', async () => {
    const started = startStanding();
    started.processes.script('decision', showArgs('harness'), ok(TWO_LINES));

    started.standing.refresh(['harness']);
    await settled();
    started.standing.refresh(['harness']);
    await settled();

    expect(started.logs).toEqual([TWO_RECORDS]);
  });
});
