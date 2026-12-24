import { beforeEach, describe, expect, it } from 'vitest';
import type { AgentEvent } from '../../../contracts/agent';
import type { Timers } from '../../../contracts/ambient';
import { createListeners, type Listeners } from '../../../shared/listeners';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import type { ChatAgentEvent } from '../../chat/contract';
import type { PoolClone, PoolSnapshot } from '../../unity-pool/contract';
import type { BoardRow } from '../contract';
import {
  type BoardFeed,
  type BoardFeedDeps,
  createBoardFeed,
  FRESHEN_WAIT_MS,
  GIT_READ_WINDOW_MS,
} from './board-feed';
import type { PathMatch } from './claims';
import type { LockRecord } from './lock-reads';

// Row id → [project, folder].
const ROWS: Record<string, [string, string]> = {
  rA: ['a', '/r/c2/src'],
  rB: ['a', '/r/c2'],
  rC: ['b', '/r/c9'],
};

// Clone → its origin repo name; `/r/c3` is a second clone of `/r/c2`'s repo.
// A folder under none is in no clone.
const CLONES: Record<string, string | null> = {
  '/r/c2': 'repo',
  '/r/c3': 'repo',
  '/r/c9': 'other',
  '/r/c7': null,
};

let now: number;
let timerQueue: { id: number; at: number; run: () => void }[];
let nextTimerId: number;
let changedByRoot: Record<string, string[]>;
let failingRoots: Set<string>;
let heldRead: Promise<void> | null;
let heldTopLevel: Promise<void> | null;
let pools: PoolSnapshot | null;
let hostSessionIds: Record<string, string>;
let foundLock: LockRecord | null;
let gitReads: { root: string; at: number }[];
let logs: string[];
let agentEvents: Listeners<ChatAgentEvent>;
let turnEnds: Listeners<string>;

const timers: Timers = {
  set(run, ms) {
    const id = nextTimerId++;
    timerQueue.push({ id, at: now + ms, run });
    return id;
  },
  clear(handle) {
    timerQueue = timerQueue.filter((timer) => timer.id !== handle);
  },
};

const git: BoardFeedDeps['git'] = {
  async topLevel(folder) {
    await heldTopLevel;
    return (
      Object.keys(CLONES).find((clone) => posixPaths.isInside(folder, clone)) ??
      null
    );
  },
  originRepoName: async (folder) => CLONES[folder] ?? null,
  currentBranch: async () => 'feat',
  async changedPaths(root) {
    gitReads.push({ root, at: now });
    await heldRead;
    if (failingRoots.has(root)) {
      throw new Error('index.lock exists');
    }
    return changedByRoot[root] ?? [];
  },
  hasUpstream: async () => false,
  unpushedPaths: async () => [],
};

// Every path exists; `/l/c2` is a symlink to `/r/c2`.
const files: BoardFeedDeps['files'] = {
  stat: async () => ({ isFolder: false, isLink: false }),
  realPath: async (path) => path.replace(/^\/l\/c2(?=\/|$)/, '/r/c2'),
};

// Lets every settled promise chain run; the feed's timers are the fake ones.
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// Settles every promise chain, then runs the due timers in due order, the
// clock reading each one's due time.
async function advance(ms: number): Promise<void> {
  const until = now + ms;
  for (;;) {
    await flush();
    const due = timerQueue
      .filter((timer) => timer.at <= until)
      .toSorted((a, b) => a.at - b.at)[0];
    if (due === undefined) {
      break;
    }
    timerQueue = timerQueue.filter((timer) => timer !== due);
    now = due.at;
    due.run();
  }
  now = until;
}

function createFeed(): BoardFeed {
  return createBoardFeed({
    git,
    files,
    paths: posixPaths,
    clock: { now: () => now },
    timers,
    log: (line) => logs.push(line),
    title: (rowId) => `title ${rowId}`,
    project: (rowId) => ROWS[rowId]?.[0] ?? null,
    facts: (rowId) => ({
      harness: 'claude',
      hostSessionId: hostSessionIds[rowId] ?? null,
      marked: false,
      closed: false,
    }),
    chat: () => new Map(),
    flows: () => [],
    stageFinishes: () => false,
    activities: () => new Map(),
    pools: () => pools,
    workers: () => ({}),
    claims: async () => [],
    lockRecord: async () => foundLock,
    onAgentEvent: (listener) => agentEvents.add(listener),
    onTurnFinished: (listener) => turnEnds.add(listener),
  });
}

function heldBy(holder: Pick<LockRecord, 'row' | 'owner'>): LockRecord {
  return { ...holder, since: 5, pid: 71, command: 'decision decide a' };
}

async function trackAll(feed: BoardFeed, rowIds: string[]): Promise<void> {
  for (const rowId of rowIds) {
    feed.track(rowId, ROWS[rowId][1]);
  }
  await feed.settled();
}

function agentEvent(sessionId: string, event: AgentEvent): void {
  agentEvents.tell({
    sessionId,
    profileDir: null,
    hostSessionId: `host-${sessionId}`,
    event,
    replayed: false,
  });
}

function fileWritten(sessionId: string, path: string, at: number): void {
  agentEvent(sessionId, { type: 'fileWritten', at, agentId: 'main', path });
}

function toolStarted(
  toolUseId: string,
  quiet: { readsOnly?: true; appTool?: string },
): AgentEvent {
  return {
    type: 'toolStarted',
    at: now,
    agentId: 'main',
    toolUseId,
    tool: 'Bash',
    summary: '',
    ...quiet,
  };
}

function toolFinished(toolUseId: string): AgentEvent {
  return {
    type: 'toolFinished',
    at: now,
    agentId: 'main',
    toolUseId,
    ok: true,
  };
}

async function refreshAll(feed: BoardFeed): Promise<void> {
  const refreshed = feed.refresh(null);
  await advance(GIT_READ_WINDOW_MS);
  await refreshed;
}

function leasedBy(rowId: string, path: string): PoolClone {
  return {
    number: 3,
    path,
    facts: { branch: null, dirty: null, editor: 'unknown', probedAt: null },
    claim: { kind: 'agent', session: null, row: rowId, since: 0, renewedAt: 0 },
    handoff: null,
    stranded: null,
    lastHolder: null,
    lastReleasedAt: null,
    warmup: null,
    resetting: null,
  };
}

function rowOf(rows: BoardRow[], rowId: string): BoardRow {
  const row = rows.find((candidate) => candidate.rowId === rowId);
  if (row === undefined) {
    throw new Error(`no board row ${rowId}`);
  }
  return row;
}

beforeEach(() => {
  now = 0;
  timerQueue = [];
  nextTimerId = 1;
  changedByRoot = {};
  failingRoots = new Set();
  heldRead = null;
  heldTopLevel = null;
  pools = null;
  hostSessionIds = {};
  foundLock = null;
  gitReads = [];
  logs = [];
  agentEvents = createListeners<ChatAgentEvent>();
  turnEnds = createListeners<string>();
});

describe('createBoardFeed', () => {
  it('reads_OncePerRootPerWindow: asks at 0, 500 and 1,500 ms make two reads', async () => {
    changedByRoot['/r/c2'] = ['src/a.ts'];
    const feed = createFeed();
    await trackAll(feed, ['rB']);
    await advance(10_000);
    gitReads = [];
    const start = now;

    feed.noteTouched('rB', 'main', [{ root: '/r/c2', path: 'src/a.ts' }]);
    await advance(500);
    turnEnds.tell('rB');
    await advance(1_000);
    fileWritten('rB', '/r/c2/src/b.ts', now);
    await advance(GIT_READ_WINDOW_MS * 2);

    expect(gitReads).toEqual([
      { root: '/r/c2', at: start },
      { root: '/r/c2', at: start + GIT_READ_WINDOW_MS },
    ]);
  });

  it('refresh_ResolvesAfterAReadThatStartedAtOrAfterIt', async () => {
    const feed = createFeed();
    await trackAll(feed, ['rA', 'rC']);
    await advance(10_000);
    gitReads = [];
    const read = deferred<void>();
    heldRead = read.promise;
    void feed.refresh('a');
    await flush();
    let isDone = false;

    const asked = feed.refresh('a').then(() => {
      isDone = true;
    });
    heldRead = null;
    read.resolve();
    await advance(GIT_READ_WINDOW_MS - 1);

    expect(isDone).toBe(false);

    await advance(1);
    await asked;

    expect(gitReads).toEqual([
      { root: '/r/c2', at: 10_000 },
      { root: '/r/c2', at: 10_000 + GIT_READ_WINDOW_MS },
    ]);
  });

  it('touches_OneFileWrittenTwoWaysIsOneTouch', async () => {
    changedByRoot['/r/c2'] = ['src/a.ts'];
    const feed = createFeed();
    await trackAll(feed, ['rA', 'rB']);
    await advance(10_000);

    fileWritten('rB', '/r/c2/src/a.ts', now);
    await advance(1);
    feed.noteTouched('rA', 'main', [{ root: '/r/c2', path: 'src/a.ts' }]);

    expect(
      feed.uncommittedByOthers('rB', '/r/c2', ['src/a.ts'], 'exact'),
    ).toEqual([{ path: 'src/a.ts', rowId: 'rA', agentId: 'main', at: now }]);
    expect(feed.uncommittedByOthers('rA', '/r/c2', ['src'], 'under')).toEqual(
      [],
    );
  });

  it.each<{ name: string; paths: string[]; match: PathMatch; found: string[] }>(
    [
      {
        name: 'a file, exact',
        paths: ['docs/notes.md'],
        match: 'exact',
        found: ['docs/notes.md'],
      },
      {
        name: 'a glob, exact, is literal',
        paths: ['docs/*.md'],
        match: 'exact',
        found: [],
      },
      {
        name: 'a folder, under',
        paths: ['docs'],
        match: 'under',
        found: ['docs/notes.md'],
      },
      {
        name: 'a glob pathspec, as a pattern',
        paths: ['docs/*.md'],
        match: 'pattern',
        found: ['docs/notes.md'],
      },
      {
        name: 'a glob pathspec, as a pattern, stays in one segment',
        paths: ['*.md'],
        match: 'pattern',
        found: [],
      },
    ],
  )(
    'uncommittedByOthers_ReadsPathsAsMatchSays: $name',
    async ({ paths, match, found }) => {
      changedByRoot['/r/c2'] = ['docs/notes.md', 'src/a.ts'];
      const feed = createFeed();
      await trackAll(feed, ['rA', 'rB']);
      feed.noteTouched('rA', 'main', [
        { root: '/r/c2', path: 'docs/notes.md' },
        { root: '/r/c2', path: 'src/a.ts' },
      ]);
      await advance(10_000);

      expect(
        feed
          .uncommittedByOthers('rB', '/r/c2', paths, match)
          .map((touch) => touch.path),
      ).toEqual(found);
    },
  );

  it.each<{ name: string; written: string; rowId: string }>([
    {
      name: "a write in the row's clone",
      written: '/r/c2/src/a.ts',
      rowId: 'rA',
    },
    {
      name: 'a write through a symlinked folder',
      written: '/l/c2/src/a.ts',
      rowId: 'rA',
    },
    {
      name: 'a write in another clone',
      written: '/r/c9/src/a.ts',
      rowId: 'rC',
    },
  ])(
    'touches_KeptInTheCloneHoldingTheFile_HeardBeforeTheRootLands: $name',
    async ({ written, rowId }) => {
      changedByRoot['/r/c2'] = ['src/a.ts'];
      changedByRoot['/r/c9'] = ['src/a.ts'];
      const lookUp = deferred<void>();
      heldTopLevel = lookUp.promise;
      const feed = createFeed();
      feed.track('rA', ROWS.rA[1]);
      feed.track('rC', ROWS.rC[1]);

      fileWritten('rA', written, now);
      lookUp.resolve();
      await feed.settled();
      await refreshAll(feed);

      const attributed = (row: BoardRow) =>
        row.uncommitted.map((file) => file.byRowId);
      const rows = feed.rows(null);
      expect({
        rA: attributed(rowOf(rows, 'rA')),
        rC: attributed(rowOf(rows, 'rC')),
      }).toEqual({
        rA: [rowId === 'rA' ? 'rA' : null],
        rC: [rowId === 'rC' ? 'rA' : null],
      });
    },
  );

  it.each<{
    name: string;
    rowId: string;
    leasePath: string;
    uncommitted: BoardRow['uncommitted'];
  }>([
    {
      name: "a clone other than its folder's",
      rowId: 'rA',
      leasePath: '/r/c3',
      uncommitted: [{ path: 'src/b.ts', byRowId: null, by: null }],
    },
    {
      name: 'a lease path through a symlink, matching touches there',
      rowId: 'rC',
      leasePath: '/l/c2',
      uncommitted: [{ path: 'src/a.ts', byRowId: 'rB', by: 'title rB' }],
    },
  ])(
    'rows_ARowsPoolLease_NamesItsClone: $name',
    async ({ rowId, leasePath, uncommitted }) => {
      changedByRoot['/r/c2'] = ['src/a.ts'];
      changedByRoot['/r/c3'] = ['src/b.ts'];
      changedByRoot['/r/c9'] = ['src/c.ts'];
      const feed = createFeed();
      await trackAll(feed, ['rB', rowId]);
      feed.noteTouched('rB', 'main', [{ root: '/r/c2', path: 'src/a.ts' }]);
      await advance(10_000);
      // Taken after the rows are tracked, so `refresh` looks the lease up.
      pools = {
        pools: [
          {
            pool: 'games',
            updatedAt: 0,
            queue: [],
            clones: [leasedBy(rowId, leasePath)],
          },
        ],
      };
      await refreshAll(feed);

      const row = rowOf(feed.rows(null), rowId);
      expect({ uncommitted: row.uncommitted, clone: row.clone }).toEqual({
        uncommitted,
        clone: { pool: 'games', number: 3, holder: 'this' },
      });
    },
  );

  it.each<{
    name: string;
    root: string;
    preferred: string | null;
    expected: string | null;
  }>([
    { name: "a row's clone", root: '/r/c9', preferred: 'a', expected: 'b' },
    {
      name: 'a clone of the same origin as a row',
      root: '/r/c3',
      preferred: null,
      expected: 'a',
    },
    {
      name: 'a clone no row shares',
      root: '/r/c7',
      preferred: 'a',
      expected: null,
    },
  ])(
    'projectOfClone_FromTheRowsOfTheClone: $name',
    async ({ root, preferred, expected }) => {
      const feed = createFeed();
      await trackAll(feed, ['rA', 'rC']);

      expect(await feed.projectOfClone(root, preferred)).toBe(expected);
    },
  );

  // rA's folder is in `/r/c2` and rC's in `/r/c9`; rA wrote in `/r/c2`.
  it.each<{
    name: string;
    happens: (feed: BoardFeed) => void;
    read: string[];
  }>([
    {
      name: 'a finished tool call',
      happens: () => {
        agentEvent('rA', toolStarted('u1', {}));
        agentEvent('rA', toolFinished('u1'));
      },
      read: ['/r/c2'],
    },
    {
      name: 'a finished tool call whose start was not heard',
      happens: () => agentEvent('rA', toolFinished('u1')),
      read: ['/r/c2'],
    },
    {
      name: 'a finished read-only tool call',
      happens: () => {
        agentEvent('rA', toolStarted('u1', { readsOnly: true }));
        agentEvent('rA', toolFinished('u1'));
      },
      read: [],
    },
    {
      name: 'a finished app tool call',
      happens: () => {
        agentEvent('rA', toolStarted('u1', { appTool: 'read_board' }));
        agentEvent('rA', toolFinished('u1'));
      },
      read: [],
    },
    {
      name: 'a started turn',
      happens: () => agentEvent('rA', { type: 'turnStarted', at: now }),
      read: ['/r/c2'],
    },
    {
      name: 'a finished background task',
      happens: () =>
        agentEvent('rA', {
          type: 'taskFinished',
          at: now,
          taskId: 't1',
          outcome: 'done',
        }),
      read: ['/r/c2'],
    },
    {
      name: 'a finished turn',
      happens: () => turnEnds.tell('rA'),
      read: ['/r/c2'],
    },
    {
      name: 'a finished turn of a row in a root nothing was written in',
      happens: () => turnEnds.tell('rC'),
      read: [],
    },
    {
      name: "a refresh, of every row's root",
      happens: (feed) => void feed.refresh(null),
      read: ['/r/c2', '/r/c9'],
    },
  ])('gitReads_FollowWhatCanChangeGit: $name', async ({ happens, read }) => {
    changedByRoot['/r/c2'] = ['src/a.ts'];
    const feed = createFeed();
    await trackAll(feed, ['rA', 'rC']);
    feed.noteTouched('rA', 'main', [{ root: '/r/c2', path: 'src/a.ts' }]);
    await advance(10_000);
    gitReads = [];

    happens(feed);
    await advance(10_000);

    expect(gitReads.map(({ root }) => root)).toEqual(read);
  });

  it('touches_HeardBeforeTheRootLands_AreRead', async () => {
    changedByRoot['/r/c2'] = ['src/a.ts'];
    const lookUp = deferred<void>();
    heldTopLevel = lookUp.promise;
    const feed = createFeed();
    feed.track('rA', ROWS.rA[1]);

    feed.noteTouched('rA', 'main', [{ root: '/r/c2', path: 'src/a.ts' }]);
    lookUp.resolve();
    await advance(10_000);

    expect(rowOf(feed.rows(null), 'rA').uncommitted).toEqual([
      { path: 'src/a.ts', byRowId: 'rA', by: 'title rA' },
    ]);
  });

  it('toolFinished_AfterACommit_ClearsTheWarningAndEndsTheReads', async () => {
    changedByRoot['/r/c2'] = ['src/a.ts'];
    const feed = createFeed();
    await trackAll(feed, ['rA', 'rB']);
    feed.noteTouched('rA', 'main', [{ root: '/r/c2', path: 'src/a.ts' }]);
    await advance(10_000);
    const warnings = () =>
      feed.uncommittedByOthers('rB', '/r/c2', ['src/a.ts'], 'exact').length;
    const before = warnings();

    changedByRoot['/r/c2'] = [];
    agentEvent('rA', toolFinished('u1'));
    await advance(10_000);
    const after = warnings();
    gitReads = [];
    agentEvent('rA', toolFinished('u2'));
    await advance(10_000);

    expect([before, after, gitReads]).toEqual([1, 0, []]);
  });

  it.each<{
    name: string;
    sinceRead: number;
    isHeld: boolean;
    reads: number;
    warnings: number;
  }>([
    {
      name: 'an old read is made again',
      sinceRead: 2_000,
      isHeld: false,
      reads: 1,
      warnings: 0,
    },
    {
      name: 'a read inside the window stands',
      sinceRead: 1_999,
      isHeld: false,
      reads: 0,
      warnings: 1,
    },
    {
      name: 'a slow read is not waited out',
      sinceRead: 2_000,
      isHeld: true,
      reads: 1,
      warnings: 1,
    },
  ])('freshen_AfterACommitByHand: $name', async (row) => {
    changedByRoot['/r/c2'] = ['src/a.ts'];
    const feed = createFeed();
    await trackAll(feed, ['rA', 'rB']);
    await advance(10_000);
    feed.noteTouched('rA', 'main', [{ root: '/r/c2', path: 'src/a.ts' }]);
    await advance(row.sinceRead);
    changedByRoot['/r/c2'] = [];
    gitReads = [];
    const held = deferred<void>();
    heldRead = row.isHeld ? held.promise : null;
    let isDone = false;

    void feed.freshen('/r/c2').then(() => {
      isDone = true;
    });
    await advance(FRESHEN_WAIT_MS);
    const found = feed.uncommittedByOthers(
      'rB',
      '/r/c2',
      ['src/a.ts'],
      'exact',
    );
    held.resolve();

    expect([isDone, gitReads.length, found.length]).toEqual([
      true,
      row.reads,
      row.warnings,
    ]);
  });

  it('freshen_WaitsForTheReadAlreadyRunning', async () => {
    changedByRoot['/r/c2'] = ['src/a.ts'];
    const feed = createFeed();
    await trackAll(feed, ['rA', 'rB']);
    feed.noteTouched('rA', 'main', [{ root: '/r/c2', path: 'src/a.ts' }]);
    await advance(10_000);
    changedByRoot['/r/c2'] = [];
    gitReads = [];
    const held = deferred<void>();
    heldRead = held.promise;
    agentEvent('rA', toolFinished('u1'));
    await flush();

    const warnings = feed
      .freshen('/r/c2')
      .then(
        () =>
          feed.uncommittedByOthers('rB', '/r/c2', ['src/a.ts'], 'exact').length,
      );
    await flush();
    held.resolve();

    expect([await warnings, gitReads.length]).toEqual([0, 1]);
  });

  it('refresh_DropsTouchesTheReadShowsCommitted', async () => {
    changedByRoot['/r/c2'] = ['src/a.ts'];
    const feed = createFeed();
    await trackAll(feed, ['rA', 'rB']);
    await advance(10_000);
    feed.noteTouched('rA', 'main', [{ root: '/r/c2', path: 'src/a.ts' }]);
    await advance(10_000);

    changedByRoot['/r/c2'] = [];
    await feed.refresh('a');
    changedByRoot['/r/c2'] = ['src/a.ts'];
    await advance(10_000);
    await feed.refresh('a');

    expect(rowOf(feed.rows('a'), 'rB').uncommitted).toEqual([
      { path: 'src/a.ts', byRowId: null, by: null },
    ]);
  });

  it.each<{
    name: string;
    row: string | null;
    owner: string | null;
    holderRowId: string | null;
    holder: string;
  }>([
    {
      name: "a tracked row, over another row's session id",
      row: 'rA',
      owner: 'host-c',
      holderRowId: 'rA',
      holder: 'title rA',
    },
    {
      name: 'no row, the session id of a tracked row',
      row: null,
      owner: 'host-c',
      holderRowId: 'rC',
      holder: 'title rC',
    },
    {
      name: 'an ended row, the session id of a tracked row',
      row: 'rGone',
      owner: 'host-c',
      holderRowId: 'rC',
      holder: 'title rC',
    },
    {
      name: 'an ended row',
      row: 'rGone',
      owner: 'host-gone',
      holderRowId: null,
      holder: 'an ended session',
    },
    {
      name: 'no row, a session id no row has',
      row: null,
      owner: 'host-elsewhere',
      holderRowId: null,
      holder: 'a session outside the app',
    },
    {
      name: 'no row and no session id, beside a row with none',
      row: null,
      owner: null,
      holderRowId: null,
      holder: 'a session outside the app',
    },
  ])(
    'locks_NameTheHolder: $name',
    async ({ row, owner, holderRowId, holder }) => {
      hostSessionIds = { rC: 'host-c' };
      foundLock = heldBy({ row, owner });
      const feed = createFeed();
      await trackAll(feed, ['rA', 'rC']);
      await advance(10_000);

      await feed.refresh(null);

      expect(feed.locks()).toEqual([
        {
          resource: 'ledger writer lock',
          holderRowId,
          holder,
          owner,
          since: 5,
          pid: 71,
          command: 'decision decide a',
        },
      ]);
    },
  );

  it('refresh_FindsNoLock_ClearsTheLastOne', async () => {
    foundLock = heldBy({ row: 'rB', owner: null });
    const feed = createFeed();
    await feed.refresh(null);
    const held = feed.locks().length;

    foundLock = null;
    await feed.refresh(null);

    expect(held).toBe(1);
    expect(feed.locks()).toEqual([]);
  });

  it('refresh_GitRejects_LogsAndResolves', async () => {
    changedByRoot['/r/c2'] = ['src/a.ts'];
    const feed = createFeed();
    await trackAll(feed, ['rB']);
    await refreshAll(feed);
    failingRoots.add('/r/c2');
    changedByRoot['/r/c2'] = [];

    await advance(10_000);
    await feed.refresh(null);

    expect(logs).toEqual([
      'board git read failed for /r/c2: index.lock exists',
    ]);
    expect(rowOf(feed.rows(null), 'rB').uncommitted).toEqual([
      { path: 'src/a.ts', byRowId: null, by: null },
    ]);
  });
});
