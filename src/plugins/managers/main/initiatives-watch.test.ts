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
  type CardId,
  cardIdOf,
  type Initiative,
  type ManagersState,
  managersInitiativesSlot,
} from '../contract';
import { initiativeOf as builtInitiative } from '../contract.test-support';
import {
  createInitiativesWatch,
  initiativeOf,
  type InitiativesSnapshot,
  initiativesByRow,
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
  aliases: string[] = [],
) {
  return {
    ledger,
    kind,
    manager_session: `${ledger} manager`,
    path: `${ROOT}/${ledger}/intake.jsonl`,
    parent,
    aliases,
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
  return renamedShowResult(ledger, [], ...ids);
}

// `showResult` that also reports `renamed`.
function renamedShowResult(
  ledger: string,
  renamed: readonly { seq: number; from: string; to: string }[],
  ...ids: string[]
) {
  return ok(
    JSON.stringify({
      version: 3,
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
      renamed,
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

// The watch over `processes`, its first list held until `ready` settles, its kept renumber seqs read from and written
// to `keptSeqs`.
function startWatch(
  processes: FakeProcesses,
  {
    ready = Promise.resolve(),
    keptSeqs = new Map<string, number>(),
    writes = { landed: 0 },
  }: {
    ready?: Promise<unknown>;
    keptSeqs?: Map<string, number>;
    writes?: { landed: number };
  } = {},
) {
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
  // Each `renamed` call as `<old> → <new>` per entry, and `published <n>` at each `changed`, in order.
  const events: string[] = [];
  // Each `domainFilesChanged` call, in order.
  const filesChanged: (string | null)[] = [];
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
    changed: (snapshot) => {
      published.push(snapshot);
      events.push(`published ${published.length}`);
    },
    domainFilesChanged: (ledger) => filesChanged.push(ledger),
    renamed: (renamed) => {
      events.push(
        [...renamed].map(([from, to]) => `${from} → ${to}`).join(', '),
      );
    },
    renamedSeq: {
      of: (ledger) => keptSeqs.get(ledger) ?? null,
      set: (ledger, seq) => {
        keptSeqs.set(ledger, seq);
      },
    },
    ready,
    writesLanded: () => writes.landed,
  });
  return {
    watch,
    timers,
    processes,
    logs,
    events,
    filesChanged,
    keptSeqs,
    // Each snapshot `changed` heard, in order.
    published,
    // A change the OS reports under the root, relative to it.
    change: (path: string) => watches.at(-1)?.onChange(path),
    lastOptions: () => watches.at(-1)?.options,
    observed: () => ({
      runs: processes.runs.map(({ args }) => args.slice(0, -1).join(' ')),
      shown: textsOf(watch.snapshot()),
      unreadable: watch.snapshot().unreadable,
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
      entry.initiatives.map((ledgerInitiative) => ledgerInitiative.text),
    ]),
  );
}

const START_RUNS = ['ledgers', 'show harness', 'show factory'];
const BOTH_SHOWN = { harness: ['Request H1'], factory: ['Request F1'] };

const FAILED_RUN: ProcessResult = {
  code: 1,
  stdout: '',
  stderr: 'ValueError: bad line\n',
  timedOut: false,
};

const HARNESS_UNKNOWN: ProcessResult = {
  code: 2,
  stdout: '',
  stderr: "intake: unknown ledger 'harness'\n",
  timedOut: false,
};
const HARNESS_UNKNOWN_LINE =
  "intake show harness exited 2: intake: unknown ledger 'harness'; showing nothing";

const scriptShow = (
  processes: FakeProcesses,
  ledger: string,
  result: ProcessResult | Promise<ProcessResult>,
) => processes.script('intake', showArgs(ledger), result);

describe('createInitiativesWatch', () => {
  // Breaks if a change reruns every ledger, a slow old read overwrites a newer one, or a missing tool is never tried
  // again.
  it.each<{
    case: string;
    setup?: (processes: FakeProcesses) => void;
    act?: (started: Started) => Promise<void> | void;
    runs: string[];
    shown?: Record<string, string[]>;
    unreadable?: Record<string, string>;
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
      setup: (processes) => scriptShow(processes, 'harness', HARNESS_UNKNOWN),
      act: ({ change }) => change('harness/intake.jsonl'),
      runs: [...START_RUNS, 'show harness'],
      shown: { factory: ['Request F1'] },
      unreadable: { harness: HARNESS_UNKNOWN_LINE },
      logs: [HARNESS_UNKNOWN_LINE],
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
      unreadable: {
        harness: 'intake show harness has version 2; showing nothing',
      },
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
          ok('{"version": 3, "le'),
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
      unreadable,
      logs,
      watched,
      closed,
      aborted,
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
        unreadable: unreadable ?? {},
        logs: logs ?? [],
        watched: watched ?? ['/d recursive'],
        closed: closed ?? 0,
        aborted: aborted ?? false,
        timeouts: runs.length === 0 ? [] : [30_000],
      });
    },
  );

  // Breaks if a card write or a tool's lock file tells of a domain's own files, a change of one domain's files tells of
  // another's or of none, a change that may be any domain's names one or none, or the first scan tells of any.
  it.each<{
    case: string;
    act: (started: Started) => void;
    told: (string | null)[];
    runs: string[];
  }>([
    { case: 'the first scan', act: () => undefined, told: [], runs: [] },
    {
      case: 'a card write',
      act: ({ change }) => change('harness/intake.jsonl'),
      told: [],
      runs: ['show harness'],
    },
    {
      case: "a domain's decisions",
      act: ({ change }) => change('harness/decisions.jsonl'),
      told: ['harness'],
      runs: ['show harness'],
    },
    {
      case: "a domain's charter",
      act: ({ change }) => change('factory/domain.json'),
      told: ['factory'],
      runs: ['ledgers', 'show factory'],
    },
    {
      case: "a domain's folder",
      act: ({ change }) => change('factory'),
      told: ['factory'],
      runs: ['ledgers', 'show factory'],
    },
    {
      case: 'a file beside the domains',
      act: ({ change }) => change('pins-only'),
      told: [null],
      runs: ['ledgers'],
    },
    {
      case: 'a lock file beside the domains',
      act: ({ change }) => change('.decisions.lock'),
      told: [],
      runs: [],
    },
    {
      case: 'missed changes',
      act: ({ lastOptions }) => lastOptions()?.onMissed?.(),
      told: [null],
      runs: START_RUNS,
    },
    {
      case: 'a watch error',
      act: ({ lastOptions }) => lastOptions()?.onError?.(new Error('died')),
      told: [null],
      runs: START_RUNS,
    },
  ])('domainFilesChanged ($case)', async ({ act, told, runs }) => {
    const started = startWatch(scriptedProcesses());
    await settled();

    act(started);
    await settled();

    expect({
      told: started.filesChanged,
      runs: started.observed().runs.slice(START_RUNS.length),
    }).toEqual({ told, runs });
  });

  // Breaks if the chain, the owner or the folder loses a node whose intake read failed, a folder is not the one holding
  // the ledger's file, or a non-domain ledger joins the tree.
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
      folders: watch.snapshot().folders,
    }).toEqual({
      shown: { harness: ['Request H1'] },
      parents: { harness: 'managers', managers: null },
      managerSessions: {
        harness: 'harness manager',
        managers: 'managers manager',
      },
      folders: { harness: `${ROOT}/harness`, managers: `${ROOT}/managers` },
    });
  });

  // Breaks if a failed `ledgers` run or a list naming no domain ledger, after every show failed, leaves the published
  // parents and owners behind the empty snapshot the watch holds, or publishes it as a good list.
  it.each<{ given: string; list: ProcessResult }>([
    { given: 'a failed ledgers run', list: FAILED_RUN },
    { given: 'a list naming no domain ledger', list: ledgersResult() },
  ])(
    'snapshot_ListUnreadAfterNoShowRead_PublishesEmpty: $given',
    async (test) => {
      const processes = scriptedProcesses();
      processes.script('intake', showArgs('harness'), FAILED_RUN);
      processes.script('intake', showArgs('factory'), FAILED_RUN);
      const started = startWatch(processes);
      await settled();
      const listed = started.published.at(-1);
      processes.script('intake', LEDGERS, test.list);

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
          folders: {},
          unreadable: {},
          aliases: {},
          listed: false,
          scanned: true,
        },
      });
      expect(started.published.at(-1)).toEqual(started.watch.snapshot());
    },
  );

  // Breaks if the snapshot reads, or is published, as scanned before the first list settles, or not once a first list
  // was taken, failed, named no domain ledger or found no `intake` program.
  it.each<{
    given: string;
    setup?: (processes: FakeProcesses) => void;
    scanned: boolean;
  }>([
    {
      given: 'the first list still running',
      setup: (processes) =>
        processes.script('intake', LEDGERS, deferred<ProcessResult>().promise),
      scanned: false,
    },
    { given: 'a good first list', scanned: true },
    {
      given: 'a failed first list',
      setup: (processes) => processes.script('intake', LEDGERS, FAILED_RUN),
      scanned: true,
    },
    {
      given: 'a first list naming no domain ledger',
      setup: (processes) =>
        processes.script('intake', LEDGERS, ledgersResult()),
      scanned: true,
    },
    {
      given: 'no intake program',
      setup: (processes) => processes.scriptProgram('intake', null),
      scanned: true,
    },
  ])('snapshot_ScannedOnceTheFirstListSettles: $given', async (test) => {
    const processes = scriptedProcesses();
    test.setup?.(processes);
    const started = startWatch(processes);
    await settled();

    expect({
      held: started.watch.snapshot().scanned,
      published: started.published.at(-1)?.scanned ?? false,
    }).toEqual({ held: test.scanned, published: test.scanned });
  });

  // Breaks if a relist that changes only a known ledger's parent, folder or aliases waits for an unrelated relist, or for
  // a show that keeps its last read, before the change is published.
  it.each<{
    case: string;
    harness: ReturnType<typeof ledgerEntry>;
    published: Pick<InitiativesSnapshot, 'parents' | 'folders' | 'aliases'>;
  }>([
    {
      case: 'a reparent',
      harness: ledgerEntry('harness', 'domain', 'factory'),
      published: {
        parents: { harness: 'factory', factory: null },
        folders: { harness: `${ROOT}/harness`, factory: `${ROOT}/factory` },
        aliases: {},
      },
    },
    {
      case: 'a moved folder',
      harness: { ...ledgerEntry('harness'), path: '/e/harness/intake.jsonl' },
      published: {
        parents: { harness: null, factory: null },
        folders: { harness: '/e/harness', factory: `${ROOT}/factory` },
        aliases: {},
      },
    },
    {
      case: 'an added alias',
      harness: ledgerEntry('harness', 'domain', null, ['old']),
      published: {
        parents: { harness: null, factory: null },
        folders: { harness: `${ROOT}/harness`, factory: `${ROOT}/factory` },
        aliases: { old: 'harness' },
      },
    },
  ])('relist_MetadataChange_Publishes: $case', async (scenario) => {
    const started = startWatch(scriptedProcesses());
    await settled();
    started.processes.script(
      'intake',
      LEDGERS,
      ledgersResult(scenario.harness, ledgerEntry('factory')),
    );
    started.processes.script('intake', showArgs('harness'), {
      code: 1,
      stdout: '',
      stderr: 'ValueError: bad line\n',
      timedOut: false,
    });

    started.change('harness/domain.json');
    await settled();

    const last = started.published.at(-1);
    expect({
      parents: last?.parents,
      folders: last?.folders,
      aliases: last?.aliases,
    }).toEqual(scenario.published);
  });

  // Breaks if a ledger stays unreadable after a good show, loses its line on a passing failure, keeps it after the list
  // drops the ledger, or a second identical exit 2 publishes again.
  it.each<{
    case: string;
    act: (started: Started) => void;
    unreadable: Record<string, string>;
    shown: Record<string, string[]>;
    publishes: number;
  }>([
    {
      case: 'a good show clears it',
      act: ({ processes, change }) => {
        scriptShow(processes, 'harness', showResult('harness', 'H1'));
        change('harness/intake.jsonl');
      },
      unreadable: {},
      shown: BOTH_SHOWN,
      publishes: 1,
    },
    {
      case: 'a passing failure keeps it',
      act: ({ processes, change }) => {
        scriptShow(processes, 'harness', FAILED_RUN);
        change('harness/intake.jsonl');
      },
      unreadable: { harness: HARNESS_UNKNOWN_LINE },
      shown: { factory: ['Request F1'] },
      publishes: 0,
    },
    {
      case: 'the list dropping the ledger removes it',
      act: ({ processes, change }) => {
        processes.script(
          'intake',
          LEDGERS,
          ledgersResult(ledgerEntry('factory')),
        );
        change('harness');
      },
      unreadable: {},
      shown: { factory: ['Request F1'] },
      publishes: 1,
    },
    {
      case: 'a changed line publishes the new one',
      act: ({ processes, change }) => {
        scriptShow(processes, 'harness', ok(JSON.stringify({ version: 2 })));
        change('harness/intake.jsonl');
      },
      unreadable: {
        harness: 'intake show harness has version 2; showing nothing',
      },
      shown: { factory: ['Request F1'] },
      publishes: 1,
    },
    {
      case: 'a second identical exit 2 publishes nothing',
      act: ({ change }) => change('harness/intake.jsonl'),
      unreadable: { harness: HARNESS_UNKNOWN_LINE },
      shown: { factory: ['Request F1'] },
      publishes: 0,
    },
  ])('unreadable_FollowsEachShow ($case)', async (scenario) => {
    const processes = scriptedProcesses();
    scriptShow(processes, 'harness', HARNESS_UNKNOWN);
    const started = startWatch(processes);
    await settled();
    const before = started.published.length;

    scenario.act(started);
    await settled();

    const held = started.watch.snapshot();
    expect({
      unreadable: held.unreadable,
      shown: textsOf(held),
      publishes: started.published.length - before,
      published: started.published.at(-1)?.unreadable,
    }).toEqual({
      unreadable: scenario.unreadable,
      shown: scenario.shown,
      publishes: scenario.publishes,
      published: scenario.unreadable,
    });
  });

  it('stamps a read with the writes answered when its show started', async () => {
    const processes = scriptedProcesses();
    const writes = { landed: 0 };
    const { watch, change } = startWatch(processes, { writes });
    await settled();
    const held = deferred<ProcessResult>();
    scriptShow(processes, 'harness', held.promise);
    writes.landed = 1;
    change('harness/intake.jsonl');
    await settled();

    writes.landed = 2;
    held.resolve(showResult('harness', 'H2'));
    await settled();

    expect(watch.snapshot().ledgers.map((entry) => entry.asOf)).toEqual([1, 0]);
  });

  it('names the cards an ask is for, across ledgers', async () => {
    const show = (ledger: string, items: Record<string, unknown>[]) =>
      ok(
        JSON.stringify({
          version: 3,
          ledger,
          manager_session: null,
          items: items.map((fields) => ({
            owner: null,
            state: 'routed',
            open: true,
            updated: '2026-12-02T10:00:00Z',
            ...fields,
          })),
        }),
      );
    const processes = new FakeProcesses();
    processes.script(
      'intake',
      LEDGERS,
      ledgersResult(
        ledgerEntry('harness'),
        ledgerEntry('factory', 'domain', null, ['old-factory']),
      ),
    );
    scriptShow(
      processes,
      'harness',
      show('harness', [
        {
          id: 'I1',
          request: 'Install it',
          for: ['factory/I1', 'old-factory/I2', 'gone/I9'],
        },
      ]),
    );
    scriptShow(
      processes,
      'factory',
      show('factory', [
        { id: 'I1', request: 'Add shop sounds', title: 'Shop sounds' },
        { id: 'I2', request: 'Add shop music' },
      ]),
    );
    const { watch } = startWatch(processes);
    await settled();

    expect(initiativeOf(watch.snapshot(), 'harness/I1')?.for).toEqual([
      { id: 'factory/I1', name: 'Shop sounds' },
      { id: 'old-factory/I2', name: 'Add shop music' },
      { id: 'gone/I9', name: null },
    ]);
  });

  // Breaks if an alias is lost, shadows a listed ledger's own name, goes to the second of two ledgers that claim it, or
  // comes from a non-domain ledger.
  it.each<{
    case: string;
    entries: ReturnType<typeof ledgerEntry>[];
    aliases: Record<string, string>;
  }>([
    {
      case: 'an alias maps to its ledger',
      entries: [
        ledgerEntry('auri-engine', 'domain', null, ['harness']),
        ledgerEntry('factory'),
      ],
      aliases: { harness: 'auri-engine' },
    },
    {
      case: 'an alias naming a listed ledger or its own is dropped',
      entries: [
        ledgerEntry('auri-engine', 'domain', null, [
          'harness',
          'factory',
          'auri-engine',
        ]),
        ledgerEntry('factory'),
      ],
      aliases: { harness: 'auri-engine' },
    },
    {
      case: 'an alias two ledgers claim goes to the first',
      entries: [
        ledgerEntry('auri-engine', 'domain', null, ['harness']),
        ledgerEntry('factory', 'domain', null, ['harness']),
      ],
      aliases: { harness: 'auri-engine' },
    },
    {
      case: 'a session ledger maps no alias',
      entries: [
        ledgerEntry('auri-engine'),
        ledgerEntry('row-7', 'session', null, ['old']),
      ],
      aliases: {},
    },
  ])('aliases_MapEachAliasToItsLedger ($case)', async (scenario) => {
    const processes = new FakeProcesses();
    processes.script('intake', LEDGERS, ledgersResult(...scenario.entries));
    for (const { ledger } of scenario.entries) {
      scriptShow(processes, ledger, showResult(ledger, 'I1'));
    }
    const { watch } = startWatch(processes);
    await settled();

    expect(watch.snapshot().aliases).toEqual(scenario.aliases);
  });
});

describe('the watch around the board writer', () => {
  // Breaks if the first list runs before `ready` settles, waits forever on a rejected `ready`, or runs after a
  // dispose that came first.
  it.each<{
    case: string;
    act: (ready: ReturnType<typeof deferred<void>>, started: Started) => void;
    runs: string[];
  }>([
    {
      case: 'ready resolves: the list runs',
      act: (ready) => ready.resolve(),
      runs: START_RUNS,
    },
    {
      case: 'ready rejects: the list runs',
      act: (ready) => ready.reject(new Error('managers.json not read')),
      runs: START_RUNS,
    },
    {
      case: 'dispose before ready settles: no run after',
      act: (ready, { watch }) => {
        watch.dispose();
        ready.resolve();
      },
      runs: [],
    },
  ])('ready_HoldsTheFirstList ($case)', async ({ act, runs }) => {
    const ready = deferred<void>();
    const started = startWatch(scriptedProcesses(), { ready: ready.promise });
    await settled();
    const held = {
      runs: started.observed().runs,
      listed: started.watch.snapshot().listed,
    };

    act(ready, started);
    await settled();

    expect({ held, runs: started.observed().runs }).toEqual({
      held: { runs: [], listed: false },
      runs,
    });
  });

  // Breaks if a renumber at or below the kept seq is applied again, one above it is missed or applied after the
  // snapshot is published, a chain is applied out of order or as one map, the first read applies history or fails to
  // baseline, or one ledger's kept seq gates another's.
  it.each<{
    case: string;
    renamed: Record<string, { seq: number; from: string; to: string }[]>;
    kept: Record<string, number>;
    events: string[];
    keptAfter: Record<string, number>;
  }>([
    {
      case: 'an entry above the kept seq',
      renamed: {
        managers: [
          { seq: 2, from: 'I10', to: 'I11' },
          { seq: 3, from: 'I12', to: 'I14' },
        ],
      },
      kept: { managers: 2 },
      events: ['published 1', 'managers/I12 → managers/I14', 'published 2'],
      keptAfter: { managers: 3 },
    },
    {
      case: 'the same show again, the kept seq reloaded',
      renamed: { managers: [{ seq: 3, from: 'I12', to: 'I14' }] },
      kept: { managers: 3 },
      events: ['published 1', 'published 2'],
      keptAfter: { managers: 3 },
    },
    {
      case: 'no kept seq: none applied, the highest kept',
      renamed: {
        managers: [
          { seq: 1, from: 'I10', to: 'I11' },
          { seq: 2, from: 'I12', to: 'I14' },
        ],
      },
      kept: {},
      events: ['published 1', 'published 2'],
      keptAfter: { managers: 2 },
    },
    {
      case: 'no kept seq and no renumber: 0 kept',
      renamed: { managers: [] },
      kept: {},
      events: ['published 1', 'published 2'],
      keptAfter: { managers: 0 },
    },
    {
      case: 'a chain over two entries, one call each in seq order',
      renamed: {
        managers: [
          { seq: 1, from: 'I12', to: 'I13' },
          { seq: 2, from: 'I13', to: 'I14' },
        ],
      },
      kept: { managers: 0 },
      events: [
        'published 1',
        'managers/I12 → managers/I13',
        'managers/I13 → managers/I14',
        'published 2',
      ],
      keptAfter: { managers: 2 },
    },
    {
      case: 'no renumber with a kept seq',
      renamed: { managers: [] },
      kept: { managers: 4 },
      events: ['published 1', 'published 2'],
      keptAfter: { managers: 4 },
    },
    {
      case: 'two ledgers, each against its own kept seq',
      renamed: {
        managers: [{ seq: 2, from: 'I1', to: 'I2' }],
        harness: [
          { seq: 5, from: 'I3', to: 'I4' },
          { seq: 6, from: 'I7', to: 'I8' },
        ],
      },
      kept: { managers: 1, harness: 5 },
      events: [
        'published 1',
        'managers/I1 → managers/I2',
        'published 2',
        'harness/I7 → harness/I8',
        'published 3',
      ],
      keptAfter: { managers: 2, harness: 6 },
    },
  ])('renamed_AppliedBySeq ($case)', async (scenario) => {
    const processes = new FakeProcesses();
    processes.script(
      'intake',
      LEDGERS,
      ledgersResult(
        ...Object.keys(scenario.renamed).map((l) => ledgerEntry(l)),
      ),
    );
    for (const [ledger, renamed] of Object.entries(scenario.renamed)) {
      processes.script(
        'intake',
        showArgs(ledger),
        renamedShowResult(ledger, renamed, 'I20'),
      );
    }
    const keptSeqs = new Map(Object.entries(scenario.kept));
    const started = startWatch(processes, { keptSeqs });
    await settled();

    expect({
      events: started.events,
      kept: Object.fromEntries(keptSeqs),
    }).toEqual({ events: scenario.events, kept: scenario.keptAfter });
  });

  // Breaks if `refresh` resolves before the shows it asked for settle, shows a ledger it was not asked for or the list
  // lacks, resolves on a show that started before it, waits forever on a rescan, a failed list or a dispose, or runs
  // before the first list.
  it.each<{
    case: string;
    listFirst?: boolean;
    act: (
      started: Started & { ready: ReturnType<typeof deferred<void>> },
    ) => Promise<InitiativesSnapshot>;
    runs: string[];
    shown: Record<string, string[]>;
  }>([
    {
      case: 'every ledger, no run in flight',
      act: ({ processes, watch }) => {
        scriptShow(processes, 'harness', showResult('harness', 'H2'));
        scriptShow(processes, 'factory', showResult('factory', 'F2'));
        return watch.refresh();
      },
      runs: [...START_RUNS, 'show harness', 'show factory'],
      shown: { harness: ['Request H2'], factory: ['Request F2'] },
    },
    {
      case: 'one named ledger of two',
      act: ({ processes, watch }) => {
        scriptShow(processes, 'harness', showResult('harness', 'H2'));
        return watch.refresh(['harness']);
      },
      runs: [...START_RUNS, 'show harness'],
      shown: { harness: ['Request H2'], factory: ['Request F1'] },
    },
    {
      case: 'a named ledger the list lacks',
      act: ({ watch }) => watch.refresh(['art']),
      runs: START_RUNS,
      shown: BOTH_SHOWN,
    },
    {
      case: 'a show in flight: one more run after it, resolved by that one',
      act: async ({ processes, change, watch }) => {
        const held = deferred<ProcessResult>();
        scriptShow(processes, 'harness', held.promise);
        change('harness/intake.jsonl');
        await settled();
        const refreshed = watch.refresh(['harness']);
        scriptShow(processes, 'harness', showResult('harness', 'H3'));
        held.resolve(showResult('harness', 'H2'));
        return refreshed;
      },
      runs: [...START_RUNS, 'show harness', 'show harness'],
      shown: { harness: ['Request H3'], factory: ['Request F1'] },
    },
    {
      case: 'before the first list: lists, then shows',
      listFirst: false,
      act: ({ ready, watch }) => {
        const refreshed = watch.refresh();
        ready.resolve();
        return refreshed;
      },
      runs: START_RUNS,
      shown: BOTH_SHOWN,
    },
    {
      case: 'a rescan replaces the list: the last snapshot',
      act: ({ processes, watch }) => {
        scriptShow(processes, 'harness', deferred<ProcessResult>().promise);
        const refreshed = watch.refresh(['harness']);
        watch.rescan();
        return refreshed;
      },
      runs: [...START_RUNS, 'show harness', ...START_RUNS],
      shown: BOTH_SHOWN,
    },
    {
      case: 'the list fails: the last snapshot',
      act: async ({ processes, change, watch }) => {
        scriptShow(processes, 'harness', deferred<ProcessResult>().promise);
        const refreshed = watch.refresh(['harness']);
        processes.script('intake', LEDGERS, FAILED_RUN);
        change('art');
        await settled();
        return refreshed;
      },
      runs: [...START_RUNS, 'show harness', 'ledgers'],
      shown: {},
    },
    {
      case: 'dispose: the last snapshot',
      act: ({ processes, watch }) => {
        scriptShow(processes, 'harness', deferred<ProcessResult>().promise);
        const refreshed = watch.refresh(['harness']);
        watch.dispose();
        return refreshed;
      },
      runs: [...START_RUNS, 'show harness'],
      shown: BOTH_SHOWN,
    },
    {
      case: 'after dispose: at once, no run',
      act: ({ watch }) => {
        watch.dispose();
        return watch.refresh();
      },
      runs: START_RUNS,
      shown: BOTH_SHOWN,
    },
  ])('refresh_ShowsEveryLedgerAgain ($case)', async (scenario) => {
    const ready = deferred<void>();
    const started = startWatch(scriptedProcesses(), { ready: ready.promise });
    if (scenario.listFirst !== false) {
      ready.resolve();
      await settled();
    }

    const refreshed = await scenario.act({ ...started, ready });
    await settled();

    expect({
      runs: started.observed().runs,
      shown: textsOf(refreshed),
    }).toEqual({ runs: scenario.runs, shown: scenario.shown });
  });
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

// The routed initiative of card `card`.
function initiative(card: CardId): Initiative {
  return builtInitiative({ id: card, text: `Request ${card}`, open: true });
}

const SNAPSHOT: InitiativesSnapshot = {
  ledgers: [
    {
      ledger: 'harness',
      kind: 'domain',
      managerSession: 'Harness',
      initiatives: [initiative('harness/I1'), initiative('harness/I2')],
      asOf: 0,
    },
    {
      ledger: 'docs',
      kind: 'domain',
      managerSession: 'label d',
      initiatives: [initiative('docs/I1')],
      asOf: 0,
    },
  ],
  parents: { harness: null, docs: null },
  managerSessions: { harness: 'Harness', docs: 'label d' },
  folders: { harness: '/d/harness', docs: '/d/docs' },
  unreadable: {},
  aliases: {},
  listed: true,
  scanned: true,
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
    initiatives: ids.map((id) => initiative(cardIdOf(ledger, id))),
    asOf: 0,
  };
}

// `managers` with the child `auri-engine` of "Work Harness" and the child `tiki-smash` of "Tiki Smash", listed by
// folder name as `intake ledgers` sorts them: the child first.
const TREE: InitiativesSnapshot = {
  ledgers: [
    domainLedger('auri-engine', 'Work Harness', 'I1', 'I2'),
    domainLedger('managers', 'Work Harness', 'I1'),
    domainLedger('tiki-smash', 'Tiki Smash', 'I1'),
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
  folders: {
    'auri-engine': '/d/auri-engine',
    managers: '/d/managers',
    'tiki-smash': '/d/tiki-smash',
  },
  unreadable: {},
  aliases: {},
  listed: true,
  scanned: true,
};

// Two roots of one title, listed out of name order.
const ROOTS: InitiativesSnapshot = {
  ledgers: [
    domainLedger('b-root', 'Roots', 'I1'),
    domainLedger('a-root', 'Roots', 'I1'),
  ],
  parents: { 'b-root': null, 'a-root': null },
  managerSessions: { 'b-root': 'Roots', 'a-root': 'Roots' },
  folders: { 'b-root': '/d/b-root', 'a-root': '/d/a-root' },
  unreadable: {},
  aliases: {},
  listed: true,
  scanned: true,
};

// `Harness` has the ledger `harness` read and the ledger `hidden` listed with no good read of its show.
const UNREAD: InitiativesSnapshot = {
  ledgers: [domainLedger('harness', 'Harness', 'I1')],
  parents: { harness: null, hidden: null },
  managerSessions: { harness: 'Harness', hidden: 'Harness' },
  folders: { harness: '/d/harness', hidden: '/d/hidden' },
  unreadable: {},
  aliases: {},
  listed: true,
  scanned: true,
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

// The cards of "Work Harness" in `TREE`, root first.
const WORK_HARNESS_CARDS = ['managers/I1', 'auri-engine/I1', 'auri-engine/I2'];

describe('initiativesByRow and ledgerByRow', () => {
  // Breaks if a worker row with the manager's title takes the ledger, the order is not the rows', the two pick
  // different ledgers for one row, a second ledger of one title is lost, ordered by `intake`'s list, or handed to the
  // second row, or a row a rename is moving loses the moved domains before the list names its new title.
  it.each<{
    case: string;
    snapshot?: InitiativesSnapshot;
    managers: ManagersState;
    rows: SessionRow[];
    moving?: Record<string, string[]>;
    byRow: Record<string, string[]>;
    ledgers: Record<string, string[]>;
  }>([
    {
      case: 'title match',
      managers: managersOf('m'),
      rows: [row('w', 'Harness'), row('m', 'Harness')],
      byRow: { m: ['harness/I1', 'harness/I2'] },
      ledgers: { m: ['harness'] },
    },
    {
      case: 'editableTitle wins over label',
      managers: managersOf('d', 'm'),
      rows: [row('d', 'Harness'), row('m', null)],
      byRow: { d: ['harness/I1', 'harness/I2'], m: [] },
      ledgers: { d: ['harness'], m: [] },
    },
    {
      case: 'two managers share the title: first in row order',
      managers: managersOf('m1', 'm2'),
      rows: [row('m2', 'Harness'), row('m1', 'Harness')],
      byRow: { m2: ['harness/I1', 'harness/I2'], m1: [] },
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
      byRow: { m: ['harness/I1', 'harness/I2'], d: ['docs/I1'] },
      ledgers: { m: ['harness'], d: ['docs'] },
    },
    {
      case: 'one title owns two ledgers: root first, items concatenated',
      snapshot: TREE,
      managers: managersOf('m', 't'),
      rows: [row('m', 'Work Harness'), row('t', 'Tiki Smash')],
      byRow: { m: WORK_HARNESS_CARDS, t: ['tiki-smash/I1'] },
      ledgers: { m: ['managers', 'auri-engine'], t: ['tiki-smash'] },
    },
    {
      case: 'two roots of one title sort by name',
      snapshot: ROOTS,
      managers: managersOf('m'),
      rows: [row('m', 'Roots')],
      byRow: { m: ['a-root/I1', 'b-root/I1'] },
      ledgers: { m: ['a-root', 'b-root'] },
    },
    {
      case: "a listed ledger whose show has no read is still the manager's",
      snapshot: UNREAD,
      managers: managersOf('m'),
      rows: [row('m', 'Harness')],
      byRow: { m: ['harness/I1'] },
      ledgers: { m: ['harness', 'hidden'] },
    },
    {
      case: 'two managers share the title: the first takes every ledger',
      snapshot: TREE,
      managers: managersOf('m1', 'm2'),
      rows: [row('m2', 'Work Harness'), row('m1', 'Work Harness')],
      byRow: { m2: WORK_HARNESS_CARDS, m1: [] },
      ledgers: { m2: ['managers', 'auri-engine'], m1: [] },
    },
    {
      case: 'a moving row keeps its moved domains, root first, whatever its title',
      snapshot: TREE,
      managers: managersOf('m', 't'),
      rows: [row('m', 'Renamed'), row('t', 'Tiki Smash')],
      moving: { m: ['auri-engine', 'managers'] },
      byRow: { m: WORK_HARNESS_CARDS, t: ['tiki-smash/I1'] },
      ledgers: { m: ['managers', 'auri-engine'], t: ['tiki-smash'] },
    },
  ])(
    'initiativesByRow and ledgerByRow ($case)',
    ({ snapshot = SNAPSHOT, managers, rows, moving = {}, byRow, ledgers }) => {
      const movingDomains = (rowId: string) => moving[rowId] ?? null;
      const ids = Object.fromEntries(
        Object.entries(
          initiativesByRow(snapshot, managers, rows, movingDomains),
        ).map(([rowId, list]) => [rowId, list.map(({ id }) => id)]),
      );

      expect({
        initiatives: ids,
        ledgers: ledgerByRow(snapshot, managers, rows, movingDomains),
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
      kept: [initiative('docs/I1')],
      changed: [initiative('docs/I2')],
      gone: [],
    });
    writes.length = 0;

    writeByRow(recorded, {
      kept: [initiative('docs/I1')],
      changed: [initiative('docs/I3')],
    });

    expect({ writes, keys: [...slot.all().keys()] }).toEqual({
      writes: ['delete gone', 'set changed'],
      keys: ['kept', 'changed'],
    });
  });
});

describe('initiativeOf', () => {
  // Breaks if the card is matched in the wrong ledger, by its bare item id, or a bad card id finds anything.
  it.each<{ case: string; card: CardId; found: CardId | null }>([
    { case: 'a known card', card: 'harness/I2', found: 'harness/I2' },
    { case: 'an unknown ledger', card: 'art/I1', found: null },
    { case: 'an unknown id', card: 'docs/I2', found: null },
    { case: 'a bad card id', card: 'I1', found: null },
  ])('initiativeOf_FindsTheCard ($case)', ({ card, found }) => {
    expect(initiativeOf(SNAPSHOT, card)?.id ?? null).toBe(found);
  });
});
