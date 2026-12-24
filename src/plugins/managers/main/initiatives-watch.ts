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
import {
  type CardId,
  cardIdOf,
  cardRefOf,
  type Initiative,
  type ManagersState,
} from '../contract';
import { rootFirst } from './domain-tree';
import {
  type IntakeLedger,
  type LedgerRenumber,
  readLedgerShow,
  readLedgers,
} from './intake-state';
import { folderCardIdOf } from './ledger-folder';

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
  // `writesLanded` when the read's show started.
  asOf: number;
}

// Every domain ledger with a good read, in `intake ledgers`' order, and the parent, the manager session and the folder
// of every domain ledger `intake ledgers` lists, by ledger name, whether its `show` read or not.
export interface InitiativesSnapshot {
  ledgers: readonly LedgerInitiatives[];
  parents: Readonly<Record<string, string | null>>;
  managerSessions: Readonly<Record<string, string | null>>;
  // The folder holding the ledger's file.
  folders: Readonly<Record<string, string>>;
  // Each unreadable listed ledger to its logged line, never one in `ledgers`; a listed ledger in neither is unread.
  unreadable: Readonly<Record<string, string>>;
  // Each alias to its domain ledger; a name that is itself a listed ledger is never one.
  aliases: Readonly<Record<string, string>>;
  // False before the first good `intake ledgers` list, one naming a domain ledger, and after a failed run or a list
  // naming none: an empty snapshot then says nothing.
  listed: boolean;
  // True once the first scan has settled, its list taken or failed, and from then on.
  scanned: boolean;
}

// Holds the items of every domain ledger the `intake` tool lists, from `intake ledgers --json` and one `intake show
// <ledger> --json` per ledger, and calls `changed` with the new snapshot after each change. Only runs the two commands:
// it never writes a ledger and never reads its files. It watches each folder holding the ledgers' folders: a change
// under a ledger's folder shows that ledger again, the folder itself or its `domain.json` changing, or a change naming
// a folder no ledger has, lists the ledgers again, a watch error rescans, and missed changes list and show every ledger
// again. A dot-file beside the ledgers' folders, where the tools keep their locks, changing does nothing. A list that changes a domain's parent, manager session, folder or aliases publishes a snapshot. One `show`
// runs per ledger at a time, and a change during it runs one more after it. A ledger whose `show` exits 2 or answers
// an unknown version shows nothing; any other failed `show` keeps the ledger's last good read. No `intake` program, a
// failed `ledgers` run or a list naming no domain ledger shows nothing, is not `listed`, and scans again a minute
// later. The first list taken or failed makes the snapshot `scanned`. Each line is logged once. The first list waits
// for `ready` to settle. A good `show` hands each renumber above the ledger's kept seq to `renamed` before it
// publishes. Every run is killed at `dispose`, and `rescan` after it does nothing.
//
// `refresh` shows the named ledgers of the current list again (every listed ledger when none is named), as a change
// under each would, and resolves with the snapshot once each of those shows settled; before the first list it lists
// first. A rescan, a failed list and `dispose` settle every pending refresh with the snapshot then; after `dispose` it
// resolves at once.
export interface InitiativesWatch {
  snapshot(): InitiativesSnapshot;
  rescan(): void;
  refresh(ledgers?: readonly string[]): Promise<InitiativesSnapshot>;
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
  // Each ledger whose `show` runs now: the run's number, and true in `again` once a change asked for one more run.
  showing: Map<string, { run: number; again: boolean }>;
}

// A `refresh` not yet resolved. `asked` is null for every ledger. `waiting` holds the ledgers whose show must still
// settle, null until a list armed it; a show settles it only when its run number is above `since`.
interface PendingRefresh {
  asked: readonly string[] | null;
  since: number;
  waiting: Set<string> | null;
  resolve(snapshot: InitiativesSnapshot): void;
}

// What one `show` found: the ledger's read, nothing to show, or a passing failure that keeps the last good read.
// `logKey` is what a line is logged once by.
type ShowOutcome =
  | {
      kind: 'read';
      managerSession: string | null;
      initiatives: Initiative[];
      skipped: string[];
      renamed: readonly LedgerRenumber[];
      renamedUnread: boolean;
    }
  | { kind: 'nothing'; line: string; logKey: string }
  | { kind: 'kept'; line: string };

export function createInitiativesWatch(deps: {
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  files: Pick<Files, 'watch'>;
  paths: Pick<Paths, 'parent' | 'join' | 'samePath'>;
  timers: Timers;
  log: PluginLog;
  changed(snapshot: InitiativesSnapshot): void;
  // A file of the domain ledger's folder other than its item ledger changed; null when any domain's may have: a change
  // beside the ledgers' folders, or a scan or missed changes after the first scan.
  domainFilesChanged(ledger: string | null): void;
  // One renumber per call: the old card id to the new.
  renamed(renamed: ReadonlyMap<CardId, CardId>): void;
  // The last renumber seq applied per ledger, null for none kept.
  renamedSeq: {
    of(ledger: string): number | null;
    set(ledger: string, seq: number): void;
  };
  ready: Promise<unknown>;
  // How many card writes have landed so far or, answered `failed`, may have, read as each show starts.
  writesLanded(): number;
}): InitiativesWatch {
  const { processes, files, paths, timers, log } = deps;
  const stopRuns = new AbortController();
  // The last `intake ledgers` list, in its order, and whether it came from a good run.
  let ledgers: readonly IntakeLedger[] = [];
  let isListed = false;
  let hasScanned = false;
  // Each domain ledger's last good read, by ledger name.
  const shown = new Map<
    string,
    Pick<LedgerInitiatives, 'managerSession' | 'initiatives' | 'asOf'>
  >();
  const unreadable = new Map<string, string>();
  const logged = new Set<string>();
  let watches: FileWatch[] = [];
  let watchedRoots: readonly string[] = [];
  let retryTimer: number | null = null;
  // Bumped by each rescan and by dispose: a program lookup started under an earlier one stops.
  let scanNumber = 0;
  let scan: Scan | null = null;
  let disposed = false;
  let isReady = false;
  // Numbers every `show` run the watch starts, across scans.
  let showRuns = 0;
  let refreshes: PendingRefresh[] = [];

  const shownLedgers = (): LedgerInitiatives[] =>
    ledgers.flatMap((entry) => {
      const read = shown.get(entry.ledger);
      return isDomain(entry) && read !== undefined
        ? [{ ledger: entry.ledger, kind: entry.kind, ...read }]
        : [];
    });

  const snapshot = (): InitiativesSnapshot => ({
    ledgers: withCardNames(shownLedgers(), aliasesOf(ledgers)),
    parents: Object.fromEntries(
      ledgers.filter(isDomain).map((entry) => [entry.ledger, entry.parent]),
    ),
    managerSessions: Object.fromEntries(
      ledgers
        .filter(isDomain)
        .map((entry) => [entry.ledger, entry.managerSession]),
    ),
    folders: Object.fromEntries(
      ledgers
        .filter(isDomain)
        .map((entry) => [entry.ledger, paths.parent(entry.path)]),
    ),
    unreadable: Object.fromEntries(
      ledgers.filter(isDomain).flatMap((entry) => {
        const line = unreadable.get(entry.ledger);
        return line === undefined ? [] : [[entry.ledger, line] as const];
      }),
    ),
    aliases: aliasesOf(ledgers),
    listed: isListed,
    scanned: hasScanned,
  });

  const publish = () => {
    deps.changed(snapshot());
  };

  const logOnce = (line: string, key = line) => {
    if (!logged.has(key)) {
      logged.add(key);
      log(line);
    }
  };

  const isListedDomain = (ledger: string): boolean =>
    ledgers.some((entry) => entry.ledger === ledger && isDomain(entry));

  // Resolves with the snapshot now each pending refresh `isSettled` picks.
  const settleRefreshes = (isSettled: (pending: PendingRefresh) => boolean) => {
    const settling = refreshes.filter(isSettled);
    refreshes = refreshes.filter((pending) => !isSettled(pending));
    for (const pending of settling) {
      pending.resolve(snapshot());
    }
  };

  // Arms each pending refresh waiting for a list: shows each listed domain ledger it asks for again, unless a show of
  // it that started after the refresh runs now.
  const armRefreshes = (current: Scan) => {
    for (const pending of refreshes.filter(({ waiting }) => waiting === null)) {
      const asked = ledgers
        .filter(isDomain)
        .map((entry) => entry.ledger)
        .filter((ledger) => pending.asked?.includes(ledger) ?? true);
      pending.waiting = new Set(asked);
      for (const ledger of asked) {
        const running = current.showing.get(ledger);
        if (running === undefined || running.run <= pending.since) {
          requestShow(current, ledger);
        }
      }
    }
    settleRefreshes(({ waiting }) => waiting?.size === 0);
  };

  // Marks `ledger` shown for each armed refresh the show numbered `run` settles.
  const showSettled = (ledger: string, run: number) => {
    for (const pending of refreshes) {
      if (run > pending.since) {
        pending.waiting?.delete(ledger);
      }
    }
    settleRefreshes(({ waiting }) => waiting?.size === 0);
  };

  // Hands each renumber of `ledger` above its kept seq to `renamed`, one per call, and keeps the highest applied; on
  // the ledger's first read it applies none and keeps the highest listed, 0 for none.
  const applyRenamed = (ledger: string, renamed: readonly LedgerRenumber[]) => {
    const highest = Math.max(0, ...renamed.map(({ seq }) => seq));
    const kept = deps.renamedSeq.of(ledger);
    if (kept === null) {
      deps.renamedSeq.set(ledger, highest);
      return;
    }
    for (const { seq, from, to } of renamed) {
      if (seq > kept) {
        deps.renamed(new Map([[cardIdOf(ledger, from), cardIdOf(ledger, to)]]));
      }
    }
    if (highest > kept) {
      deps.renamedSeq.set(ledger, highest);
    }
  };

  const run = (current: Scan, args: string[]): Promise<ProcessResult> =>
    processes.run(current.program.command, [...current.program.args, ...args], {
      timeoutMs: RUN_TIMEOUT_MS,
      signal: stopRuns.signal,
    });

  // Logs `reason`, shows nothing, is not `listed`, and scans again a minute later.
  const showNothingAndRetry = (reason: string) => {
    logOnce(`${reason}; trying again in a minute`);
    const before = snapshot();
    ledgers = [];
    isListed = false;
    hasScanned = true;
    shown.clear();
    unreadable.clear();
    if (!isSameJson(before, snapshot())) {
      publish();
    }
    retryTimer ??= timers.set(rescan, RETRY_MS);
    settleRefreshes(() => true);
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

  // Takes the new list and publishes when a domain's parent, manager session, folder or aliases changed, or it is the
  // first good list.
  const takeLedgers = (read: readonly IntakeLedger[]) => {
    const { parents, managerSessions, folders, aliases, listed } = snapshot();
    ledgers = read;
    isListed = true;
    hasScanned = true;
    for (const held of [shown, unreadable]) {
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
      for (const ledger of [...held.keys()]) {
        if (!isListedDomain(ledger)) {
          held.delete(ledger);
        }
      }
    }
    const after = snapshot();
    if (
      !listed ||
      !isSameJson(parents, after.parents) ||
      !isSameJson(managerSessions, after.managerSessions) ||
      !isSameJson(folders, after.folders) ||
      !isSameJson(aliases, after.aliases)
    ) {
      publish();
    }
  };

  // Runs `intake ledgers` and takes its list: opens the watches at a scan's first list, rescans when the ledgers'
  // roots moved, and shows what the request asked for.
  const list = async (current: Scan): Promise<void> => {
    const request = current.next;
    const isFirstScan = !hasScanned;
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
      showNothingAndRetry('intake lists no domain ledger to watch');
      return;
    }
    if (watches.length === 0) {
      openWatches(current, roots);
    } else if (!isSameFolders(roots, watchedRoots, paths)) {
      rescan();
      return;
    }
    if (request.every && !isFirstScan) {
      deps.domainFilesChanged(null);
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
    armRefreshes(current);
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
          renamed: read.renamed,
          renamedUnread: read.renamedUnread,
        };
      case 'unknownVersion': {
        const version = String(read.version);
        const line = `${name} has version ${version}; showing nothing`;
        return { kind: 'nothing', line, logKey: line };
      }
      case 'invalid':
        return { kind: 'kept', line: `${name} not read: ${read.reason}` };
    }
  };

  const applyShow = (ledger: string, outcome: ShowOutcome, asOf: number) => {
    switch (outcome.kind) {
      case 'read':
        for (const reason of outcome.skipped) {
          logOnce(`intake show ${ledger} skipped an item: ${reason}`);
        }
        if (outcome.renamedUnread) {
          logOnce(`${ledger}: renamed is not a list of renumbers`);
        } else {
          applyRenamed(ledger, outcome.renamed);
        }
        shown.set(ledger, {
          managerSession: outcome.managerSession,
          initiatives: outcome.initiatives,
          asOf,
        });
        unreadable.delete(ledger);
        publish();
        return;
      case 'nothing': {
        logOnce(outcome.line, outcome.logKey);
        const droppedRead = shown.delete(ledger);
        const isNewLine = unreadable.get(ledger) !== outcome.line;
        unreadable.set(ledger, outcome.line);
        if (droppedRead || isNewLine) {
          publish();
        }
        return;
      }
      case 'kept':
        logOnce(outcome.line);
        return;
    }
  };

  // Runs `intake show` for the ledger, or, while one runs for it, once more after that one.
  const requestShow = (current: Scan, ledger: string) => {
    const running = current.showing.get(ledger);
    if (running !== undefined) {
      running.again = true;
      return;
    }
    showRuns++;
    current.showing.set(ledger, { run: showRuns, again: false });
    void showLedger(current, ledger, showRuns);
  };

  const showLedger = async (
    current: Scan,
    ledger: string,
    runNumber: number,
  ) => {
    const asOf = deps.writesLanded();
    const outcome = await readShow(current, ledger);
    if (scan !== current) {
      return;
    }
    const runsAgain = current.showing.get(ledger)?.again === true;
    current.showing.delete(ledger);
    if (isListedDomain(ledger)) {
      applyShow(ledger, outcome, asOf);
    }
    if (runsAgain) {
      requestShow(current, ledger);
    }
    showSettled(ledger, runNumber);
  };

  const onChange = (current: Scan, root: string, changedPath: string) => {
    const segments = changedPath.split('/');
    const folder = segments[0];
    if (scan !== current || folder === '' || folder.startsWith('.')) {
      return;
    }
    const entry = ledgers.find((each) =>
      paths.samePath(paths.parent(each.path), paths.join(root, folder)),
    );
    const isCharter = segments.length === 2 && segments[1] === CHARTER_FILE;
    if (entry === undefined) {
      relist(current);
      deps.domainFilesChanged(null);
      return;
    }
    if (segments.length === 1 || isCharter) {
      relist(current, { ledger: entry.ledger });
    } else if (isDomain(entry)) {
      requestShow(current, entry.ledger);
    }
    const isItemLedger = paths.samePath(
      entry.path,
      paths.join(root, ...segments),
    );
    if (isDomain(entry) && !isItemLedger) {
      deps.domainFilesChanged(entry.ledger);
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

  // Closes the watches, clears the minute's retry, drops every run in flight and settles every armed refresh; a refresh
  // still waiting for a list waits for the next scan's.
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
    settleRefreshes(({ waiting }) => waiting !== null);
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

  const startOnceReady = () => {
    isReady = true;
    rescan();
  };
  void deps.ready.then(startOnceReady, startOnceReady);

  // Whether a list will settle without being asked: the first one waiting on `ready`, a program lookup, or a run.
  const isListComing = (): boolean =>
    !isReady ||
    (scan === null && retryTimer === null) ||
    scan?.listing === true;

  const refresh = (asked?: readonly string[]): Promise<InitiativesSnapshot> => {
    if (disposed) {
      return Promise.resolve(snapshot());
    }
    return new Promise((resolve) => {
      const pending: PendingRefresh = {
        asked: asked ?? null,
        since: showRuns,
        waiting: null,
        resolve,
      };
      if (scan !== null && isListed && !scan.listing) {
        refreshes.push(pending);
        armRefreshes(scan);
      } else if (isListComing()) {
        refreshes.push(pending);
      } else if (scan === null) {
        rescan();
        refreshes.push(pending);
      } else {
        refreshes.push(pending);
        relist(scan);
      }
    });
  };

  return {
    snapshot,
    rescan,
    refresh,
    dispose() {
      disposed = true;
      stop();
      stopRuns.abort();
      settleRefreshes(() => true);
    },
  };
}

// The initiative of `card` in the last good read of its ledger; null for an unknown ledger or item, or a card id that
// does not read.
export function initiativeOf(
  snapshot: InitiativesSnapshot,
  card: CardId,
): Initiative | null {
  const ref = cardRefOf(card);
  if (ref === null) {
    return null;
  }
  const read = snapshot.ledgers.find((entry) => entry.ledger === ref.ledger);
  return read?.initiatives.find((initiative) => initiative.id === card) ?? null;
}

// The domains a manager row's rename is moving, null for a row with no move.
export type MovingDomains = (rowId: string) => readonly string[] | null;

// Each tagged manager row's domain ledger names by row id, root first (`rootFirst`): every domain ledger whose manager
// session equals the row's title (its editable title, else its label), taken only by the first manager row in `rows`'
// order with that title; `[]` when no ledger matches. A row `movingDomains` answers for keeps those domains whatever
// its title, while a rename moves them (`domain-rebind.ts`). A row `managers` does not tag gets no key.
export function ledgerByRow(
  snapshot: InitiativesSnapshot,
  managers: ManagersState,
  rows: readonly SessionRow[],
  movingDomains: MovingDomains = () => null,
): Record<string, readonly string[]> {
  const byRow: Record<string, readonly string[]> = {};
  const titlesTaken = new Set<string>();
  for (const row of rows) {
    if (!Object.hasOwn(managers.managers, row.sessionId)) {
      continue;
    }
    const title = editableTitle(row.titles) || row.label;
    const moving = movingDomains(row.sessionId);
    if (moving !== null) {
      byRow[row.sessionId] = rootFirst(snapshot.parents, [...moving]);
    } else {
      byRow[row.sessionId] = titlesTaken.has(title)
        ? []
        : rootFirst(snapshot.parents, ledgersOf(snapshot, title));
    }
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
  movingDomains: MovingDomains = () => null,
): Record<string, readonly Initiative[]> {
  const byRow: Record<string, readonly Initiative[]> = {};
  for (const [rowId, rowLedgers] of Object.entries(
    ledgerByRow(snapshot, managers, rows, movingDomains),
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
export function ledgersOf(
  snapshot: InitiativesSnapshot,
  title: string,
): string[] {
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

// An alias two ledgers claim goes to the first in the list.
function aliasesOf(ledgers: readonly IntakeLedger[]): Record<string, string> {
  const names = new Set(ledgers.map((entry) => entry.ledger));
  const byAlias = new Map<string, string>();
  for (const entry of ledgers.filter(isDomain)) {
    for (const alias of entry.aliases) {
      if (!names.has(alias) && !byAlias.has(alias)) {
        byAlias.set(alias, entry.ledger);
      }
    }
  }
  return Object.fromEntries(byAlias);
}

function withCardNames(
  read: readonly LedgerInitiatives[],
  aliases: Readonly<Record<string, string>>,
): LedgerInitiatives[] {
  const names = new Map(
    read.flatMap(({ initiatives }) =>
      initiatives.map((each) => [each.id, each.title ?? each.text] as const),
    ),
  );
  const folders = new Map(Object.entries(aliases));
  const nameOf = (card: CardId): string | null =>
    names.get(folderCardIdOf(card, folders) ?? card) ?? null;
  return read.map((entry) => ({
    ...entry,
    initiatives: entry.initiatives.map((each) =>
      each.for.length === 0
        ? each
        : {
            ...each,
            for: each.for.map(({ id }) => ({ id, name: nameOf(id) })),
          },
    ),
  }));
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
