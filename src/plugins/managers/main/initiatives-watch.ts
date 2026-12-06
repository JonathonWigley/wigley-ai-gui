import type { Timers } from '../../../contracts/ambient';
import type { Files, FileWatch } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import type { ProgramCandidate } from '../../../contracts/platform';
import type {
  ProcessResult,
  ProcessRunner,
} from '../../../contracts/processes';
import type { KeyedSlotWriter } from '../../../contracts/state';
import { errorText, exitText } from '../../../shared/error-text';
import { isSameJson } from '../../../shared/json';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import { editableTitle, type SessionRow } from '../../sessions/contract';
import type { Initiative, ManagersState } from '../contract';
import { rootFirst } from './domain-tree';
import { type IntakeLedger, readLedgerShow, readLedgers } from './intake-state';

// The kind of ledger a manager session keeps; the watch shows no other kind.
const DOMAIN_LEDGER = 'domain';
// A domain folder's charter, which holds its parent.
const CHARTER_FILE = 'domain.json';
const RUN_TIMEOUT_MS = 30_000;
const RETRY_MS = 60_000;
// `intake show`'s exit for a ledger it does not know or cannot read.
const UNKNOWN_LEDGER_EXIT = 2;

// One domain ledger's last good read.
export interface LedgerInitiatives {
  ledger: string;
  kind: string;
  managerSession: string | null;
  initiatives: readonly Initiative[];
}

// How far the watch read the domain ledgers: `unread` before a list is taken, while it shows nothing and retries, and
// while any listed ledger's `show` answers an unknown version; `settling` while some listed domain ledger has had no
// `show` settle since it was listed; `read` once every listed domain ledger's `show` settled at least once, a good read
// or an exit 2.
export type LedgersReadState = 'unread' | 'settling' | 'read';

// Every domain ledger with a good read, in `intake ledgers`' order, the parent and the manager session of every
// domain ledger `intake ledgers` lists, by ledger name, whether its `show` read or not, and how far the ledgers were
// read.
export interface InitiativesSnapshot {
  ledgers: readonly LedgerInitiatives[];
  parents: Readonly<Record<string, string | null>>;
  managerSessions: Readonly<Record<string, string | null>>;
  // False before the first good `intake ledgers` list and after a failed run: an empty snapshot then says nothing.
  listed: boolean;
  ledgersRead: LedgersReadState;
}

// Holds the items of every domain ledger the `intake` tool lists, from `intake ledgers --json` and one `intake show
// <ledger> --json` per ledger, and calls `changed` with the new snapshot after each change. Only runs the two commands:
// it never writes a ledger and never reads its files. It watches each folder holding the ledgers' folders: a change
// under a ledger's folder shows that ledger again, the folder itself or its `domain.json` changing, or a change naming
// a folder no ledger has, lists the ledgers again, a watch error rescans, and missed changes list and show every ledger
// again. A list that changes a domain's parent or manager session publishes a snapshot. One `show` runs per ledger at a
// time, and a change during it runs one more after it. A ledger whose `show` exits 2 or answers an unknown version
// shows nothing; any other failed `show` keeps the ledger's last good read. No `intake` program, a failed `ledgers` run
// or no ledger to watch shows nothing and scans again a minute later; only the last is `listed`. A change of
// `ledgersRead` publishes a snapshot; a ledger stays settled across a rescan while it is listed. Each line is logged
// once. Every run is killed at `dispose`, and `rescan` after it does nothing.
export interface InitiativesWatch {
  snapshot(): InitiativesSnapshot;
  rescan(): void;
  dispose(): void;
}

// One scan's runs: a rescan starts a new one, and what settles under an older one is dropped.
interface Scan {
  program: ProgramCandidate;
  // `ledgers` runs one at a time; a request during a run runs it once more after.
  listing: boolean;
  listAgain: boolean;
  // What the next `ledgers` run shows: every domain ledger, or those new to the list and these.
  next: { every: boolean; ledgers: Set<string> };
  // Each ledger whose `show` runs now, true once a change asked for one more run after it.
  showing: Map<string, boolean>;
}

// What one `show` found: the ledger's read, nothing to show, or a passing failure that keeps the last good read.
// `logKey` is what a line is logged once by.
type ShowOutcome =
  | {
      kind: 'read';
      managerSession: string | null;
      initiatives: Initiative[];
      skipped: string[];
    }
  | { kind: 'nothing'; line: string; logKey: string; unknownVersion: boolean }
  | { kind: 'kept'; line: string };

export function createInitiativesWatch(deps: {
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  files: Pick<Files, 'watch'>;
  paths: Pick<Paths, 'parent' | 'join' | 'samePath'>;
  timers: Timers;
  log: PluginLog;
  changed(snapshot: InitiativesSnapshot): void;
}): InitiativesWatch {
  const { processes, files, paths, timers, log } = deps;
  const stopRuns = new AbortController();
  // The last `intake ledgers` list, in its order, and whether it came from a good run.
  let ledgers: readonly IntakeLedger[] = [];
  let isListed = false;
  // Each domain ledger's last good read, by ledger name.
  const shown = new Map<
    string,
    { managerSession: string | null; initiatives: readonly Initiative[] }
  >();
  // Each listed domain ledger whose `show` settled since it was listed: a good read or an exit 2.
  const settled = new Set<string>();
  // Each listed domain ledger whose last `show` answered an unknown version.
  const unfit = new Set<string>();
  // The `ledgersRead` the last snapshot published.
  let publishedRead: LedgersReadState = 'unread';
  const logged = new Set<string>();
  let watches: FileWatch[] = [];
  let watchedRoots: readonly string[] = [];
  let retryTimer: number | null = null;
  // Bumped by each rescan and by dispose: a program lookup started under an earlier one stops.
  let scanNumber = 0;
  let scan: Scan | null = null;
  let disposed = false;

  const ledgersRead = (): LedgersReadState => {
    const domains = ledgers.filter(isDomain);
    if (
      domains.length === 0 ||
      domains.some(({ ledger }) => unfit.has(ledger))
    ) {
      return 'unread';
    }
    return domains.every(({ ledger }) => settled.has(ledger))
      ? 'read'
      : 'settling';
  };

  const snapshot = (): InitiativesSnapshot => ({
    ledgers: ledgers.flatMap((entry) => {
      const read = shown.get(entry.ledger);
      return isDomain(entry) && read !== undefined
        ? [{ ledger: entry.ledger, kind: entry.kind, ...read }]
        : [];
    }),
    parents: Object.fromEntries(
      ledgers.filter(isDomain).map((entry) => [entry.ledger, entry.parent]),
    ),
    managerSessions: Object.fromEntries(
      ledgers
        .filter(isDomain)
        .map((entry) => [entry.ledger, entry.managerSession]),
    ),
    listed: isListed,
    ledgersRead: ledgersRead(),
  });

  const publish = () => {
    const next = snapshot();
    publishedRead = next.ledgersRead;
    deps.changed(next);
  };

  // Publishes when `ledgersRead` moved since the last snapshot and nothing else published it.
  const publishWhenReadMoved = () => {
    if (ledgersRead() !== publishedRead) {
      publish();
    }
  };

  const logOnce = (line: string, key = line) => {
    if (!logged.has(key)) {
      logged.add(key);
      log(line);
    }
  };

  const isListedDomain = (ledger: string): boolean =>
    ledgers.some((entry) => entry.ledger === ledger && isDomain(entry));

  const run = (current: Scan, args: string[]): Promise<ProcessResult> =>
    processes.run(current.program.command, [...current.program.args, ...args], {
      timeoutMs: RUN_TIMEOUT_MS,
      signal: stopRuns.signal,
    });

  // Logs `reason`, shows nothing, and scans again a minute later; `listed` when a good list named no domain ledger.
  const showNothingAndRetry = (reason: string, listed = false) => {
    logOnce(`${reason}; trying again in a minute`);
    const before = snapshot();
    ledgers = [];
    isListed = listed;
    shown.clear();
    settled.clear();
    unfit.clear();
    if (!isSameJson(before, snapshot())) {
      publish();
    }
    retryTimer ??= timers.set(rescan, RETRY_MS);
  };

  // The list, or why it was not read.
  const readLedgerList = async (
    current: Scan,
  ): Promise<IntakeLedger[] | string> => {
    let result: ProcessResult;
    try {
      result = await run(current, ['ledgers', '--json']);
    } catch (error) {
      return `intake ledgers not run: ${errorText(error)}`;
    }
    if (result.code !== 0) {
      return `intake ledgers ${exitText(result)}`;
    }
    const read = readLedgers(result.stdout);
    switch (read.kind) {
      case 'ok':
        return read.ledgers;
      case 'unknownVersion':
        return `intake ledgers has version ${String(read.version)}`;
      case 'invalid':
        return `intake ledgers not read: ${read.reason}`;
    }
  };

  // Takes the new list, forgetting the read and the settled show of each ledger it no longer lists, and publishes when
  // that dropped a read, a domain's parent or manager session changed, it is the first good list since none or a
  // failed one, or `ledgersRead` moved.
  const takeLedgers = (read: readonly IntakeLedger[]) => {
    const { parents, managerSessions, listed } = snapshot();
    ledgers = read;
    isListed = true;
    let dropped = false;
    for (const ledger of [...shown.keys()]) {
      if (!isListedDomain(ledger)) {
        shown.delete(ledger);
        dropped = true;
      }
    }
    for (const names of [settled, unfit]) {
      for (const ledger of [...names]) {
        if (!isListedDomain(ledger)) {
          names.delete(ledger);
        }
      }
    }
    const after = snapshot();
    if (
      dropped ||
      !listed ||
      !isSameJson(parents, after.parents) ||
      !isSameJson(managerSessions, after.managerSessions)
    ) {
      publish();
    } else {
      publishWhenReadMoved();
    }
  };

  // Runs `intake ledgers` and takes its list: opens the watches at a scan's first list, rescans when the ledgers'
  // roots moved, and shows what the request asked for.
  const list = async (current: Scan): Promise<void> => {
    const request = current.next;
    current.next = { every: false, ledgers: new Set() };
    current.listing = true;
    const read = await readLedgerList(current);
    if (scan !== current) {
      return;
    }
    current.listing = false;
    if (typeof read === 'string') {
      showNothingAndRetry(read);
      return;
    }
    const roots = rootsOf(read, paths);
    if (roots.length === 0) {
      showNothingAndRetry('intake lists no domain ledger to watch', true);
      return;
    }
    if (watches.length === 0) {
      openWatches(current, roots);
    } else if (!isSameFolders(roots, watchedRoots, paths)) {
      rescan();
      return;
    }
    const held = new Set(ledgers.filter(isDomain).map((entry) => entry.ledger));
    takeLedgers(read);
    for (const { ledger } of read.filter(isDomain)) {
      const isAsked =
        request.every || !held.has(ledger) || request.ledgers.has(ledger);
      if (isAsked) {
        requestShow(current, ledger);
      }
    }
    if (current.listAgain) {
      current.listAgain = false;
      relist(current);
    }
  };

  const relist = (
    current: Scan,
    ask: { every?: boolean; ledger?: string } = {},
  ) => {
    if (scan !== current) {
      return;
    }
    current.next.every ||= ask.every === true;
    if (ask.ledger !== undefined) {
      current.next.ledgers.add(ask.ledger);
    }
    if (current.listing) {
      current.listAgain = true;
      return;
    }
    list(current).catch((error: unknown) => {
      if (scan === current) {
        showNothingAndRetry(`intake ledgers not watched: ${errorText(error)}`);
      }
    });
  };

  const readShow = async (
    current: Scan,
    ledger: string,
  ): Promise<ShowOutcome> => {
    const name = `intake show ${ledger}`;
    let result: ProcessResult;
    try {
      result = await run(current, ['show', ledger, '--json']);
    } catch (error) {
      return { kind: 'kept', line: `${name} not run: ${errorText(error)}` };
    }
    if (result.code === UNKNOWN_LEDGER_EXIT) {
      return {
        kind: 'nothing',
        line: `${name} ${exitText(result)}; showing nothing`,
        logKey: `${name} exited ${UNKNOWN_LEDGER_EXIT}`,
        unknownVersion: false,
      };
    }
    if (result.code !== 0) {
      return { kind: 'kept', line: `${name} ${exitText(result)}` };
    }
    const read = readLedgerShow(result.stdout);
    switch (read.kind) {
      case 'ok':
        return {
          kind: 'read',
          managerSession: read.managerSession,
          initiatives: read.initiatives,
          skipped: read.skipped,
        };
      case 'unknownVersion': {
        const version = String(read.version);
        const line = `${name} has version ${version}; showing nothing`;
        return { kind: 'nothing', line, logKey: line, unknownVersion: true };
      }
      case 'invalid':
        return { kind: 'kept', line: `${name} not read: ${read.reason}` };
    }
  };

  const applyShow = (ledger: string, outcome: ShowOutcome) => {
    switch (outcome.kind) {
      case 'read':
        for (const reason of outcome.skipped) {
          logOnce(`intake show ${ledger} skipped an item: ${reason}`);
        }
        shown.set(ledger, {
          managerSession: outcome.managerSession,
          initiatives: outcome.initiatives,
        });
        settled.add(ledger);
        unfit.delete(ledger);
        publish();
        return;
      case 'nothing':
        logOnce(outcome.line, outcome.logKey);
        if (outcome.unknownVersion) {
          unfit.add(ledger);
        } else {
          settled.add(ledger);
          unfit.delete(ledger);
        }
        if (shown.delete(ledger)) {
          publish();
        } else {
          publishWhenReadMoved();
        }
        return;
      case 'kept':
        logOnce(outcome.line);
        return;
    }
  };

  // Runs `intake show` for the ledger, or, while one runs for it, once more after that one.
  const requestShow = (current: Scan, ledger: string) => {
    if (current.showing.has(ledger)) {
      current.showing.set(ledger, true);
      return;
    }
    current.showing.set(ledger, false);
    void showLedger(current, ledger);
  };

  const showLedger = async (current: Scan, ledger: string) => {
    const outcome = await readShow(current, ledger);
    if (scan !== current) {
      return;
    }
    const runsAgain = current.showing.get(ledger) === true;
    current.showing.delete(ledger);
    if (isListedDomain(ledger)) {
      applyShow(ledger, outcome);
    }
    if (runsAgain) {
      requestShow(current, ledger);
    }
  };

  const onChange = (current: Scan, root: string, changedPath: string) => {
    const segments = changedPath.split('/');
    const folder = segments[0];
    if (scan !== current || folder === '') {
      return;
    }
    const entry = ledgers.find((each) =>
      paths.samePath(paths.parent(each.path), paths.join(root, folder)),
    );
    const isCharter = segments.length === 2 && segments[1] === CHARTER_FILE;
    if (entry === undefined) {
      relist(current);
    } else if (segments.length === 1 || isCharter) {
      relist(current, { ledger: entry.ledger });
    } else if (isDomain(entry)) {
      requestShow(current, entry.ledger);
    }
  };

  const openWatches = (current: Scan, roots: readonly string[]) => {
    watchedRoots = roots;
    for (const root of roots) {
      watches.push(
        files.watch(root, (changed) => onChange(current, root, changed), {
          recursive: true,
          onError: () => rescan(),
          onMissed: () => relist(current, { every: true }),
        }),
      );
    }
  };

  // Closes the watches, clears the minute's retry and drops every run in flight.
  const stop = () => {
    scanNumber++;
    scan = null;
    for (const watch of watches) {
      watch.dispose();
    }
    watches = [];
    watchedRoots = [];
    if (retryTimer !== null) {
      timers.clear(retryTimer);
      retryTimer = null;
    }
  };

  const start = async (number: number) => {
    const program = await processes.resolveProgram('intake');
    if (number !== scanNumber) {
      return;
    }
    if (program === null) {
      showNothingAndRetry(programNotFoundMessage('intake'));
      return;
    }
    const current: Scan = {
      program,
      listing: false,
      listAgain: false,
      next: { every: true, ledgers: new Set() },
      showing: new Map(),
    };
    scan = current;
    await list(current);
  };

  function rescan() {
    if (disposed) {
      return;
    }
    stop();
    const number = scanNumber;
    start(number).catch((error: unknown) => {
      if (number === scanNumber) {
        showNothingAndRetry(`intake ledgers not watched: ${errorText(error)}`);
      }
    });
  }

  rescan();

  return {
    snapshot,
    rescan,
    dispose() {
      disposed = true;
      stop();
      stopRuns.abort();
    },
  };
}

// Each tagged manager row's domain ledger names by row id, root first (`rootFirst`): every domain ledger whose manager
// session equals the row's title (its editable title, else its label), taken only by the first manager row in `rows`'
// order with that title; `[]` when no ledger matches. A row `managers` does not tag gets no key.
export function ledgerByRow(
  snapshot: InitiativesSnapshot,
  managers: ManagersState,
  rows: readonly SessionRow[],
): Record<string, readonly string[]> {
  const byRow: Record<string, readonly string[]> = {};
  const titlesTaken = new Set<string>();
  for (const row of rows) {
    if (!Object.hasOwn(managers.managers, row.sessionId)) {
      continue;
    }
    const title = editableTitle(row.titles) || row.label;
    byRow[row.sessionId] = titlesTaken.has(title)
      ? []
      : rootFirst(snapshot.parents, ledgersOf(snapshot, title));
    titlesTaken.add(title);
  }
  return byRow;
}

// Each tagged manager row's initiatives by row id: the items of its ledgers by `ledgerByRow`, one ledger after
// another in that order, `[]` when it has none.
export function initiativesByRow(
  snapshot: InitiativesSnapshot,
  managers: ManagersState,
  rows: readonly SessionRow[],
): Record<string, readonly Initiative[]> {
  const byRow: Record<string, readonly Initiative[]> = {};
  for (const [rowId, rowLedgers] of Object.entries(
    ledgerByRow(snapshot, managers, rows),
  )) {
    byRow[rowId] = rowLedgers.flatMap(
      (ledger) =>
        snapshot.ledgers.find((each) => each.ledger === ledger)?.initiatives ??
        [],
    );
  }
  return byRow;
}

// The name of every listed domain ledger whose manager session is `title`, in the list's order, whether its `show` read
// or not.
function ledgersOf(snapshot: InitiativesSnapshot, title: string): string[] {
  return Object.entries(snapshot.managerSessions)
    .filter(([, managerSession]) => managerSession === title)
    .map(([ledger]) => ledger);
}

// Writes `byRow` to the keyed slot: deletes each key it no longer holds and sets each one whose value changed.
export function writeByRow<V>(
  slot: KeyedSlotWriter<V>,
  byRow: Record<string, V>,
): void {
  for (const rowId of slot.all().keys()) {
    if (!Object.hasOwn(byRow, rowId)) {
      slot.delete(rowId);
    }
  }
  for (const [rowId, value] of Object.entries(byRow)) {
    const held = slot.get(rowId);
    if (held === undefined || !isSameJson(held, value)) {
      slot.set(rowId, value);
    }
  }
}

function isDomain(entry: { kind: string }): boolean {
  return entry.kind === DOMAIN_LEDGER;
}

// Each distinct folder holding a domain ledger's folder, in the ledgers' order.
function rootsOf(
  ledgers: readonly IntakeLedger[],
  paths: Pick<Paths, 'parent' | 'samePath'>,
): string[] {
  const roots: string[] = [];
  for (const entry of ledgers.filter(isDomain)) {
    const root = paths.parent(paths.parent(entry.path));
    if (!roots.some((each) => paths.samePath(each, root))) {
      roots.push(root);
    }
  }
  return roots;
}

function isSameFolders(
  a: readonly string[],
  b: readonly string[],
  paths: Pick<Paths, 'samePath'>,
): boolean {
  return (
    a.length === b.length &&
    a.every((folder, index) => paths.samePath(folder, b[index]))
  );
}
