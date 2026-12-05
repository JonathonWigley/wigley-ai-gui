import { describe, expect, it } from 'vitest';
import type { Files, WatchOptions } from '../../../contracts/files';
import type { ProcessResult } from '../../../contracts/processes';
import type { KeyedSlotWriter } from '../../../contracts/state';
import { FakeProcesses } from '../../../shared/fake-processes';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { createSlotStore } from '../../../shared/state/slot-store';
import type { SessionRow } from '../../sessions/contract';
import {
  type Initiative,
  type ManagersState,
  managersInitiativesSlot,
} from '../contract';
import {
  createInitiativesWatch,
  type InitiativesSnapshot,
  initiativesByRow,
  ledgerByRow,
  writeInitiatives,
} from './initiatives-watch';

const settled = () => new Promise((settle) => setImmediate(settle));

const ROOT = '/d';
const LEDGERS = ['ledgers', '--json'];
const showArgs = (ledger: string) => ['show', ledger, '--json'];

function ledgerEntry(ledger: string, kind = 'domain') {
  return {
    ledger,
    kind,
    manager_session: `${ledger} manager`,
    path: `${ROOT}/${ledger}/intake.jsonl`,
  };
}

function ok(stdout: string): ProcessResult {
  return { code: 0, stdout, stderr: '', timedOut: false };
}

function ledgersResult(...entries: ReturnType<typeof ledgerEntry>[]) {
  return ok(JSON.stringify({ version: 1, ledgers: entries }));
}

// `show` of `ledger` holding one routed item per id, its text `Request <id>`.
function showResult(ledger: string, ...ids: string[]) {
  return ok(
    JSON.stringify({
      version: 1,
      ledger,
      manager_session: `${ledger} manager`,
      items: ids.map((id) => ({
        id,
        request: `Request ${id}`,
        owner: null,
        state: 'routed',
        open: true,
        updated: '2026-12-02T10:00:00Z',
      })),
    }),
  );
}

// Ledgers `harness` and `factory` under `/d`, their shows holding H1 and F1.
function scriptedProcesses() {
  const processes = new FakeProcesses();
  processes.script(
    'intake',
    LEDGERS,
    ledgersResult(ledgerEntry('harness'), ledgerEntry('factory')),
  );
  processes.script('intake', showArgs('harness'), showResult('harness', 'H1'));
  processes.script('intake', showArgs('factory'), showResult('factory', 'F1'));
  return processes;
}

function startWatch(processes: FakeProcesses) {
  const timers = fakeTimers();
  const watches: {
    folder: string;
    onChange: (path: string) => void;
    options?: WatchOptions;
  }[] = [];
  let closed = 0;
  const files: Pick<Files, 'watch'> = {
    watch: (folder, onChange, options) => {
      watches.push({ folder, onChange, options });
      return { dispose: () => closed++ };
    },
  };
  const signals: AbortSignal[] = [];
  const logs: string[] = [];
  const watch = createInitiativesWatch({
    processes: {
      resolveProgram: (name) => processes.resolveProgram(name),
      run: (command, args, options) => {
        if (options?.signal !== undefined) {
          signals.push(options.signal);
        }
        return processes.run(command, args, options);
      },
    },
    files,
    paths: posixPaths,
    timers: timers.timers,
    log: (line) => logs.push(line),
    changed: () => undefined,
  });
  return {
    watch,
    timers,
    processes,
    logs,
    // A change the OS reports under the root, relative to it.
    change: (path: string) => watches.at(-1)?.onChange(path),
    lastOptions: () => watches.at(-1)?.options,
    observed: () => ({
      runs: processes.runs.map(({ args }) => args.slice(0, -1).join(' ')),
      shown: textsOf(watch.snapshot()),
      logs,
      watched: watches.map(watchedText),
      closed,
      aborted: signals.some((signal) => signal.aborted),
      timeouts: [...new Set(processes.runs.map((run) => run.timeoutMs))],
    }),
  };
}

type Started = ReturnType<typeof startWatch>;

// `<folder>`, or `<folder> recursive`.
function watchedText(watch: { folder: string; options?: WatchOptions }) {
  const recursive = watch.options?.recursive === true ? ' recursive' : '';
  return `${watch.folder}${recursive}`;
}

function textsOf(snapshot: InitiativesSnapshot): Record<string, string[]> {
  return Object.fromEntries(
    snapshot.ledgers.map((entry) => [
      entry.ledger,
      entry.initiatives.map((initiative) => initiative.text),
    ]),
  );
}

const START_RUNS = ['ledgers', 'show harness', 'show factory'];
const BOTH_SHOWN = { harness: ['Request H1'], factory: ['Request F1'] };

describe('createInitiativesWatch', () => {
  // Breaks if a change reruns every ledger, a slow old read overwrites a newer one, or a missing tool is never tried
  // again.
  it.each<{
    case: string;
    setup?: (processes: FakeProcesses) => void;
    act?: (started: Started) => Promise<void> | void;
    runs: string[];
    shown?: Record<string, string[]>;
    logs?: string[];
    watched?: string[];
    closed?: number;
    aborted?: boolean;
  }>([
    { case: 'start reads every ledger', runs: START_RUNS },
    {
      case: 'a ledger file change reruns show for it only',
      act: ({ change }) => change('harness/intake.jsonl'),
      runs: [...START_RUNS, 'show harness'],
    },
    {
      case: 'a new ledger folder reruns ledgers',
      act: ({ processes, change }) => {
        processes.script(
          'intake',
          LEDGERS,
          ledgersResult(
            ledgerEntry('harness'),
            ledgerEntry('factory'),
            ledgerEntry('art'),
          ),
        );
        processes.script('intake', showArgs('art'), showResult('art', 'A1'));
        change('art/domain.json');
      },
      runs: [...START_RUNS, 'ledgers', 'show art'],
      shown: { ...BOTH_SHOWN, art: ['Request A1'] },
    },
    {
      case: 'onError rescans',
      act: ({ lastOptions }) => lastOptions()?.onError?.(new Error('died')),
      runs: [...START_RUNS, ...START_RUNS],
      watched: ['/d recursive', '/d recursive'],
      closed: 1,
    },
    {
      case: 'onMissed rereads',
      act: ({ lastOptions }) => lastOptions()?.onMissed?.(),
      runs: [...START_RUNS, ...START_RUNS],
    },
    {
      case: 'a stale show is dropped',
      act: async ({ processes, watch }) => {
        const held = deferred<ProcessResult>();
        processes.script('intake', showArgs('harness'), held.promise);
        watch.rescan();
        await settled();
        processes.script(
          'intake',
          showArgs('harness'),
          showResult('harness', 'H2'),
        );
        watch.rescan();
        await settled();
        held.resolve(showResult('harness', 'H1'));
      },
      runs: [...START_RUNS, ...START_RUNS, ...START_RUNS],
      shown: { harness: ['Request H2'], factory: ['Request F1'] },
      watched: ['/d recursive', '/d recursive', '/d recursive'],
      closed: 2,
    },
    {
      case: 'exit 2 shows nothing, logged once',
      setup: (processes) =>
        processes.script('intake', showArgs('harness'), {
          code: 2,
          stdout: '',
          stderr: "intake: unknown ledger 'harness'\n",
          timedOut: false,
        }),
      act: ({ change }) => change('harness/intake.jsonl'),
      runs: [...START_RUNS, 'show harness'],
      shown: { factory: ['Request F1'] },
      logs: [
        "intake show harness exited 2: intake: unknown ledger 'harness'; showing nothing",
      ],
    },
    {
      case: 'version 2 shows nothing, logged once',
      setup: (processes) =>
        processes.script(
          'intake',
          showArgs('harness'),
          ok(JSON.stringify({ version: 2 })),
        ),
      act: ({ change }) => change('harness/intake.jsonl'),
      runs: [...START_RUNS, 'show harness'],
      shown: { factory: ['Request F1'] },
      logs: ['intake show harness has version 2; showing nothing'],
    },
    {
      case: 'no program retries in a minute',
      setup: (processes) => processes.scriptProgram('intake', null),
      act: async ({ processes, timers }) => {
        await settled();
        processes.scriptProgram('intake', { command: 'intake', args: [] });
        timers.runAfter(60_000);
      },
      runs: START_RUNS,
      logs: [
        'intake was not found on PATH or in ~/.local/bin; trying again in a minute',
      ],
    },
    {
      case: 'dispose stops the retry',
      setup: (processes) => processes.scriptProgram('intake', null),
      act: async ({ processes, timers, watch }) => {
        await settled();
        watch.dispose();
        processes.scriptProgram('intake', { command: 'intake', args: [] });
        timers.runAfter(60_000);
        watch.rescan();
      },
      runs: [],
      shown: {},
      logs: [
        'intake was not found on PATH or in ~/.local/bin; trying again in a minute',
      ],
      watched: [],
    },
    {
      case: 'a ledger folder that is gone reruns ledgers and drops its initiatives',
      act: ({ processes, change }) => {
        processes.script(
          'intake',
          LEDGERS,
          ledgersResult(ledgerEntry('harness')),
        );
        change('factory');
      },
      runs: [...START_RUNS, 'ledgers'],
      shown: { harness: ['Request H1'] },
    },
    {
      case: 'the first ledger appearing with no root to watch reruns ledgers',
      setup: (processes) =>
        processes.script('intake', LEDGERS, ledgersResult()),
      act: async ({ processes, timers }) => {
        await settled();
        processes.script(
          'intake',
          LEDGERS,
          ledgersResult(ledgerEntry('harness')),
        );
        timers.runAfter(60_000);
      },
      runs: ['ledgers', 'ledgers', 'show harness'],
      shown: { harness: ['Request H1'] },
      logs: [
        'intake lists no domain ledger to watch; trying again in a minute',
      ],
      watched: ['/d recursive'],
    },
    {
      case: 'a transient failure keeps the last good items: exit 1',
      act: ({ processes, change }) => {
        processes.script('intake', showArgs('harness'), {
          code: 1,
          stdout: '',
          stderr: 'Traceback (most recent call last):\nValueError: bad line\n',
          timedOut: false,
        });
        change('harness/intake.jsonl');
      },
      runs: [...START_RUNS, 'show harness'],
      logs: ['intake show harness exited 1: ValueError: bad line'],
    },
    {
      case: 'a transient failure keeps the last good items: half-written output',
      act: ({ processes, change }) => {
        processes.script(
          'intake',
          showArgs('harness'),
          ok('{"version": 1, "le'),
        );
        change('harness/intake.jsonl');
      },
      runs: [...START_RUNS, 'show harness'],
      logs: ['intake show harness not read: not JSON'],
    },
    {
      case: 'a transient failure keeps the last good items: the run fails',
      act: ({ processes, change }) => {
        processes.script(
          'intake',
          showArgs('harness'),
          new Error('Could not run intake: EACCES'),
        );
        change('harness/intake.jsonl');
      },
      runs: [...START_RUNS, 'show harness'],
      logs: ['intake show harness not run: Could not run intake: EACCES'],
    },
    {
      case: 'a session ledger runs no show',
      setup: (processes) =>
        processes.script(
          'intake',
          LEDGERS,
          ledgersResult(
            ledgerEntry('harness'),
            ledgerEntry('row-7', 'session'),
            ledgerEntry('factory'),
          ),
        ),
      act: ({ change }) => change('row-7/intake.jsonl'),
      runs: START_RUNS,
    },
    {
      case: 'a burst of changes runs one show with one rerun',
      act: async ({ processes, change }) => {
        const held = deferred<ProcessResult>();
        processes.script('intake', showArgs('harness'), held.promise);
        change('harness/intake.jsonl');
        change('harness/intake.jsonl');
        change('harness/intake.jsonl');
        await settled();
        processes.script(
          'intake',
          showArgs('harness'),
          showResult('harness', 'H2'),
        );
        held.resolve(showResult('harness', 'H1'));
      },
      runs: [...START_RUNS, 'show harness', 'show harness'],
      shown: { harness: ['Request H2'], factory: ['Request F1'] },
    },
    {
      case: 'dispose aborts in-flight runs',
      act: async ({ processes, change, watch }) => {
        processes.script(
          'intake',
          showArgs('harness'),
          deferred<ProcessResult>().promise,
        );
        change('harness/intake.jsonl');
        await settled();
        watch.dispose();
      },
      runs: [...START_RUNS, 'show harness'],
      closed: 1,
      aborted: true,
    },
  ])(
    'initiativesWatch ($case)',
    async ({ setup, act, runs, shown, logs, watched, closed, aborted }) => {
      const processes = scriptedProcesses();
      setup?.(processes);
      const started = startWatch(processes);
      await settled();

      await act?.(started);
      await settled();

      expect(started.observed()).toEqual({
        runs,
        shown: shown ?? BOTH_SHOWN,
        logs: logs ?? [],
        watched: watched ?? ['/d recursive'],
        closed: closed ?? 0,
        aborted: aborted ?? false,
        timeouts: runs.length === 0 ? [] : [30_000],
      });
    },
  );
});

function row(sessionId: string, user: string | null): SessionRow {
  return {
    sessionId,
    label: `label ${sessionId}`,
    project: 'app',
    harness: null,
    marked: false,
    markToast: null,
    projectDir: null,
    hostSessionId: null,
    titles: { user, agent: null, firstMessage: null },
    profileDir: null,
    owner: null,
  };
}

function initiative(id: string): Initiative {
  return {
    id,
    text: `Request ${id}`,
    title: null,
    state: 'routed',
    open: true,
    owner: null,
    waits: null,
    updated: '2026-12-02T10:00:00Z',
  };
}

const SNAPSHOT: InitiativesSnapshot = {
  ledgers: [
    {
      ledger: 'harness',
      kind: 'domain',
      managerSession: 'Harness',
      initiatives: [initiative('H1'), initiative('H2')],
    },
    {
      ledger: 'docs',
      kind: 'domain',
      managerSession: 'label d',
      initiatives: [initiative('D1')],
    },
  ],
};

function managersOf(...rowIds: string[]): ManagersState {
  return {
    managers: Object.fromEntries(
      rowIds.map((rowId) => [rowId, { answersForms: false, workerRules: '' }]),
    ),
    workers: {},
    ended: {},
  };
}

describe('initiativesByRow and ledgerByRow', () => {
  // Breaks if a worker row with the manager's title takes the ledger, the order is not the rows', or the two pick
  // different ledgers for one row.
  it.each<{
    case: string;
    managers: ManagersState;
    rows: SessionRow[];
    byRow: Record<string, string[]>;
    ledgers: Record<string, string | null>;
  }>([
    {
      case: 'title match',
      managers: managersOf('m'),
      rows: [row('w', 'Harness'), row('m', 'Harness')],
      byRow: { m: ['H1', 'H2'] },
      ledgers: { m: 'harness' },
    },
    {
      case: 'editableTitle wins over label',
      managers: managersOf('d', 'm'),
      rows: [row('d', 'Harness'), row('m', null)],
      byRow: { d: ['H1', 'H2'], m: [] },
      ledgers: { d: 'harness', m: null },
    },
    {
      case: 'two managers share the title: first in row order',
      managers: managersOf('m1', 'm2'),
      rows: [row('m2', 'Harness'), row('m1', 'Harness')],
      byRow: { m2: ['H1', 'H2'], m1: [] },
      ledgers: { m2: 'harness', m1: null },
    },
    {
      case: 'untagged row gets no key',
      managers: managersOf(),
      rows: [row('m', 'Harness')],
      byRow: {},
      ledgers: {},
    },
    {
      case: 'no ledger: empty list',
      managers: managersOf('m'),
      rows: [row('m', 'Unmatched')],
      byRow: { m: [] },
      ledgers: { m: null },
    },
    {
      case: 'the label matches a second ledger',
      managers: managersOf('d', 'm'),
      rows: [row('m', 'Harness'), row('d', null)],
      byRow: { m: ['H1', 'H2'], d: ['D1'] },
      ledgers: { m: 'harness', d: 'docs' },
    },
  ])(
    'initiativesByRow and ledgerByRow ($case)',
    ({ managers, rows, byRow, ledgers }) => {
      const ids = Object.fromEntries(
        Object.entries(initiativesByRow(SNAPSHOT, managers, rows)).map(
          ([rowId, list]) => [rowId, list.map(({ id }) => id)],
        ),
      );

      expect({
        initiatives: ids,
        ledgers: ledgerByRow(SNAPSHOT, managers, rows),
      }).toEqual({ initiatives: byRow, ledgers });
    },
  );
});

describe('writeInitiatives', () => {
  // Breaks if an equal value is written again, a changed one is missed, or a
  // row gone keeps its key.
  it('writeInitiatives_SetsChangedKeysAndDropsGoneOnes', () => {
    const slot = createSlotStore(() => undefined).publish(
      managersInitiativesSlot,
    );
    const writes: string[] = [];
    const recorded: KeyedSlotWriter<readonly Initiative[]> = {
      get: (rowId) => slot.get(rowId),
      all: () => slot.all(),
      set: (rowId, value) => {
        writes.push(`set ${rowId}`);
        slot.set(rowId, value);
      },
      delete: (rowId) => {
        writes.push(`delete ${rowId}`);
        slot.delete(rowId);
      },
      dispose: () => slot.dispose(),
    };
    writeInitiatives(recorded, {
      kept: [initiative('K1')],
      changed: [initiative('C1')],
      gone: [],
    });
    writes.length = 0;

    writeInitiatives(recorded, {
      kept: [initiative('K1')],
      changed: [initiative('C2')],
    });

    expect({ writes, keys: [...slot.all().keys()] }).toEqual({
      writes: ['delete gone', 'set changed'],
      keys: ['kept', 'changed'],
    });
  });
});
