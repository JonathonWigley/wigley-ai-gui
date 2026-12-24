import { describe, expect, it } from 'vitest';
import type { ProgramCandidate } from '../../../contracts/platform';
import type {
  ProcessResult,
  ProcessRunOptions,
} from '../../../contracts/processes';
import { errorText } from '../../../shared/error-text';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import type { CardMove } from '../contract';
import { createBoardWriter, type WriteOutcome } from './board-writer';

const settled = () => new Promise((settle) => setImmediate(settle));

const INTAKE: ProgramCandidate = { command: 'intake', args: [] };

function exited(code: number, stdout = '', stderr = ''): ProcessResult {
  return { code, stdout, stderr, timedOut: false };
}

// intake's `--json` outcome line: `written` on `managers/I7`, with `fields` over the defaults.
function outcomeLine(fields: Record<string, unknown> = {}): string {
  return `${JSON.stringify({
    version: 1,
    outcome: 'written',
    ledger: 'managers',
    id: 'I7',
    events: ['link'],
    reasons: [],
    ...fields,
  })}\n`;
}

// What `intake batch --json` prints for one outcome per op, each `written` with `fields` over the defaults; it exits 1
// when an op is refused.
function batchAnswer(...ops: Record<string, unknown>[]): ProcessResult {
  return exited(
    ops.some(({ outcome }) => outcome === 'refused') ? 1 : 0,
    `${JSON.stringify({
      version: 1,
      outcomes: ops.map((fields) => JSON.parse(outcomeLine(fields))),
    })}\n`,
  );
}

// A writer whose renumber seq per ledger is `state.seqs`. `answer` settles each run, which rejects with
// `Stopped intake` once its signal aborts, and by default prints `written` for the item the args name; `programs` are
// the lookups' answers in turn, the last one repeated.
function startWriter() {
  const runs: string[][] = [];
  const options: ProcessRunOptions[] = [];
  const signals: AbortSignal[] = [];
  const logs: string[] = [];
  const state: {
    answer: (args: string[]) => Promise<ProcessResult>;
    programs: (ProgramCandidate | null)[];
    seqs: Record<string, number>;
  } = {
    answer: (args) =>
      Promise.resolve(
        exited(
          0,
          outcomeLine({
            id: /^I\d+$/.test(args[2] ?? '') ? args[2] : 'I9',
          }),
        ),
      ),
    programs: [INTAKE],
    seqs: {},
  };
  const writer = createBoardWriter({
    processes: {
      resolveProgram: () =>
        Promise.resolve(
          state.programs.length > 1
            ? (state.programs.shift() ?? null)
            : (state.programs[0] ?? null),
        ),
      run: (command, args, runOptions) => {
        runs.push(args);
        options.push(runOptions ?? {});
        if (runOptions?.signal !== undefined) {
          signals.push(runOptions.signal);
        }
        return new Promise((resolve, reject) => {
          runOptions?.signal?.addEventListener('abort', () =>
            reject(new Error(`Stopped ${command}`)),
          );
          state.answer(args).then(resolve, reject);
        });
      },
    },
    renumberSeqOf: (ledger) => state.seqs[ledger] ?? null,
    log: (line) => logs.push(line),
  });
  return { writer, runs, options, signals, logs, state };
}

const I7 = 'managers/I7';
const I8 = 'managers/I8';

describe('createBoardWriter', () => {
  // Breaks if a move kind runs the wrong command or flag, `in progress` is split, a null waits text is sent as the empty
  // text intake refuses, a clear sends another kind, `--since-renumber` is missing, sent without a seq, read from
  // another ledger or sent on the install card's add, `--json` is missing or not last, or the install card loses its
  // source, route or waits, or its title repeats the item's verb.
  it.each<{
    case: string;
    move: CardMove;
    seqs?: Record<string, number>;
    args: string[];
  }>([
    {
      case: 'start with a seq',
      move: { card: I7, kind: 'start' },
      seqs: { managers: 3 },
      args: [
        'update',
        'managers',
        'I7',
        '--state',
        'in progress',
        '--actor',
        'app',
        '--since-renumber',
        '3',
        '--json',
      ],
    },
    {
      case: 'start with no seq',
      move: { card: I7, kind: 'start' },
      args: [
        'update',
        'managers',
        'I7',
        '--state',
        'in progress',
        '--actor',
        'app',
        '--json',
      ],
    },
    {
      case: 'start with a seq for another ledger only',
      move: { card: 'auri-engine/I2', kind: 'start' },
      seqs: { managers: 3 },
      args: [
        'update',
        'auri-engine',
        'I2',
        '--state',
        'in progress',
        '--actor',
        'app',
        '--json',
      ],
    },
    {
      case: 'waits with text',
      move: {
        card: I7,
        kind: 'waits',
        waits: { kind: 'answer', text: 'Which branch' },
      },
      seqs: { managers: 3 },
      args: [
        'update',
        'managers',
        'I7',
        '--waits',
        'answer',
        'Which branch',
        '--actor',
        'app',
        '--since-renumber',
        '3',
        '--json',
      ],
    },
    {
      case: 'waits with a null text',
      move: { card: I7, kind: 'waits', waits: { kind: 'review', text: null } },
      args: [
        'update',
        'managers',
        'I7',
        '--waits',
        'review',
        '--actor',
        'app',
        '--json',
      ],
    },
    {
      case: 'clearWaits',
      move: { card: I7, kind: 'clearWaits', clears: 'input' },
      seqs: { managers: 3 },
      args: [
        'update',
        'managers',
        'I7',
        '--clear-waits',
        'input',
        '--actor',
        'app',
        '--since-renumber',
        '3',
        '--json',
      ],
    },
    {
      case: 'close',
      move: {
        card: I7,
        kind: 'close',
        evidence: 'Shipped the fix',
        cause: 'result',
      },
      seqs: { managers: 3 },
      args: [
        'close',
        'managers',
        'I7',
        '--evidence=Shipped the fix',
        '--actor',
        'app',
        '--since-renumber',
        '3',
        '--json',
      ],
    },
    {
      case: 'link with a seq',
      move: { card: I7, kind: 'link', row: 'w1' },
      seqs: { managers: 3 },
      args: [
        'link',
        'managers',
        'I7',
        '--row',
        'w1',
        '--since-renumber',
        '3',
        '--json',
      ],
    },
    {
      case: 'verdict with a seq',
      move: {
        card: I7,
        kind: 'verdict',
        verdict: {
          kind: 'changed',
          measured: '2.5x',
          source: 'metrics/x/report.md item 3',
        },
      },
      seqs: { managers: 3 },
      args: [
        'verdict',
        'managers',
        'I7',
        '--verdict',
        'changed',
        '--measured=2.5x',
        '--source=metrics/x/report.md item 3',
        '--actor',
        'app',
        '--since-renumber',
        '3',
        '--json',
      ],
    },
    {
      case: 'verdict whose measured value starts with a dash, as one argument',
      move: {
        card: I7,
        kind: 'verdict',
        verdict: { kind: 'changed', measured: '-40%', source: '-r.md' },
      },
      args: [
        'verdict',
        'managers',
        'I7',
        '--verdict',
        'changed',
        '--measured=-40%',
        '--source=-r.md',
        '--actor',
        'app',
        '--json',
      ],
    },
    {
      case: 'link with no seq',
      move: { card: I7, kind: 'link', row: 'w1' },
      args: ['link', 'managers', 'I7', '--row', 'w1', '--json'],
    },
    {
      case: 'unlink',
      move: { card: I7, kind: 'unlink', row: 'w1', stopped: null },
      seqs: { managers: 3 },
      args: [
        'unlink',
        'managers',
        'I7',
        '--row',
        'w1',
        '--since-renumber',
        '3',
        '--json',
      ],
    },
    {
      case: 'unlink with a stopped line, as one argument',
      move: {
        card: I7,
        kind: 'unlink',
        row: 'w1',
        stopped: '-- stopped at step 2',
      },
      seqs: { managers: 3 },
      args: [
        'unlink',
        'managers',
        'I7',
        '--row',
        'w1',
        '--stopped=-- stopped at step 2',
        '--since-renumber',
        '3',
        '--json',
      ],
    },
    {
      case: 'plan',
      move: { card: I7, kind: 'plan', folder: '/repo/docs/plan a' },
      seqs: { managers: 3 },
      args: [
        'update',
        'managers',
        'I7',
        '--plan=/repo/docs/plan a',
        '--actor',
        'app',
        '--since-renumber',
        '3',
        '--json',
      ],
    },
    {
      case: 'plan cleared',
      move: { card: I7, kind: 'plan', folder: null },
      args: [
        'update',
        'managers',
        'I7',
        '--plan=none',
        '--actor',
        'app',
        '--json',
      ],
    },
    {
      case: 'install with a seq',
      move: { card: I7, kind: 'install', text: 'install Auri 1.79.0' },
      seqs: { managers: 3 },
      args: [
        'add',
        'managers',
        '--request=install Auri 1.79.0',
        '--title=Install Auri 1.79.0',
        '--route',
        'follow-up',
        `--source=${I7}`,
        '--waits',
        'install',
        'install Auri 1.79.0',
        '--actor',
        'app',
        '--json',
      ],
    },
  ])('write_RunsEachMoveAsIntakeArgs ($case)', async ({ move, seqs, args }) => {
    const { writer, runs, state } = startWriter();
    state.seqs = seqs ?? {};

    await writer.write(move);

    expect(runs).toEqual([args]);
  });

  // Breaks if the install title keeps the text's line breaks or runs of spaces, or passes intake's 40 code points.
  it('write_RunsEachMoveAsIntakeArgs (a long install title is one line, cut to 40 code points)', async () => {
    const { writer, runs } = startWriter();
    const text =
      '  install\n  Auri 1.79.0 from the release branch of the app  ';

    await writer.write({ card: I7, kind: 'install', text });

    const title =
      runs[0]
        ?.find((arg) => arg.startsWith('--title='))
        ?.slice('--title='.length) ?? '';
    expect({
      starts: title.startsWith('Install Auri 1.79.0 from the release'),
      oneLine: !title.includes('\n') && !title.includes('  '),
      fits: Array.from(title).length <= 40,
    }).toEqual({ starts: true, oneLine: true, fits: true });
  });

  // Breaks if the outcome is read from the exit code or from any line but the last, the card is the one asked rather
  // than the one the line names, a null id or the reasons are lost, or the install outcome names the source card.
  it.each<{
    case: string;
    move?: CardMove;
    result: ProcessResult;
    outcome: WriteOutcome;
  }>([
    {
      case: 'written',
      result: exited(0, outcomeLine()),
      outcome: { kind: 'written', card: I7 },
    },
    {
      case: 'unchanged',
      result: exited(0, outcomeLine({ outcome: 'unchanged', events: [] })),
      outcome: { kind: 'unchanged', card: I7 },
    },
    {
      case: 'not-yet with reasons',
      result: exited(
        1,
        outcomeLine({
          outcome: 'not-yet',
          events: [],
          reasons: ['I7 is captured', 'route it first'],
        }),
      ),
      outcome: {
        kind: 'not-yet',
        card: I7,
        reasons: ['I7 is captured', 'route it first'],
      },
    },
    {
      case: 'refused with a null id',
      result: exited(
        1,
        outcomeLine({
          outcome: 'refused',
          id: null,
          events: [],
          reasons: ['no item I7'],
        }),
      ),
      outcome: { kind: 'refused', card: null, reasons: ['no item I7'] },
    },
    {
      case: 'another id than asked',
      result: exited(0, outcomeLine({ id: 'I13' })),
      outcome: { kind: 'written', card: 'managers/I13' },
    },
    {
      case: 'another ledger name than asked',
      result: exited(0, outcomeLine({ ledger: 'auri-managers' })),
      outcome: { kind: 'written', card: 'auri-managers/I7' },
    },
    {
      case: 'install names the new card',
      move: { card: I7, kind: 'install', text: 'install Auri 1.79.0' },
      result: exited(0, outcomeLine({ id: 'I12', events: ['add'] })),
      outcome: { kind: 'written', card: 'managers/I12' },
    },
    {
      case: 'a note before the line',
      result: exited(0, `pushing in the background\n${outcomeLine()}\n`),
      outcome: { kind: 'written', card: I7 },
    },
    {
      case: 'not-yet with exit 0',
      result: exited(
        0,
        outcomeLine({ outcome: 'not-yet', events: [], reasons: ['offered'] }),
      ),
      outcome: { kind: 'not-yet', card: I7, reasons: ['offered'] },
    },
    {
      case: 'written with exit 1',
      result: exited(1, outcomeLine()),
      outcome: { kind: 'written', card: I7 },
    },
  ])('write_ReadsTheOutcomeLine ($case)', async (row) => {
    const { writer, state } = startWriter();
    state.answer = () => Promise.resolve(row.result);

    const outcome = await writer.write(
      row.move ?? { card: I7, kind: 'link', row: 'w1' },
    );

    expect(outcome).toEqual(row.outcome);
  });

  // Breaks if a failure rejects `write`, resolves anything but `failed`, stops the writes after it, logs no line or
  // logs it twice, a missed program lookup is kept, the exit code passes a line that is not the outcome shape, or a
  // move with no card id still runs.
  it.each<{
    case: string;
    card?: string;
    setup?: (state: ReturnType<typeof startWriter>['state']) => void;
    failing?: ProcessResult;
    runs: number;
  }>([
    {
      case: 'no program',
      setup: (state) => {
        state.programs = [null, null, INTAKE];
      },
      runs: 1,
    },
    {
      case: 'a throw',
      setup: (state) => {
        state.answer = (args) =>
          args.includes('w1')
            ? Promise.reject(new Error('Could not run intake: EACCES'))
            : Promise.resolve(exited(0, outcomeLine({ id: 'I8' })));
      },
      runs: 3,
    },
    {
      case: 'a timeout',
      failing: { code: -1, stdout: '', stderr: '', timedOut: true },
      runs: 3,
    },
    {
      case: 'unparseable stdout',
      failing: exited(0, '{"version": 1,\n'),
      runs: 3,
    },
    {
      case: 'a version other than 1',
      failing: exited(0, outcomeLine({ version: 2 })),
      runs: 3,
    },
    {
      case: 'an unknown outcome word',
      failing: exited(0, outcomeLine({ outcome: 'skipped' })),
      runs: 3,
    },
    {
      case: 'written with a null id',
      failing: exited(0, outcomeLine({ id: null })),
      runs: 3,
    },
    {
      case: 'reasons not a string array',
      failing: exited(1, outcomeLine({ outcome: 'refused', reasons: [1] })),
      runs: 3,
    },
    {
      case: 'exit 2 with empty stdout',
      failing: exited(2, '', 'usage: intake link <ledger> <id> --row <row>\n'),
      runs: 3,
    },
    {
      case: "an older tool's event line",
      failing: exited(0, 'I9 link\n'),
      runs: 3,
    },
    { case: 'a bad card id', card: 'managers', runs: 1 },
  ])('write_FailsAndGoesOn ($case)', async (row) => {
    const started = startWriter();
    const { failing } = row;
    if (failing !== undefined) {
      started.state.answer = (args) =>
        Promise.resolve(
          args.includes('w1') ? failing : exited(0, outcomeLine({ id: 'I8' })),
        );
    }
    row.setup?.(started.state);
    const failingMove: CardMove = {
      card: row.card ?? I7,
      kind: 'link',
      row: 'w1',
    };

    const first = await started.writer.write(failingMove);
    const second = await started.writer.write(failingMove);
    const next = await started.writer.write({
      card: I8,
      kind: 'link',
      row: 'w2',
    });

    expect({
      kinds: [first.kind, second.kind],
      logs: started.logs,
      next,
      runs: started.runs.length,
    }).toEqual({
      kinds: ['failed', 'failed'],
      logs: [first.kind === 'failed' ? first.error : ''],
      next: { kind: 'written', card: I8 },
      runs: row.runs,
    });
  });

  // Breaks if the no-program line is not the shared lookup message.
  it('write_FailsAndGoesOn (no program logs the lookup message)', async () => {
    const { writer, state, logs } = startWriter();
    state.programs = [null];

    await writer.write({ card: I7, kind: 'start' });

    expect(logs).toEqual([programNotFoundMessage('intake')]);
  });

  // Breaks if a capture runs without `--json`, reads its card from anything but a `written` outcome line, resolves on
  // a refusal or an older tool's event line, or rejects without the tool's reason.
  it.each<{
    case: string;
    result: ProcessResult;
    read: unknown;
  }>([
    {
      case: 'written',
      result: exited(0, outcomeLine({ events: ['add'] })),
      read: I7,
    },
    {
      case: 'refused',
      result: exited(
        1,
        outcomeLine({
          outcome: 'refused',
          id: null,
          events: [],
          reasons: ['the text is empty'],
        }),
      ),
      read: { rejected: expect.stringContaining('the text is empty') },
    },
    {
      case: "an older tool's I7 add line",
      result: exited(0, 'I7 add\n'),
      read: { rejected: expect.any(String) },
    },
  ])('capture_ReadsTheNewId ($case)', async ({ result, read }) => {
    const { writer, runs, state } = startWriter();
    state.answer = () => Promise.resolve(result);

    const captured = await writer
      .capture('managers', 'hello', 'chat:m1')
      .catch((error: unknown) => ({ rejected: errorText(error) }));

    expect({ captured, runs }).toEqual({
      captured: read,
      runs: [
        [
          'capture',
          'managers',
          '--text=hello',
          '--source=chat:m1',
          '--actor',
          'app',
          '--json',
        ],
      ],
    });
  });

  // Breaks if a write or capture run drops either intake wait, or sets one that outlasts the run's timeout kill.
  it('writes_SetIntakeWaitsUnderTheTimeout', async () => {
    const { writer, options } = startWriter();

    await writer.write({ card: I7, kind: 'start' });
    await writer.capture('managers', 'hello', 'chat:m1');

    const waitsOf = (run: ProcessRunOptions) => {
      const timeoutSeconds = (run.timeoutMs ?? 0) / 1000;
      const isUnder = (name: string) => {
        const seconds = Number(run.setEnv?.[name]);
        return seconds > 0 && seconds < timeoutSeconds;
      };
      return {
        commit: isUnder('INTAKE_COMMIT_WAIT'),
        lock: isUnder('INTAKE_LOCK_WAIT'),
      };
    };
    expect(options.map(waitsOf)).toEqual([
      { commit: true, lock: true },
      { commit: true, lock: true },
    ]);
  });

  // Breaks if a capture starts while an earlier write still runs, or two writes interleave.
  it('writes_RunOneAtATime', async () => {
    const { writer, runs, state } = startWriter();
    const held = deferred<ProcessResult>();
    const answer = state.answer;
    state.answer = (args) =>
      args.includes('I7') ? held.promise : answer(args);

    const first = writer.write({ card: I7, kind: 'start' });
    await settled();
    const second = writer.write({ card: I8, kind: 'start' });
    const captured = writer.capture('managers', 'hello', 'chat:m1');
    await settled();
    const whileHeld = runs.map((args) => args[0]);
    held.resolve(exited(0, outcomeLine()));
    await Promise.all([first, second, captured]);

    expect({ whileHeld, all: runs.map((args) => args.join(' ')) }).toEqual({
      whileHeld: ['update'],
      all: [
        'update managers I7 --state in progress --actor app --json',
        'update managers I8 --state in progress --actor app --json',
        'capture managers --text=hello --source=chat:m1 --actor app --json',
      ],
    });
  });

  // Breaks if moves waiting for one run take a run each, an op drops or misnames a field or carries the actor, a move
  // joins another ledger's batch or passes a write queued before it, or an outcome reaches another move than its own.
  it('writes_WaitingForOneRun_AreOneBatchPerLedger', async () => {
    const { writer, runs, options, state } = startWriter();
    const answer = state.answer;
    state.answer = (args) =>
      args[0] === 'batch'
        ? Promise.resolve(
            batchAnswer(
              { id: 'I7' },
              { id: 'I8', outcome: 'unchanged' },
              { id: 'I7' },
              { id: 'I8' },
              { id: 'I12' },
            ),
          )
        : answer(args);
    state.seqs = { managers: 3 };

    const outcomes = await Promise.all([
      writer.write({
        card: I7,
        kind: 'waits',
        waits: { kind: 'input', text: 'a form' },
      }),
      writer.write({ card: I8, kind: 'clearWaits', clears: 'review' }),
      writer.write({ card: I7, kind: 'unlink', row: 'w1', stopped: '-- off' }),
      writer.write({ card: I8, kind: 'plan', folder: null }),
      writer.write({ card: I7, kind: 'install', text: 'install Auri 1.79.0' }),
      writer.write({ card: 'docs/I1', kind: 'start' }),
      writer.write({
        card: I7,
        kind: 'verdict',
        verdict: { kind: 'confirmed', measured: '3 s', source: 'report.md' },
      }),
      writer.write({ card: I8, kind: 'start' }),
    ]);

    expect({
      runs: runs.map((args) => args.slice(0, 3).join(' ')),
      batch: runs[0],
      ops: JSON.parse(options[0].input ?? ''),
      others: options.slice(1).map(({ input }) => input),
      outcomes: outcomes.slice(0, 5),
    }).toEqual({
      runs: [
        'batch managers --actor',
        'update docs I1',
        'verdict managers I7',
        'update managers I8',
      ],
      batch: ['batch', 'managers', '--actor', 'app', '--json'],
      ops: [
        {
          op: 'update',
          id: 'I7',
          waits: ['input', 'a form'],
          'since-renumber': '3',
        },
        {
          op: 'update',
          id: 'I8',
          'clear-waits': 'review',
          'since-renumber': '3',
        },
        {
          op: 'unlink',
          id: 'I7',
          row: 'w1',
          stopped: '-- off',
          'since-renumber': '3',
        },
        { op: 'update', id: 'I8', plan: 'none', 'since-renumber': '3' },
        {
          op: 'add',
          request: 'install Auri 1.79.0',
          title: 'Install Auri 1.79.0',
          route: 'follow-up',
          source: I7,
          waits: ['install', 'install Auri 1.79.0'],
        },
      ],
      others: [undefined, undefined, undefined],
      outcomes: [
        { kind: 'written', card: I7 },
        { kind: 'unchanged', card: I8 },
        { kind: 'written', card: I7 },
        { kind: 'written', card: I8 },
        { kind: 'written', card: 'managers/I12' },
      ],
    });
  });

  // Breaks if a refused move costs the others of its batch their write, or a batch that may have been written is
  // written again: only a batch intake says wrote nothing runs its moves alone.
  it.each<{
    case: string;
    batch: ProcessResult;
    outcomes: WriteOutcome['kind'][];
    runs: string[];
  }>([
    {
      case: 'one move refused',
      batch: batchAnswer(
        { id: 'I7', outcome: 'refused', reasons: ['done'] },
        { id: 'I8', outcome: 'not-written' },
      ),
      outcomes: ['refused', 'written'],
      runs: ['batch', 'update', 'link'],
    },
    {
      case: 'an input error',
      batch: exited(2, '', 'intake: op 1: update takes no colour\n'),
      outcomes: ['refused', 'written'],
      runs: ['batch', 'update', 'link'],
    },
    {
      case: 'the lock not taken in time',
      batch: exited(1, '', 'intake: the writer lock is held\n'),
      outcomes: ['failed', 'failed'],
      runs: ['batch'],
    },
    {
      case: 'a timeout',
      batch: { code: -1, stdout: '', stderr: '', timedOut: true },
      outcomes: ['failed', 'failed'],
      runs: ['batch'],
    },
    {
      case: 'an outcome missing',
      batch: batchAnswer({ id: 'I7' }),
      outcomes: ['failed', 'failed'],
      runs: ['batch'],
    },
  ])('writes_BatchWroteNothing ($case)', async (row) => {
    const { writer, runs, state, logs } = startWriter();
    state.answer = (args) =>
      Promise.resolve(
        args[0] === 'batch'
          ? row.batch
          : args[0] === 'update'
            ? exited(1, outcomeLine({ outcome: 'refused', reasons: ['done'] }))
            : exited(0, outcomeLine({ id: 'I8' })),
      );

    const outcomes = await Promise.all([
      writer.write({ card: I7, kind: 'start' }),
      writer.write({ card: I8, kind: 'link', row: 'w1' }),
    ]);

    expect({
      outcomes: outcomes.map(({ kind }) => kind),
      runs: runs.map(([command]) => command),
      logs: logs.length,
    }).toEqual({
      outcomes: row.outcomes,
      runs: row.runs,
      logs: row.outcomes.includes('failed') ? 1 : 0,
    });
  });

  it('write_SendsTheSeqReadWhenTheMoveWasHandedIn', async () => {
    const { writer, runs, state } = startWriter();
    const held = deferred<ProcessResult>();
    const answer = state.answer;
    state.answer = (args) =>
      args.includes('I7') ? held.promise : answer(args);
    state.seqs = { managers: 3 };

    const first = writer.write({ card: I7, kind: 'start' });
    await settled();
    const second = writer.write({ card: I8, kind: 'start' });
    await settled();
    state.seqs = { managers: 4 };
    held.resolve(exited(0, outcomeLine()));
    await Promise.all([first, second]);

    expect(runs[1]?.join(' ')).toBe(
      'update managers I8 --state in progress --actor app --since-renumber 3 --json',
    );
  });

  // Breaks if dispose leaves a run going, a write made or queued before or after it runs, resolves anything but
  // `failed` or logs its stop, or a capture queued or made after it resolves.
  it('dispose_StopsWrites', async () => {
    const { writer, runs, signals, logs, state } = startWriter();
    const held = deferred<ProcessResult>();
    state.answer = () => held.promise;
    const inFlight = writer.write({ card: I7, kind: 'start' });
    await settled();
    const queuedWrite = writer.write({ card: I8, kind: 'start' });
    const queuedCapture = writer
      .capture('managers', 'queued', 'chat:m1')
      .catch(errorText);

    writer.dispose();
    const laterWrite = writer.write({ card: 'managers/I9', kind: 'start' });
    const laterCapture = writer
      .capture('managers', 'later', 'chat:m1')
      .catch(errorText);
    const stopped: WriteOutcome = {
      kind: 'failed',
      error: 'board writer stopped',
    };

    expect({
      aborted: signals[0]?.aborted,
      inFlight: await inFlight,
      queuedWrite: await queuedWrite,
      queuedCapture: await queuedCapture,
      laterWrite: await laterWrite,
      laterCapture: await laterCapture,
      runs: runs.length,
      logs,
    }).toEqual({
      aborted: true,
      inFlight: stopped,
      queuedWrite: stopped,
      queuedCapture: 'board writer stopped',
      laterWrite: stopped,
      laterCapture: 'board writer stopped',
      runs: 1,
      logs: [],
    });
  });
});
