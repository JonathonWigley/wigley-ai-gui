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
  type LedgersReadState,
  ledgerByRow,
  writeByRow,
} from './initiatives-watch';

const settled = () => new Promise((settle) => setImmediate(settle));

const ROOT = '/d';
const LEDGERS = ['ledgers', '--json'];
const showArgs = (ledger: string) => ['show', ledger, '--json'];

function ledgerEntry(
  ledger: string,
  kind = 'domain',
  parent: string | null = null,
) {
  return {
    ledger,
    kind,
    manager_session: `${ledger} manager`,
    path: `${ROOT}/${ledger}/intake.jsonl`,
    parent,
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
  const published: InitiativesSnapshot[] = [];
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
    changed: (snapshot) => published.push(snapshot),
  });
  return {
    watch,
    timers,
    processes,
    logs,
    // Each snapshot `changed` heard, in order.
    published,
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
    // `listed` of the first snapshot published, for a row whose first list is good.
    firstListed?: boolean;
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
      firstListed: true,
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
    {
      case: "a known ledger's domain.json change reruns ledgers and show for it",
      act: ({ change }) => change('harness/domain.json'),
      runs: [...START_RUNS, 'ledgers', 'show harness'],
    },
  ])(
    'initiativesWatch ($case)',
    async ({
      setup,
      act,
      runs,
      shown,
      logs,
      watched,
      closed,
      aborted,
      firstListed,
    }) => {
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
      if (firstListed !== undefined) {
        expect(started.published[0]?.listed).toBe(firstListed);
      }
    },
  );

  // Breaks if the chain or the owner loses a node whose intake read failed, or a non-domain ledger joins the tree.
  it('snapshot_ParentsListEveryDomainLedger', async () => {
    const processes = new FakeProcesses();
    processes.script(
      'intake',
      LEDGERS,
      ledgersResult(
        ledgerEntry('harness', 'domain', 'managers'),
        ledgerEntry('managers'),
        ledgerEntry('row-7', 'session'),
      ),
    );
    processes.script(
      'intake',
      showArgs('harness'),
      showResult('harness', 'H1'),
    );
    processes.script('intake', showArgs('managers'), {
      code: 2,
      stdout: '',
      stderr: "intake: unknown ledger 'managers'\n",
      timedOut: false,
    });
    const { watch } = startWatch(processes);
    await settled();

    expect({
      shown: textsOf(watch.snapshot()),
      parents: watch.snapshot().parents,
      managerSessions: watch.snapshot().managerSessions,
    }).toEqual({
      shown: { harness: ['Request H1'] },
      parents: { harness: 'managers', managers: null },
      managerSessions: {
        harness: 'harness manager',
        managers: 'managers manager',
      },
    });
  });

  // Breaks if a failed `ledgers` run, after every show failed, leaves the published parents and owners behind the
  // empty snapshot the watch holds, or publishes it as a good list.
  it('snapshot_LedgersFailAfterNoShowRead_PublishesEmpty', async () => {
    const processes = scriptedProcesses();
    const failed = {
      code: 1,
      stdout: '',
      stderr: 'ValueError: bad line\n',
      timedOut: false,
    };
    processes.script('intake', showArgs('harness'), failed);
    processes.script('intake', showArgs('factory'), failed);
    const started = startWatch(processes);
    await settled();
    const listed = started.published.at(-1);
    processes.script('intake', LEDGERS, failed);

    started.change('art');
    await settled();

    expect({
      listed: { owners: listed?.managerSessions, listed: listed?.listed },
      published: started.published.at(-1),
    }).toEqual({
      listed: {
        owners: { harness: 'harness manager', factory: 'factory manager' },
        listed: true,
      },
      published: {
        ledgers: [],
        parents: {},
        managerSessions: {},
        listed: false,
        ledgersRead: 'unread',
      },
    });
    expect(started.published.at(-1)).toEqual(started.watch.snapshot());
  });

  // Breaks if a reparent in a known ledger's charter waits for an unrelated relist, or for a show that keeps its last
  // read, before the new parent is published.
  it('reparent_CharterChange_PublishesTheNewParent', async () => {
    const started = startWatch(scriptedProcesses());
    await settled();
    started.processes.script(
      'intake',
      LEDGERS,
      ledgersResult(
        ledgerEntry('harness', 'domain', 'factory'),
        ledgerEntry('factory'),
      ),
    );
    started.processes.script('intake', showArgs('harness'), {
      code: 1,
      stdout: '',
      stderr: 'ValueError: bad line\n',
      timedOut: false,
    });

    started.change('harness/domain.json');
    await settled();

    expect(started.published.at(-1)?.parents).toEqual({
      harness: 'factory',
      factory: null,
    });
  });

  // Breaks if a transient failure or a read in flight looks like a finished read, an `intake` that does not fit looks
  // like one, a rescan forgets what was read, or a change of `ledgersRead` never reaches `changed`.
  it.each<{
    case: string;
    setup?: (processes: FakeProcesses) => void;
    act?: (started: Started) => Promise<void> | void;
    reads: LedgersReadState[];
    now: LedgersReadState;
    runs?: string[];
  }>([
    {
      case: 'before the first list',
      setup: (processes) =>
        processes.script('intake', LEDGERS, deferred<ProcessResult>().promise),
      reads: [],
      now: 'unread',
    },
    {
      case: 'a show still running',
      setup: (processes) =>
        processes.script(
          'intake',
          showArgs('harness'),
          deferred<ProcessResult>().promise,
        ),
      reads: ['settling'],
      now: 'settling',
    },
    { case: 'every show read', reads: ['settling', 'read'], now: 'read' },
    {
      case: 'a show exiting 2 counts as settled',
      setup: (processes) =>
        processes.script('intake', showArgs('harness'), {
          code: 2,
          stdout: '',
          stderr: "intake: unknown ledger 'harness'\n",
          timedOut: false,
        }),
      reads: ['settling', 'read'],
      now: 'read',
    },
    {
      case: 'a show answering an unknown version',
      setup: (processes) =>
        processes.script(
          'intake',
          showArgs('harness'),
          ok(JSON.stringify({ version: 2 })),
        ),
      reads: ['settling', 'unread'],
      now: 'unread',
    },
    {
      case: 'a first show failing with exit 1 is not retried in a minute',
      setup: (processes) =>
        processes.script('intake', showArgs('harness'), {
          code: 1,
          stdout: '',
          stderr: 'ValueError: bad line\n',
          timedOut: false,
        }),
      act: ({ timers }) => timers.runAfter(60_000),
      reads: ['settling'],
      now: 'settling',
      runs: START_RUNS,
    },
    {
      case: 'a first show failing with exit 1, then a change under its ledger',
      setup: (processes) =>
        processes.script('intake', showArgs('harness'), {
          code: 1,
          stdout: '',
          stderr: 'ValueError: bad line\n',
          timedOut: false,
        }),
      act: ({ processes, change }) => {
        processes.script(
          'intake',
          showArgs('harness'),
          showResult('harness', 'H1'),
        );
        change('harness/intake.jsonl');
      },
      reads: ['settling', 'read'],
      now: 'read',
    },
    {
      case: 'a failed ledgers run',
      setup: (processes) =>
        processes.script('intake', LEDGERS, {
          code: 1,
          stdout: '',
          stderr: 'boom\n',
          timedOut: false,
        }),
      reads: [],
      now: 'unread',
    },
    {
      case: 'a ledgers run failing after a read',
      act: ({ processes, change }) => {
        processes.script('intake', LEDGERS, {
          code: 1,
          stdout: '',
          stderr: 'boom\n',
          timedOut: false,
        });
        change('art/domain.json');
      },
      reads: ['settling', 'read', 'unread'],
      now: 'unread',
    },
    {
      case: 'no intake program',
      setup: (processes) => processes.scriptProgram('intake', null),
      reads: [],
      now: 'unread',
    },
    {
      case: 'a ledger newly listed after a read',
      act: async ({ processes, change }) => {
        const held = deferred<ProcessResult>();
        processes.script(
          'intake',
          LEDGERS,
          ledgersResult(
            ledgerEntry('harness'),
            ledgerEntry('factory'),
            ledgerEntry('art'),
          ),
        );
        processes.script('intake', showArgs('art'), held.promise);
        change('art/domain.json');
        await settled();
        held.resolve(showResult('art', 'A1'));
      },
      reads: ['settling', 'read', 'settling', 'read'],
      now: 'read',
    },
    {
      case: 'a rescan keeps the ledgers read',
      act: async ({ processes, watch }) => {
        processes.script(
          'intake',
          showArgs('harness'),
          deferred<ProcessResult>().promise,
        );
        watch.rescan();
      },
      reads: ['settling', 'read'],
      now: 'read',
    },
  ])(
    'ledgersRead_FollowsTheListAndEachFirstShow ($case)',
    async ({ setup, act, reads, now, runs }) => {
      const processes = scriptedProcesses();
      setup?.(processes);
      const started = startWatch(processes);
      await settled();

      await act?.(started);
      await settled();

      const heard = started.published
        .map(({ ledgersRead }) => ledgersRead)
        .filter((read, index, all) => index === 0 || read !== all[index - 1]);
      expect({
        reads: heard,
        now: started.watch.snapshot().ledgersRead,
        ...(runs === undefined ? {} : { runs: started.observed().runs }),
      }).toEqual({ reads, now, ...(runs === undefined ? {} : { runs }) });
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
  parents: { harness: null, docs: null },
  managerSessions: { harness: 'Harness', docs: 'label d' },
  listed: true,
  ledgersRead: 'read',
};

function domainLedger(
  ledger: string,
  managerSession: string,
  ...ids: string[]
): InitiativesSnapshot['ledgers'][number] {
  return {
    ledger,
    kind: 'domain',
    managerSession,
    initiatives: ids.map(initiative),
  };
}

// `managers` with the child `auri-engine` of "Work Harness" and the child `tiki-smash` of "Tiki Smash", listed by
// folder name as `intake ledgers` sorts them: the child first.
const TREE: InitiativesSnapshot = {
  ledgers: [
    domainLedger('auri-engine', 'Work Harness', 'A1', 'A2'),
    domainLedger('managers', 'Work Harness', 'M1'),
    domainLedger('tiki-smash', 'Tiki Smash', 'T1'),
  ],
  parents: {
    'auri-engine': 'managers',
    managers: null,
    'tiki-smash': 'managers',
  },
  managerSessions: {
    'auri-engine': 'Work Harness',
    managers: 'Work Harness',
    'tiki-smash': 'Tiki Smash',
  },
  listed: true,
  ledgersRead: 'read',
};

// Two roots of one title, listed out of name order.
const ROOTS: InitiativesSnapshot = {
  ledgers: [
    domainLedger('b-root', 'Roots', 'B1'),
    domainLedger('a-root', 'Roots', 'R1'),
  ],
  parents: { 'b-root': null, 'a-root': null },
  managerSessions: { 'b-root': 'Roots', 'a-root': 'Roots' },
  listed: true,
  ledgersRead: 'read',
};

// `Harness` has the ledger `harness` read and the ledger `hidden` listed with no good read of its show.
const UNREAD: InitiativesSnapshot = {
  ledgers: [domainLedger('harness', 'Harness', 'H1')],
  parents: { harness: null, hidden: null },
  managerSessions: { harness: 'Harness', hidden: 'Harness' },
  listed: true,
  ledgersRead: 'settling',
};

function managersOf(...rowIds: string[]): ManagersState {
  return {
    managers: Object.fromEntries(
      rowIds.map((rowId) => [rowId, { answersForms: false }]),
    ),
    workers: {},
    ended: {},
  };
}

describe('initiativesByRow and ledgerByRow', () => {
  // Breaks if a worker row with the manager's title takes the ledger, the order is not the rows', the two pick
  // different ledgers for one row, a second ledger of one title is lost, ordered by `intake`'s list, or handed to the
  // second row.
  it.each<{
    case: string;
    snapshot?: InitiativesSnapshot;
    managers: ManagersState;
    rows: SessionRow[];
    byRow: Record<string, string[]>;
    ledgers: Record<string, string[]>;
  }>([
    {
      case: 'title match',
      managers: managersOf('m'),
      rows: [row('w', 'Harness'), row('m', 'Harness')],
      byRow: { m: ['H1', 'H2'] },
      ledgers: { m: ['harness'] },
    },
    {
      case: 'editableTitle wins over label',
      managers: managersOf('d', 'm'),
      rows: [row('d', 'Harness'), row('m', null)],
      byRow: { d: ['H1', 'H2'], m: [] },
      ledgers: { d: ['harness'], m: [] },
    },
    {
      case: 'two managers share the title: first in row order',
      managers: managersOf('m1', 'm2'),
      rows: [row('m2', 'Harness'), row('m1', 'Harness')],
      byRow: { m2: ['H1', 'H2'], m1: [] },
      ledgers: { m2: ['harness'], m1: [] },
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
      ledgers: { m: [] },
    },
    {
      case: 'the label matches a second ledger',
      managers: managersOf('d', 'm'),
      rows: [row('m', 'Harness'), row('d', null)],
      byRow: { m: ['H1', 'H2'], d: ['D1'] },
      ledgers: { m: ['harness'], d: ['docs'] },
    },
    {
      case: 'one title owns two ledgers: root first, items concatenated',
      snapshot: TREE,
      managers: managersOf('m', 't'),
      rows: [row('m', 'Work Harness'), row('t', 'Tiki Smash')],
      byRow: { m: ['M1', 'A1', 'A2'], t: ['T1'] },
      ledgers: { m: ['managers', 'auri-engine'], t: ['tiki-smash'] },
    },
    {
      case: 'two roots of one title sort by name',
      snapshot: ROOTS,
      managers: managersOf('m'),
      rows: [row('m', 'Roots')],
      byRow: { m: ['R1', 'B1'] },
      ledgers: { m: ['a-root', 'b-root'] },
    },
    {
      case: "a listed ledger whose show has no read is still the manager's",
      snapshot: UNREAD,
      managers: managersOf('m'),
      rows: [row('m', 'Harness')],
      byRow: { m: ['H1'] },
      ledgers: { m: ['harness', 'hidden'] },
    },
    {
      case: 'two managers share the title: the first takes every ledger',
      snapshot: TREE,
      managers: managersOf('m1', 'm2'),
      rows: [row('m2', 'Work Harness'), row('m1', 'Work Harness')],
      byRow: { m2: ['M1', 'A1', 'A2'], m1: [] },
      ledgers: { m2: ['managers', 'auri-engine'], m1: [] },
    },
  ])(
    'initiativesByRow and ledgerByRow ($case)',
    ({ snapshot = SNAPSHOT, managers, rows, byRow, ledgers }) => {
      const ids = Object.fromEntries(
        Object.entries(initiativesByRow(snapshot, managers, rows)).map(
          ([rowId, list]) => [rowId, list.map(({ id }) => id)],
        ),
      );

      expect({
        initiatives: ids,
        ledgers: ledgerByRow(snapshot, managers, rows),
      }).toEqual({ initiatives: byRow, ledgers });
    },
  );
});

describe('writeByRow', () => {
  // Breaks if an equal value is written again, a changed one is missed, or a
  // row gone keeps its key.
  it('writeByRow_SetsChangedKeysAndDropsGoneOnes', () => {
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
    writeByRow(recorded, {
      kept: [initiative('K1')],
      changed: [initiative('C1')],
      gone: [],
    });
    writes.length = 0;

    writeByRow(recorded, {
      kept: [initiative('K1')],
      changed: [initiative('C2')],
    });

    expect({ writes, keys: [...slot.all().keys()] }).toEqual({
      writes: ['delete gone', 'set changed'],
      keys: ['kept', 'changed'],
    });
  });
});
