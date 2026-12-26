import { describe, expect, it } from 'vitest';
import type {
  FileStat,
  FileWatch,
  WatchOptions,
} from '../../../contracts/files';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import {
  distanceToCalibrate,
  type LabelsCriterion,
  type LabelsExampleView,
  type LabelsState,
  type ReadVerdict,
} from '../contract';
import {
  type DocTrialCli,
  DocTrialRefusal,
  type LabelWrite,
} from './doc-trial-cli';
import {
  createLabelsMain,
  type LabelsBinding,
  WATCH_DEBOUNCE_MS,
  WATCH_RETRY_MS,
} from './labels-main';

type CriteriaReply = Awaited<ReturnType<DocTrialCli['criteria']>>;
type Deferred<T> = ReturnType<typeof deferred<T>>;

const SCRIPT_A = '/tools/a/doc-trial';
const SCRIPT_B = '/tools/b/doc-trial';
const UNBOUND = 'No installed plugin binds Labels.';
const STALE = 'Labels changed: read them again';

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function criterion(
  id: string,
  testYes = 0,
  testNo = 0,
  devYes = 0,
  devNo = 0,
): LabelsCriterion {
  return {
    id,
    status: 'active',
    pool: { test: 60, dev: 40 },
    labels: {
      test: { yes: testYes, no: testNo, na: 0, bad: 0 },
      dev: { yes: devYes, no: devNo, na: 0, bad: 0 },
    },
    stale: 0,
    dropped: 0,
    bad: {
      total: 0,
      byReason: { instruction: 0, 'no-moment': 0, cut: 0, other: 0 },
    },
    reconfirm: 0,
    calibration: null,
  };
}

function reply(
  criteria: LabelsCriterion[],
  options: { need?: number; watch?: string[] } = {},
): CriteriaReply {
  return { watch: options.watch ?? [], need: options.need ?? 30, criteria };
}

const TWO = [criterion('alpha', 10, 10), criterion('beta', 29, 30)];

interface LabelCall {
  criterion: string;
  example: string;
  write: LabelWrite;
  done: Deferred<void>;
}

interface ReadNoteCall {
  example: string;
  verdict: ReadVerdict;
  note: string;
  done: Deferred<void>;
}

interface DropCall {
  example: string;
  reason: string | null;
  done: Deferred<void>;
}

function view(
  criterionId: string,
  example: string,
  label: LabelsExampleView['label'],
): LabelsExampleView {
  return {
    criterion: {
      id: criterionId,
      body: 'Settles it or asks.',
      question: 'Settles it or asks?',
      yesWhen: [],
      noWhen: [],
      lookAt: null,
      notFor: null,
      focus: [],
      status: 'active',
      previousBody: null,
    },
    example: {
      id: example,
      private: false,
      split: 'test',
      dropped: null,
      task: 'Fix the flaky test',
    },
    evidence: [],
    flags: { noMoment: false, override: null },
    text: 'The judge reads this.',
    textSha: 'abc123',
    label,
  };
}

// A cli whose every criteria read, label, drop, read note and read undo waits
// on a deferred the test settles, and whose `show` answers with `shown`'s
// label, or rejects with it, or rejects while it is undefined, or waits on a
// deferred in `heldShows` while it is 'held'. `readCalls` records each read
// queue and read show.
function fakeCli(script: string) {
  const reads: {
    signal: AbortSignal | undefined;
    reply: Deferred<CriteriaReply>;
  }[] = [];
  const labels: LabelCall[] = [];
  const drops: DropCall[] = [];
  const examples: string[] = [];
  const shows: [string, string][] = [];
  const heldShows: Deferred<LabelsExampleView>[] = [];
  const readCalls: string[] = [];
  const readNotes: ReadNoteCall[] = [];
  const readUndos: Deferred<string | null>[] = [];
  const show: {
    shown: LabelsExampleView['label'] | Error | 'held' | undefined;
  } = {
    shown: undefined,
  };
  const cli: DocTrialCli = {
    criteria: (signal) => {
      const read = deferred<CriteriaReply>();
      reads.push({ signal, reply: read });
      return read.promise;
    },
    examples: (criterionId) => {
      examples.push(criterionId);
      return Promise.resolve([]);
    },
    show: (criterionId, example) => {
      shows.push([criterionId, example]);
      const { shown } = show;
      if (shown === undefined) {
        return Promise.reject(new Error('show not faked'));
      }
      if (shown instanceof Error) {
        return Promise.reject(shown);
      }
      if (shown === 'held') {
        const held = deferred<LabelsExampleView>();
        heldShows.push(held);
        return held.promise;
      }
      return Promise.resolve(view(criterionId, example, shown));
    },
    label: (criterionId, example, write) => {
      const done = deferred<void>();
      labels.push({ criterion: criterionId, example, write, done });
      return done.promise;
    },
    setDropped: (example, reason) => {
      const done = deferred<void>();
      drops.push({ example, reason, done });
      return done.promise;
    },
    readQueue: () => {
      readCalls.push('queue');
      return Promise.resolve({
        target: 40,
        read: 0,
        kinds: { count: 0, groupedAt: null, addedInLast10: null },
        examples: [],
      });
    },
    readShow: (example) => {
      readCalls.push(`show ${example}`);
      return Promise.resolve({
        example: view('c', example, null).example,
        evidence: [],
        read: null,
      });
    },
    readNote: (example, verdict, note) => {
      const done = deferred<void>();
      readNotes.push({ example, verdict, note, done });
      return done.promise;
    },
    readUndo: () => {
      const undone = deferred<string | null>();
      readUndos.push(undone);
      return undone.promise;
    },
  };
  return {
    script,
    cli,
    reads,
    labels,
    drops,
    examples,
    shows,
    show,
    heldShows,
    readCalls,
    readNotes,
    readUndos,
  };
}

interface WatchCall {
  path: string;
  onChange: (path: string) => void;
  options: WatchOptions | undefined;
  isDisposed: boolean;
}

// Files whose every path is a folder unless `missing` or `statErrors` names
// it; the next `stat` of a path in `heldStats` waits on that deferred.
// `watch` records each path it is called with in `tried`, throws for a path
// in `watchErrors`, and records each watch it starts in `watched`.
function fakeWatchFiles() {
  const missing = new Set<string>();
  const statErrors = new Set<string>();
  const watchErrors = new Set<string>();
  const heldStats = new Map<string, Deferred<FileStat | null>>();
  const tried: string[] = [];
  const watched: WatchCall[] = [];
  const files = {
    stat: (path: string): Promise<FileStat | null> => {
      const held = heldStats.get(path);
      if (held !== undefined) {
        heldStats.delete(path);
        return held.promise;
      }
      if (statErrors.has(path)) {
        return Promise.reject(new Error(`EACCES ${path}`));
      }
      return Promise.resolve(
        missing.has(path) ? null : { isFolder: true, isLink: false },
      );
    },
    watch: (
      path: string,
      onChange: (changed: string) => void,
      options?: WatchOptions,
    ): FileWatch => {
      tried.push(path);
      if (watchErrors.has(path)) {
        throw new Error(`EMFILE ${path}`);
      }
      const call: WatchCall = { path, onChange, options, isDisposed: false };
      watched.push(call);
      return {
        dispose() {
          call.isDisposed = true;
        },
      };
    },
  };
  const live = () =>
    watched.filter(({ isDisposed }) => !isDisposed).map(({ path }) => path);
  // Fails a started watch as `files.watch` does: it disposes itself, then
  // calls `onError`.
  const fail = (call: WatchCall) => {
    call.isDisposed = true;
    call.options?.onError?.(new Error(`gone ${call.path}`));
  };
  return {
    fail,
    files,
    missing,
    statErrors,
    watchErrors,
    heldStats,
    tried,
    watched,
    live,
  };
}

function startLabels(initial: LabelsBinding = { script: SCRIPT_A }) {
  let binding = initial;
  const clis: ReturnType<typeof fakeCli>[] = [];
  const time = fakeTimers();
  const published: LabelsState[] = [];
  const logs: string[] = [];
  let changed = 0;
  const watchFiles = fakeWatchFiles();
  const main = createLabelsMain({
    binding: () => binding,
    cliFor: (script) => {
      const made = fakeCli(script);
      clis.push(made);
      return made.cli;
    },
    files: watchFiles.files,
    timers: time.timers,
    log: (message) => logs.push(message),
    publish: (state) => published.push(state),
    sendChanged: () => {
      changed += 1;
    },
  });
  const cli = () => {
    const last = clis.at(-1);
    if (last === undefined) {
      throw new Error('no cli made');
    }
    return last;
  };
  // Settles the newest criteria read of the current cli.
  const answerRead = async (read: CriteriaReply | Error) => {
    const pending = cli().reads.at(-1);
    if (pending === undefined) {
      throw new Error('no criteria read');
    }
    if (read instanceof Error) {
      pending.reply.reject(read);
    } else {
      pending.reply.resolve(read);
    }
    await flush();
  };
  // Binds, and settles the first read with `first`.
  const ready = async (first: CriteriaReply) => {
    main.rebind();
    await answerRead(first);
  };
  const bind = (next: LabelsBinding) => {
    binding = next;
  };
  return {
    main,
    handlers: main.handlers,
    clis,
    cli,
    time,
    published,
    logs,
    changed: () => changed,
    watchFiles,
    answerRead,
    ready,
    bind,
    last: () => published.at(-1),
  };
}

// Settles the newest call of `calls` once `pending` reached it.
async function settleLast<T>(
  pending: Promise<T>,
  calls: { done: Deferred<void> }[],
  error?: Error,
): Promise<T> {
  await flush();
  const call = calls.at(-1);
  if (call === undefined) {
    throw new Error('no call to settle');
  }
  if (error === undefined) {
    call.done.resolve();
  } else {
    call.done.reject(error);
  }
  return pending;
}

// Settles the newest read undo once `pending` reached it: with the example
// doc-trial stepped back, null for none, or an error.
async function settleReadUndo<T>(
  pending: Promise<T>,
  calls: Deferred<string | null>[],
  outcome: string | null | Error,
): Promise<T> {
  await flush();
  const call = calls.at(-1);
  if (call === undefined) {
    throw new Error('no read undo to settle');
  }
  if (outcome instanceof Error) {
    call.reject(outcome);
  } else {
    call.resolve(outcome);
  }
  return pending;
}

const labelArgs = (calls: LabelCall[]) =>
  calls.map(({ criterion: c, example, write }) => [c, example, write]);

const NOTHING_TO_UNDO_READ = {
  ok: false,
  problem: 'Nothing to undo',
  example: null,
};

// The statuses published, each repeat of the one before left out.
const statusesOf = (published: LabelsState[]) =>
  published
    .map(({ status }) => status)
    .filter((status, index, all) => index === 0 || all[index - 1] !== status);

describe('createLabelsMain', () => {
  it.each([
    {
      name: 'an unbound pick',
      binding: { problem: UNBOUND },
      read: null,
      statuses: ['loading', 'unbound'],
      last: { status: 'unbound', problem: UNBOUND, need: 0, criteria: [] },
      logs: ['unbound'],
      clis: 0,
      changed: 0,
    },
    {
      name: 'a read that succeeds',
      binding: { script: SCRIPT_A },
      read: reply(TWO),
      statuses: ['loading', 'ready'],
      last: {
        status: 'ready',
        problem: null,
        need: 30,
        criteria: [TWO[1], TWO[0]],
      },
      logs: ['loaded 2 criteria'],
      clis: 1,
      changed: 1,
    },
    {
      name: 'a read that is refused',
      binding: { script: SCRIPT_A },
      read: new DocTrialRefusal('suite missing'),
      statuses: ['loading', 'refused'],
      last: {
        status: 'refused',
        problem: 'suite missing',
        need: 0,
        criteria: [],
      },
      logs: ['refused: suite missing'],
      clis: 1,
      changed: 0,
    },
  ])(
    'publishes the status flow of $name',
    async ({ binding, read, statuses, last, logs, clis, changed }) => {
      const labels = startLabels(binding);

      labels.main.rebind();
      if (read !== null) {
        await labels.answerRead(read);
      }

      expect(statusesOf(labels.published)).toEqual(statuses);
      expect(labels.last()).toEqual(last);
      expect(labels.logs).toEqual(logs);
      expect(labels.clis).toHaveLength(clis);
      expect(labels.changed()).toBe(changed);
    },
  );

  it('keeps the criteria and need of the last ready read when a re-read fails', async () => {
    const labels = startLabels();
    await labels.ready(reply(TWO, { need: 25 }));
    const { criteria } = labels.last() ?? { criteria: [] };

    labels.main.refresh();
    await labels.answerRead(new Error('doc-trial labels criteria timed out'));

    expect(labels.last()).toEqual({
      status: 'refused',
      problem: 'doc-trial labels criteria timed out',
      need: 25,
      criteria,
    });
  });

  // The one test of the calibrating order; the page draws the slot's order.
  it.each([
    {
      name: 'one short of calibrating before none labelled',
      need: 30,
      criteria: [criterion('a-far', 0, 0, 30, 30), criterion('b-near', 29, 30)],
      order: ['b-near', 'a-far'],
    },
    {
      name: 'a nearer criterion with a later id first',
      need: 30,
      criteria: [criterion('a', 25, 29), criterion('z', 27, 28)],
      order: ['z', 'a'],
    },
    {
      name: 'a tie broken by id',
      need: 30,
      criteria: [criterion('c', 10, 20), criterion('b', 20, 10)],
      order: ['b', 'c'],
    },
    {
      name: 'counts past need clamped to 0',
      need: 30,
      criteria: [criterion('over', 45, 0), criterion('under', 20, 15)],
      order: ['under', 'over'],
    },
    {
      name: "the reply's need",
      need: 5,
      criteria: [criterion('q', 0, 30), criterion('p', 4, 4)],
      order: ['p', 'q'],
    },
  ])('orders criteria: $name', async ({ need, criteria, order }) => {
    const labels = startLabels();

    await labels.ready(reply(criteria, { need }));

    expect(labels.last()?.criteria.map(({ id }) => id)).toEqual(order);
  });

  it.each([
    { yes: 29, no: 30, need: 30, distance: 1 },
    { yes: 0, no: 0, need: 30, distance: 60 },
    { yes: 40, no: 40, need: 30, distance: 0 },
    { yes: 3, no: 1, need: 5, distance: 6 },
  ])(
    'distanceToCalibrate of $yes yes and $no no at need $need is $distance',
    ({ yes, no, need, distance }) => {
      expect(distanceToCalibrate(criterion('c', yes, no, 9, 9), need)).toBe(
        distance,
      );
    },
  );

  it('drops a read a rebind overtook, aborting it', async () => {
    const labels = startLabels();
    labels.main.rebind();
    const first = labels.clis[0];
    labels.bind({ script: SCRIPT_B });

    labels.main.rebind();
    const publishedAtRebind = labels.published.length;
    first.reads[0].reply.resolve(reply(TWO));
    await flush();

    expect(first.reads[0].signal?.aborted).toBe(true);
    expect(labels.published).toHaveLength(publishedAtRebind);
    expect(labels.last()?.status).toBe('loading');
    expect(labels.cli().script).toBe(SCRIPT_B);
  });

  it('starts over on reload, but not on a rebind to an equal binding', async () => {
    const labels = startLabels();
    await labels.ready(reply(TWO));

    labels.main.rebind();
    expect(labels.clis).toHaveLength(1);
    expect(labels.cli().reads).toHaveLength(1);

    labels.main.reload();
    expect(labels.clis).toHaveLength(2);
    expect(labels.cli().reads).toHaveLength(1);
  });

  it('runs one more read after the one in flight for any number of requests', async () => {
    const labels = startLabels();
    labels.main.rebind();

    labels.main.refresh();
    labels.main.refresh();
    expect(labels.cli().reads).toHaveLength(1);
    await labels.answerRead(reply(TWO));
    expect(labels.cli().reads).toHaveLength(2);
    await labels.answerRead(reply(TWO));

    expect(labels.cli().reads).toHaveLength(2);
  });

  it("watches the reply's folders and reads again after their changes", async () => {
    const labels = startLabels();
    const { watchFiles, time } = labels;
    watchFiles.missing.add('/gone');
    await labels.ready(reply(TWO, { watch: ['/b', '/a', '/b', '/gone'] }));

    expect(
      watchFiles.watched.map(({ path, options }) => [path, options?.recursive]),
    ).toEqual([
      ['/a', true],
      ['/b', true],
    ]);
    expect(labels.logs).toContain('not watched (missing): /gone');

    // Two changes arm one debounce.
    watchFiles.watched[0].onChange('x.toml');
    watchFiles.watched[1].onChange('y.toml');
    expect([...time.armed.values()].map(({ ms }) => ms)).toEqual([
      WATCH_DEBOUNCE_MS,
    ]);
    expect(labels.cli().reads).toHaveLength(1);
    time.runAfter(WATCH_DEBOUNCE_MS);
    expect(labels.cli().reads).toHaveLength(2);

    // A re-read with the same folders keeps the watches.
    await labels.answerRead(reply(TWO, { watch: ['/a', '/b', '/gone'] }));
    expect(watchFiles.watched).toHaveLength(2);

    watchFiles.watched[0].options?.onMissed?.();
    expect(labels.cli().reads).toHaveLength(2);
    time.runAfter(WATCH_DEBOUNCE_MS);
    expect(labels.cli().reads).toHaveLength(3);

    // New folders replace the watches.
    await labels.answerRead(reply(TWO, { watch: ['/c', '/d'] }));
    expect(watchFiles.live()).toEqual(['/c', '/d']);
    expect(time.armed.size).toBe(0);
  });

  it.each([
    { name: 'threw on start', failsOnStart: true },
    { name: 'failed after it started', failsOnStart: false },
  ])(
    'waits WATCH_RETRY_MS before subscribing a folder whose watch $name again, and only that folder',
    async ({ failsOnStart }) => {
      const labels = startLabels();
      const { watchFiles, time } = labels;
      // Fails the live watch of /a, as a watch that started and then failed.
      const failStartedWatch = () => {
        const started = watchFiles.watched.find(
          ({ path, isDisposed }) => path === '/a' && !isDisposed,
        );
        if (started === undefined) {
          throw new Error('no live watch of /a');
        }
        watchFiles.fail(started);
      };
      // Each subscribe of /a fails, on start or once it started.
      const failA = () => {
        if (!failsOnStart) {
          failStartedWatch();
        }
      };
      if (failsOnStart) {
        watchFiles.watchErrors.add('/a');
      }
      await labels.ready(reply(TWO, { watch: ['/a', '/b'] }));
      failA();
      const { reads, labels: calls } = labels.cli();
      const armedDelays = () => [...time.armed.values()].map(({ ms }) => ms);

      // The failure asks for no read, and the watch is not whole, so an
      // answer reads at once; that read leaves /a waiting.
      expect(reads).toHaveLength(1);
      expect(armedDelays()).toEqual([WATCH_RETRY_MS]);
      await settleLast(labels.handlers.answer('alpha', 'e1', 'yes', ''), calls);
      expect(reads).toHaveLength(2);
      await labels.answerRead(reply(TWO, { watch: ['/a', '/b'] }));
      expect(watchFiles.tried).toEqual(['/a', '/b']);

      // A folder that keeps failing reads once per wait.
      time.runAfter(WATCH_RETRY_MS);
      expect(reads).toHaveLength(3);
      await labels.answerRead(reply(TWO, { watch: ['/a', '/b'] }));
      failA();
      expect(watchFiles.tried).toEqual(['/a', '/b', '/a']);
      expect(reads).toHaveLength(3);
      expect(armedDelays()).toEqual([WATCH_RETRY_MS]);

      // Once it starts after the wait, the watch is whole and the healthy
      // one stands.
      watchFiles.watchErrors.delete('/a');
      time.runAfter(WATCH_RETRY_MS);
      expect(reads).toHaveLength(4);
      await labels.answerRead(reply(TWO, { watch: ['/a', '/b'] }));
      expect(watchFiles.tried).toEqual(['/a', '/b', '/a', '/a']);
      expect(watchFiles.live()).toEqual(['/b', '/a']);
      expect(time.armed.size).toBe(0);
      await settleLast(labels.handlers.answer('beta', 'e2', 'no', ''), calls);
      expect(reads).toHaveLength(4);
    },
  );

  it('drops the wait of a folder the next ready reply no longer names', async () => {
    const labels = startLabels();
    const { watchFiles, time } = labels;
    watchFiles.watchErrors.add('/a');
    await labels.ready(reply(TWO, { watch: ['/a'] }));
    expect([...time.armed.values()].map(({ ms }) => ms)).toEqual([
      WATCH_RETRY_MS,
    ]);

    labels.main.refresh();
    await labels.answerRead(reply(TWO, { watch: ['/b'] }));
    expect(time.armed.size).toBe(0);
    const readsBefore = labels.cli().reads.length;
    time.runAfter(WATCH_RETRY_MS);

    expect(labels.cli().reads).toHaveLength(readsBefore);
  });

  it('lands only the newest watch set when an older one is still checking its folders', async () => {
    const labels = startLabels();
    const { watchFiles } = labels;
    const held = deferred<FileStat | null>();
    watchFiles.heldStats.set('/old', held);
    await labels.ready(reply(TWO, { watch: ['/old'] }));

    labels.main.refresh();
    await labels.answerRead(reply(TWO, { watch: ['/new'] }));
    held.resolve({ isFolder: true, isLink: false });
    await flush();

    expect(watchFiles.tried).toEqual(['/new']);
    expect(watchFiles.live()).toEqual(['/new']);
  });

  it('skips a folder whose stat or watch fails and watches the rest', async () => {
    const labels = startLabels();
    labels.watchFiles.statErrors.add('/x');
    labels.watchFiles.watchErrors.add('/a');

    await labels.ready(reply(TWO, { watch: ['/a', '/b', '/x'] }));

    expect(labels.logs).toContain('not watched (error): /x');
    expect(labels.logs).toContain('watch failed: /a: EMFILE /a');
    expect(labels.watchFiles.live()).toEqual(['/b']);
  });

  it("undoes this sitting's answers newest first, and forgets them on a rebind", async () => {
    const labels = startLabels();
    await labels.ready(reply(TWO));
    const { labels: calls } = labels.cli();

    expect(
      await settleLast(labels.handlers.answer('alpha', 'e1', 'yes', ''), calls),
    ).toEqual({ ok: true });
    expect(
      await settleLast(
        labels.handlers.answerBad('beta', 'e2', 'cut', 'asked'),
        calls,
      ),
    ).toEqual({ ok: true });
    expect(
      await settleLast(labels.handlers.keep('alpha', 'e3'), calls),
    ).toEqual({ ok: true });
    expect(labels.changed()).toBe(4);

    expect(await settleLast(labels.handlers.undo(), calls)).toEqual({
      ok: true,
      criterion: 'alpha',
      example: 'e3',
    });
    expect(await settleLast(labels.handlers.undo(), calls)).toEqual({
      ok: true,
      criterion: 'beta',
      example: 'e2',
    });
    expect(await settleLast(labels.handlers.undo(), calls)).toEqual({
      ok: true,
      criterion: 'alpha',
      example: 'e1',
    });
    expect(await labels.handlers.undo()).toEqual({
      ok: false,
      problem: 'Nothing to undo',
      criterion: null,
      example: null,
    });
    expect(labelArgs(calls)).toEqual([
      ['alpha', 'e1', { kind: 'answer', value: 'yes', note: '' }],
      ['beta', 'e2', { kind: 'bad', reason: 'cut', note: 'asked' }],
      ['alpha', 'e3', { kind: 'keep' }],
      ['alpha', 'e3', { kind: 'undo' }],
      ['beta', 'e2', { kind: 'undo' }],
      ['alpha', 'e1', { kind: 'undo' }],
    ]);

    await settleLast(labels.handlers.answer('alpha', 'e4', 'na', ''), calls);
    labels.bind({ script: SCRIPT_B });
    labels.main.rebind();
    expect(await labels.handlers.undo()).toEqual({
      ok: false,
      problem: 'Nothing to undo',
      criterion: null,
      example: null,
    });
    expect(labels.cli().labels).toEqual([]);
  });

  it.each([
    {
      name: 'a refusal with no label left drops the entry',
      error: new DocTrialRefusal('nothing to undo for e2'),
      shown: null,
      next: ['alpha', 'e1', { kind: 'undo' }],
    },
    {
      name: 'a refusal with a label left keeps it',
      error: new DocTrialRefusal('criterion beta is being edited'),
      shown: {
        value: 'no' as const,
        reason: null,
        note: '',
        at: '2026-11-30T10:00:00Z',
        stale: false,
        staleReason: null,
        reconfirm: false,
      },
      next: ['beta', 'e2', { kind: 'undo' }],
    },
    {
      name: 'a refusal whose re-read fails keeps it',
      error: new DocTrialRefusal('criterion beta is being edited'),
      shown: new Error('doc-trial labels show timed out'),
      next: ['beta', 'e2', { kind: 'undo' }],
    },
    {
      name: 'a start over during the re-read leaves the new stack alone',
      error: new DocTrialRefusal('nothing to undo for e2'),
      shown: 'held' as const,
      next: ['alpha', 'e9', { kind: 'undo' }],
    },
    {
      name: 'another failure keeps it for a retry',
      error: new Error('doc-trial label timed out'),
      shown: undefined,
      next: ['beta', 'e2', { kind: 'undo' }],
    },
  ])('after a failed undo, $name', async ({ error, shown, next }) => {
    const labels = startLabels();
    await labels.ready(reply(TWO));
    const { labels: calls, shows, show, heldShows } = labels.cli();
    show.shown = shown;
    await settleLast(labels.handlers.answer('alpha', 'e1', 'yes', ''), calls);
    await settleLast(labels.handlers.answer('beta', 'e2', 'no', ''), calls);

    const undone = settleLast(labels.handlers.undo(), calls, error);
    // A held re-read settles with no label once a reload started over and
    // an answer of the new sitting queued behind the undo.
    let newAnswer: Promise<unknown> | null = null;
    if (shown === 'held') {
      await flush();
      labels.main.reload();
      await labels.answerRead(reply(TWO));
      newAnswer = labels.handlers.answer('alpha', 'e9', 'yes', '');
      heldShows[0].resolve(view('beta', 'e2', null));
    }
    expect(await undone).toEqual({
      ok: false,
      problem: error.message,
      criterion: 'beta',
      example: 'e2',
    });
    if (newAnswer !== null) {
      await settleLast(newAnswer, labels.cli().labels);
    }
    void labels.handlers.undo();
    await flush();

    expect(shows).toEqual(shown === undefined ? [] : [['beta', 'e2']]);
    expect(labelArgs(labels.cli().labels).at(-1)).toEqual(next);
  });

  it.each([
    {
      name: 'every watch folder live',
      watch: ['/a', '/gone'],
      missing: [],
      readsAtOnce: 0,
    },
    {
      name: 'a watch folder missing',
      watch: ['/a', '/gone'],
      missing: ['/gone'],
      readsAtOnce: 1,
    },
    { name: 'no watch folder', watch: [], missing: [], readsAtOnce: 1 },
  ])(
    'after an answer with $name, tells the page and reads $readsAtOnce times at once',
    async ({ watch, missing, readsAtOnce }) => {
      const labels = startLabels();
      for (const path of missing) {
        labels.watchFiles.missing.add(path);
      }
      await labels.ready(reply(TWO, { watch }));
      const { reads, labels: calls } = labels.cli();

      await settleLast(labels.handlers.answer('alpha', 'e1', 'yes', ''), calls);

      expect(labels.changed()).toBe(2);
      expect(reads).toHaveLength(1 + readsAtOnce);
    },
  );

  it('runs nothing for a write a rebind overtook, and keeps nothing of one it settles under', async () => {
    const labels = startLabels();
    await labels.ready(reply(TWO));
    const { labels: calls } = labels.cli();
    const first = labels.handlers.answer('alpha', 'e1', 'yes', '');
    await flush();
    const second = labels.handlers.answer('beta', 'e2', 'no', '');

    labels.bind({ script: SCRIPT_B });
    labels.main.rebind();
    calls[0].done.resolve();

    expect(await first).toEqual({ ok: false, problem: STALE });
    expect(await second).toEqual({ ok: false, problem: STALE });
    expect(calls).toHaveLength(1);
    expect(labels.changed()).toBe(1);
    expect(await labels.handlers.undo()).toEqual({
      ok: false,
      problem: 'Nothing to undo',
      criterion: null,
      example: null,
    });
  });

  it('resolves a failed write with its problem, tells the page nothing and stacks nothing', async () => {
    const labels = startLabels();
    await labels.ready(reply(TWO));
    const { labels: calls, drops, readNotes } = labels.cli();

    expect(
      await settleLast(
        labels.handlers.answer('alpha', 'e1', 'yes', ''),
        calls,
        new DocTrialRefusal('example dropped'),
      ),
    ).toEqual({ ok: false, problem: 'example dropped' });
    expect(
      await settleLast(
        labels.handlers.answerBad('alpha', 'e1', 'other', ''),
        calls,
        new DocTrialRefusal('unknown reason'),
      ),
    ).toEqual({ ok: false, problem: 'unknown reason' });
    expect(
      await settleLast(
        labels.handlers.keep('alpha', 'e1'),
        calls,
        new DocTrialRefusal('e1 has no label to keep'),
      ),
    ).toEqual({ ok: false, problem: 'e1 has no label to keep' });
    expect(
      await settleLast(
        labels.handlers.readNote('e1', 'wrong', ''),
        readNotes,
        new Error('doc-trial read note timed out'),
      ),
    ).toEqual({ ok: false, problem: 'doc-trial read note timed out' });
    expect(
      await settleLast(
        labels.handlers.drop('e1', 'dup'),
        drops,
        new DocTrialRefusal('no such example'),
      ),
    ).toEqual({ ok: false, problem: 'no such example' });
    expect(
      await settleLast(
        labels.handlers.undrop('e1'),
        drops,
        new DocTrialRefusal('no such example'),
      ),
    ).toEqual({ ok: false, problem: 'no such example' });

    expect(labels.changed()).toBe(1);
    expect(await labels.handlers.undo()).toEqual({
      ok: false,
      problem: 'Nothing to undo',
      criterion: null,
      example: null,
    });
    expect(await labels.handlers.undoRead()).toEqual(NOTHING_TO_UNDO_READ);
  });

  it('runs writes one at a time, read notes among them', async () => {
    const labels = startLabels();
    await labels.ready(reply(TWO));
    const { labels: calls, readNotes } = labels.cli();

    void labels.handlers.answer('alpha', 'e1', 'yes', '');
    void labels.handlers.readNote('e1', 'fine', '');
    void labels.handlers.answer('beta', 'e2', 'no', '');
    await flush();
    expect([calls.length, readNotes.length]).toEqual([1, 0]);
    calls[0].done.resolve();
    await flush();
    expect([calls.length, readNotes.length]).toEqual([1, 1]);
    readNotes[0].done.resolve();
    await flush();

    expect([calls.length, readNotes.length]).toEqual([2, 1]);
  });

  it("undoes this sitting's read notes newest first, reading no criteria", async () => {
    const labels = startLabels();
    await labels.ready(reply(TWO));
    const { reads, readNotes, readUndos } = labels.cli();

    expect(
      await settleLast(
        labels.handlers.readNote('e1', 'wrong', 'off'),
        readNotes,
      ),
    ).toEqual({ ok: true });
    expect(
      await settleLast(labels.handlers.readNote('e2', 'fine', ''), readNotes),
    ).toEqual({ ok: true });
    expect(labels.changed()).toBe(3);

    expect(
      await settleReadUndo(labels.handlers.undoRead(), readUndos, 'e2'),
    ).toEqual({ ok: true, example: 'e2' });
    expect(
      await settleReadUndo(labels.handlers.undoRead(), readUndos, 'e1'),
    ).toEqual({ ok: true, example: 'e1' });
    expect(await labels.handlers.undoRead()).toEqual(NOTHING_TO_UNDO_READ);

    expect(
      readNotes.map(({ example, verdict, note }) => [example, verdict, note]),
    ).toEqual([
      ['e1', 'wrong', 'off'],
      ['e2', 'fine', ''],
    ]);
    expect(readUndos).toHaveLength(2);
    expect(labels.changed()).toBe(5);
    expect(reads).toHaveLength(1);
  });

  it.each([
    {
      name: 'an answer of no read drops the entry',
      outcome: null,
      result: NOTHING_TO_UNDO_READ,
      undosAfterRetry: 1,
    },
    {
      name: 'a refusal keeps it for a retry',
      outcome: new DocTrialRefusal('reads file is locked'),
      result: { ok: false, problem: 'reads file is locked', example: null },
      undosAfterRetry: 2,
    },
    {
      name: 'a timeout keeps it for a retry',
      outcome: new Error('doc-trial read undo timed out'),
      result: {
        ok: false,
        problem: 'doc-trial read undo timed out',
        example: null,
      },
      undosAfterRetry: 2,
    },
  ])(
    'after an undoRead that ends in $name',
    async ({ outcome, result, undosAfterRetry }) => {
      const labels = startLabels();
      await labels.ready(reply(TWO));
      const { readNotes, readUndos } = labels.cli();
      await settleLast(labels.handlers.readNote('e1', 'wrong', ''), readNotes);
      const changedBefore = labels.changed();

      expect(
        await settleReadUndo(labels.handlers.undoRead(), readUndos, outcome),
      ).toEqual(result);
      expect(labels.changed()).toBe(changedBefore);
      void labels.handlers.undoRead();
      await flush();

      expect(readUndos).toHaveLength(undosAfterRetry);
    },
  );

  it.each([
    {
      name: 'read note',
      notesFirst: false,
      hold: (labels: ReturnType<typeof startLabels>) =>
        labels.handlers.readNote('e1', 'wrong', ''),
      settle: (made: ReturnType<typeof fakeCli>) =>
        made.readNotes[0].done.resolve(),
      result: { ok: false, problem: STALE },
    },
    {
      name: 'read undo',
      notesFirst: true,
      hold: (labels: ReturnType<typeof startLabels>) =>
        labels.handlers.undoRead(),
      settle: (made: ReturnType<typeof fakeCli>) =>
        made.readUndos[0].resolve('e1'),
      result: { ok: false, problem: STALE, example: null },
    },
  ])(
    'resolves a $name a rebind overtook as stale, and keeps no read to undo past the rebind',
    async ({ notesFirst, hold, settle, result }) => {
      const labels = startLabels();
      await labels.ready(reply(TWO));
      const first = labels.cli();
      if (notesFirst) {
        await settleLast(
          labels.handlers.readNote('e1', 'wrong', ''),
          first.readNotes,
        );
      }
      const changedBefore = labels.changed();
      const pending = hold(labels);
      await flush();

      labels.bind({ script: SCRIPT_B });
      labels.main.rebind();
      settle(first);

      expect(await pending).toEqual(result);
      expect(labels.changed()).toBe(changedBefore);
      expect(await labels.handlers.undoRead()).toEqual(NOTHING_TO_UNDO_READ);
      expect(labels.cli().readUndos).toEqual([]);
    },
  );

  it.each([
    {
      name: 'a drop with a blank reason',
      write: (labels: ReturnType<typeof startLabels>) =>
        labels.handlers.drop('e1', '  '),
      drops: [],
      result: { ok: false, problem: 'A drop needs a reason' },
    },
    {
      name: 'a drop',
      write: (labels: ReturnType<typeof startLabels>) =>
        labels.handlers.drop('e1', ' dup '),
      drops: [['e1', 'dup']],
      result: { ok: true },
    },
    {
      name: 'an undrop',
      write: (labels: ReturnType<typeof startLabels>) =>
        labels.handlers.undrop('e1'),
      drops: [['e1', null]],
      result: { ok: true },
    },
  ])('runs $name', async ({ write, drops, result }) => {
    const labels = startLabels();
    await labels.ready(reply(TWO));
    const calls = labels.cli().drops;

    const pending = write(labels);
    await flush();
    calls[0]?.done.resolve();

    expect(await pending).toEqual(result);
    expect(calls.map(({ example, reason }) => [example, reason])).toEqual(
      drops,
    );
  });

  it('reads nothing on refresh while unbound', () => {
    const labels = startLabels({ problem: UNBOUND });
    labels.main.refresh();
    labels.main.rebind();

    labels.main.refresh();

    expect(labels.clis).toEqual([]);
  });

  it.each([
    {
      name: 'before the first binding',
      binding: { script: SCRIPT_A },
      take: async () => {},
      problem: 'Labels is still loading',
    },
    {
      name: 'while unbound',
      binding: { problem: UNBOUND },
      take: async (labels: ReturnType<typeof startLabels>) => {
        labels.main.rebind();
      },
      problem: UNBOUND,
    },
    {
      name: 'after dispose',
      binding: { script: SCRIPT_A },
      take: async (labels: ReturnType<typeof startLabels>) => {
        await labels.ready(reply(TWO));
        await labels.main.dispose();
      },
      problem: 'Labels has stopped',
    },
  ])(
    'answers every handler $name with its problem and runs nothing',
    async ({ binding, take, problem }) => {
      const labels = startLabels(binding);
      await take(labels);
      const refused = { ok: false, problem };

      await expect(labels.handlers.examples('alpha')).rejects.toThrow(problem);
      await expect(labels.handlers.show('alpha', 'e1')).rejects.toThrow(
        problem,
      );
      await expect(labels.handlers.readQueue()).rejects.toThrow(problem);
      await expect(labels.handlers.readShow('e1')).rejects.toThrow(problem);
      expect(await labels.handlers.answer('alpha', 'e1', 'yes', '')).toEqual(
        refused,
      );
      expect(await labels.handlers.answerBad('alpha', 'e1', 'cut', '')).toEqual(
        refused,
      );
      expect(await labels.handlers.keep('alpha', 'e1')).toEqual(refused);
      expect(await labels.handlers.drop('e1', 'dup')).toEqual(refused);
      expect(await labels.handlers.undrop('e1')).toEqual(refused);
      expect(await labels.handlers.readNote('e1', 'fine', '')).toEqual(refused);
      expect(await labels.handlers.undo()).toEqual({
        ...refused,
        criterion: null,
        example: null,
      });
      expect(await labels.handlers.undoRead()).toEqual({
        ...refused,
        example: null,
      });
      expect(
        labels.clis.flatMap((made) => [
          ...made.examples,
          ...made.shows,
          ...made.labels,
          ...made.drops,
          ...made.readCalls,
          ...made.readNotes,
          ...made.readUndos,
        ]),
      ).toEqual([]);
    },
  );

  it('drops the watches, the waits and the pending read on a rebind to a problem', async () => {
    const labels = startLabels();
    labels.watchFiles.watchErrors.add('/b');
    await labels.ready(reply(TWO, { watch: ['/a', '/b'] }));
    labels.watchFiles.watched[0].onChange('x.toml');
    labels.bind({ problem: UNBOUND });

    labels.main.rebind();
    expect(labels.time.armed.size).toBe(0);
    labels.time.fireAll();

    expect(labels.watchFiles.live()).toEqual([]);
    expect(labels.cli().reads).toHaveLength(1);
    expect(labels.last()).toEqual({
      status: 'unbound',
      problem: UNBOUND,
      need: 0,
      criteria: [],
    });
  });

  it("publishes no criteria of the last binding when a new binding's read fails", async () => {
    const labels = startLabels();
    await labels.ready(reply(TWO));
    labels.bind({ script: SCRIPT_B });

    labels.main.rebind();
    await labels.answerRead(new DocTrialRefusal('suite missing'));

    expect(labels.last()).toEqual({
      status: 'refused',
      problem: 'suite missing',
      need: 0,
      criteria: [],
    });
  });

  it('ends its dispose once the running answer and the queued read note are written', async () => {
    const labels = startLabels();
    await labels.ready(reply(TWO));
    const answered = labels.handlers.answer('alpha', 'e1', 'yes', '');
    const noted = labels.handlers.readNote('e2', 'fine', 'clear');
    await flush();
    let isStopped = false;

    const stopped = labels.main.dispose().then(() => {
      isStopped = true;
    });
    labels.cli().labels[0].done.resolve();
    await flush();

    expect(labels.cli().readNotes.map(({ example }) => example)).toEqual([
      'e2',
    ]);
    expect(isStopped).toBe(false);

    labels.cli().readNotes[0].done.resolve();
    await stopped;

    expect(await answered).toEqual({ ok: true });
    expect(await noted).toEqual({ ok: true });
  });

  it('publishes and watches nothing after dispose', async () => {
    const labels = startLabels();
    await labels.ready(reply(TWO, { watch: ['/a'] }));
    labels.watchFiles.watched[0].onChange('x.toml');
    labels.main.refresh();
    const publishedAtDispose = labels.published.length;

    const stopped = labels.main.dispose();
    await labels.answerRead(reply(TWO, { watch: ['/b'] }));
    await stopped;

    expect(labels.published).toHaveLength(publishedAtDispose);
    expect(labels.watchFiles.live()).toEqual([]);
    expect(labels.time.armed.size).toBe(0);
  });
});
