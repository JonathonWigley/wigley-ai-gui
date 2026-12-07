import type {
  CheckCommand,
  ChecksContribution,
  TestFiles,
} from '../../../contracts/contributions';
import type { Git, GitChange } from '../../../contracts/git';
import { errorText } from '../../../shared/error-text';
import { matchesGlob } from '../../../shared/path-glob';
import type {
  CheckState,
  CheckStateKind,
  ChecksMainExports,
  RootFacts,
} from '../contract';
import type { CheckRun, CheckRuns, SessionRoot } from './check-runs';

export interface SessionFactsDeps {
  git: Pick<
    Git,
    | 'worktreeContentId'
    | 'resolveCommit'
    | 'currentBranch'
    | 'originRepoName'
    | 'defaultRemoteBranch'
    | 'mergeBase'
    | 'diffStat'
    | 'changes'
    | 'addedLines'
    | 'commitsBetween'
  >;
  runs: Pick<CheckRuns, 'recorded'>;
  // The installed plugins' checks, read on each `factsOf`.
  checks(): ChecksContribution;
}

type FactsGit = SessionFactsDeps['git'];

// Answers `factsOf` from the session's recorded roots and runs, each root read
// from git as it is now. A root's `base` is the merge base of HEAD with the
// clone's default remote branch, else the HEAD first read there in this
// session. A check command or test files entry applies to a root when it has
// no `repo` or the root's origin repo name is its `repo`.
export function createSessionFacts(deps: SessionFactsDeps): ChecksMainExports {
  return {
    async factsOf(sessionId, since) {
      const { roots, runs } = await deps.runs.recorded(sessionId);
      const checks = deps.checks();
      const read = await Promise.all(
        roots.map((root) =>
          readRoot(
            deps.git,
            root,
            runs.filter((run) => run.root === root.root),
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
// `unknown` and no check states.
async function readRoot(
  git: FactsGit,
  { root, firstHead }: SessionRoot,
  runs: readonly CheckRun[],
  since: ReadonlyMap<string, string>,
  checks: ChecksContribution,
): Promise<{ facts: RootFacts; states: CheckState[] }> {
  try {
    const [contentId, head, branch, repo] = await Promise.all([
      git.worktreeContentId(root),
      git.resolveCommit(root, 'HEAD'),
      git.currentBranch(root),
      git.originRepoName(root),
    ]);
    const base = await baseOf(git, root, firstHead);
    const changes =
      base === null ? [] : await git.changes(root, base, contentId);
    const testFiles = checks.testFiles.filter((entry) =>
      appliesTo(entry, repo),
    );
    const commands = checks.commands.filter((entry) => appliesTo(entry, repo));
    const commitsFrom = since.get(root) ?? base;
    const [diff, skippedTests, commits, states] = await Promise.all([
      base === null ? null : git.diffStat(root, base, contentId),
      base === null
        ? []
        : skippedTestsOf(git, root, base, contentId, changes, testFiles),
      commitsFrom === null || head === null
        ? []
        : git.commitsBetween(root, commitsFrom, 'HEAD'),
      checkStatesOf(git, root, contentId, changes, commands, runs),
    ]);
    const facts: RootFacts = {
      root,
      branch,
      head,
      base,
      contentId,
      diff,
      deletedTests: deletedTestsOf(changes, testFiles),
      skippedTests,
      commits,
      unknown: null,
    };
    return { facts, states };
  } catch (error) {
    return { facts: unknownRoot(root, errorText(error)), states: [] };
  }
}

async function baseOf(
  git: FactsGit,
  root: string,
  firstHead: string | null,
): Promise<string | null> {
  const remoteBranch = await git.defaultRemoteBranch(root);
  return remoteBranch === null
    ? firstHead
    : git.mergeBase(root, 'HEAD', remoteBranch);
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

// Each line added to a test file that holds a skip marker of a test files
// entry matching that file, as `path:line`.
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
  return added
    .filter(({ path, text }) =>
      testFiles
        .filter(({ files }) => matchesAny(files, path))
        .some(({ skipMarkers }) =>
          skipMarkers.some((marker) => text.includes(marker)),
        ),
    )
    .map(({ path, line }) => `${path}:${String(line)}`);
}

// Each applying kind that is required, or has no `paths` and a failed last
// run, with its state from its last run in the root and the changed paths
// that require it.
async function checkStatesOf(
  git: FactsGit,
  root: string,
  contentId: string,
  changes: readonly GitChange[],
  commands: readonly CheckCommand[],
  runs: readonly CheckRun[],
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
      states.push({
        kind,
        root,
        state: await stateOf(git, root, contentId, last, paths),
        command: last?.command ?? null,
        at: last?.at ?? null,
        paths: changedInPaths,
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
// since; a kind with no `paths` needs the same content.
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
  const changedSince = pathsOf(
    await git.changes(root, last.contentId, contentId),
  );
  return changedSince.some((path) => matchesAny(paths, path))
    ? 'stale'
    : 'passed';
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
