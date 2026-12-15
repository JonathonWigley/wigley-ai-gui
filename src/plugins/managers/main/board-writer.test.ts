import { describe, expect, it } from 'vitest';
import type { ProgramCandidate } from '../../../contracts/platform';
import type { ProcessResult } from '../../../contracts/processes';
import { errorText } from '../../../shared/error-text';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import type { CardId, CardMove, Initiative } from '../contract';
import { createBoardWriter } from './board-writer';

const settled = () => new Promise((settle) => setImmediate(settle));

const INTAKE: ProgramCandidate = { command: 'intake', args: [] };

function exited(code: number, stdout = '', stderr = ''): ProcessResult {
  return { code, stdout, stderr, timedOut: false };
}

// The routed card `id` of `managers`, `updated` at `u1`, with `fields` over the defaults.
function card(id: CardId, fields: Partial<Initiative> = {}): Initiative {
  return {
    id,
    text: `ask ${id}`,
    title: null,
    state: 'routed',
    open: true,
    owner: null,
    waits: null,
    updated: 'u1',
    rows: [],
    until: null,
    origin: null,
    closed: null,
    unrouted: false,
    ...fields,
  };
}

// A writer over `cards`, the board as the watch last read it. `answer` settles each run, which rejects with
// `Stopped intake` once its signal aborts; `programs` are the lookups' answers in turn, the last one repeated.
function startWriter(cards: readonly Initiative[] = []) {
  const board = new Map(cards.map((each) => [each.id, each]));
  const runs: string[][] = [];
  const signals: AbortSignal[] = [];
  const logs: string[] = [];
  const renamed: string[] = [];
  const state: {
    answer: (args: string[]) => Promise<ProcessResult>;
    programs: (ProgramCandidate | null)[];
  } = {
    answer: () => Promise.resolve(exited(0)),
    programs: [INTAKE],
  };
  const writer = createBoardWriter({
    processes: {
      resolveProgram: () =>
        Promise.resolve(
          state.programs.length > 1
            ? (state.programs.shift() ?? null)
            : (state.programs[0] ?? null),
        ),
      run: (command, args, options) => {
        runs.push(args);
        if (options?.signal !== undefined) {
          signals.push(options.signal);
        }
        return new Promise((resolve, reject) => {
          options?.signal?.addEventListener('abort', () =>
            reject(new Error(`Stopped ${command}`)),
          );
          state.answer(args).then(resolve, reject);
        });
      },
    },
    initiativeOf: (id) => board.get(id) ?? null,
    renamed: (map) => {
      renamed.push([...map].map(([from, to]) => `${from} → ${to}`).join(', '));
    },
    log: (line) => logs.push(line),
  });
  return { writer, board, runs, signals, logs, renamed, state };
}

const I7 = 'managers/I7';

describe('createBoardWriter', () => {
  // Breaks if a move kind runs the wrong command or flag, `in progress` is split, a null waits text is dropped, or the
  // install card loses its source, route or waits.
  it.each<{ case: string; move: CardMove; args: string[] }>([
    {
      case: 'start',
      move: { card: I7, kind: 'start' },
      args: [
        'update',
        'managers',
        'I7',
        '--state',
        'in progress',
        '--actor',
        'app',
      ],
    },
    {
      case: 'waits with text',
      move: {
        card: I7,
        kind: 'waits',
        waits: { kind: 'answer', text: 'Which branch' },
      },
      args: [
        'update',
        'managers',
        'I7',
        '--waits',
        'answer',
        'Which branch',
        '--actor',
        'app',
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
        '',
        '--actor',
        'app',
      ],
    },
    {
      case: 'waits null',
      move: { card: I7, kind: 'waits', waits: null },
      args: ['update', 'managers', 'I7', '--waits', 'none', '--actor', 'app'],
    },
    {
      case: 'close',
      move: { card: I7, kind: 'close', evidence: 'Shipped the fix' },
      args: [
        'close',
        'managers',
        'I7',
        '--evidence',
        'Shipped the fix',
        '--actor',
        'app',
      ],
    },
    {
      case: 'link',
      move: { card: I7, kind: 'link', row: 'w1' },
      args: ['link', 'managers', 'I7', '--row', 'w1'],
    },
    {
      case: 'unlink',
      move: { card: I7, kind: 'unlink', row: 'w1' },
      args: ['unlink', 'managers', 'I7', '--row', 'w1'],
    },
    {
      case: 'install',
      move: { card: I7, kind: 'install', text: 'install Auri 1.79.0' },
      args: [
        'add',
        'managers',
        '--request',
        'install Auri 1.79.0',
        '--title',
        'Install: install Auri 1.79.0',
        '--route',
        'follow-up',
        '--source',
        I7,
        '--waits',
        'install',
        'install Auri 1.79.0',
        '--actor',
        'app',
      ],
    },
  ])('apply_RunsEachMoveAsIntakeArgs ($case)', async ({ move, args }) => {
    const { writer, runs } = startWriter();

    await writer.apply([move]);

    expect(runs).toEqual([args]);
  });

  // Breaks if the install title keeps the text's line breaks or runs of spaces, or passes intake's 40 code points.
  it('apply_RunsEachMoveAsIntakeArgs (a long install title is one line, cut to 40 code points)', async () => {
    const { writer, runs } = startWriter();
    const text =
      '  install\n  Auri 1.79.0 from the release branch of the app  ';

    await writer.apply([{ card: I7, kind: 'install', text }]);

    const title = runs[0]?.[runs[0].indexOf('--title') + 1] ?? '';
    expect({
      starts: title.startsWith('Install: install Auri 1.79.0 from'),
      oneLine: !title.includes('\n') && !title.includes('  '),
      fits: Array.from(title).length <= 40,
    }).toEqual({ starts: true, oneLine: true, fits: true });
  });

  // Breaks if a move that changes nothing on the card, or one intake refuses for the card's state, still writes, a clear
  // removes waits it does not own, or a card no read knows, a parked card's start or link, or waits on a captured card
  // is skipped.
  it.each<{
    case: string;
    card: Initiative | null;
    move: CardMove;
    runs: number;
  }>([
    {
      case: 'start on in progress',
      card: card(I7, { state: 'in progress' }),
      move: { card: I7, kind: 'start' },
      runs: 0,
    },
    {
      case: 'start on offered',
      card: card(I7, { state: 'offered' }),
      move: { card: I7, kind: 'start' },
      runs: 0,
    },
    {
      case: 'waits equal to the card',
      card: card(I7, { waits: { kind: 'answer', text: 'Which branch' } }),
      move: {
        card: I7,
        kind: 'waits',
        waits: { kind: 'answer', text: 'Which branch' },
      },
      runs: 0,
    },
    {
      case: 'waits on done',
      card: card(I7, { state: 'done', open: false }),
      move: { card: I7, kind: 'waits', waits: { kind: 'answer', text: null } },
      runs: 0,
    },
    {
      case: 'close on done',
      card: card(I7, { state: 'done', open: false }),
      move: { card: I7, kind: 'close', evidence: 'Shipped' },
      runs: 0,
    },
    {
      case: 'link already linked',
      card: card(I7, { rows: ['w1'] }),
      move: { card: I7, kind: 'link', row: 'w1' },
      runs: 0,
    },
    {
      case: 'unlink not linked',
      card: card(I7, { rows: ['w2'] }),
      move: { card: I7, kind: 'unlink', row: 'w1' },
      runs: 0,
    },
    {
      case: 'link on captured',
      card: card(I7, { state: 'captured', open: false }),
      move: { card: I7, kind: 'link', row: 'w1' },
      runs: 0,
    },
    {
      case: 'link on offered',
      card: card(I7, { state: 'offered' }),
      move: { card: I7, kind: 'link', row: 'w1' },
      runs: 0,
    },
    {
      case: 'link on done',
      card: card(I7, { state: 'done', open: false }),
      move: { card: I7, kind: 'link', row: 'w1' },
      runs: 0,
    },
    {
      case: 'unlink on moved',
      card: card(I7, { state: 'moved', open: false, rows: ['w1'] }),
      move: { card: I7, kind: 'unlink', row: 'w1' },
      runs: 0,
    },
    {
      case: 'link on parked',
      card: card(I7, { state: 'parked', open: false }),
      move: { card: I7, kind: 'link', row: 'w1' },
      runs: 1,
    },
    {
      case: 'unlink on done',
      card: card(I7, { state: 'done', open: false, rows: ['w1'] }),
      move: { card: I7, kind: 'unlink', row: 'w1' },
      runs: 1,
    },
    {
      case: 'a review clear on a card waiting answer',
      card: card(I7, { waits: { kind: 'answer', text: null } }),
      move: { card: I7, kind: 'waits', waits: null, clears: 'review' },
      runs: 0,
    },
    {
      case: 'an answer clear on a card waiting answer',
      card: card(I7, { waits: { kind: 'answer', text: null } }),
      move: { card: I7, kind: 'waits', waits: null, clears: 'answer' },
      runs: 1,
    },
    {
      case: 'waits on a captured card',
      card: card(I7, { state: 'captured', open: false }),
      move: { card: I7, kind: 'waits', waits: { kind: 'input', text: 'x' } },
      runs: 1,
    },
    {
      case: 'an unknown card',
      card: null,
      move: { card: I7, kind: 'start' },
      runs: 1,
    },
    {
      case: 'start on parked',
      card: card(I7, { state: 'parked', open: false }),
      move: { card: I7, kind: 'start' },
      runs: 1,
    },
  ])('apply_SkipsNoOpMoves ($case)', async (row) => {
    const { writer, runs } = startWriter(row.card === null ? [] : [row.card]);

    await writer.apply([row.move]);

    expect(runs.length).toBe(row.runs);
  });

  // Breaks if two quick starts before the watch re-reads both write, or the writer keeps its own view after the watch
  // read the card changed, a change within the same second of `updated` included.
  it.each<{ case: string; reread: Initiative; afterRead: number }>([
    {
      case: 'a read with a later updated',
      reread: card(I7, { updated: 'u2' }),
      afterRead: 2,
    },
    {
      case: 'a read changed within the same updated',
      reread: card(I7, { state: 'parked', open: false }),
      afterRead: 2,
    },
    { case: 'the same read again', reread: card(I7), afterRead: 1 },
  ])(
    'apply_OverlayHoldsUntilTheReadChanges ($case)',
    async ({ reread, afterRead }) => {
      const { writer, board, runs } = startWriter([card(I7)]);

      await writer.apply([{ card: I7, kind: 'start' }]);
      await writer.apply([{ card: I7, kind: 'start' }]);
      const beforeRead = runs.length;
      board.set(I7, reread);
      await writer.apply([{ card: I7, kind: 'start' }]);

      expect({ beforeRead, afterRead: runs.length }).toEqual({
        beforeRead: 1,
        afterRead,
      });
    },
  );

  // Breaks if a failed move rejects `apply`, stops the moves after it, logs no line or logs it twice, or a missed
  // program lookup is kept.
  it.each<{
    case: string;
    setup: (state: ReturnType<typeof startWriter>['state']) => void;
    runs: number;
    logs: string[];
  }>([
    {
      case: 'exit 1',
      setup: (state) => {
        state.answer = (args) =>
          Promise.resolve(
            args.includes('w1') ? exited(1, '', 'boom\n') : exited(0),
          );
      },
      runs: 3,
      logs: ['intake link managers/I7 exited 1: boom'],
    },
    {
      case: 'a throw',
      setup: (state) => {
        state.answer = (args) =>
          args.includes('w1')
            ? Promise.reject(new Error('Could not run intake: EACCES'))
            : Promise.resolve(exited(0));
      },
      runs: 3,
      logs: ['intake link managers/I7 not run: Could not run intake: EACCES'],
    },
    {
      case: 'no program',
      setup: (state) => {
        state.programs = [null, null, INTAKE];
      },
      runs: 1,
      logs: [programNotFoundMessage('intake')],
    },
  ])('apply_LogsFailureAndGoesOn ($case)', async ({ setup, runs, logs }) => {
    const started = startWriter();
    setup(started.state);

    await started.writer.apply([
      { card: I7, kind: 'link', row: 'w1' },
      { card: I7, kind: 'link', row: 'w1' },
      { card: 'managers/I8', kind: 'link', row: 'w2' },
    ]);

    expect({
      runs: started.runs.length,
      last: started.runs.at(-1),
      logs: started.logs,
    }).toEqual({
      runs,
      last: ['link', 'managers', 'I8', '--row', 'w2'],
      logs,
    });
  });

  // Breaks if a capture starts while an apply's moves still run, or the moves of one apply interleave with it.
  it('writes_RunOneAtATime', async () => {
    const { writer, runs, state } = startWriter();
    const held = deferred<ProcessResult>();
    state.answer = (args) =>
      args.includes('I7')
        ? held.promise
        : Promise.resolve(exited(0, 'I9 add\n'));

    const applied = writer.apply([
      { card: I7, kind: 'start' },
      { card: 'managers/I8', kind: 'start' },
    ]);
    const captured = writer.capture('managers', 'hello', 'chat:m1');
    await settled();
    const whileHeld = runs.map((args) => args[0]);
    held.resolve(exited(0));
    await Promise.all([applied, captured]);

    expect({ whileHeld, all: runs.map((args) => args.join(' ')) }).toEqual({
      whileHeld: ['update'],
      all: [
        'update managers I7 --state in progress --actor app',
        'update managers I8 --state in progress --actor app',
        'capture managers --text hello --source chat:m1 --actor app',
      ],
    });
  });

  // Breaks if the new card is read from anything but a leading `I<n>`, or a failed capture resolves.
  it.each<{ case: string; result: ProcessResult; outcome: string }>([
    { case: 'I7 add', result: exited(0, 'I7 add\n'), outcome: 'managers/I7' },
    { case: 'a bare id', result: exited(0, 'I7\n'), outcome: 'managers/I7' },
    { case: 'no id', result: exited(0, 'oops\n'), outcome: 'rejected' },
    { case: 'exit 1', result: exited(1, '', 'boom\n'), outcome: 'rejected' },
  ])('capture_ReadsTheNewId ($case)', async ({ result, outcome }) => {
    const { writer, runs, state } = startWriter();
    state.answer = () => Promise.resolve(result);

    const read = await writer
      .capture('managers', 'hello', 'chat:m1')
      .catch(() => 'rejected');

    expect({ read, runs }).toEqual({
      read: outcome,
      runs: [
        [
          'capture',
          'managers',
          '--text',
          'hello',
          '--source',
          'chat:m1',
          '--actor',
          'app',
        ],
      ],
    });
  });

  const I12 = 'managers/I12';
  const RENUMBER = new Map([[I12, 'managers/I14']]);

  // Breaks if a renumber leaves the old id's overlay to skip a later write, is not passed on, or is passed on after
  // dispose.
  it.each<{
    case: string;
    act: (started: ReturnType<typeof startWriter>) => Promise<void>;
    runs: number;
    renamed: string[];
  }>([
    {
      case: 'an overlaid old id: the overlay is dropped',
      act: async ({ writer }) => {
        await writer.apply([{ card: I12, kind: 'start' }]);
        writer.renamed(RENUMBER);
        await writer.apply([{ card: I12, kind: 'start' }]);
      },
      runs: 2,
      renamed: ['managers/I12 → managers/I14'],
    },
    {
      case: 'no overlay: passed on',
      act: ({ writer }) => {
        writer.renamed(RENUMBER);
        return Promise.resolve();
      },
      runs: 0,
      renamed: ['managers/I12 → managers/I14'],
    },
    {
      case: 'after dispose: nothing passed on',
      act: ({ writer }) => {
        writer.dispose();
        writer.renamed(RENUMBER);
        return Promise.resolve();
      },
      runs: 0,
      renamed: [],
    },
  ])('renamed_DropsTheOverlayAndPassesItOn ($case)', async (row) => {
    const started = startWriter([card(I12)]);

    await row.act(started);

    expect({
      runs: started.runs.length,
      renamed: started.renamed,
    }).toEqual({ runs: row.runs, renamed: row.renamed });
  });

  // Breaks if dispose leaves a run going, or a call made or queued before or after it still runs or resolves a capture.
  it('dispose_StopsWrites', async () => {
    const { writer, runs, signals, state } = startWriter();
    const held = deferred<ProcessResult>();
    state.answer = () => held.promise;
    const inFlight = writer.apply([{ card: I7, kind: 'start' }]);
    await settled();
    const queuedApply = writer.apply([{ card: 'managers/I8', kind: 'start' }]);
    const queuedCapture = writer
      .capture('managers', 'queued', 'chat:m1')
      .catch(errorText);

    writer.dispose();
    await inFlight;
    await queuedApply;
    const laterApply = writer.apply([{ card: 'managers/I9', kind: 'start' }]);
    const laterCapture = writer
      .capture('managers', 'later', 'chat:m1')
      .catch(errorText);

    expect({
      aborted: signals[0]?.aborted,
      queuedCapture: await queuedCapture,
      laterApply: await laterApply,
      laterCapture: await laterCapture,
      runs: runs.length,
    }).toEqual({
      aborted: true,
      queuedCapture: 'board writer stopped',
      laterApply: undefined,
      laterCapture: 'board writer stopped',
      runs: 1,
    });
  });
});
