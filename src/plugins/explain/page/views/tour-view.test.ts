import { describe, expect, it } from 'vitest';
import type {
  TourLinesRequest,
  TourStatus,
  TourStatusRequest,
} from '../../contract';
import type { TourInput } from '../../layouts/layout';
import type { ExplainText } from '../model/shared';
import type { StopKind, TourModel } from '../model/tour';
import { createTourReads, createTourView, type TourReads } from './tour-view';

const HOST = {} as HTMLElement;
const BASE = 'a1b2c3d';
const COMMIT = '3f2a91c';
const SIZE = { files: 3, added: 40, removed: 12 };

const text = (value: string): ExplainText => ({ text: value, tag: null });

function stop(path: string, start: number, end: number, kind: StopKind) {
  return {
    path,
    start,
    end,
    title: text(path),
    note: text(`${path} note`),
    kind,
  };
}

// A tour of three stops; the last one is removed, so its lines are at `BASE`.
function tourModel(): TourModel {
  return {
    title: text('title'),
    why: text('why'),
    what: text('what'),
    repo: '/clones/app',
    branch: 'main',
    base: BASE,
    commit: COMMIT,
    at: '2026-12-01T14:05:00Z',
    stops: [
      stop('src/a.ts', 3, 4, 'changed'),
      stop('src/b.ts', 1, 1, 'new'),
      stop('src/c.ts', 7, 8, 'removed'),
    ],
  };
}

// Each stop's lines as the fake git answers them, in stop order.
const STOP_LINES = [['a3', 'a4'], ['b1'], ['c7', 'c8']];

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

// Reads whose every call waits on a deferred answer the test settles.
function deferredReads() {
  const statuses: {
    request: TourStatusRequest;
    answer: Deferred<TourStatus>;
  }[] = [];
  const lines: {
    request: TourLinesRequest;
    answer: Deferred<string[] | null>;
  }[] = [];
  const reads: TourReads = {
    status(request) {
      const answer = deferred<TourStatus>();
      statuses.push({ request, answer });
      return answer.promise;
    },
    lines(request) {
      const answer = deferred<string[] | null>();
      lines.push({ request, answer });
      return answer.promise;
    },
  };
  return { reads, statuses, lines };
}

// The tour view over deferred reads and a part that keeps every input it was
// drawn with, and how many of its draws were disposed.
function startView() {
  const fake = deferredReads();
  const inputs: TourInput[] = [];
  let disposals = 0;
  const view = createTourView(
    HOST,
    tourModel(),
    {
      tour: (parent, input) => {
        inputs.push(input);
        return {
          element: parent,
          dispose: () => {
            disposals += 1;
          },
        };
      },
    },
    fake.reads,
  );
  return { ...fake, view, inputs, disposals: () => disposals };
}

const codeOf = (index: number) => ({
  start: tourModel().stops[index].start,
  lines: STOP_LINES[index],
});

describe('createTourView', () => {
  it.each([
    {
      name: 'current',
      settle: (answer: Deferred<TourStatus>) =>
        answer.resolve({ state: 'current', size: SIZE }),
      lines: ['answer', 'answer', 'answer'] as const,
      statuses: ['loading', 'current', 'current'],
      reason: null,
      codes: [codeOf(0), codeOf(1), codeOf(2)],
    },
    {
      name: 'no-branch',
      settle: (answer: Deferred<TourStatus>) =>
        answer.resolve({ state: 'no-branch', size: SIZE }),
      lines: ['answer', 'answer', 'answer'] as const,
      statuses: ['loading', 'no-branch', 'no-branch'],
      reason: null,
      codes: [codeOf(0), codeOf(1), codeOf(2)],
    },
    {
      name: 'one stop rejected',
      settle: (answer: Deferred<TourStatus>) =>
        answer.resolve({ state: 'current', size: SIZE }),
      lines: ['answer', 'reject', 'answer'] as const,
      statuses: ['loading', 'current', 'current'],
      reason: null,
      codes: [codeOf(0), null, codeOf(2)],
    },
    {
      name: 'unreachable',
      settle: (answer: Deferred<TourStatus>) =>
        answer.resolve({ state: 'unreachable', reason: 'no such commit' }),
      lines: null,
      statuses: ['loading', 'unreachable'],
      reason: 'no such commit',
      codes: [null, null, null],
    },
    {
      name: 'status rejected',
      settle: (answer: Deferred<TourStatus>) =>
        answer.reject(new Error('no channel')),
      lines: null,
      statuses: ['loading', 'unreachable'],
      reason: 'the app could not ask git: no channel',
      codes: [null, null, null],
    },
  ])(
    'status_Answers_DrawsTheirState: $name',
    async ({ settle, lines, statuses, reason, codes }) => {
      const test = startView();
      expect(test.statuses.map(({ request }) => request)).toEqual([
        { repo: '/clones/app', branch: 'main', base: BASE, commit: COMMIT },
      ]);

      settle(test.statuses[0].answer);
      await flush();
      if (lines === null) {
        expect(test.lines).toEqual([]);
      } else {
        expect(test.inputs).toHaveLength(2);
        expect(test.lines.map(({ request }) => request)).toEqual([
          {
            repo: '/clones/app',
            commit: COMMIT,
            path: 'src/a.ts',
            start: 3,
            end: 4,
          },
          {
            repo: '/clones/app',
            commit: COMMIT,
            path: 'src/b.ts',
            start: 1,
            end: 1,
          },
          {
            repo: '/clones/app',
            commit: BASE,
            path: 'src/c.ts',
            start: 7,
            end: 8,
          },
        ]);
        test.lines.forEach(({ answer }, index) =>
          lines[index] === 'answer'
            ? answer.resolve(STOP_LINES[index])
            : answer.reject(new Error('git failed')),
        );
        await flush();
      }

      expect(test.inputs.map((input) => input.status)).toEqual(statuses);
      const shown = test.inputs[test.inputs.length - 1];
      expect(shown.reason).toBe(reason);
      expect(shown.stops.map((each) => each.code)).toEqual(codes);
    },
  );

  it('redraw_AfterLines_KeepsTheData', async () => {
    const test = startView();
    test.statuses[0].answer.resolve({ state: 'current', size: SIZE });
    await flush();
    test.lines.forEach(({ answer }, index) =>
      answer.resolve(STOP_LINES[index]),
    );
    await flush();
    const shown = test.inputs[test.inputs.length - 1];

    test.view.redraw();

    expect(test.inputs).toHaveLength(4);
    expect(test.inputs[3]).toEqual(shown);
    expect([test.statuses.length, test.lines.length]).toEqual([1, 3]);
  });

  it('dispose_WhilePending_DrawsNothingMore', async () => {
    const test = startView();

    test.view.dispose();
    test.statuses[0].answer.resolve({ state: 'current', size: SIZE });
    await flush();

    expect(test.inputs).toHaveLength(1);
    expect(test.disposals()).toBe(1);
    expect(test.lines).toEqual([]);
  });
});

describe('createTourReads', () => {
  const LINES_REQUEST: TourLinesRequest = {
    repo: '/clones/app',
    commit: COMMIT,
    path: 'src/a.ts',
    start: 3,
    end: 4,
  };
  const STATUS_REQUEST: TourStatusRequest = {
    repo: '/clones/app',
    branch: 'main',
    base: BASE,
    commit: COMMIT,
  };
  const STATUS: TourStatus = { state: 'current', size: SIZE };

  it.each([
    {
      name: 'the same lines read twice',
      inner: (): Promise<string[] | null> => Promise.resolve(['a3', 'a4']),
      ask: (reads: TourReads) => reads.lines(LINES_REQUEST),
      calls: 1,
      answers: [
        ['a3', 'a4'],
        ['a3', 'a4'],
      ],
    },
    {
      name: 'a null answer',
      inner: (): Promise<string[] | null> => Promise.resolve(null),
      ask: (reads: TourReads) => reads.lines(LINES_REQUEST),
      calls: 2,
      answers: [null, null],
    },
    {
      name: 'a rejection',
      inner: (): Promise<string[] | null> =>
        Promise.reject(new Error('git failed')),
      ask: (reads: TourReads) =>
        reads.lines(LINES_REQUEST).catch(() => 'rejected'),
      calls: 2,
      answers: ['rejected', 'rejected'],
    },
    {
      name: 'the status read twice',
      inner: (): Promise<string[] | null> => Promise.resolve(['a3']),
      ask: (reads: TourReads) => reads.status(STATUS_REQUEST),
      calls: 2,
      answers: [STATUS, STATUS],
    },
  ])(
    'createTourReads_SameStop_ReadsGitOnce: $name',
    async ({ inner, ask, calls, answers }) => {
      let innerCalls = 0;
      const reads = createTourReads({
        status: () => {
          innerCalls += 1;
          return Promise.resolve(STATUS);
        },
        lines: () => {
          innerCalls += 1;
          return inner();
        },
      });

      const first = await ask(reads);
      await flush();
      const second = await ask(reads);

      expect(innerCalls).toBe(calls);
      expect([first, second]).toEqual(answers);
    },
  );
});
