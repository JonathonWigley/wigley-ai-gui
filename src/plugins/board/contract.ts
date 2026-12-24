import type { DependencyKey } from '../../contracts/plugin';

// A session's state on the board, in attention order: `needs you` is the side
// bar's own Needs you rule; `connected` a session chat holds no state for (a
// terminal or Codex session); `gone` a row the user closed whose session has
// not ended.
export type BoardState =
  | 'needs you'
  | 'waiting'
  | 'working'
  | 'idle'
  | 'done'
  | 'connected'
  | 'gone';

// The unity-pool clone a session works in, and who holds it: `this` the
// session, `other` another session, `user` a hold, `none` no claim.
export interface BoardClone {
  readonly pool: string;
  readonly number: number;
  readonly holder: 'this' | 'other' | 'user' | 'none';
}

// A changed file of the session's clone, `/`-separated below its top folder,
// with the session whose agent last wrote it; both null when no session did.
// `by` is that session's title, `an ended session` for one no longer live.
export interface BoardFile {
  readonly path: string;
  readonly byRowId: string | null;
  readonly by: string | null;
}

// What a claim holds: a repo-relative, `/`-separated path glob (`*` inside one
// segment, `?` one character other than `/`, `**` as a whole segment any
// number of segments), a branch, or a named resource.
export type ClaimTarget =
  | { readonly path: string }
  | { readonly branch: string }
  | { readonly resource: string };

export const BRANCH_PREFIX = 'branch:';
export const RESOURCE_PREFIX = 'resource:';

export function claimTargetText(target: ClaimTarget): string {
  if ('branch' in target) {
    return `${BRANCH_PREFIX}${target.branch}`;
  }
  if ('resource' in target) {
    return `${RESOURCE_PREFIX}${target.resource}`;
  }
  return target.path;
}

// The session row and the agent that claimed; `agentId` null for the main
// agent.
export interface ClaimHolder {
  readonly rowId: string;
  readonly agentId: string | null;
}

// `project` is the holder's project at claim time; `expiresAt` epoch ms, the
// claim gone from every read from then on.
export interface Claim {
  readonly id: string;
  readonly project: string;
  readonly holder: ClaimHolder;
  readonly target: ClaimTarget;
  readonly reason: string;
  readonly expiresAt: number;
}

// `uncommitted` and `unpushedPaths` list their first 200 files; `unpushedPaths` is null with no upstream.
export interface BoardRow {
  readonly rowId: string;
  readonly title: string;
  readonly project: string | null;
  readonly harness: string | null;
  readonly state: BoardState;
  readonly step: string | null;
  readonly folder: string | null;
  readonly branch: string | null;
  readonly clone: BoardClone | null;
  readonly uncommitted: readonly BoardFile[];
  readonly uncommittedMore: number;
  readonly unpushedPaths: readonly string[] | null;
  readonly unpushedMore: number;
  readonly claims: readonly Claim[];
  readonly manager: string | null;
}

export interface BoardLock {
  readonly resource: string;
  readonly holderRowId: string | null;
  readonly holder: string;
  readonly owner: string | null;
  readonly since: number | null;
  readonly pid: number | null;
  readonly command: string | null;
}

export interface BoardMainExports {
  // The live sessions of `project`, every project's for null, in attention
  // order, from the board's last git and claim reads; it never waits. Git
  // facts of a clone no session wrote in may be missing or old.
  rows(project: string | null): readonly BoardRow[];
  locks(): readonly BoardLock[];
}

export const boardMainKey: DependencyKey<BoardMainExports, 'main', 'board'> = {
  id: 'board',
  process: 'main',
};

// The hook names `agent-plugin/scripts/board/hook.py` calls before and after a
// tool.
export const BOARD_HOOK_PRE = 'board.pre';
export const BOARD_HOOK_POST = 'board.post';

// The hook script's request: the paths an edit, write or commit touches, as
// the tool named them, and the calling agent, null for the main agent.
export interface BoardHookRequest {
  readonly tool: 'edit' | 'write' | 'commit';
  readonly paths: readonly string[];
  readonly agentId: string | null;
  readonly cwd: string;
}
