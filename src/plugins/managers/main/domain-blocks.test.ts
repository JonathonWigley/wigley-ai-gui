import { describe, expect, it } from 'vitest';
import type { ProcessResult } from '../../../contracts/processes';
import { FakeProcesses } from '../../../shared/fake-processes';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import {
  createDomainBlocks,
  type DomainBlockSource,
  recordCount,
} from './domain-blocks';
import { STANDING_INSTRUCTIONS } from './standing-instructions';
import { WORKER_RULES } from './worker-rules';

const settled = () => new Promise((settle) => setImmediate(settle));

const showArgs = (domain: string) => [
  'show',
  domain,
  '--own',
  '--kind',
  'process',
  '--brief',
  '--qualified',
];

const PUSH_LINE =
  'D32 [push] Push only when the user asks — why: pushes reach the team — user 2026-12-01';
const MERGE_LINE =
  'D33 [merge] Merge feature branches with --no-ff — why: keeps the history — user 2026-12-02 (until 2026-12-31)';
const TWO_LINES = `${PUSH_LINE}\n${MERGE_LINE}\n`;
const HARNESS_BLOCK = `Standing instructions (harness)\n${PUSH_LINE}\n${MERGE_LINE}`;
const FOUR_LINES = `${TWO_LINES}${TWO_LINES}`;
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

const PUSH_BLOCK = `Standing instructions (harness)\n${PUSH_LINE}`;
const UNKNOWN_DOMAIN = exited(2, "decision: unknown domain 'harness'\n");
const BAD_LINE = exited(1, 'ValueError: bad line\n');
const TREE_ERROR_LINE =
  'decision: /domains/managers/domain.json: expected a JSON object';
const TREE_ERROR = exited(2, `${TREE_ERROR_LINE}\n`);

// Each `changed` call, as [domain, before, after].
type ChangedCall = [string, string | null, string | null];

// The blocks over `processes`; `changed` records each call in `calls`, then runs `onChanged`.
function startBlocks(
  source: DomainBlockSource = STANDING_INSTRUCTIONS,
  processes = new FakeProcesses(),
  onChanged?: () => void,
) {
  const logs: string[] = [];
  const signals: AbortSignal[] = [];
  const calls: ChangedCall[] = [];
  const clock = { now: 0 };
  const blocks = createDomainBlocks({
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
    source,
    now: () => clock.now,
    changed: (domain, before, after) => {
      calls.push([domain, before, after]);
      onChanged?.();
    },
  });
  return {
    blocks,
    processes,
    logs,
    calls,
    clock,
    runs: () => processes.runs.map(({ args }) => args.join(' ')),
    aborted: () => signals.some((signal) => signal.aborted),
  };
}

function scriptShow(
  started: ReturnType<typeof startBlocks>,
  domain: string,
  shown: ProcessResult | Error | Promise<ProcessResult>,
  every = shown,
): void {
  const args = showArgs(domain);
  started.processes.script('decision', args, shown);
  started.processes.script('decision', [...args, '--unpinned'], every);
}

describe('createDomainBlocks', () => {
  // Each entry is one `refresh(['harness'])` answered by that result, or by no program for null; the source is the
  // standing instructions unless the row names another.
  // Breaks if a failed read loses the last good block, an unknown domain or a missing program keeps it, a domain tree
  // `decision` cannot load drops it, or a failure is logged again on each read.
  it.each<{
    case: string;
    source?: DomainBlockSource;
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
      case: 'exit 0 empty after a good read holds nothing',
      reads: [ok(TWO_LINES), ok('')],
      text: null,
      logs: [TWO_RECORDS, 'standing instructions harness: 0 records'],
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
      case: 'exit 2 from a tree error after a good read keeps it, logged once',
      reads: [ok(TWO_LINES), TREE_ERROR, TREE_ERROR],
      text: HARNESS_BLOCK,
      logs: [TWO_RECORDS, `decision show harness exited 2: ${TREE_ERROR_LINE}`],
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
    {
      case: 'worker rules: exit 2 after a good read drops it',
      source: WORKER_RULES,
      reads: [
        ok('1. Send every form with ask_round.\n'),
        exited(2, "decision: unknown domain 'harness'\n"),
      ],
      text: null,
      logs: [
        'worker rules harness: 1 lines',
        "decision worker-rules harness exited 2: decision: unknown domain 'harness'",
      ],
    },
    {
      case: 'worker rules: exit 2 from a tree error after a good read keeps it',
      source: WORKER_RULES,
      reads: [ok('1. Send every form with ask_round.\n'), TREE_ERROR],
      text: 'Rules from harness:\n1. Send every form with ask_round.',
      logs: [
        'worker rules harness: 1 lines',
        `decision worker-rules harness exited 2: ${TREE_ERROR_LINE}`,
      ],
    },
  ])('refresh_Outcomes ($case)', async ({ source, reads, text, logs }) => {
    const started = startBlocks(source);
    const { program, args, everyRecordFlag } = source ?? STANDING_INSTRUCTIONS;
    const flags = everyRecordFlag === undefined ? [] : [everyRecordFlag];

    for (const read of reads) {
      if (read === null) {
        started.processes.scriptProgram(program, null);
      } else {
        started.processes.scriptProgram(program, {
          command: program,
          args: [],
        });
        started.processes.script(program, [...args('harness')], read);
        started.processes.script(program, [...args('harness'), ...flags], read);
      }
      started.blocks.refresh(['harness']);
      await settled();
    }

    expect({
      text: started.blocks.textOf('harness'),
      logs: started.logs,
      timeouts: [
        ...new Set(started.processes.runs.map((run) => run.timeoutMs)),
      ],
    }).toEqual({
      text,
      logs,
      timeouts: started.processes.runs.length === 0 ? [] : [30_000],
    });
  });

  // Breaks if a domain a manager no longer has keeps pinning its old block.
  it('refresh_ForgetsUnlistedDomains', async () => {
    const started = startBlocks();
    scriptShow(started, 'harness', ok(TWO_LINES));
    scriptShow(started, 'docs', ok(`${PUSH_LINE}\n`));
    started.blocks.refresh(['harness', 'docs']);
    await settled();

    started.blocks.refresh(['harness']);
    await settled();

    expect({
      harness: started.blocks.textOf('harness'),
      docs: started.blocks.textOf('docs'),
    }).toEqual({ harness: HARNESS_BLOCK, docs: null });
  });

  // Breaks if a block outlives a record that ends by itself, its end is read at the wrong moment, a record in words
  // counts as one that ends, a record only the full run prints is missed, or a missing program or an unknown domain
  // is never read again.
  it.each<{
    case: string;
    shown: string;
    every?: string;
    last: string | null;
    first: string | null;
  }>([
    {
      case: 'a date, held through its UTC day',
      shown: 'D1 A (until 2027-01-05)\nD2 B (until 2026-12-31)\n',
      last: '2026-12-31T23:59:59Z',
      first: '2027-01-01T00:00:00Z',
    },
    {
      case: 'a UTC time',
      shown: 'D1 A (until 2026-12-31T10:30Z)\n',
      last: '2026-12-31T10:29:59Z',
      first: '2026-12-31T10:30:00Z',
    },
    {
      case: 'only in the full run',
      shown: 'D1 A\n',
      every: 'D1 A\nD2 B (until 2026-12-31T10:30:15Z)\n',
      last: '2026-12-31T10:30:14Z',
      first: '2026-12-31T10:30:15Z',
    },
    {
      case: 'words, and an end already past',
      shown: 'D1 A (until the app ships)\nD2 B (until 2026-12-01)\n',
      last: '2030-01-01T00:00:00Z',
      first: null,
    },
  ])('follow_ReadsAgainOnceARecordEnds ($case)', async (row) => {
    const started = startBlocks();
    started.clock.now = Date.parse('2026-12-23T12:00:00Z');
    scriptShow(started, 'harness', ok(row.shown), ok(row.every ?? row.shown));
    const runsAt = async (time: string) => {
      started.clock.now = Date.parse(time);
      started.processes.runs.length = 0;
      started.blocks.follow(['harness']);
      await settled();
      return started.runs().length;
    };
    started.blocks.follow(['harness']);
    await settled();

    expect({
      last: row.last === null ? 0 : await runsAt(row.last),
      first: row.first === null ? 2 : await runsAt(row.first),
    }).toEqual({ last: 0, first: 2 });
  });

  it.each<{ case: string; fails: (processes: FakeProcesses) => void }>([
    {
      case: 'no program',
      fails: (processes) => processes.scriptProgram('decision', null),
    },
    {
      case: 'an unknown domain',
      fails: (processes) =>
        processes.script('decision', showArgs('harness'), UNKNOWN_DOMAIN),
    },
  ])('follow_AfterNoBlock_ReadsAgain ($case)', async ({ fails }) => {
    const started = startBlocks();
    fails(started.processes);
    started.blocks.follow(['harness']);
    await settled();

    started.processes.scriptProgram('decision', {
      command: 'decision',
      args: [],
    });
    scriptShow(started, 'harness', ok(TWO_LINES));
    started.blocks.follow(['harness']);
    await settled();

    expect(started.blocks.textOf('harness')).toBe(HARNESS_BLOCK);
  });

  // Breaks if every row change reruns domains already read, or misses a domain new to the list.
  it('ensure_RunsOnlyUnreadDomains', async () => {
    const started = startBlocks();
    scriptShow(started, 'harness', ok(TWO_LINES));
    scriptShow(started, 'docs', ok(`${PUSH_LINE}\n`));
    started.blocks.refresh(['harness']);
    await settled();
    started.processes.runs.length = 0;

    started.blocks.ensure(['harness', 'docs']);
    await settled();

    expect(started.runs()).toEqual([
      'show docs --own --kind process --brief --qualified',
      'show docs --own --kind process --brief --qualified --unpinned',
    ]);
  });

  // Breaks if a domain whose first read failed is never read again by `ensure`, or one the program does not know is.
  it.each<{
    case: string;
    first: ProcessResult | Error;
    runs: number;
    text: string | null;
  }>([
    {
      case: 'exit 1 retried',
      first: exited(1, 'ValueError: bad line\n'),
      runs: 3,
      text: HARNESS_BLOCK,
    },
    {
      case: 'a timeout retried',
      first: TIMED_OUT,
      runs: 3,
      text: HARNESS_BLOCK,
    },
    {
      case: 'a failed run retried',
      first: new Error('spawn failed'),
      runs: 3,
      text: HARNESS_BLOCK,
    },
    {
      case: 'exit 2 not retried',
      first: exited(2, "decision: unknown domain 'harness'\n"),
      runs: 1,
      text: null,
    },
  ])('ensure_FailedFirstRead ($case)', async ({ first, runs, text }) => {
    const started = startBlocks();
    scriptShow(started, 'harness', first);
    started.blocks.ensure(['harness']);
    await settled();
    scriptShow(started, 'harness', ok(TWO_LINES));

    started.blocks.ensure(['harness']);
    await settled();

    expect({
      runs: started.runs().length,
      text: started.blocks.textOf('harness'),
    }).toEqual({ runs, text });
  });

  // Breaks if a burst of requests runs one read each, or a request during a run is lost.
  it('refresh_DuringARun_RunsOnceMoreAfter', async () => {
    const started = startBlocks();
    const held = deferred<ProcessResult>();
    scriptShow(started, 'harness', held.promise);
    started.blocks.refresh(['harness']);
    started.blocks.refresh(['harness']);
    started.blocks.refresh(['harness']);
    await settled();
    scriptShow(started, 'harness', ok(TWO_LINES));

    held.resolve(ok(`${PUSH_LINE}\n`));
    await settled();

    expect({
      runs: started.runs(),
      text: started.blocks.textOf('harness'),
    }).toEqual({
      runs: [
        'show harness --own --kind process --brief --qualified',
        'show harness --own --kind process --brief --qualified --unpinned',
        'show harness --own --kind process --brief --qualified',
        'show harness --own --kind process --brief --qualified --unpinned',
      ],
      text: HARNESS_BLOCK,
    });
  });

  // Breaks if dispose leaves a run going, or a run settling after it still holds a block.
  it('dispose_DropsLateResults', async () => {
    const started = startBlocks();
    const held = deferred<ProcessResult>();
    scriptShow(started, 'harness', held.promise);
    started.blocks.refresh(['harness']);
    await settled();

    started.blocks.dispose();
    held.resolve(ok(TWO_LINES));
    await settled();

    expect({
      text: started.blocks.textOf('harness'),
      logs: started.logs,
      aborted: started.aborted(),
    }).toEqual({ text: null, logs: [], aborted: true });
  });

  // Breaks if the count includes the heading, or an unchanged read logs again.
  it('refresh_LogsTheRecordCountOnChange', async () => {
    const started = startBlocks();
    scriptShow(started, 'harness', ok(TWO_LINES));

    started.blocks.refresh(['harness']);
    await settled();
    started.blocks.refresh(['harness']);
    await settled();

    expect(started.logs).toEqual([TWO_RECORDS]);
  });

  // Breaks if a failure or a change of the count alone tells `changed`, a move from no program to an empty read tells none, a real change or a first read tells none, or it fires after `dispose`.
  it.each<{ case: string; steps: Step[]; calls: ChangedCall[] }>([
    {
      case: 'first read',
      steps: [ok(TWO_LINES)],
      calls: [['harness', null, HARNESS_BLOCK]],
    },
    {
      case: 'first read building no block',
      steps: [ok('')],
      calls: [['harness', null, null]],
    },
    {
      case: 'same block again',
      steps: [ok(TWO_LINES), ok(TWO_LINES)],
      calls: [['harness', null, HARNESS_BLOCK]],
    },
    {
      case: 'new block',
      steps: [ok(TWO_LINES), ok(`${PUSH_LINE}\n`)],
      calls: [
        ['harness', null, HARNESS_BLOCK],
        ['harness', HARNESS_BLOCK, PUSH_BLOCK],
      ],
    },
    {
      case: 'unknown-domain exit after a block',
      steps: [ok(TWO_LINES), UNKNOWN_DOMAIN],
      calls: [
        ['harness', null, HARNESS_BLOCK],
        ['harness', HARNESS_BLOCK, null],
      ],
    },
    {
      case: 'unknown-domain exit after an unknown-domain exit',
      steps: [UNKNOWN_DOMAIN, UNKNOWN_DOMAIN],
      calls: [['harness', null, null]],
    },
    {
      case: 'the same block with more left out',
      steps: [ok(TWO_LINES), { shown: ok(TWO_LINES), every: ok(FOUR_LINES) }],
      calls: [['harness', null, HARNESS_BLOCK]],
    },
    { case: 'a kept failure', steps: [BAD_LINE], calls: [] },
    {
      case: 'a kept failure after a block',
      steps: [ok(TWO_LINES), BAD_LINE],
      calls: [['harness', null, HARNESS_BLOCK]],
    },
    {
      case: 'refreshed away, then read again',
      steps: [ok(TWO_LINES), 'away', ok(TWO_LINES)],
      calls: [
        ['harness', null, HARNESS_BLOCK],
        ['harness', null, HARNESS_BLOCK],
      ],
    },
    {
      case: 'no program, then the program with no records',
      steps: ['noProgram', ok('')],
      calls: [
        ['harness', null, null],
        ['harness', null, null],
      ],
    },
    {
      case: 'a run settling after dispose',
      steps: ['disposedMidRun'],
      calls: [],
    },
  ])(
    'changed_FiresWhenTheHeldValueIsSetOrChanges ($case)',
    async ({ steps, calls }) => {
      const started = startBlocks();

      await runSteps(started, steps);

      expect(started.calls).toEqual(calls);
    },
  );

  // Breaks if a throwing callback stops the run asked for during the first, or logs on every change.
  it('changed_Throws_LogsOnceAndRunsAgain', async () => {
    const started = startBlocks(undefined, undefined, () => {
      throw new Error('boom');
    });
    const held = deferred<ProcessResult>();
    scriptShow(started, 'harness', held.promise);
    started.blocks.refresh(['harness']);
    started.blocks.refresh(['harness']);
    await settled();
    scriptShow(started, 'harness', ok(`${PUSH_LINE}\n`));

    held.resolve(ok(TWO_LINES));
    await settled();

    expect({
      runs: started.runs().length,
      text: started.blocks.textOf('harness'),
      logs: started.logs,
    }).toEqual({
      runs: 4,
      text: PUSH_BLOCK,
      logs: [
        TWO_RECORDS,
        'decision show harness changed callback failed: boom',
        'standing instructions harness: 1 records',
      ],
    });
  });

  // Breaks if a domain counts as read before it holds a value, after a first read either of whose runs failed, or once
  // forgotten; if the count of records left out misses a later read, or changes on a read whose count run failed; or if
  // a domain counts as settled before its first read ends or once forgotten.
  it.each<{
    case: string;
    steps: Step[];
    isRead: boolean;
    notShown: number;
    isSettled: boolean;
  }>([
    {
      case: 'before a read',
      steps: [],
      isRead: false,
      notShown: 0,
      isSettled: false,
    },
    {
      case: 'after a read that shows every record',
      steps: [ok(TWO_LINES)],
      isRead: true,
      notShown: 0,
      isSettled: true,
    },
    {
      case: 'after a read that leaves two of four out',
      steps: [{ shown: ok(TWO_LINES), every: ok(FOUR_LINES) }],
      isRead: true,
      notShown: 2,
      isSettled: true,
    },
    {
      case: 'after a read that shows none of four',
      steps: [{ shown: ok(''), every: ok(FOUR_LINES) }],
      isRead: true,
      notShown: 4,
      isSettled: true,
    },
    {
      case: 'after a read whose count alone moved',
      steps: [ok(TWO_LINES), { shown: ok(TWO_LINES), every: ok(FOUR_LINES) }],
      isRead: true,
      notShown: 2,
      isSettled: true,
    },
    {
      case: 'after a count then a failed count run',
      steps: [
        { shown: ok(TWO_LINES), every: ok(FOUR_LINES) },
        { shown: ok(''), every: BAD_LINE },
      ],
      isRead: true,
      notShown: 2,
      isSettled: true,
    },
    {
      case: 'after an unknown domain',
      steps: [{ shown: ok(''), every: ok(FOUR_LINES) }, UNKNOWN_DOMAIN],
      isRead: true,
      notShown: 0,
      isSettled: true,
    },
    {
      case: 'after a first kept failure',
      steps: [BAD_LINE],
      isRead: false,
      notShown: 0,
      isSettled: true,
    },
    {
      case: 'after a first read whose count run failed',
      steps: [{ shown: ok(TWO_LINES), every: BAD_LINE }],
      isRead: false,
      notShown: 0,
      isSettled: true,
    },
    {
      case: 'after a refresh that forgets it',
      steps: [{ shown: ok(''), every: ok(FOUR_LINES) }, 'away'],
      isRead: false,
      notShown: 0,
      isSettled: false,
    },
  ])(
    'isReadAndNotShownOf_FollowTheHeldValue ($case)',
    async ({ steps, isRead, notShown, isSettled }) => {
      const started = startBlocks();

      await runSteps(started, steps);

      expect({
        isRead: started.blocks.isRead('harness'),
        notShown: started.blocks.notShownOf('harness'),
        isSettled: started.blocks.isSettled('harness'),
      }).toEqual({ isRead, notShown, isSettled });
    },
  );
});

describe('recordCount', () => {
  // Breaks if the heading or a blank line counts as a record, or no block counts any.
  it.each<{ case: string; block: string | null; count: number }>([
    { case: 'no block', block: null, count: 0 },
    { case: 'two records', block: HARNESS_BLOCK, count: 2 },
    {
      case: 'a blank line between records',
      block: `Standing instructions (harness)\n${PUSH_LINE}\n\n${MERGE_LINE}`,
      count: 2,
    },
  ])(
    'recordCount_CountsNonBlankLinesBelowTheHeading ($case)',
    ({ block, count }) => {
      expect(recordCount(block)).toBe(count);
    },
  );
});

// One `refresh(['harness'])` answered by a result, or by one for each of its two runs; `away`, a `refresh([])` that forgets it; `disposedMidRun`, a
// `refresh(['harness'])` whose run settles with a block after `dispose`; `noProgram`, a `refresh(['harness'])` with no
// decision program.
type Step =
  | ProcessResult
  | { shown: ProcessResult; every: ProcessResult }
  | 'away'
  | 'disposedMidRun'
  | 'noProgram';

async function runSteps(
  started: ReturnType<typeof startBlocks>,
  steps: readonly Step[],
) {
  for (const step of steps) {
    if (step === 'away') {
      started.blocks.refresh([]);
    } else if (step === 'disposedMidRun') {
      const held = deferred<ProcessResult>();
      scriptShow(started, 'harness', held.promise);
      started.blocks.refresh(['harness']);
      await settled();
      started.blocks.dispose();
      held.resolve(ok(TWO_LINES));
    } else if (step === 'noProgram') {
      started.processes.scriptProgram('decision', null);
      started.blocks.refresh(['harness']);
    } else {
      started.processes.scriptProgram('decision', {
        command: 'decision',
        args: [],
      });
      const { shown, every } =
        'shown' in step ? step : { shown: step, every: step };
      scriptShow(started, 'harness', shown, every);
      started.blocks.refresh(['harness']);
    }
    await settled();
  }
}
