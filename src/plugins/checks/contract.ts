import type { DiffStat, GitPushedCommit } from '../../contracts/git';
import type { DependencyKey } from '../../contracts/plugin';

export type CheckStateKind = 'passed' | 'failed' | 'stale' | 'none';

// One check kind in one root, with its last run there; `command` and `at` are
// null for `none`. `paths`: the root's paths changed since its `base` that
// match the kind's `paths`, in git order; [] for a kind with no `paths`.
export interface CheckState {
  kind: string;
  root: string;
  state: CheckStateKind;
  command: string | null;
  at: number | null;
  paths: string[];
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

export interface ChecksMainExports {
  // `since`: root → the HEAD the caller last saw; commits are read from there
  // (from `base` for a root it lacks). Waits for the session's check runs
  // still being recorded; never rejects.
  factsOf(
    sessionId: string,
    since: ReadonlyMap<string, string>,
  ): Promise<SessionFacts>;
}

export const checksMainKey: DependencyKey<ChecksMainExports, 'main', 'checks'> =
  { id: 'checks', process: 'main' };
