import type { Clock, Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { Git } from '../../../contracts/git';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import { errorText } from '../../../shared/error-text';
import type { ChatAgentEvent, ChatSessionInfo } from '../../chat/contract';
import type { RowActivitySource } from '../../sessions/contract';
import type { PoolSnapshot } from '../../unity-pool/contract';
import type { SessionFlow } from '../../workflow/contract';
import type { BoardLock, BoardRow, Claim } from '../contract';
import {
  type BoardSession,
  buildBoardRows,
  createTouchTracker,
  ENDED_SESSION_TITLE,
  type GitFolderState,
  leasedClonePath,
  type Touch,
} from './board-rows';
import { claimCoversPath } from './claim-targets';
import type { PathMatch } from './claims';
import type { LockRecord } from './lock-reads';
import { folderHolding, type RealPathDeps, realPathOf } from './real-paths';

// The shortest time between the starts of two git reads of one clone.
export const GIT_READ_WINDOW_MS = 2_000;
// The longest `freshen` waits, inside the edit hook's own 3 s.
export const FRESHEN_WAIT_MS = 1_000;

const LEDGER_WRITER_LOCK = 'ledger writer lock';
const OUTSIDE_HOLDER = 'a session outside the app';

// What the board shows of a live session beside its folder, read at each
// build: `marked` is its sessions row's mark, false with no row; `closed` true
// once its row closed while the session lives on.
export interface BoardSessionFacts {
  readonly harness: string | null;
  readonly hostSessionId: string | null;
  readonly marked: boolean;
  readonly closed: boolean;
}

// `onAgentEvent` hears chat's replayed agent events too; `onTurnFinished`
// names each row whose turn ended.
export interface BoardFeedDeps {
  readonly git: Pick<
    Git,
    | 'topLevel'
    | 'originRepoName'
    | 'currentBranch'
    | 'changedPaths'
    | 'hasUpstream'
    | 'unpushedPaths'
  >;
  readonly files: RealPathDeps['files'];
  readonly paths: Pick<
    Paths,
    'samePath' | 'segmentsBelow' | 'isInside' | 'join' | 'parent'
  >;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly log: PluginLog;
  title(rowId: string): string;
  project(rowId: string): string | null;
  facts(rowId: string): BoardSessionFacts;
  chat(): ReadonlyMap<string, ChatSessionInfo>;
  flows(): readonly SessionFlow[];
  stageFinishes(flow: SessionFlow): boolean;
  activities(): ReadonlyMap<string, readonly RowActivitySource[]>;
  pools(): PoolSnapshot | null;
  workers(): Readonly<Record<string, string>>;
  claims(): Promise<readonly Claim[]>;
  lockRecord(): Promise<LockRecord | null>;
  onAgentEvent(listener: (event: ChatAgentEvent) => void): Disposable;
  onTurnFinished(listener: (rowId: string) => void): Disposable;
}

// A file `/`-separated below `root`, the top folder of the clone holding it.
export interface RootedFile {
  readonly root: string;
  readonly path: string;
}

// At most one git read starts per root per GIT_READ_WINDOW_MS. A row's root is
// its pool lease's clone, else the clone holding its folder; a write is kept
// in the clone holding the written file, whichever clone that is. Outside
// `refresh` and `freshen` a root is read only while it holds a kept touch:
// after a write in it, and after a row whose root it is, or who wrote in it,
// is tracked, starts or ends a turn, finishes a background task or finishes a
// tool call that may change git (one not started as `readsOnly` or as an app
// tool).
export interface BoardFeed {
  track(rowId: string, folder: string | null): void;
  untrack(rowId: string): void;
  // The tracked rows of `project`, every project's for null, in attention
  // order, from the last git reads and claim read; never waits. Without a
  // `refresh`, git facts of a root nobody wrote in may be missing or old.
  rows(project: string | null): BoardRow[];
  locks(): BoardLock[];
  // Reads the claims, the ledger writer lock, and the git state of the roots of `project`'s rows
  // (every root for null); resolves once each root had a read that started at
  // or after the call. Never rejects.
  refresh(project: string | null): Promise<void>;
  // Reads the git state of `root` unless its last read started within
  // GIT_READ_WINDOW_MS, waiting for a read already running. Never rejects;
  // resolves after FRESHEN_WAIT_MS at the latest, the last read then standing.
  freshen(root: string): Promise<void>;
  // Records the agent's write now of each file, for a tracked row.
  noteTouched(
    rowId: string,
    agentId: string,
    files: readonly RootedFile[],
  ): void;
  // The newest touches, by rows other than `rowId`, of the changed files of
  // `root`'s last git read that `paths` (`/`-separated below `root`) name,
  // read as `match` says.
  uncommittedByOthers(
    rowId: string,
    root: string,
    paths: readonly string[],
    match: PathMatch,
  ): readonly Touch[];
  // The project of the clone at `root`: a tracked row's whose root it is,
  // else a tracked row's whose root has the same origin repo name; `preferred`
  // when it is among them, null with none.
  projectOfClone(
    root: string,
    preferred: string | null,
  ): Promise<string | null>;
  // Resolves once every read started so far has settled.
  settled(): Promise<void>;
  stop(): void;
}

// The git reads of one root.
interface RootReads {
  lastStartAt: number | null;
  // The read running now; it never rejects.
  reading: Promise<void> | null;
  timer: number | null;
  // Resolved once the next read that starts settles.
  waiting: (() => void)[];
}

export function createBoardFeed(deps: BoardFeedDeps): BoardFeed {
  const { git, paths, clock, timers, log } = deps;
  const tracker = createTouchTracker(paths);
  // Row id → its folder, and a token so a late `topLevel` of a row untracked
  // and tracked again is dropped.
  const tracked = new Map<string, { folder: string | null; token: object }>();
  // Row id → the clone holding its folder; absent while `topLevel` runs.
  const roots = new Map<string, string | null>();
  // Root → its origin repo name lookup.
  const origins = new Map<string, Promise<string | null>>();
  const gitStates = new Map<string, GitFolderState>();
  const reads = new Map<string, RootReads>();
  const inFlight = new Set<Promise<unknown>>();
  // Row id → its running tool calls that cannot change git.
  const quietCalls = new Map<string, Set<string>>();
  let claims: readonly Claim[] = [];
  let lockRecord: LockRecord | null = null;
  let isStopped = false;

  const keepUntilSettled = (work: Promise<unknown>): void => {
    inFlight.add(work);
    void work.finally(() => inFlight.delete(work));
  };

  // Lease clone path → its real path, as touches' roots are; absent until the
  // lookup lands, the path itself when it fails.
  const leaseRoots = new Map<string, string>();
  const resolvingLeases = new Map<string, Promise<void>>();

  // The lease's real path; null while it is looked up, which reads that
  // clone, if touched, once it lands.
  const leaseRootOf = (path: string): string | null => {
    const real = leaseRoots.get(path);
    if (real !== undefined || resolvingLeases.has(path)) {
      return real ?? null;
    }
    const lookUp = realPathOf(deps, path)
      .then(
        (resolved) => resolved.path,
        (error: unknown) => {
          log(`board lease clone ${path} not resolved: ${errorText(error)}`);
          return path;
        },
      )
      .then((root) => {
        leaseRoots.set(path, root);
        resolvingLeases.delete(path);
        if (holdsTouch(tracker.byRoot(), root)) {
          void readRoot(root);
        }
      });
    resolvingLeases.set(path, lookUp);
    keepUntilSettled(lookUp);
    return null;
  };

  const rowRoot = (rowId: string): string | null => {
    const leased = leasedClonePath(
      deps.pools(),
      rowId,
      deps.facts(rowId).hostSessionId,
    );
    const leaseRoot = leased === null ? null : leaseRootOf(leased);
    return leaseRoot ?? roots.get(rowId) ?? null;
  };

  const rootsOf = (project: string | null): Set<string> => {
    const found = new Set<string>();
    for (const rowId of tracked.keys()) {
      const root = rowRoot(rowId);
      const isInProject = project === null || deps.project(rowId) === project;
      if (root !== null && isInProject) {
        found.add(root);
      }
    }
    return found;
  };

  const originOf = (root: string): Promise<string | null> => {
    let origin = origins.get(root);
    if (origin === undefined) {
      origin = git.originRepoName(root).catch(() => null);
      origins.set(root, origin);
    }
    return origin;
  };

  // The projects of the tracked rows whose roots `isClone` accepts; `preferred`
  // alone when it is among them.
  const projectsOf = async (
    isClone: (root: string) => Promise<boolean>,
    preferred: string | null,
  ): Promise<string[]> => {
    const found: string[] = [];
    for (const rowId of tracked.keys()) {
      const root = rowRoot(rowId);
      const project = deps.project(rowId);
      if (root !== null && project !== null && (await isClone(root))) {
        found.push(project);
      }
    }
    return preferred !== null && found.includes(preferred)
      ? [preferred]
      : found;
  };

  const afterRead = (state: GitFolderState): void => {
    gitStates.set(state.root, state);
    tracker.forgetCommitted(state);
  };

  const readsOf = (root: string): RootReads => {
    let rootReads = reads.get(root);
    if (rootReads === undefined) {
      rootReads = {
        lastStartAt: null,
        reading: null,
        timer: null,
        waiting: [],
      };
      reads.set(root, rootReads);
    }
    return rootReads;
  };

  const startRead = (root: string, rootReads: RootReads): void => {
    const waiters = rootReads.waiting;
    rootReads.waiting = [];
    const readAt = clock.now();
    rootReads.lastStartAt = readAt;
    const read = readGitFolder(git, root, readAt)
      .then(
        (state) => {
          if (!isStopped) {
            afterRead(state);
          }
        },
        (error: unknown) =>
          log(`board git read failed for ${root}: ${errorText(error)}`),
      )
      .finally(() => {
        rootReads.reading = null;
        for (const resolve of waiters) {
          resolve();
        }
        startWhenDue(root, rootReads);
      });
    rootReads.reading = read;
    keepUntilSettled(read);
  };

  // Starts the root's next read for its waiting asks, now or at the end of
  // the window, once no read runs.
  function startWhenDue(root: string, rootReads: RootReads): void {
    const isIdle = rootReads.reading === null && rootReads.timer === null;
    if (isStopped || !isIdle || rootReads.waiting.length === 0) {
      return;
    }
    const wait =
      rootReads.lastStartAt === null
        ? 0
        : rootReads.lastStartAt + GIT_READ_WINDOW_MS - clock.now();
    if (wait > 0) {
      rootReads.timer = timers.set(() => {
        rootReads.timer = null;
        startWhenDue(root, rootReads);
      }, wait);
      return;
    }
    startRead(root, rootReads);
  }

  const readRoot = (root: string): Promise<void> =>
    new Promise((resolve) => {
      if (isStopped) {
        resolve();
        return;
      }
      const rootReads = readsOf(root);
      rootReads.waiting.push(resolve);
      startWhenDue(root, rootReads);
    });

  const readUnlessRecent = (root: string): Promise<void> => {
    const { reading, lastStartAt } = readsOf(root);
    const isRecent =
      lastStartAt !== null && clock.now() - lastStartAt < GIT_READ_WINDOW_MS;
    return reading ?? (isRecent ? Promise.resolve() : readRoot(root));
  };

  // Reads `project`'s roots once every lease clone is looked up.
  const readProjectRoots = async (project: string | null): Promise<void> => {
    rootsOf(project);
    if (resolvingLeases.size > 0) {
      await Promise.all(resolvingLeases.values());
    }
    await Promise.all([...rootsOf(project)].map(readRoot));
  };

  // Of the row's root and every root it wrote in, those holding a kept touch.
  const readRowRoots = (rowId: string): void => {
    const toRead = new Set<string>();
    const touchedByRoot = tracker.byRoot();
    const root = rowRoot(rowId);
    if (root !== null && holdsTouch(touchedByRoot, root)) {
      toRead.add(root);
    }
    for (const [touchedRoot, touches] of touchedByRoot) {
      if (touches.some((touch) => touch.rowId === rowId)) {
        toRead.add(touchedRoot);
      }
    }
    toRead.forEach((readFrom) => void readRoot(readFrom));
  };

  const readClaims = (): Promise<void> => {
    const read = deps.claims().then(
      (live) => {
        if (!isStopped) {
          claims = live;
        }
      },
      (error: unknown) => log(`board claims read failed: ${errorText(error)}`),
    );
    keepUntilSettled(read);
    return read;
  };

  const readLock = (): Promise<void> => {
    const read = deps.lockRecord().then((record) => {
      if (!isStopped) {
        lockRecord = record;
      }
    });
    keepUntilSettled(read);
    return read;
  };

  const lockHolderRow = ({ row, owner }: LockRecord): string | null => {
    if (row !== null && tracked.has(row)) {
      return row;
    }
    if (owner === null) {
      return null;
    }
    return (
      [...tracked.keys()].find(
        (rowId) => deps.facts(rowId).hostSessionId === owner,
      ) ?? null
    );
  };

  const boardLock = (record: LockRecord): BoardLock => {
    const holderRowId = lockHolderRow(record);
    const missingHolder =
      record.row === null ? OUTSIDE_HOLDER : ENDED_SESSION_TITLE;
    return {
      resource: LEDGER_WRITER_LOCK,
      holderRowId,
      holder: holderRowId === null ? missingHolder : deps.title(holderRowId),
      owner: record.owner,
      since: record.since,
      pid: record.pid,
      command: record.command,
    };
  };

  const readTrackedRow = (rowId: string): void => {
    if (tracked.has(rowId)) {
      readRowRoots(rowId);
    }
  };

  const noteQuietCall = (rowId: string, toolUseId: string): void => {
    if (tracked.has(rowId)) {
      const calls = quietCalls.get(rowId) ?? new Set<string>();
      quietCalls.set(rowId, calls.add(toolUseId));
    }
  };

  // A write in no clone, or by a row not tracked once its clone is known, is
  // dropped.
  const heardAgentEvent = ({ sessionId, event }: ChatAgentEvent): void => {
    if (event.type === 'toolStarted') {
      if (event.readsOnly === true || event.appTool !== undefined) {
        noteQuietCall(sessionId, event.toolUseId);
      }
      return;
    }
    if (event.type === 'toolFinished') {
      if (quietCalls.get(sessionId)?.delete(event.toolUseId) !== true) {
        readTrackedRow(sessionId);
      }
      return;
    }
    if (event.type === 'turnStarted' || event.type === 'taskFinished') {
      readTrackedRow(sessionId);
      return;
    }
    if (event.type !== 'fileWritten') {
      return;
    }
    const touched = realPathOf(deps, event.path)
      .then(async (real) => {
        const root = await git.topLevel(folderHolding(paths, real));
        const segments =
          root === null ? null : paths.segmentsBelow(real.path, root);
        if (
          isStopped ||
          !tracked.has(sessionId) ||
          root === null ||
          segments === null ||
          segments.length === 0
        ) {
          return;
        }
        tracker.touched(
          root,
          sessionId,
          event.agentId,
          segments.join('/'),
          event.at,
        );
        void readRoot(root);
      })
      .catch((error: unknown) =>
        log(`board write of ${event.path} not read: ${errorText(error)}`),
      );
    keepUntilSettled(touched);
  };

  const managerTitles = (): Map<string, string> =>
    new Map(
      Object.entries(deps.workers()).map(([workerId, managerId]) => [
        workerId,
        deps.title(managerId),
      ]),
    );

  const boardSessions = (): BoardSession[] =>
    [...tracked].map(([rowId, { folder }]) => {
      const facts = deps.facts(rowId);
      return {
        rowId,
        title: deps.title(rowId),
        project: deps.project(rowId),
        harness: facts.harness,
        folder,
        root: rowRoot(rowId),
        hostSessionId: facts.hostSessionId,
        marked: facts.marked,
        closed: facts.closed,
      };
    });

  const subscriptions = [
    deps.onAgentEvent(heardAgentEvent),
    deps.onTurnFinished(readTrackedRow),
  ];

  return {
    track(rowId, folder) {
      if (isStopped || tracked.has(rowId)) {
        return;
      }
      const token = {};
      tracked.set(rowId, { folder, token });
      const lookUp =
        folder === null
          ? Promise.resolve(null)
          : git.topLevel(folder).catch((error: unknown) => {
              log(`board root not read for ${folder}: ${errorText(error)}`);
              return null;
            });
      const settledRoot = lookUp.then((root) => {
        if (isStopped || tracked.get(rowId)?.token !== token) {
          return;
        }
        roots.set(rowId, root);
        readRowRoots(rowId);
      });
      keepUntilSettled(settledRoot);
    },
    untrack(rowId) {
      tracked.delete(rowId);
      roots.delete(rowId);
      quietCalls.delete(rowId);
    },
    rows(project) {
      const built = buildBoardRows(
        {
          now: clock.now(),
          sessions: boardSessions(),
          chat: deps.chat(),
          flows: new Map(deps.flows().map((flow) => [flow.sessionId, flow])),
          stageFinishes: deps.stageFinishes,
          activities: deps.activities(),
          pools: deps.pools(),
          git: gitStates,
          claims,
          touches: tracker.byRoot(),
          managers: managerTitles(),
        },
        paths,
      );
      return project === null
        ? built
        : built.filter((row) => row.project === project);
    },
    locks: () => (lockRecord === null ? [] : [boardLock(lockRecord)]),
    async refresh(project) {
      if (isStopped) {
        return;
      }
      await Promise.all([readClaims(), readLock(), readProjectRoots(project)]);
    },
    freshen: (root) =>
      new Promise((resolve) => {
        const giveUp = timers.set(resolve, FRESHEN_WAIT_MS);
        void readUnlessRecent(root).then(() => {
          timers.clear(giveUp);
          resolve();
        });
      }),
    noteTouched(rowId, agentId, files) {
      if (!tracked.has(rowId)) {
        return;
      }
      const at = clock.now();
      const touchedRoots = new Set<string>();
      for (const { root, path } of files) {
        tracker.touched(root, rowId, agentId, path, at);
        touchedRoots.add(root);
      }
      touchedRoots.forEach((root) => void readRoot(root));
    },
    uncommittedByOthers(rowId, root, askedPaths, match) {
      const state = gitStates.get(root);
      if (state === undefined) {
        return [];
      }
      const isNamedBy = (entry: string, asked: string): boolean => {
        if (match === 'under') {
          return paths.isInside(
            paths.join(root, entry),
            paths.join(root, asked),
          );
        }
        return match === 'pattern'
          ? claimCoversPath({ path: asked }, entry)
          : paths.samePath(entry, asked);
      };
      const found: Touch[] = [];
      for (const asked of askedPaths) {
        for (const entry of state.changed) {
          const touch = isNamedBy(entry, asked)
            ? tracker.latest(root, entry)
            : null;
          if (touch !== null && touch.rowId !== rowId) {
            found.push(touch);
          }
        }
      }
      return found;
    },
    async projectOfClone(root, preferred) {
      const direct = await projectsOf(
        async (rowRootPath) => paths.samePath(rowRootPath, root),
        preferred,
      );
      if (direct.length > 0) {
        return direct[0];
      }
      const origin = await originOf(root);
      if (origin === null) {
        return null;
      }
      const sameOrigin = await projectsOf(
        async (rowRootPath) => (await originOf(rowRootPath)) === origin,
        preferred,
      );
      return sameOrigin[0] ?? null;
    },
    async settled() {
      while (inFlight.size > 0) {
        await Promise.all(inFlight);
      }
    },
    stop() {
      isStopped = true;
      subscriptions.forEach((subscription) => subscription.dispose());
      for (const rootReads of reads.values()) {
        if (rootReads.timer !== null) {
          timers.clear(rootReads.timer);
          rootReads.timer = null;
        }
        rootReads.waiting.forEach((resolve) => resolve());
        rootReads.waiting = [];
      }
    },
  };
}

// A root whose touches were all committed keeps an empty list.
function holdsTouch(
  touchedByRoot: ReadonlyMap<string, readonly Touch[]>,
  root: string,
): boolean {
  return (touchedByRoot.get(root)?.length ?? 0) > 0;
}

// One git read of the clone at `root`; `unpushedPaths` runs only when the
// clone has an upstream. A git failure rejects.
async function readGitFolder(
  git: Pick<
    Git,
    'currentBranch' | 'changedPaths' | 'hasUpstream' | 'unpushedPaths'
  >,
  root: string,
  readAt: number,
): Promise<GitFolderState> {
  const [branch, changed, upstream] = await Promise.all([
    git.currentBranch(root),
    git.changedPaths(root, '.'),
    git.hasUpstream(root),
  ]);
  const unpushed = upstream ? await git.unpushedPaths(root, '.') : null;
  return { root, branch, changed, unpushed, readAt };
}
