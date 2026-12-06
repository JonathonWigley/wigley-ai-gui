import { beforeEach, describe, expect, it } from 'vitest';
import type { Timers } from '../../../contracts/ambient';
import { createListeners, type Listeners } from '../../../shared/listeners';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import type { ChatAgentEvent } from '../../chat/contract';
import type { BoardRow } from '../contract';
import {
  type BoardFeed,
  type BoardFeedDeps,
  createBoardFeed,
  GIT_READ_WINDOW_MS,
} from './board-feed';

// Row id → [project, folder].
const ROWS: Record<string, [string, string]> = {
  rA: ['a', '/r/c2/src'],
  rB: ['a', '/r/c2'],
  rC: ['b', '/r/c9'],
};

let now: number;
let timerQueue: { id: number; at: number; run: () => void }[];
let nextTimerId: number;
let changedByRoot: Record<string, string[]>;
let failingRoots: Set<string>;
let heldRead: Promise<void> | null;
let heldTopLevel: Promise<void> | null;
let gitReads: { root: string; at: number }[];
let logs: string[];
let agentEvents: Listeners<ChatAgentEvent>;
let rowChanges: Listeners<string>;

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
    return folder.startsWith('/r/c2') ? '/r/c2' : folder;
  },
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
      .sort((a, b) => a.at - b.at)[0];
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
    facts: () => ({
      harness: 'claude',
      hostSessionId: null,
      marked: false,
      closed: false,
    }),
    chat: () => new Map(),
    flows: () => [],
    stageFinishes: () => false,
    activities: () => new Map(),
    pools: () => null,
    workers: () => ({}),
    claims: async () => [],
    onAgentEvent: (listener) => agentEvents.add(listener),
    onRowChanged: (listener) => rowChanges.add(listener),
  });
}

async function trackAll(feed: BoardFeed, rowIds: string[]): Promise<void> {
  for (const rowId of rowIds) {
    feed.track(rowId, ROWS[rowId][1]);
  }
  await feed.settled();
}

function fileWritten(sessionId: string, path: string, at: number): void {
  agentEvents.tell({
    sessionId,
    profileDir: null,
    hostSessionId: `host-${sessionId}`,
    event: { type: 'fileWritten', at, agentId: 'main', path },
    replayed: false,
  });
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
  gitReads = [];
  logs = [];
  agentEvents = createListeners<ChatAgentEvent>();
  rowChanges = createListeners<string>();
});

describe('createBoardFeed', () => {
  it('reads_OncePerRootPerWindow: asks at 0, 500 and 1,500 ms make two reads', async () => {
    const feed = createFeed();
    await trackAll(feed, ['rB']);
    await advance(10_000);
    gitReads = [];
    const start = now;

    rowChanges.tell('rB');
    await advance(500);
    feed.noteTouched('rB', 'main', ['src/a.ts']);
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
    feed.noteTouched('rA', 'main', ['src/a.ts']);

    expect(feed.uncommittedByOthers('rB', ['src/a.ts'], false)).toEqual([
      { path: 'src/a.ts', rowId: 'rA', agentId: 'main', at: now },
    ]);
    expect(feed.uncommittedByOthers('rA', ['src'], true)).toEqual([]);
  });

  it.each<{ name: string; written: string; expected: string | null }>([
    {
      name: 'a write inside the root',
      written: '/r/c2/src/a.ts',
      expected: 'rA',
    },
    {
      name: 'a write through a symlinked folder',
      written: '/l/c2/src/a.ts',
      expected: 'rA',
    },
    {
      name: 'a write outside the root',
      written: '/r/c9/src/a.ts',
      expected: null,
    },
  ])(
    'touches_HeardBeforeTheRootLands_AreKept: $name',
    async ({ written, expected }) => {
      changedByRoot['/r/c2'] = ['src/a.ts'];
      const lookUp = deferred<void>();
      heldTopLevel = lookUp.promise;
      const feed = createFeed();
      feed.track('rA', ROWS.rA[1]);

      fileWritten('rA', written, now);
      lookUp.resolve();
      await feed.settled();

      expect(rowOf(feed.rows('a'), 'rA').uncommitted).toEqual([
        {
          path: 'src/a.ts',
          byRowId: expected,
          by: expected === null ? null : `title ${expected}`,
        },
      ]);
    },
  );

  it('refresh_DropsTouchesTheReadShowsCommitted', async () => {
    changedByRoot['/r/c2'] = ['src/a.ts'];
    const feed = createFeed();
    await trackAll(feed, ['rA', 'rB']);
    await advance(10_000);
    feed.noteTouched('rA', 'main', ['src/a.ts']);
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

  it('refresh_GitRejects_LogsAndResolves', async () => {
    changedByRoot['/r/c2'] = ['src/a.ts'];
    const feed = createFeed();
    await trackAll(feed, ['rB']);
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
