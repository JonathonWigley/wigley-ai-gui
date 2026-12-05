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
import type { BoardRow, Claim } from '../contract';
import {
  type BoardSession,
  buildBoardRows,
  createTouchTracker,
  type GitFolderState,
  type Touch,
} from './board-rows';

// The shortest time between the starts of two git reads of one clone.
export const GIT_READ_WINDOW_MS = 2_000;

// What the board shows of a live session beside its folder, read at each
// build: `marked` is its sessions row's mark, false with no row; `closed` true
// once its row closed while the session lives on.
export interface BoardSessionFacts {
  readonly harness: string | null;
  readonly hostSessionId: string | null;
  readonly marked: boolean;
  readonly closed: boolean;
}

// `title` and `project` follow the session's title rule and its project;
// `chat` is chat's session slot and `activities` sessions' activity slot, both
// keyed by row id; `workers` is `managers.state`'s worker → manager map;
// `claims` the live claims of every project. `onAgentEvent` hears chat's
// agent events, replayed ones included; `onRowChanged` hears a row's turn
// ending and each change of its chat state.
export interface BoardFeedDeps {
  readonly git: Pick<
    Git,
    | 'topLevel'
    | 'currentBranch'
    | 'changedPaths'
    | 'hasUpstream'
    | 'unpushedPaths'
  >;
  readonly paths: Pick<
    Paths,
    'samePath' | 'segmentsBelow' | 'isInside' | 'join'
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
  onAgentEvent(listener: (event: ChatAgentEvent) => void): Disposable;
  onRowChanged(listener: (rowId: string) => void): Disposable;
}

// The board's rows over the tracked sessions. A tracked row's root is its
// folder's `Git.topLevel`, read once. Each root's git state is read on the
// row's file writes, turn ends and chat state changes, `noteTouched` and
// `refresh`: at most one read starts per root per GIT_READ_WINDOW_MS, one at
// a time, later asks waiting for the next. Touches are kept `/`-separated below
// the writing row's root; a write outside it is dropped.
export interface BoardFeed {
  track(rowId: string, folder: string | null): void;
  untrack(rowId: string): void;
  // The tracked rows of `project`, every project's for null, in attention
  // order, from the last git reads and claim read; never waits.
  rows(project: string | null): BoardRow[];
  // Reads the claims, and the git state of the roots of `project`'s rows
  // (every root for null); resolves once each root had a read that started at
  // or after the call. Never rejects.
  refresh(project: string | null): Promise<void>;
  // Records the agent's write now of each path, `/`-separated below the
  // row's root.
  noteTouched(rowId: string, agentId: string, paths: readonly string[]): void;
  // The newest touches, by rows other than `rowId`, of the changed files of
  // the row root's last git read that are `paths` (`/`-separated below that
  // root), or below them with `under`.
  uncommittedByOthers(
    rowId: string,
    paths: readonly string[],
    under: boolean,
  ): readonly Touch[];
  // Resolves once every read started so far has settled.
  settled(): Promise<void>;
  // Clears the window timers, stops hearing events and resolves every
  // pending `refresh`.
  stop(): void;
}

// The git reads of one root.
interface RootReads {
  lastStartAt: number | null;
  isReading: boolean;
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
  // Row id → its root; absent while `topLevel` runs.
  const roots = new Map<string, string | null>();
  // Row id → the touches heard while its root was unknown, applied once known.
  const pendingTouches = new Map<string, ((root: string) => void)[]>();
  const gitStates = new Map<string, GitFolderState>();
  const reads = new Map<string, RootReads>();
  const inFlight = new Set<Promise<unknown>>();
  let claims: readonly Claim[] = [];
  let isStopped = false;

  const keepUntilSettled = (work: Promise<unknown>): void => {
    inFlight.add(work);
    void work.finally(() => inFlight.delete(work));
  };

  const trackedRoots = (): Set<string> => {
    const found = new Set<string>();
    for (const root of roots.values()) {
      if (root !== null) {
        found.add(root);
      }
    }
    return found;
  };

  const rootsOf = (project: string | null): Set<string> => {
    const found = new Set<string>();
    for (const [rowId, root] of roots) {
      const isInProject = project === null || deps.project(rowId) === project;
      if (root !== null && isInProject) {
        found.add(root);
      }
    }
    return found;
  };

  const afterRead = (state: GitFolderState): void => {
    gitStates.set(state.root, state);
    tracker.forgetCommitted(state, trackedRoots());
  };

  const readsOf = (root: string): RootReads => {
    let rootReads = reads.get(root);
    if (rootReads === undefined) {
      rootReads = {
        lastStartAt: null,
        isReading: false,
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
    rootReads.isReading = true;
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
        rootReads.isReading = false;
        for (const resolve of waiters) {
          resolve();
        }
        startWhenDue(root, rootReads);
      });
    keepUntilSettled(read);
  };

  // Starts the root's next read for its waiting asks, now or at the end of
  // the window, once no read runs.
  function startWhenDue(root: string, rootReads: RootReads): void {
    const isIdle = !rootReads.isReading && rootReads.timer === null;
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

  const readRowRoot = (rowId: string): void => {
    const root = roots.get(rowId);
    if (root !== undefined && root !== null) {
      void readRoot(root);
    }
  };

  const readClaims = (): Promise<void> => {
    const read = deps.claims().then(
      (live) => {
        if (!isStopped) {
          claims = live;
        }
      },
      (error: unknown) =>
        log(`board claims read failed: ${errorText(error)}`),
    );
    keepUntilSettled(read);
    return read;
  };

  // Runs `touch` with the row's root once it is known; drops it for a row in
  // no clone or not tracked.
  const withRoot = (rowId: string, touch: (root: string) => void): void => {
    if (!tracked.has(rowId)) {
      return;
    }
    const root = roots.get(rowId);
    if (root === undefined) {
      pendingTouches.set(rowId, [...(pendingTouches.get(rowId) ?? []), touch]);
      return;
    }
    if (root !== null) {
      touch(root);
      void readRoot(root);
    }
  };

  const heardAgentEvent = ({ sessionId, event }: ChatAgentEvent): void => {
    if (event.type !== 'fileWritten') {
      return;
    }
    withRoot(sessionId, (root) => {
      const segments = paths.segmentsBelow(event.path, root);
      if (segments !== null && segments.length > 0) {
        tracker.touched(
          root,
          sessionId,
          event.agentId,
          segments.join('/'),
          event.at,
        );
      }
    });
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
        root: roots.get(rowId) ?? null,
        hostSessionId: facts.hostSessionId,
        marked: facts.marked,
        closed: facts.closed,
      };
    });

  const subscriptions = [
    deps.onAgentEvent(heardAgentEvent),
    deps.onRowChanged((rowId) => {
      if (tracked.has(rowId)) {
        readRowRoot(rowId);
      }
    }),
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
        const touches = pendingTouches.get(rowId) ?? [];
        pendingTouches.delete(rowId);
        if (root !== null) {
          touches.forEach((touch) => touch(root));
          void readRoot(root);
        }
      });
      keepUntilSettled(settledRoot);
    },
    untrack(rowId) {
      tracked.delete(rowId);
      roots.delete(rowId);
      pendingTouches.delete(rowId);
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
    async refresh(project) {
      if (isStopped) {
        return;
      }
      await Promise.all([readClaims(), ...[...rootsOf(project)].map(readRoot)]);
    },
    noteTouched(rowId, agentId, touchedPaths) {
      const at = clock.now();
      withRoot(rowId, (root) => {
        for (const path of touchedPaths) {
          tracker.touched(root, rowId, agentId, path, at);
        }
      });
    },
    uncommittedByOthers(rowId, askedPaths, under) {
      const root = roots.get(rowId) ?? null;
      const state = root === null ? undefined : gitStates.get(root);
      if (root === null || state === undefined) {
        return [];
      }
      const found: Touch[] = [];
      for (const asked of askedPaths) {
        const folder = paths.join(root, asked);
        for (const entry of state.changed) {
          const counts = under
            ? paths.isInside(paths.join(root, entry), folder)
            : paths.samePath(entry, asked);
          const touch = counts ? tracker.latest(root, entry) : null;
          if (touch !== null && touch.rowId !== rowId) {
            found.push(touch);
          }
        }
      }
      return found;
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
