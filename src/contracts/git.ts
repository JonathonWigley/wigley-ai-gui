// The diff between two commits: files changed, lines added and removed.
export interface DiffStat {
  files: number;
  added: number;
  removed: number;
}

export interface GitCommit {
  sha: string;
  // Git's folded subject line; empty for a commit with no message.
  subject: string;
  // The committer date in strict ISO 8601 with its offset, as git prints it.
  at: string;
  // The paths the commit touched, from those `log` was asked for.
  paths: string[];
}

// One branch head on a remote.
export interface GitRemoteHead {
  // The branch name, without `refs/heads/`.
  name: string;
  // The full commit sha the head points at.
  sha: string;
}

// One checkout of a clone: the main tree or a linked worktree.
export interface GitWorktree {
  // The checkout's top folder.
  readonly path: string;
  // The branch checked out, without `refs/heads/`; null on a detached HEAD or
  // a bare clone.
  readonly branch: string | null;
  // True for the main tree only.
  readonly isMain: boolean;
}

// One file a diff between two trees changed. A type change (a file turned
// symlink) counts as `modified`.
export interface GitChange {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  // The old path of a rename; null otherwise.
  from: string | null;
}

// One line a diff added, numbered on the new side from 1.
export interface GitAddedLine {
  path: string;
  line: number;
  text: string;
}

// One commit of a range, and whether any remote-tracking branch holds it.
export interface GitPushedCommit {
  sha: string;
  subject: string;
  pushed: boolean;
}

// One commit with its author and both its times.
export interface GitAuthoredCommit {
  sha: string;
  // Git's folded subject line; empty for a commit with no message.
  subject: string;
  // `Name <email>`.
  author: string;
  // Unix seconds; a rebased or cherry-picked copy keeps it.
  authoredAt: number;
  // Unix seconds.
  committedAt: number;
}

// One reflog entry of a checkout's HEAD.
export interface GitHeadMove {
  // The commit HEAD moved to.
  commit: GitAuthoredCommit;
  // The reflog message before its first `: `, such as `commit`,
  // `commit (amend)` or `reset`; the whole message when it has none.
  action: string;
  // Unix seconds of the reflog entry.
  movedAt: number;
}

// One commit some ref reaches. `pushed` when a remote-tracking branch reaches
// it.
export interface GitRefCommit extends GitAuthoredCommit {
  pushed: boolean;
}

// One branch of a clone, local or remote-tracking.
export interface GitBranch {
  // Without `refs/heads/`; a remote branch keeps its remote (`origin/x`).
  name: string;
  // The tip's committer date in strict ISO 8601 with its offset.
  at: string;
  isRemote: boolean;
}

// A clone's git state and the one write the app makes to it. `root` is a
// clone's top folder, as `topLevel` returns it; paths in and out are relative
// to it, `/`-separated. Every method but `topLevel`, `originRepoName`,
// `currentBranch`, `hasUpstream`, `fetch`, `lastFetch`, `remoteHeads` and
// `commitSubject` rejects `git <name> exited <code>: <stderr>` on a failed
// run, but for the exits `mergeBase` and `defaultRemoteBranch` name; every
// method but `fetch`, `lastFetch` and `remoteHeads` rejects when git cannot
// start.
export interface Git {
  // The clone's top folder holding `folder`, a full path; null when `folder`
  // is in no clone.
  topLevel(folder: string): Promise<string | null>;
  // The repo name the origin URL of the clone holding `folder` ends in, without
  // `.git`; null when `folder` is in no clone or the clone has no origin.
  originRepoName(folder: string): Promise<string | null>;
  // The branch checked out in the clone holding `folder`; the short commit on
  // a detached HEAD; null in no clone.
  currentBranch(folder: string): Promise<string | null>;
  // True when the clone at `root` is a linked worktree (`git worktree add`),
  // whose git folder sits inside another clone's.
  isLinkedWorktree(root: string): Promise<boolean>;
  // Every checkout of the clone at `root`, the main tree first, then each
  // linked worktree in `git worktree list` order.
  worktrees(root: string): Promise<GitWorktree[]>;
  // The git folder every checkout of the clone at `root` shares, a full path.
  commonDir(root: string): Promise<string>;
  hasUpstream(root: string): Promise<boolean>;
  // True when the clone at `root` has any remote configured.
  hasRemote(root: string): Promise<boolean>;
  // Files changed from HEAD or untracked, under `pathspec`; a rename names
  // both its paths.
  changedPaths(root: string, pathspec: string): Promise<string[]>;
  // Files HEAD changed since its merge base with the upstream, under
  // `pathspec`.
  unpushedPaths(root: string, pathspec: string): Promise<string[]>;
  // Path → blob id at the upstream, under `pathspec`.
  upstreamBlobs(root: string, pathspec: string): Promise<Map<string, string>>;
  // True when the fetch failed: a non-zero exit, `timeoutMs` passed, or git
  // did not start. Never rejects.
  fetch(root: string, timeoutMs: number): Promise<boolean>;
  // The full commit sha `ref` (a branch, a remote branch such as
  // `origin/main`, a tag or a sha) names; null when it names no commit.
  // Rejects when git fails otherwise, as in a folder that is no longer a clone.
  resolveCommit(root: string, ref: string): Promise<string | null>;
  // True when commit `ancestor` is `descendant` or one of its ancestors.
  // Rejects when either names no commit.
  isAncestor(
    root: string,
    ancestor: string,
    descendant: string,
  ): Promise<boolean>;
  // The modified time of the clone's FETCH_HEAD (ISO); null when never
  // fetched or on any failure. Never rejects.
  lastFetch(root: string): Promise<string | null>;
  // The file's text in `ref`, a commit or a tree; null when that tree does
  // not hold it. Rejects when `ref` names no commit or tree.
  fileAt(root: string, ref: string, path: string): Promise<string | null>;
  // How many commits `to` reaches that `from` does not (`from..to`); 0 when
  // `to` is an ancestor of `from`. Null when either names no commit.
  countCommits(root: string, from: string, to: string): Promise<number | null>;
  // The files changed from `from` to `to`, commits or trees, and the lines
  // added and removed over them; a rename counts as one file, and a binary
  // file as one file with no lines. Null when either names no tree.
  diffStat(root: string, from: string, to: string): Promise<DiffStat | null>;
  // The newest `limit` non-merge commits touching any of `paths`, newest first;
  // `[]` for a path with no history, and for an empty `paths`, running nothing.
  // Rejects when HEAD has no commit yet.
  log(root: string, paths: string[], limit: number): Promise<GitCommit[]>;
  // The oldest non-merge commit whose diff changed how often `text` occurs in
  // `path` (`git log -S`), which is the one that first added it; its `paths` is
  // `[path]`. `text` is matched as a raw substring, newlines included, so the
  // caller passes enough text to be unique in the file: `### Item` also matches
  // a commit that added `### Item two`. History is read at `path` only, with
  // no `--follow`, so a file that was moved or split dates its items at the
  // commit that moved them there. Null when no commit did, and for an empty
  // `text`, running nothing. Rejects when HEAD has no commit yet.
  firstAdded(
    root: string,
    path: string,
    text: string,
  ): Promise<GitCommit | null>;
  // The branch heads on `origin` whose names match `pattern` (a `git ls-remote
  // --heads` pattern, such as `releases/physics-fun/*` or a full branch name),
  // each with its full sha, names without `refs/heads/`, in git's order. The
  // pattern is matched from the start of the name, so `main` does not match
  // `feature/main`. Null when the command fails, times out or git cannot
  // start. Never rejects.
  remoteHeads(root: string, pattern: string): Promise<GitRemoteHead[] | null>;
  // The one-line subject of `sha` in the clone at `root`; null when the clone
  // has no commit by that sha, also null for a `sha` that is not 4 to 40 hex
  // characters (nothing runs) and on any other non-zero exit.
  commitSubject(root: string, sha: string): Promise<string | null>;
  // Every local branch and remote-tracking branch of the clone at `root`,
  // newest tip first; a remote's symbolic `HEAD` is left out. `name` has no
  // `refs/heads/`, and a remote branch keeps its remote (`origin/x`).
  branches(root: string): Promise<GitBranch[]>;
  // The commits on any ref of the clone at `root` but the stash, merges
  // included, whose message (subject or body) matches `pattern`, a
  // case-insensitive extended regular expression; committed after `since`
  // (ISO) when it is not null. Each has `paths` `[]`. `[]` for an empty
  // `pattern`, running nothing.
  commitsMatching(
    root: string,
    pattern: string,
    since: string | null,
  ): Promise<GitCommit[]>;
  // The id of a tree holding the clone's working files as they are now,
  // staged, unstaged and untracked alike, ignored files left out; the same
  // files give the same id. Writes blobs to the object store, never the
  // clone's index or working files, nor a submodule's. A submodule counts by
  // its checked-out commit while its own files match it, else by its own
  // content id, nested submodules included; an uninitialized one counts by the
  // commit the index holds.
  worktreeContentId(root: string): Promise<string>;
  // The id of the empty tree in the object format of the clone at `root`,
  // written to its object store.
  emptyTree(root: string): Promise<string>;
  // The best common ancestor of commits `a` and `b`; null when they share
  // none (exit 1), or when either names no object (exit 128: an unknown ref,
  // an unborn HEAD). Rejects on any other failed run.
  mergeBase(root: string, a: string, b: string): Promise<string | null>;
  // `origin/HEAD`'s target, such as `origin/main`, when it names a commit;
  // else `origin/main` when it names a commit; else null, as for a clone with
  // no origin. A failed `origin/HEAD` read falls through; a failed commit
  // lookup rejects as `resolveCommit` does.
  defaultRemoteBranch(root: string): Promise<string | null>;
  // Every file changed from `from` to `to`, commits or trees, renames found.
  changes(root: string, from: string, to: string): Promise<GitChange[]>;
  // The lines added from `from` to `to`, commits or trees, in the files at
  // `paths` (matched literally), renames not followed; `[]` for an empty
  // `paths`, running nothing.
  addedLines(
    root: string,
    from: string,
    to: string,
    paths: readonly string[],
  ): Promise<GitAddedLine[]>;
  // The commits `to` reaches that `from` does not, merges included, newest
  // first; every commit `to` reaches when `from` is null. `pushed` when a
  // remote-tracking branch reaches the commit.
  commitsBetween(
    root: string,
    from: string | null,
    to: string,
  ): Promise<GitPushedCommit[]>;
  // The newest `limit` entries of the HEAD reflog of the checkout at `root`,
  // newest first; a linked worktree has its own. `[]` when HEAD has no commit
  // yet or no reflog.
  headMoves(root: string, limit: number): Promise<GitHeadMove[]>;
  // Every commit any ref but the stash reaches, committed at or after `since`
  // (unix seconds).
  commitsOnRefs(root: string, since: number): Promise<GitRefCommit[]>;
  // The commit `sha`, full or short, names in the clone at `root`; null when
  // it names no commit there, and for a `sha` that is not 4 to 40 hex
  // characters (nothing runs).
  authoredCommit(root: string, sha: string): Promise<GitAuthoredCommit | null>;
}
