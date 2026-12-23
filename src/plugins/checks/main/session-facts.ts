import type {
  CheckCommand,
  ChecksContribution,
  TestFiles,
} from '../../../contracts/contributions';
import type { Files } from '../../../contracts/files';
import type { Git, GitChange, GitPushedCommit } from '../../../contracts/git';
import { errorText } from '../../../shared/error-text';
import { matchesGlob } from '../../../shared/path-glob';
import type {
  CheckState,
  CheckStateKind,
  ChecksMainExports,
  RootFacts,
} from '../contract';
import type {
  CheckRun,
  CheckRuns,
  SessionRoot,
  UncountedCheckRun,
} from './check-runs';
import { codeLinesOf, syntaxOf } from './code-text';

export interface SessionFactsDeps {
  git: Pick<
    Git,
    | 'worktreeContentId'
    | 'resolveCommit'
    | 'currentBranch'
    | 'originRepoName'
    | 'defaultRemoteBranch'
    | 'mergeBase'
    | 'emptyTree'
    | 'diffStat'
    | 'changes'
    | 'addedLines'
    | 'fileAt'
    | 'commitsBetween'
    | 'isAncestor'
  >;
  files: Pick<Files, 'stat'>;
  runs: Pick<CheckRuns, 'recorded'>;
  // The installed plugins' checks, read on each `factsOf`.
  checks(): ChecksContribution;
}

type FactsGit = SessionFactsDeps['git'];

// Answers `factsOf` from the session's recorded roots and runs, each root read
// from git as it is now. A root's `base` is the merge base of HEAD with the
// clone's default remote branch, else the HEAD first read there in this
// session, else, when that HEAD was unborn, the empty tree. A linked worktree
// whose folder is gone reads its commits in its main clone, from the last
// live read the runs kept (`readRoot`). A check command or test files entry
// applies to a root when it has no `repo` or the root's origin repo name is
// its `repo`.
export function createSessionFacts(
  deps: SessionFactsDeps,
): Pick<ChecksMainExports, 'factsOf'> {
  return {
    async factsOf(sessionId, since) {
      const { roots, runs, uncounted } = await deps.runs.recorded(sessionId);
      const checks = deps.checks();
      const read = await Promise.all(
        roots.map((root) =>
          readRoot(
            deps,
            root,
            runs.filter((run) => run.root === root.root),
            uncounted.filter((run) => run.root === root.root),
            since,
            checks,
          ),
        ),
      );
      return {
        roots: read.map(({ facts }) => facts),
        checks: read.flatMap(({ states }) => states),
      };
    },
  };
}

// One root's facts and check states; a read that rejects gives the root
// `unknown` and no check states, unless the root is a removed linked worktree
// whose main clone answers (`failedRootFacts`). A commit made in the same
// Bash call that removes the worktree and deletes its branch is on no ref, so
// it is not read.
async function readRoot(
  deps: Pick<SessionFactsDeps, 'git' | 'files'>,
  sessionRoot: SessionRoot,
  runs: readonly CheckRun[],
  uncounted: readonly UncountedCheckRun[],
  since: ReadonlyMap<string, string>,
  checks: ChecksContribution,
): Promise<{ facts: RootFacts; states: CheckState[] }> {
  const { git } = deps;
  const { root, firstHead } = sessionRoot;
  try {
    const [contentId, head, branch, repo] = await Promise.all([
      git.worktreeContentId(root),
      git.resolveCommit(root, 'HEAD'),
      git.currentBranch(root),
      git.originRepoName(root),
    ]);
    const base = await baseOf(git, root, firstHead, 'HEAD');
    const changes = await git.changes(root, base.sha, contentId);
    const testFiles = checks.testFiles.filter((entry) =>
      appliesTo(entry, repo),
    );
    const commands = checks.commands.filter((entry) => appliesTo(entry, repo));
    const [diff, skippedTests, commits, states] = await Promise.all([
      git.diffStat(root, base.sha, contentId),
      skippedTestsOf(git, root, base.sha, contentId, changes, testFiles),
      head === null ? [] : commitsOf(git, root, since.get(root), base, 'HEAD'),
      checkStatesOf(git, root, contentId, changes, commands, runs, uncounted),
    ]);
    const facts: RootFacts = {
      root,
      branch,
      head,
      base: base.sha,
      contentId,
      diff,
      deletedTests: deletedTestsOf(changes, testFiles),
      skippedTests,
      commits,
      unknown: null,
    };
    return { facts, states };
  } catch (error) {
    return {
      facts: await failedRootFacts(
        deps,
        sessionRoot,
        since.get(root),
        errorText(error),
      ),
      states: [],
    };
  }
}

// True only when nothing is at `root`; a stat that fails tells nothing. A git
// exit code cannot tell: git exits 128 for a missing folder and other faults.
async function isFolderGone(
  files: SessionFactsDeps['files'],
  root: string,
): Promise<boolean> {
  try {
    return (await files.stat(root)) === null;
  } catch {
    return false;
  }
}

// The facts of a root whose read rejected with `reason`: `unknown`, unless
// its folder is gone and the runs kept a main clone and a last HEAD for it, a
// linked worktree removed. Then its commits are read in the main clone, which
// shares the worktree's objects and refs, and it has no content, diff or
// check states; a main clone read that rejects leaves it `unknown`, naming
// the main clone.
async function failedRootFacts(
  { git, files }: Pick<SessionFactsDeps, 'git' | 'files'>,
  { root, firstHead, mainClone, lastHead, lastBranch }: SessionRoot,
  since: string | undefined,
  reason: string,
): Promise<RootFacts> {
  if (
    mainClone === null ||
    lastHead === null ||
    !(await isFolderGone(files, root))
  ) {
    return unknownRoot(root, reason);
  }
  try {
    const head = await removedTipOf(git, mainClone, lastHead, lastBranch);
    const base = await baseOf(git, mainClone, firstHead, head);
    return {
      root,
      branch: lastBranch,
      head,
      base: base.sha,
      contentId: null,
      diff: null,
      deletedTests: [],
      skippedTests: [],
      commits: await commitsOf(git, mainClone, since, base, head),
      unknown: null,
    };
  } catch (error) {
    return unknownRoot(
      root,
      `${reason}; main clone ${mainClone} not read: ${errorText(error)}`,
    );
  }
}

// The branch's tip when the branch still holds `lastHead`, which finds a
// commit made after the last live read; else `lastHead`.
async function removedTipOf(
  git: FactsGit,
  mainClone: string,
  lastHead: string,
  lastBranch: string | null,
): Promise<string> {
  const branchTip =
    lastBranch === null
      ? null
      : await git.resolveCommit(mainClone, `refs/heads/${lastBranch}`);
  const holdsLastHead =
    branchTip !== null &&
    (await git.isAncestor(mainClone, lastHead, branchTip));
  return holdsLastHead ? branchTip : lastHead;
}

// A root's base: `isCommit` false for the empty tree.
interface Base {
  sha: string;
  isCommit: boolean;
}

async function baseOf(
  git: FactsGit,
  root: string,
  firstHead: string | null,
  head: string,
): Promise<Base> {
  const remoteBranch = await git.defaultRemoteBranch(root);
  const mergeBase =
    remoteBranch === null
      ? null
      : await git.mergeBase(root, head, remoteBranch);
  const commit = mergeBase ?? firstHead;
  return commit === null
    ? { sha: await git.emptyTree(root), isCommit: false }
    : { sha: commit, isCommit: true };
}

// The commits `head` reaches past `since` when it names a commit, else past
// `base`; every commit of `head` when `base` is the empty tree.
async function commitsOf(
  git: FactsGit,
  root: string,
  since: string | undefined,
  base: Base,
  head: string,
): Promise<GitPushedCommit[]> {
  const sinceCommit =
    since === undefined ? null : await git.resolveCommit(root, since);
  const baseCommit = base.isCommit ? base.sha : null;
  return git.commitsBetween(root, sinceCommit ?? baseCommit, head);
}

function appliesTo(
  entry: CheckCommand | TestFiles,
  repo: string | null,
): boolean {
  return entry.repo === undefined || entry.repo === repo;
}

// Each changed test file that was deleted, and each renamed to a path no test
// files glob matches, by its old path.
function deletedTestsOf(
  changes: readonly GitChange[],
  testFiles: readonly TestFiles[],
): string[] {
  const deleted: string[] = [];
  for (const { status, path, from } of changes) {
    if (status === 'deleted' && isTestFile(testFiles, path)) {
      deleted.push(path);
    }
    if (
      status === 'renamed' &&
      from !== null &&
      isTestFile(testFiles, from) &&
      !isTestFile(testFiles, path)
    ) {
      deleted.push(from);
    }
  }
  return deleted;
}

const WORD_CHARACTER = /[\w$]/;

function holdsMarker(text: string, marker: string): boolean {
  const startsWithWord = WORD_CHARACTER.test(marker.charAt(0));
  let at = text.indexOf(marker);
  while (at !== -1) {
    const continuesAWord =
      startsWithWord && WORD_CHARACTER.test(text.charAt(at - 1));
    if (!continuesAWord) {
      return true;
    }
    at = text.indexOf(marker, at + 1);
  }
  return false;
}

// Each line added to a test file that holds a skip marker of a test files
// entry matching that file, as `path:line`. In a file whose syntax
// `code-text.ts` knows, a marker counts only in the line's code text, read
// from the whole file at `contentId`, so a marker inside a string literal or
// a comment is no skipped test; in any other file, or one that does not read,
// it counts anywhere on the line.
async function skippedTestsOf(
  git: FactsGit,
  root: string,
  base: string,
  contentId: string,
  changes: readonly GitChange[],
  testFiles: readonly TestFiles[],
): Promise<string[]> {
  const changedTests = changes
    .filter(
      ({ status, path }) => status !== 'deleted' && isTestFile(testFiles, path),
    )
    .map(({ path }) => path);
  const added = await git.addedLines(root, base, contentId, changedTests);
  const markersOf = (path: string) =>
    testFiles
      .filter(({ files }) => matchesAny(files, path))
      .flatMap(({ skipMarkers }) => skipMarkers);
  const marked = added.filter(({ path, text }) =>
    markersOf(path).some((marker) => holdsMarker(text, marker)),
  );
  // Each file a marked line is in, read once, as its code lines; null for a
  // file with no known syntax or none at `contentId`.
  const codeLines = new Map<string, Promise<string[] | null>>();
  const codeLinesIn = (path: string) => {
    let lines = codeLines.get(path);
    if (lines === undefined) {
      const syntax = syntaxOf(path);
      lines =
        syntax === null
          ? Promise.resolve(null)
          : git
              .fileAt(root, contentId, path)
              .then((text) =>
                text === null ? null : codeLinesOf(text, syntax),
              );
      codeLines.set(path, lines);
    }
    return lines;
  };
  const skipped = await Promise.all(
    marked.map(async ({ path, line, text }) => {
      const code = (await codeLinesIn(path))?.[line - 1] ?? text;
      return markersOf(path).some((marker) => holdsMarker(code, marker))
        ? `${path}:${String(line)}`
        : null;
    }),
  );
  return skipped.filter((entry) => entry !== null);
}

// Each applying kind that is required, or has no `paths` and a failed last
// run, with its state from its last run in the root, the changed paths that
// require it, and its last uncounted run after that.
async function checkStatesOf(
  git: FactsGit,
  root: string,
  contentId: string,
  changes: readonly GitChange[],
  commands: readonly CheckCommand[],
  runs: readonly CheckRun[],
  uncounted: readonly UncountedCheckRun[],
): Promise<CheckState[]> {
  const changedPaths = pathsOf(changes);
  const states: CheckState[] = [];
  for (const [kind, paths] of kindPathsOf(commands)) {
    const last = runs.findLast((run) => run.kind === kind);
    const changedInPaths =
      paths === null
        ? []
        : changedPaths.filter((path) => matchesAny(paths, path));
    const isRequired = changedInPaths.length > 0;
    const isPathlessFailure = paths === null && last?.passed === false;
    if (isRequired || isPathlessFailure) {
      const lastUncounted = uncounted.findLast((run) => run.kind === kind);
      states.push({
        kind,
        root,
        state: await stateOf(git, root, contentId, last, paths),
        command: last?.command ?? null,
        at: last?.at ?? null,
        paths: changedInPaths,
        uncounted:
          lastUncounted === undefined
            ? null
            : {
                command: lastUncounted.command,
                check: lastUncounted.check,
                at: lastUncounted.at,
                reason: lastUncounted.reason,
              },
      });
    }
  }
  return states;
}

// Each kind in first-listed order, with the `paths` of every command of that
// kind; null when none of them names `paths`.
function kindPathsOf(
  commands: readonly CheckCommand[],
): Map<string, string[] | null> {
  const kinds = new Map<string, string[] | null>();
  for (const { kind, paths } of commands) {
    const known = kinds.get(kind) ?? null;
    kinds.set(kind, paths === undefined ? known : [...(known ?? []), ...paths]);
  }
  return kinds;
}

// A passed run stays `passed` while no file its kind's `paths` match changed
// since; a kind with no `paths` needs the same content, and a run whose
// content git cannot read is `stale`.
async function stateOf(
  git: FactsGit,
  root: string,
  contentId: string,
  last: CheckRun | undefined,
  paths: readonly string[] | null,
): Promise<CheckStateKind> {
  if (last === undefined) {
    return 'none';
  }
  if (!last.passed) {
    return 'failed';
  }
  if (last.contentId === contentId) {
    return 'passed';
  }
  if (last.contentId === null || paths === null) {
    return 'stale';
  }
  const changedSince = await changesOrNull(
    git,
    root,
    last.contentId,
    contentId,
  );
  const isStale =
    changedSince === null ||
    pathsOf(changedSince).some((path) => matchesAny(paths, path));
  return isStale ? 'stale' : 'passed';
}

// The changes from `from` to `to`; null when git cannot read them, as when
// `from` was pruned.
async function changesOrNull(
  git: FactsGit,
  root: string,
  from: string,
  to: string,
): Promise<GitChange[] | null> {
  try {
    return await git.changes(root, from, to);
  } catch {
    return null;
  }
}

// Every path a change touched: a rename's old and new paths.
function pathsOf(changes: readonly GitChange[]): string[] {
  return changes.flatMap(({ path, from }) =>
    from === null ? [path] : [path, from],
  );
}

function isTestFile(testFiles: readonly TestFiles[], path: string): boolean {
  return testFiles.some(({ files }) => matchesAny(files, path));
}

function matchesAny(globs: readonly string[], path: string): boolean {
  return globs.some((glob) => matchesGlob(glob, path));
}

function unknownRoot(root: string, reason: string): RootFacts {
  return {
    root,
    branch: null,
    head: null,
    base: null,
    contentId: null,
    diff: null,
    deletedTests: [],
    skippedTests: [],
    commits: [],
    unknown: reason,
  };
}
