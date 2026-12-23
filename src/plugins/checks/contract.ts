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

// A commit the session made, or one named to `commitsOf`.
export interface SessionCommit {
  sha: string; // as it was made (or named, when no clone holds it)
  latestSha: string; // its newest copy, when it was rewritten; else `sha`
  subject: string | null; // null when it could not be read
  branch: string | null; // the branch it was made on; null when unknown
  repo: string | null; // the top folder of the checkout it was made in, or a named one was found in; null when no known clone holds it
  // pushed: on a remote, itself or its newest copy. unpushed: only local refs hold it.
  // lost: no ref holds it or a copy. unknown: no known clone holds the sha.
  state: 'pushed' | 'unpushed' | 'lost' | 'unknown';
}

export interface SessionCommits {
  commits: SessionCommit[]; // recorded ones first, then the named ones not among them by sha or latestSha
  unread: string[]; // one plain sentence per reason some of them are not known
}

export interface ChecksMainExports {
  // Waits for the session's running Bash calls that run a commit command, those there when it is asked, and for its
  // commits still being recorded. `named`: full or short shas. Rejects when git cannot be read. A commit once judged
  // pushed stays pushed.
  commitsOf(
    sessionId: string,
    named: readonly string[],
  ): Promise<SessionCommits>;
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
