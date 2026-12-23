import type { Paths } from '../../../contracts/paths';
import { compareText } from '../../../shared/key-hints';
import type { ChatSessionInfo } from '../../chat/contract';
import {
  type RowActivitySource,
  rowNeedsYou,
  topActivity,
} from '../../sessions/contract';
import type { PoolClone, PoolSnapshot } from '../../unity-pool/contract';
import { isBusy, type SessionFlow } from '../../workflow/contract';
import type {
  BoardClone,
  BoardFile,
  BoardRow,
  BoardState,
  Claim,
} from '../contract';

export const MAX_LISTED_PATHS = 200;

export const ENDED_SESSION_TITLE = 'an ended session';

const ATTENTION_ORDER: readonly BoardState[] = [
  'needs you',
  'waiting',
  'working',
  'idle',
  'connected',
  'done',
  'gone',
];

// A live session. `root` is the top folder of the session's clone: the pool
// clone its lease names, else the clone holding `folder`, as `Git.topLevel`
// returns it; `hostSessionId` the harness's session id;
// `marked` its sessions row's mark, false with no row; `closed` true once
// its row closed while the session lives on.
export interface BoardSession {
  readonly rowId: string;
  readonly title: string;
  readonly project: string | null;
  readonly harness: string | null;
  readonly folder: string | null;
  readonly root: string | null;
  readonly hostSessionId: string | null;
  readonly marked: boolean;
  readonly closed: boolean;
}

// One git read of a clone. `changed` and `unpushed` are `/`-separated below
// `root`; `unpushed` is null with no upstream. `readAt` is the clock read
// before the git calls ran.
export interface GitFolderState {
  readonly root: string;
  readonly branch: string | null;
  readonly changed: readonly string[];
  readonly unpushed: readonly string[] | null;
  readonly readAt: number;
}

// The newest write of a file by a session's agent; `path` is `/`-separated
// below the root of the clone it was written in.
export interface Touch {
  readonly path: string;
  readonly rowId: string;
  readonly agentId: string;
  readonly at: number;
}

// Everything the rows are built from, gathered by the caller. `chat`, `flows`
// and `activities` are keyed by row id, `git` and `touches` by root, and
// `touches` holds one touch per file. `stageFinishes` is true for a flow whose
// stage finishes its workflow's run. `managers` maps each worker's row id to
// its manager's title.
export interface BoardInputs {
  readonly now: number;
  readonly sessions: readonly BoardSession[];
  readonly chat: ReadonlyMap<string, ChatSessionInfo>;
  readonly flows: ReadonlyMap<string, SessionFlow>;
  stageFinishes(flow: SessionFlow): boolean;
  readonly activities: ReadonlyMap<string, readonly RowActivitySource[]>;
  readonly pools: PoolSnapshot | null;
  readonly git: ReadonlyMap<string, GitFolderState>;
  readonly claims: readonly Claim[];
  readonly touches: ReadonlyMap<string, readonly Touch[]>;
  readonly managers: ReadonlyMap<string, string>;
}

type BoardPaths = Pick<Paths, 'samePath' | 'segmentsBelow'>;

// One row per session, in attention order: by state, then by project, then by
// title. A row's claims are its live claims at `inputs.now`.
export function buildBoardRows(
  inputs: BoardInputs,
  paths: BoardPaths,
): BoardRow[] {
  const titlesByRowId = new Map(
    inputs.sessions.map((session) => [session.rowId, session.title]),
  );
  return inputs.sessions
    .map((session) => buildRow(session, inputs, titlesByRowId, paths))
    .toSorted(compareAttention);
}

function compareAttention(a: BoardRow, b: BoardRow): number {
  return (
    ATTENTION_ORDER.indexOf(a.state) - ATTENTION_ORDER.indexOf(b.state) ||
    compareText(a.project ?? '', b.project ?? '') ||
    compareText(a.title, b.title)
  );
}

function buildRow(
  session: BoardSession,
  inputs: BoardInputs,
  titlesByRowId: ReadonlyMap<string, string>,
  paths: BoardPaths,
): BoardRow {
  const chat = inputs.chat.get(session.rowId);
  const flow = inputs.flows.get(session.rowId);
  const root = session.root;
  const git = root === null ? undefined : inputs.git.get(root);
  const changed = git === undefined ? null : firstListed(git.changed);
  const unpushed =
    git === undefined || git.unpushed === null
      ? null
      : firstListed(git.unpushed);
  return {
    rowId: session.rowId,
    title: session.title,
    project: session.project,
    harness: session.harness,
    state: boardState(session, chat, flow, inputs),
    step: flow?.stage ?? null,
    folder: session.folder,
    branch: git?.branch ?? chat?.branch ?? null,
    clone: boardClone(session, inputs.pools, paths),
    uncommitted:
      changed === null || root === null
        ? []
        : attributedFiles(
            changed.listed,
            inputs.touches.get(root) ?? [],
            titlesByRowId,
            paths,
          ),
    uncommittedMore: changed?.more ?? 0,
    unpushedPaths: unpushed?.listed ?? null,
    unpushedMore: unpushed?.more ?? 0,
    claims: inputs.claims.filter(
      (claim) =>
        claim.holder.rowId === session.rowId && claim.expiresAt > inputs.now,
    ),
    manager: inputs.managers.get(session.rowId) ?? null,
  };
}

function boardState(
  session: BoardSession,
  chat: ChatSessionInfo | undefined,
  flow: SessionFlow | undefined,
  inputs: BoardInputs,
): BoardState {
  if (session.closed) {
    return 'gone';
  }
  if (chat === undefined) {
    return 'connected';
  }
  const activity = topActivity(inputs.activities.get(session.rowId) ?? []);
  if (rowNeedsYou(activity, session.marked)) {
    return 'needs you';
  }
  if (chat.activity === 'waiting') {
    return 'waiting';
  }
  const isFlowBusy = flow !== undefined && isBusy(flow);
  if (chat.activity === 'working' || chat.background > 0 || isFlowBusy) {
    return 'working';
  }
  if (flow !== undefined && inputs.stageFinishes(flow)) {
    return 'done';
  }
  return 'idle';
}

function boardClone(
  session: BoardSession,
  pools: PoolSnapshot | null,
  paths: BoardPaths,
): BoardClone | null {
  const root = session.root;
  if (root === null || pools === null) {
    return null;
  }
  for (const pool of pools.pools) {
    // The lease matches first, since its path may name the root through a symlink.
    const clone =
      pool.clones.find((candidate) =>
        isLeasedBy(candidate, session.rowId, session.hostSessionId),
      ) ??
      pool.clones.find((candidate) => paths.samePath(candidate.path, root));
    if (clone !== undefined) {
      return {
        pool: pool.pool,
        number: clone.number,
        holder: cloneHolder(clone, session),
      };
    }
  }
  return null;
}

function cloneHolder(
  clone: PoolClone,
  session: BoardSession,
): BoardClone['holder'] {
  const claim = clone.claim;
  if (claim === null) {
    return 'none';
  }
  if (claim.kind === 'hold') {
    return 'user';
  }
  return isLeasedBy(clone, session.rowId, session.hostSessionId)
    ? 'this'
    : 'other';
}

// A lease with `row` null is a terminal session's, matched by its host
// session id.
function isLeasedBy(
  clone: PoolClone,
  rowId: string,
  hostSessionId: string | null,
): boolean {
  const claim = clone.claim;
  if (claim === null || claim.kind === 'hold') {
    return false;
  }
  const isThisHostSession =
    claim.session !== null && claim.session === hostSessionId;
  return claim.row === rowId || isThisHostSession;
}

// The path of the pool clone the session's lease names; null with no lease.
export function leasedClonePath(
  pools: PoolSnapshot | null,
  rowId: string,
  hostSessionId: string | null,
): string | null {
  for (const pool of pools?.pools ?? []) {
    const clone = pool.clones.find((candidate) =>
      isLeasedBy(candidate, rowId, hostSessionId),
    );
    if (clone !== undefined) {
      return clone.path;
    }
  }
  return null;
}

function firstListed(paths: readonly string[]): {
  listed: string[];
  more: number;
} {
  const sorted = [...paths].toSorted(compareText);
  return {
    listed: sorted.slice(0, MAX_LISTED_PATHS),
    more: Math.max(0, sorted.length - MAX_LISTED_PATHS),
  };
}

function attributedFiles(
  changed: readonly string[],
  touches: readonly Touch[],
  titlesByRowId: ReadonlyMap<string, string>,
  paths: BoardPaths,
): BoardFile[] {
  return changed.map((path) => {
    const touch = touches.find((candidate) =>
      paths.samePath(candidate.path, path),
    );
    if (touch === undefined) {
      return { path, byRowId: null, by: null };
    }
    return {
      path,
      byRowId: touch.rowId,
      by: titlesByRowId.get(touch.rowId) ?? ENDED_SESSION_TITLE,
    };
  });
}

// The newest touch of each file for the app run, in memory, kept by the root
// of the clone it was written in. Paths compare with `samePath`.
export interface TouchTracker {
  // Keeps the touch of `path`, `/`-separated below `root`, unless the file's
  // kept touch is newer; an equal `at` replaces it.
  touched(
    root: string,
    rowId: string,
    agentId: string,
    path: string,
    at: number,
  ): void;
  // Each root's touches, ordered by `at`, then by the call that stored them.
  byRoot(): ReadonlyMap<string, readonly Touch[]>;
  latest(root: string, path: string): Touch | null;
  // Drops the touches the read shows committed: under its root, made at or
  // before its `readAt`, of a file it does not list as changed.
  forgetCommitted(state: GitFolderState): void;
}

export function createTouchTracker(
  paths: Pick<Paths, 'samePath'>,
): TouchTracker {
  // Root → its touches, in the order of the calls that stored them.
  const stored = new Map<string, Touch[]>();

  const indexOf = (touches: readonly Touch[], path: string): number =>
    touches.findIndex((touch) => paths.samePath(touch.path, path));

  return {
    touched(root, rowId, agentId, path, at) {
      const touches = stored.get(root) ?? [];
      const index = indexOf(touches, path);
      if (index !== -1) {
        if (touches[index].at > at) {
          return;
        }
        touches.splice(index, 1);
      }
      touches.push({ path, rowId, agentId, at });
      stored.set(root, touches);
    },
    byRoot() {
      return new Map(
        [...stored].map(([root, touches]) => [
          root,
          [...touches].toSorted((a, b) => a.at - b.at),
        ]),
      );
    },
    latest(root, path) {
      const touches = stored.get(root) ?? [];
      const index = indexOf(touches, path);
      return index === -1 ? null : touches[index];
    },
    forgetCommitted(state) {
      const touches = stored.get(state.root);
      if (touches === undefined) {
        return;
      }
      const kept = touches.filter((touch) => {
        const isReadByThisState = touch.at <= state.readAt;
        const isChanged = state.changed.some((entry) =>
          paths.samePath(entry, touch.path),
        );
        return !isReadByThisState || isChanged;
      });
      stored.set(state.root, kept);
    },
  };
}
