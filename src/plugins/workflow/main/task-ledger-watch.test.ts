import { describe, expect, it } from 'vitest';
import type { WatchOptions } from '../../../contracts/files';
import { FakeProcesses } from '../../../shared/fake-processes';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import type { ChecklistItem } from '../contract';
import { createTaskLedgerWatch, intakeRunOf } from './task-ledger-watch';

const settled = () => new Promise((settle) => setImmediate(settle));

const LEDGER_PATH = '/state/sessions/s1.jsonl';
const PATH_ARGS = ['task', 'path', '--session', 's1'];
const SHOW_ARGS = ['task', 'show', '--session', 's1', '--json'];
const UPDATED = '2026-12-02T10:00:00Z';
const LATER = '2026-12-02T10:05:00Z';
const PATH_SHOWN = { code: 0, stdout: `${LEDGER_PATH}\n`, stderr: '' };
const PATH_REFUSED = { code: 2, stdout: '', stderr: 'intake: no state\n' };

const T1_DONE = { id: 'T1', text: 'one', state: 'done', note: null };
const T2_RUNNING = { id: 'T2', text: 'two', state: 'in progress', note: 'n' };
const T3_PENDING = { id: 'T3', text: 'three', state: 'pending', note: null };
const T4_DROPPED = { id: 'T4', text: 'four', state: 'dropped', note: null };

const ITEMS: ChecklistItem[] = [
  { id: 'T1', text: 'one', done: true, running: false },
  { id: 'T2', text: 'two', done: false, running: true, note: 'n' },
  { id: 'T3', text: 'three', done: false, running: false },
];

function shown(tasks: readonly object[]) {
  return {
    code: 0,
    stdout: JSON.stringify({
      version: 1,
      ledger: 's1',
      kind: 'session',
      items: tasks.map((task) => ({
        updated: UPDATED,
        added: UPDATED,
        run: 'R1',
        ...task,
      })),
    }),
    stderr: '',
  };
}

interface FakeWatch {
  folder: string;
  onChange: (path: string) => void;
  options: WatchOptions | undefined;
  disposed: boolean;
}

// Fake `intake`, folder watches and timers; the flow's ledger is the last fold.
function startWatch() {
  const runs: string[][] = [];
  let path = PATH_SHOWN;
  let show = shown([T1_DONE, T2_RUNNING, T3_PENDING, T4_DROPPED]);
  let showHeld: Promise<void> = Promise.resolve();
  let watchThrows = 0;
  const watches: FakeWatch[] = [];
  const pending = new Map<number, () => void>();
  let nextHandle = 1;
  let ledger: readonly ChecklistItem[] | null = null;
  let carrySince: number | null = null;
  const folds: {
    sessionId: string;
    items: readonly ChecklistItem[];
    live: boolean;
  }[] = [];
  const logs: string[] = [];
  const watch = createTaskLedgerWatch({
    run: async (args) => {
      runs.push([...args]);
      if (args[1] === 'path') {
        return path;
      }
      await showHeld;
      return show;
    },
    files: {
      watch: (folder, onChange, options) => {
        if (watchThrows > 0) {
          watchThrows -= 1;
          throw new Error('no watcher');
        }
        const fake = { folder, onChange, options, disposed: false };
        watches.push(fake);
        return {
          dispose: () => {
            fake.disposed = true;
          },
        };
      },
    },
    paths: posixPaths,
    timers: {
      set: (run, _ms) => {
        const handle = nextHandle++;
        pending.set(handle, run);
        return handle;
      },
      clear: (handle) => {
        pending.delete(handle);
      },
    },
    log: (line) => logs.push(line),
    taskLedgerOf: () => ledger,
    carrySinceOf: () => carrySince,
    fold: (sessionId, items, live) => {
      folds.push({ sessionId, items, live });
      ledger = items;
    },
  });
  return {
    watch,
    runs,
    watches,
    folds,
    logs,
    setShow: (next: ReturnType<typeof shown>) => {
      show = next;
    },
    setPath: (next: typeof PATH_SHOWN) => {
      path = next;
    },
    // The flow's unwritten switch carrying since `next`; null for none.
    setCarrySince: (next: number | null) => {
      carrySince = next;
    },
    // Makes the next `count` folder watches throw.
    failWatches: (count: number) => {
      watchThrows = count;
    },
    // Holds each later `show` run until the returned release runs.
    holdShow: () => {
      let release: () => void = () => undefined;
      showHeld = new Promise((resolve) => {
        release = resolve;
      });
      return release;
    },
    pathRuns: () => runs.filter((args) => args[1] === 'path').length,
    armedReads: () => pending.size,
    // Runs every armed timer, as `TASK_LEDGER_DEBOUNCE_MS` passing would.
    passDebounce: async () => {
      const due = [...pending.values()];
      pending.clear();
      for (const run of due) {
        run();
      }
      await settled();
    },
    showRuns: () => runs.filter((args) => args[1] === 'show').length,
  };
}

describe('createTaskLedgerWatch', () => {
  it('Watch_ReadsOnceNotLive_LeavingDroppedOut_AndWatchesTheLedgerFolder', async () => {
    const fake = startWatch();

    fake.watch.watch('s1');
    await settled();

    expect(fake.runs).toEqual([PATH_ARGS, SHOW_ARGS]);
    expect(fake.watches.map(({ folder }) => folder)).toEqual([
      '/state/sessions',
    ]);
    expect(fake.folds).toEqual([
      { sessionId: 's1', items: ITEMS, live: false },
    ]);
  });

  it('Change_ToTheLedgerFile_ReadsLiveOnceAfterTheBurst', async () => {
    const fake = startWatch();
    fake.watch.watch('s1');
    await settled();
    fake.setShow(shown([{ ...T1_DONE }, { ...T2_RUNNING, state: 'done' }]));
    const [folderWatch] = fake.watches;

    folderWatch.onChange('s2.jsonl');
    expect(fake.armedReads()).toBe(0);
    folderWatch.onChange('s1.jsonl');
    folderWatch.onChange('s1.jsonl');
    await settled();
    expect(fake.showRuns()).toBe(1);
    await fake.passDebounce();

    expect(fake.showRuns()).toBe(2);
    expect(fake.folds.at(-1)).toEqual({
      sessionId: 's1',
      items: [ITEMS[0], { ...ITEMS[1], done: true, running: false }],
      live: true,
    });
  });

  it('Change_ThatLeavesTheItems_FoldsNothing', async () => {
    const fake = startWatch();
    fake.watch.watch('s1');
    await settled();

    fake.watches[0].options?.onMissed?.();
    await fake.passDebounce();

    expect(fake.showRuns()).toBe(2);
    expect(fake.folds).toHaveLength(1);
  });

  it('Refresh_WithAReadArmed_ReadsOnceNow', async () => {
    const fake = startWatch();
    fake.watch.watch('s1');
    await settled();
    fake.setShow(shown([T1_DONE]));
    fake.watches[0].onChange('s1.jsonl');

    await fake.watch.refresh('s1');

    expect(fake.armedReads()).toBe(0);
    expect(fake.showRuns()).toBe(2);
    expect(fake.folds.at(-1)).toEqual({
      sessionId: 's1',
      items: [ITEMS[0]],
      live: true,
    });
  });

  it('Refresh_BeforeTheOpeningReadSettled_ReadsAfterIt', async () => {
    const fake = startWatch();
    fake.watch.watch('s1');

    await fake.watch.refresh('s1');

    expect(fake.runs).toEqual([PATH_ARGS, SHOW_ARGS, SHOW_ARGS]);
    expect(fake.folds.map(({ live }) => live)).toEqual([false]);
  });

  it('Watch_TwiceForOneSession_LeavesOneWatcher', async () => {
    const fake = startWatch();
    fake.watch.watch('s1');
    await settled();

    fake.watch.watch('s1');
    await settled();
    fake.setShow(shown([T3_PENDING]));
    fake.watches[1].onChange('s1.jsonl');
    await fake.passDebounce();

    expect(fake.watches.map(({ disposed }) => disposed)).toEqual([true, false]);
    expect(fake.showRuns()).toBe(3);
    expect(fake.folds.at(-1)?.items).toEqual([ITEMS[2]]);
  });

  it('Intake_ExitsNonZero_LogsOnce_FoldsNothing', async () => {
    const fake = startWatch();
    fake.setShow({ code: 2, stdout: '', stderr: 'intake: refused\n' });
    fake.watch.watch('s1');
    await settled();

    await fake.watch.refresh('s1');

    expect(fake.folds).toEqual([]);
    expect(fake.logs).toHaveLength(1);
    expect(fake.logs[0]).toContain('intake: refused');
    expect(fake.watch.readable('s1')).toBe(false);
  });

  it('PathFails_RefreshRetriesTheWatch_AndAFailureAfterASuccessLogsAgain', async () => {
    const fake = startWatch();
    fake.setPath(PATH_REFUSED);
    fake.watch.watch('s1');
    await settled();
    await fake.watch.refresh('s1');

    expect(fake.pathRuns()).toBe(2);
    expect(fake.showRuns()).toBe(0);
    expect(fake.watches).toEqual([]);
    expect(fake.logs).toHaveLength(1);
    expect(fake.logs[0]).toContain('intake: no state');
    expect(fake.watch.readable('s1')).toBe(false);

    fake.setPath(PATH_SHOWN);
    await fake.watch.refresh('s1');

    expect(fake.watches.map(({ folder }) => folder)).toEqual([
      '/state/sessions',
    ]);
    expect(fake.folds).toEqual([{ sessionId: 's1', items: ITEMS, live: true }]);
    expect(fake.watch.readable('s1')).toBe(true);

    fake.setShow({ code: 2, stdout: '', stderr: 'intake: refused\n' });
    await fake.watch.refresh('s1');

    expect(fake.pathRuns()).toBe(3);
    expect(fake.logs).toHaveLength(2);
    expect(fake.logs[1]).toContain('intake: refused');
  });

  it('WatchThrows_ReadStillFolds_LogsOnce_AndRefreshRetriesTheWatch', async () => {
    const fake = startWatch();
    fake.failWatches(1);
    fake.watch.watch('s1');
    await settled();

    expect(fake.folds).toEqual([
      { sessionId: 's1', items: ITEMS, live: false },
    ]);
    expect(fake.watch.readable('s1')).toBe(true);
    expect(fake.logs).toHaveLength(1);
    expect(fake.logs[0]).toContain('no watcher');
    expect(fake.watches).toEqual([]);

    await fake.watch.refresh('s1');

    expect(fake.pathRuns()).toBe(2);
    expect(fake.watches).toHaveLength(1);
    expect(fake.logs).toHaveLength(1);
  });

  it('WatchError_RefreshWatchesAgain', async () => {
    const fake = startWatch();
    fake.watch.watch('s1');
    await settled();

    fake.watches[0].options?.onError?.(new Error('watch lost'));
    await fake.watch.refresh('s1');

    expect(fake.logs).toHaveLength(1);
    expect(fake.logs[0]).toContain('watch lost');
    expect(fake.pathRuns()).toBe(2);
    expect(fake.watches).toHaveLength(2);
  });

  it('Dispose_WhileAReadIsInFlight_FoldsNothing', async () => {
    const fake = startWatch();
    const release = fake.holdShow();
    const watched = fake.watch.watch('s1');
    await settled();
    expect(fake.showRuns()).toBe(1);

    watched.dispose();
    release();
    await settled();

    expect(fake.folds).toEqual([]);
  });

  // Breaks: a read that folds (the app's own run write counted as the
  // agent's list), leaves out a dropped task's change or a task an unwritten
  // switch would not carry, reads an unwatched session, or hides a failed read.
  it.each([
    {
      case: 'a watched session',
      watched: true,
      carrySince: null,
      show: shown([T3_PENDING, { ...T4_DROPPED, updated: LATER }]),
      read: { items: [ITEMS[2]], lastUpdated: Date.parse(LATER) },
      showRuns: 2,
      logs: 0,
      readable: true,
    },
    {
      case: 'an unwritten switch carrying since after every add',
      watched: true,
      carrySince: Date.parse(LATER),
      show: shown([T3_PENDING]),
      read: { items: [ITEMS[2]], lastUpdated: Date.parse(UPDATED) },
      showRuns: 2,
      logs: 0,
      readable: true,
    },
    {
      case: 'a session not watched',
      watched: false,
      carrySince: null,
      show: shown([T3_PENDING]),
      read: null,
      showRuns: 0,
      logs: 0,
      readable: true,
    },
    {
      case: 'intake exits non-zero',
      watched: true,
      carrySince: null,
      show: { code: 2, stdout: '', stderr: 'intake: refused\n' },
      read: null,
      showRuns: 2,
      logs: 1,
      readable: false,
    },
  ])(
    'Read_$case',
    async ({ watched, carrySince, show, read, showRuns, logs, readable }) => {
      const fake = startWatch();
      if (watched) {
        fake.watch.watch('s1');
        await settled();
      }
      const foldsBefore = [...fake.folds];
      fake.setCarrySince(carrySince);
      fake.setShow(show);

      expect(await fake.watch.read('s1')).toEqual(read);
      expect(fake.folds).toEqual(foldsBefore);
      expect(fake.showRuns()).toBe(showRuns);
      expect(fake.logs).toHaveLength(logs);
      expect(fake.watch.readable('s1')).toBe(readable);
    },
  );

  // Breaks: a failed run write that lets intake's earlier run, done items
  // included, fold back as the current one.
  it.each([
    { name: 'no unwritten switch', carrySince: null, items: ITEMS },
    {
      name: 'a switch carrying since the later adds',
      carrySince: Date.parse(LATER) + 500,
      items: [ITEMS[1], ITEMS[2]],
    },
  ])(
    'FoldedRead_KeepsTheTasksAnUnwrittenSwitchCarries ($name)',
    async ({ carrySince, items }) => {
      const fake = startWatch();
      fake.setCarrySince(carrySince);
      fake.setShow(
        shown([
          T1_DONE,
          { ...T2_RUNNING, added: LATER },
          { ...T3_PENDING, added: LATER },
        ]),
      );

      fake.watch.watch('s1');
      await settled();

      expect(fake.folds).toEqual([{ sessionId: 's1', items, live: false }]);
    },
  );

  it('Dispose_ClosesTheWatch_AndStopsReads', async () => {
    const fake = startWatch();
    const watched = fake.watch.watch('s1');
    await settled();
    fake.watches[0].onChange('s1.jsonl');

    watched.dispose();
    await fake.watch.refresh('s1');

    expect(fake.watches[0].disposed).toBe(true);
    expect(fake.armedReads()).toBe(0);
    expect(fake.showRuns()).toBe(1);
  });
});

describe('intakeRunOf', () => {
  it('Run_PrependsTheProgramsArgs_WithATimeout', async () => {
    const processes = new FakeProcesses();
    processes.scriptProgram('intake', {
      command: '/usr/bin/python3',
      args: ['/tools/intake'],
    });
    const result = { code: 0, stdout: 'out', stderr: 'err', timedOut: false };
    processes.script(
      '/usr/bin/python3',
      ['/tools/intake', ...PATH_ARGS],
      result,
    );

    const ran = await intakeRunOf(processes)(PATH_ARGS);

    expect(ran).toEqual({ code: 0, stdout: 'out', stderr: 'err' });
    expect(processes.runs).toHaveLength(1);
    expect(processes.runs[0].timeoutMs).toBeGreaterThan(0);
  });

  it('Run_WithNoIntakeFound_RejectsWithTheNotFoundText', async () => {
    const processes = new FakeProcesses();
    processes.scriptProgram('intake', null);

    await expect(intakeRunOf(processes)(PATH_ARGS)).rejects.toThrow(
      programNotFoundMessage('intake'),
    );
    expect(processes.runs).toEqual([]);
  });
});
