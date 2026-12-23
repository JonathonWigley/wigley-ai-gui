import type { DiffStat, GitPushedCommit } from '../../contracts/git';
import type { DependencyKey } from '../../contracts/plugin';

export type CheckStateKind = 'passed' | 'failed' | 'stale' | 'none';

// Why a run of a check command proves nothing: a `|`, `;`, `||` or `&` after
// it hid its exit code, it carried arguments past a `whole` command's words,
// the call ran in the background, or it was piped under pipefail on a line
// that failed, which a segment after it may have failed.
export type UncountedReason =
  | 'exitHidden'
  | 'filtered'
  | 'backgrounded'
  | 'pipeFailed';

// A run of a check command that proved nothing. `check` is the command
// pattern as written: its program and words (`npm test`).
export interface UncountedRun {
  command: string;
  check: string;
  at: number;
  reason: UncountedReason;
}

// One check kind in one root, with its last run there; `command` and `at` are
// null for `none`. `paths`: the root's paths changed since its `base` that
// match the kind's `paths`, in git order; [] for a kind with no `paths`.
// `uncounted`: the kind's last uncounted run in the root, when it came after
// its last counted run there.
export interface CheckState {
  kind: string;
  root: string;
  state: CheckStateKind;
  command: string | null;
  at: number | null;
  paths: string[];
  uncounted: UncountedRun | null;
}

// What git says of one root a session may change, from its `base` to the
// working tree. `unknown` says why the root could not be read; its other facts
// are then null or []. `base` is null only for an unknown root; a known root
// always has one: the merge base, else the first HEAD the session saw, else the
// empty tree's sha for an unborn HEAD.
export interface RootFacts {
  root: string;
  branch: string | null;
  head: string | null;
  base: string | null;
  contentId: string | null;
  diff: DiffStat | null;
  deletedTests: string[];
  skippedTests: string[];
  commits: GitPushedCommit[];
  unknown: string | null;
}

export interface SessionFacts {
  roots: RootFacts[];
  checks: CheckState[];
}

// A commit of the session, or one named to `pushStateOf`, that no remote holds. `sha` is the commit to look for: its local copy when it was rewritten.
export interface UnpushedCommit {
  sha: string;
  subject: string | null; // null when the commit could not be read
  branch: string | null; // the branch it was made on; null when unknown
  // `unpushed`: only local refs hold it or its copy. `lost`: no ref holds it or a copy. `unknown`: a sha no known clone holds, named or printed by the session's commit command.
  reason: 'unpushed' | 'lost' | 'unknown';
}

// `unread`: one plain sentence per reason the session's commits could not all be known. Both are empty when everything
// reached a remote, or there is nothing to judge.
export interface PushState {
  unpushed: UnpushedCommit[];
  unread: string[];
}

export interface ChecksMainExports {
  // Waits for the session's running Bash calls that run a commit command, those there when it is asked, and for its
  // commits still being recorded. `named`: full or short shas. Rejects when git cannot be read. A commit once judged
  // pushed stays pushed.
  pushStateOf(sessionId: string, named: readonly string[]): Promise<PushState>;
  // `since`: root → the HEAD the caller last saw; commits are read from there
  // (from `base` for a root it lacks). Waits for the session's check runs
  // still being recorded; never rejects.
  factsOf(
    sessionId: string,
    since: ReadonlyMap<string, string>,
  ): Promise<SessionFacts>;
}

// The hook name `agent-plugin/scripts/checks/hook.py` calls before a Bash
// call.
export const CHECKS_HOOK_BASH_CALL = 'checks.bashCall';

// The hook script's request: the Bash call and the folder it starts in.
export interface BashCallHookRequest {
  readonly toolUseId: string;
  readonly cwd: string;
}

export const checksMainKey: DependencyKey<ChecksMainExports, 'main', 'checks'> =
  { id: 'checks', process: 'main' };
