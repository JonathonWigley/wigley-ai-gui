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
// are then null or [].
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

// The gate's outcome lives here, not in managers, so the mailbox contract can
// import it without a cycle.
export interface GateOutcome {
  nudges: number;
  letThrough: boolean;
  missing: string[];
}
