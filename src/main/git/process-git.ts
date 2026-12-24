import { type Files, isMissingFile } from '../../contracts/files';
import type {
  DiffStat,
  Git,
  GitAddedLine,
  GitAuthoredCommit,
  GitBranch,
  GitChange,
  GitCommit,
  GitHeadMove,
  GitPushedCommit,
  GitRefCommit,
  GitRemoteHead,
  GitWorktree,
} from '../../contracts/git';
import type { Paths } from '../../contracts/paths';
import type {
  ProcessRunner,
  ProcessRunOptions,
} from '../../contracts/processes';

// How long `remoteHeads` waits on origin before it gives up.
const REMOTE_HEADS_TIMEOUT_MS = 15000;

// A sha `commitSubject` and `authoredCommit` run git for: hex only, so it
// never reads as an option.
const SHA = /^[0-9a-f]{4,40}$/i;

// What `merge-base` prints, under `LC_ALL=C`, for a name that resolves to
// no object.
const NO_OBJECT = 'Not a valid object name';

// The `log` format of a `GitAuthoredCommit`'s fields, NUL-split; with `-z`
// each commit ends in a NUL too.
const AUTHORED_FORMAT = '%H%x00%s%x00%an <%ae>%x00%at%x00%ct';
const AUTHORED_FIELDS = 5;

// A head move's format: the commit's fields, then the reflog selector
// (`HEAD@{<seconds>}` under `--date=unix`) and the reflog message.
const HEAD_MOVE_FORMAT = `${AUTHORED_FORMAT}%x00%gd%x00%gs`;
const HEAD_MOVE_FIELDS = AUTHORED_FIELDS + 2;

// The `GitChange` status of each `diff --name-status` letter but `M` and `T`.
const CHANGE_STATUSES: Readonly<Record<string, GitChange['status']>> = {
  A: 'added',
  D: 'deleted',
  R: 'renamed',
};

// A unified diff's hunk header: `@@ -<old start>[,<old count>] +<new
// start>[,<new count>] @@`; a count left out is 1.
const HUNK_HEADER = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

// The character each backslash escape in a C-quoted git path stands for.
const C_ESCAPES: Readonly<Record<string, string>> = {
  a: '\x07',
  b: '\b',
  t: '\t',
  n: '\n',
  v: '\v',
  f: '\f',
  r: '\r',
  '"': '"',
  '\\': '\\',
};

interface ProcessGitDeps {
  processes: ProcessRunner;
  files: Files;
  paths: Paths;
}

// `Git` over the `git` on the PATH, one run per call (two for `fileAt`,
// `commitsBetween` and `commitsOnRefs`, up to two for `currentBranch` and
// `headMoves` and `authoredCommit`, up to three for `countCommits`, `diffStat`
// and `defaultRemoteBranch`, four for `worktreeContentId` and more with
// submodules), each as `git -C <root> …`.
// `topLevel` runs none for a folder whose top it remembers: an answer is kept
// by the folder's real path when it is the nearest folder at or above it holding
// a usable `.git`, read through `files` before git ran, and reused while that
// folder still is: a `.git` folder with a `HEAD`, or a `gitdir:` file naming
// one; a folder without `HEAD` is passed over. Any other answer (null, a
// `core.worktree` elsewhere, a clone git finds not yet or no longer whole), a
// folder with no such `.git`, and one under a `.git` file naming no `HEAD` are
// asked of git every time.
export function createProcessGit(deps: ProcessGitDeps): Git {
  const { processes } = deps;
  // Numbers each `worktreeContentId` call's temp index in this process.
  let contentIdCalls = 0;
  // `topLevel`'s kept answers by real folder.
  const tops = new Map<string, string>();
  const holdsHead = async (gitDir: string): Promise<boolean> =>
    (await deps.files.stat(deps.paths.join(gitDir, 'HEAD'))) !== null;
  // Whether the `.git` file at `file`, in `folder`, names a folder with `HEAD`.
  const namesGitDir = async (
    file: string,
    folder: string,
  ): Promise<boolean> => {
    const gitDir = /^gitdir: (.+)/.exec(await deps.files.read(file))?.[1];
    if (gitDir === undefined) {
      return false;
    }
    return holdsHead(
      deps.paths.isAbsolute(gitDir) ? gitDir : deps.paths.join(folder, gitDir),
    );
  };
  // `folder`'s real path and the nearest folder at or above it holding a usable
  // `.git`; null when there is none, a `.git` file is not usable or the disk
  // cannot be read.
  const gitEntryAbove = async (
    folder: string,
  ): Promise<{ real: string; gitFolder: string } | null> => {
    try {
      const real = await deps.files.realPath(folder);
      let at = real;
      for (;;) {
        const dotGit = deps.paths.join(at, '.git');
        const found = await deps.files.stat(dotGit);
        if (found?.isFolder === false) {
          return (await namesGitDir(dotGit, at))
            ? { real, gitFolder: at }
            : null;
        }
        if (found !== null && (await holdsHead(dotGit))) {
          return { real, gitFolder: at };
        }
        const parent = deps.paths.parent(at);
        if (parent === at) {
          return null;
        }
        at = parent;
      }
    } catch {
      return null;
    }
  };
  // The full id of the `kind` object `ref` names, peeling a commit to its
  // tree for `tree`; null when it names none.
  const resolveObject = async (
    root: string,
    ref: string,
    kind: 'commit' | 'tree',
  ): Promise<string | null> => {
    const result = await processes.run('git', [
      '-C',
      root,
      'rev-parse',
      '--verify',
      '--quiet',
      `${ref}^{${kind}}`,
    ]);
    // With `--quiet`, a ref that names no such object exits 1; above 1 is a
    // broken or missing clone, which must not read as "no such ref".
    if (result.code === 0) {
      return result.stdout.trim();
    }
    if (result.code === 1) {
      return null;
    }
    throw new Error(
      `git rev-parse exited ${String(result.code)}: ${result.stderr.trim()}`,
    );
  };
  const resolveCommit = (root: string, ref: string): Promise<string | null> =>
    resolveObject(root, ref, 'commit');
  // Both refs' `kind` object ids, `from` resolved first; null at the first
  // that names none, with nothing more run.
  const resolveRange = async (
    root: string,
    from: string,
    to: string,
    kind: 'commit' | 'tree',
  ): Promise<{ fromSha: string; toSha: string } | null> => {
    const fromSha = await resolveObject(root, from, kind);
    if (fromSha === null) {
      return null;
    }
    const toSha = await resolveObject(root, to, kind);
    return toSha === null ? null : { fromSha, toSha };
  };
  // The commits `revisions` reaches that no remote-tracking branch does.
  const unpushedShas = async (
    root: string,
    revisions: readonly string[],
  ): Promise<Set<string>> => {
    const revList = await gitOutput(processes, 'rev-list', [
      '-C',
      root,
      'rev-list',
      ...revisions,
      '--not',
      '--remotes',
      '--',
    ]);
    return new Set(revList.split('\n').filter((sha) => sha !== ''));
  };
  // The id `worktreeContentId` answers for the checkout at `root`: a tree in
  // its object store. A submodule whose own content differs from its
  // checked-out commit has its gitlink replaced by its content id, which
  // `write-tree` does not look up.
  const contentTree = async (root: string): Promise<string> => {
    contentIdCalls += 1;
    const suffix = `${String(process.pid)}-${String(contentIdCalls)}`;
    const tempName = `wigley-content-id-${suffix}`;
    const output = await gitOutput(processes, 'rev-parse', [
      '-C',
      root,
      'rev-parse',
      '--git-path',
      'index',
      '--git-path',
      tempName,
    ]);
    const [index, tempIndex] = output
      .trim()
      .split('\n')
      .map((gitPath) => fullGitPath(root, gitPath, deps.paths));
    try {
      // Seeded from the real index, `add` rehashes only the files whose stat
      // changed.
      await copyIfPresent(deps.files, index, tempIndex);
      const options = { setEnv: { GIT_INDEX_FILE: tempIndex } };
      await gitOutput(processes, 'add', ['-C', root, 'add', '-A'], options);
      const staged = await gitOutput(
        processes,
        'ls-files',
        ['-C', root, 'ls-files', '--stage', '-z'],
        options,
      );
      const edited = await editedSubmoduleEntries(root, gitlinks(staged));
      if (edited.length > 0) {
        await gitOutput(
          processes,
          'update-index',
          ['-C', root, 'update-index', ...edited],
          options,
        );
      }
      const tree = await gitOutput(
        processes,
        'write-tree',
        ['-C', root, 'write-tree'],
        options,
      );
      return tree.trim();
    } finally {
      await deps.files.deleteFile(tempIndex);
    }
  };
  // The `update-index` arguments that give each initialized submodule with its
  // own edits its content id.
  const editedSubmoduleEntries = async (
    root: string,
    links: readonly Gitlink[],
  ): Promise<string[]> => {
    const args: string[] = [];
    for (const { path, sha } of links) {
      const folder = deps.paths.join(root, path);
      // Git run in an uninitialized submodule's folder reads the clone around
      // it.
      if ((await deps.files.stat(deps.paths.join(folder, '.git'))) === null) {
        continue;
      }
      const contentId = await contentTree(folder);
      if (contentId !== (await resolveObject(folder, sha, 'tree'))) {
        args.push('--cacheinfo', `160000,${contentId},${path}`);
      }
    }
    return args;
  };
  return {
    topLevel: async (folder) => {
      const entry = await gitEntryAbove(folder);
      if (entry !== null) {
        const kept = tops.get(entry.real);
        if (kept !== undefined && deps.paths.samePath(kept, entry.gitFolder)) {
          return kept;
        }
      }
      const result = await processes.run('git', [
        '-C',
        folder,
        'rev-parse',
        '--show-toplevel',
      ]);
      if (result.code !== 0) {
        return null;
      }
      const top = deps.paths.normalize(result.stdout.trim());
      if (entry !== null && deps.paths.samePath(top, entry.gitFolder)) {
        tops.set(entry.real, top);
      }
      return top;
    },
    originRepoName: async (folder) => {
      const result = await processes.run('git', [
        '-C',
        folder,
        'remote',
        'get-url',
        'origin',
      ]);
      return result.code === 0 ? repoNameOfUrl(result.stdout) : null;
    },
    currentBranch: async (folder) => {
      // An unborn branch's name prints here too; a detached HEAD exits 1.
      const branch = await processes.run('git', [
        '-C',
        folder,
        'symbolic-ref',
        '--short',
        '-q',
        'HEAD',
      ]);
      if (branch.code === 0) {
        return branch.stdout.trim();
      }
      const commit = await processes.run('git', [
        '-C',
        folder,
        'rev-parse',
        '--short',
        'HEAD',
      ]);
      return commit.code === 0 ? commit.stdout.trim() : null;
    },
    isLinkedWorktree: async (root) => {
      const output = await gitOutput(processes, 'rev-parse', [
        '-C',
        root,
        'rev-parse',
        '--git-dir',
        '--git-common-dir',
      ]);
      const [gitDir, commonDir] = output
        .trim()
        .split('\n')
        .map((gitPath) => fullGitPath(root, gitPath, deps.paths));
      return !deps.paths.samePath(gitDir, commonDir);
    },
    worktrees: async (root) =>
      worktreeRecords(
        await gitOutput(processes, 'worktree', [
          '-C',
          root,
          'worktree',
          'list',
          '--porcelain',
        ]),
        deps.paths,
      ),
    commonDir: async (root) => {
      const output = await gitOutput(processes, 'rev-parse', [
        '-C',
        root,
        'rev-parse',
        '--git-common-dir',
      ]);
      return fullGitPath(root, output.trim(), deps.paths);
    },
    hasUpstream: async (root) => {
      const result = await processes.run('git', [
        '-C',
        root,
        'rev-parse',
        '--abbrev-ref',
        '--symbolic-full-name',
        '@{u}',
      ]);
      return result.code === 0;
    },
    hasRemote: async (root) =>
      (await gitOutput(processes, 'remote', ['-C', root, 'remote'])) !== '',
    changedPaths: async (root, pathspec) =>
      porcelainPaths(
        await gitOutput(processes, 'status', [
          '-C',
          root,
          'status',
          '--porcelain=v1',
          '-z',
          '--untracked-files=all',
          '--',
          pathspec,
        ]),
      ),
    unpushedPaths: async (root, pathspec) =>
      nulFields(
        await gitOutput(processes, 'diff', [
          '-C',
          root,
          'diff',
          '--name-only',
          '-z',
          '@{u}...HEAD',
          '--',
          pathspec,
        ]),
      ),
    upstreamBlobs: async (root, pathspec) =>
      treeBlobs(
        await gitOutput(processes, 'ls-tree', [
          '-C',
          root,
          'ls-tree',
          '-r',
          '-z',
          '@{u}',
          '--',
          pathspec,
        ]),
      ),
    fetch: async (root, timeoutMs) => {
      try {
        const result = await processes.run(
          'git',
          ['-C', root, 'fetch', '--quiet'],
          { timeoutMs },
        );
        return result.code !== 0 || result.timedOut;
      } catch {
        return true;
      }
    },
    resolveCommit,
    isAncestor: async (root, ancestor, descendant) => {
      // Exits 0 for an ancestor, 1 for none, and above 1 on an error.
      const result = await processes.run('git', [
        '-C',
        root,
        'merge-base',
        '--is-ancestor',
        ancestor,
        descendant,
      ]);
      if (result.code === 0 || result.code === 1) {
        return result.code === 0;
      }
      throw new Error(
        `git merge-base exited ${String(result.code)}: ${result.stderr.trim()}`,
      );
    },
    lastFetch: (root) => lastFetch(root, deps),
    fileAt: async (root, ref, path) => {
      // `--literal-pathspecs` keeps a `*`, `?`, `[` or leading `:` in `path`
      // from matching other files.
      const tree = await gitOutput(processes, 'ls-tree', [
        '-C',
        root,
        '--literal-pathspecs',
        'ls-tree',
        '-z',
        ref,
        '--',
        path,
      ]);
      const sha = treeBlobs(tree).get(path);
      if (sha === undefined) {
        return null;
      }
      return gitOutput(processes, 'cat-file', [
        '-C',
        root,
        'cat-file',
        'blob',
        sha,
      ]);
    },
    countCommits: async (root, from, to) => {
      const range = await resolveRange(root, from, to, 'commit');
      if (range === null) {
        return null;
      }
      const output = await gitOutput(processes, 'rev-list', [
        '-C',
        root,
        'rev-list',
        '--count',
        `${range.fromSha}..${range.toSha}`,
      ]);
      return Number.parseInt(output.trim(), 10);
    },
    diffStat: async (root, from, to) => {
      const range = await resolveRange(root, from, to, 'tree');
      if (range === null) {
        return null;
      }
      // `--find-renames` keeps rename detection off the user's `diff.renames`.
      return numstatTotals(
        await gitOutput(processes, 'diff', [
          '-C',
          root,
          'diff',
          '--numstat',
          '-z',
          '--find-renames',
          range.fromSha,
          range.toSha,
        ]),
      );
    },
    log: async (root, paths, limit) => {
      if (paths.length === 0) {
        return [];
      }
      // `--literal-pathspecs` keeps a `*`, `?`, `[` or leading `:` in a path
      // from matching other files. `-z` turns off path quoting.
      return logCommits(
        await gitOutput(processes, 'log', [
          '-C',
          root,
          '--literal-pathspecs',
          'log',
          '--no-show-signature',
          '--no-merges',
          `--max-count=${String(limit)}`,
          '--format=%x00%H%x00%cI%x00%s',
          '-z',
          '--name-only',
          '--',
          ...paths,
        ]),
      );
    },
    firstAdded: async (root, path, text) => {
      if (text === '') {
        return null;
      }
      // `--reverse` lists the oldest first; `--max-count` would apply before
      // it and keep the newest. `-S` is attached so a text starting with `-`
      // is not read as an option.
      const commits = logCommits(
        await gitOutput(processes, 'log', [
          '-C',
          root,
          '--literal-pathspecs',
          'log',
          '--no-show-signature',
          '--no-merges',
          '--reverse',
          `-S${text}`,
          '--format=%x00%H%x00%cI%x00%s',
          '-z',
          '--name-only',
          '--',
          path,
        ]),
      );
      return commits[0] ?? null;
    },
    remoteHeads: async (root, pattern) => {
      try {
        // `refs/heads/` anchors the pattern at the start of the name: git
        // matches a bare pattern against a ref's tail from any `/`.
        const result = await processes.run(
          'git',
          [
            '-C',
            root,
            'ls-remote',
            '--heads',
            'origin',
            `refs/heads/${pattern}`,
          ],
          { timeoutMs: REMOTE_HEADS_TIMEOUT_MS },
        );
        return result.code === 0 && !result.timedOut
          ? remoteHeadRecords(result.stdout)
          : null;
      } catch {
        return null;
      }
    },
    commitSubject: async (root, sha) => {
      if (!SHA.test(sha)) {
        return null;
      }
      const result = await processes.run('git', [
        '-C',
        root,
        'show',
        '-s',
        '--no-show-signature',
        '--format=%s',
        `${sha}^{commit}`,
        '--',
      ]);
      return result.code === 0 ? result.stdout.replace(/\n$/, '') : null;
    },
    branches: async (root) =>
      branchRecords(
        await gitOutput(processes, 'for-each-ref', [
          '-C',
          root,
          'for-each-ref',
          '--sort=-committerdate',
          '--format=%(refname)%00%(symref)%00%(committerdate:iso-strict)',
          'refs/heads',
          'refs/remotes',
        ]),
      ),
    commitsMatching: async (root, pattern, since) => {
      if (pattern === '') {
        return [];
      }
      // `--exclude` applies to the `--all` after it, keeping the stash's
      // `WIP on <branch>` commits out. `--grep` is attached so a pattern
      // starting with `-` is not read as an option.
      const sinceArgs = since === null ? [] : [`--since=${since}`];
      return logCommits(
        await gitOutput(processes, 'log', [
          '-C',
          root,
          'log',
          '--exclude=refs/stash',
          '--all',
          '--no-show-signature',
          '--regexp-ignore-case',
          '--extended-regexp',
          `--grep=${pattern}`,
          ...sinceArgs,
          '--format=%x00%H%x00%cI%x00%s',
          '-z',
        ]),
      );
    },
    worktreeContentId: contentTree,
    emptyTree: async (root) => {
      // The runner's stdin is the null device, so this hashes empty input;
      // `-w` stores it, as not every git version holds the empty tree.
      const output = await gitOutput(processes, 'hash-object', [
        '-C',
        root,
        'hash-object',
        '-w',
        '-t',
        'tree',
        '--stdin',
      ]);
      return output.trim();
    },
    mergeBase: async (root, a, b) => {
      // `LC_ALL=C` keeps the message matched below untranslated.
      const result = await processes.run(
        'git',
        ['-C', root, 'merge-base', a, b],
        { setEnv: { LC_ALL: 'C' } },
      );
      const sharesNone = result.code === 1;
      const namesNoObject =
        result.code === 128 && result.stderr.includes(NO_OBJECT);
      if (result.code === 0) {
        return result.stdout.trim();
      }
      if (sharesNone || namesNoObject) {
        return null;
      }
      throw new Error(
        `git merge-base exited ${String(result.code)}: ${result.stderr.trim()}`,
      );
    },
    defaultRemoteBranch: async (root) => {
      const result = await processes.run('git', [
        '-C',
        root,
        'symbolic-ref',
        '--short',
        'refs/remotes/origin/HEAD',
      ]);
      const target = result.code === 0 ? result.stdout.trim() : null;
      if (target !== null && (await resolveCommit(root, target)) !== null) {
        return target;
      }
      const main = await resolveCommit(root, 'origin/main');
      return main === null ? null : 'origin/main';
    },
    changes: async (root, from, to) =>
      nameStatusChanges(
        await gitOutput(processes, 'diff', [
          '-C',
          root,
          'diff',
          '--name-status',
          '--find-renames',
          '-z',
          from,
          to,
          '--',
        ]),
      ),
    addedLines: async (root, from, to, paths) => {
      if (paths.length === 0) {
        return [];
      }
      // The prefixes and `--no-ext-diff`/`--no-textconv` keep the user's diff
      // config from changing the headers or the lines read.
      return addedLineRecords(
        await gitOutput(processes, 'diff', [
          '-C',
          root,
          '-c',
          'core.quotepath=off',
          '--literal-pathspecs',
          'diff',
          '-U0',
          '--no-color',
          '--no-ext-diff',
          '--no-textconv',
          '--no-renames',
          '--src-prefix=a/',
          '--dst-prefix=b/',
          from,
          to,
          '--',
          ...paths,
        ]),
      );
    },
    commitsBetween: async (root, from, to) => {
      const range = from === null ? to : `${from}..${to}`;
      const log = await gitOutput(processes, 'log', [
        '-C',
        root,
        'log',
        '--no-show-signature',
        '--format=%H%x00%s',
        range,
        '--',
      ]);
      return rangeCommits(log, await unpushedShas(root, [range]));
    },
    headMoves: async (root, limit) => {
      // `log --walk-reflogs` fails on an unborn HEAD.
      if ((await resolveCommit(root, 'HEAD')) === null) {
        return [];
      }
      return headMoveRecords(
        await gitOutput(processes, 'log', [
          '-C',
          root,
          'log',
          '--walk-reflogs',
          '--no-show-signature',
          '--date=unix',
          `--max-count=${String(limit)}`,
          `--format=${HEAD_MOVE_FORMAT}`,
          '-z',
          'HEAD',
          '--',
        ]),
      );
    },
    commitsOnRefs: async (root, since) => {
      // `--exclude` applies to the `--all` after it.
      const allButStash = ['--exclude=refs/stash', '--all'];
      const log = await gitOutput(processes, 'log', [
        '-C',
        root,
        'log',
        '--no-show-signature',
        `--max-age=${String(since)}`,
        `--format=${AUTHORED_FORMAT}`,
        '-z',
        ...allButStash,
        '--',
      ]);
      const unpushed = await unpushedShas(root, allButStash);
      return refCommits(log, unpushed);
    },
    authoredCommit: async (root, sha) => {
      if (!SHA.test(sha)) {
        return null;
      }
      const commit = await resolveCommit(root, sha);
      if (commit === null) {
        return null;
      }
      const log = await gitOutput(processes, 'log', [
        '-C',
        root,
        'log',
        '--no-show-signature',
        '--max-count=1',
        `--format=${AUTHORED_FORMAT}`,
        '-z',
        commit,
        '--',
      ]);
      return authoredCommitOf(nulRecords(log, AUTHORED_FIELDS)[0]);
    },
  };
}

// Copies `from` to `to`; nothing when `from` is missing.
async function copyIfPresent(
  files: Files,
  from: string,
  to: string,
): Promise<void> {
  try {
    await files.copy(from, to);
  } catch (error) {
    if (!isMissingFile(error)) {
      throw error;
    }
  }
}

// The files of a `diff --name-status -z` run: each record is
// `<status>\0<path>`, and a rename's (`R<score>`) is
// `<status>\0<old path>\0<new path>`.
function nameStatusChanges(output: string): GitChange[] {
  const fields = nulFields(output);
  const changes: GitChange[] = [];
  let index = 0;
  while (index < fields.length) {
    const status = CHANGE_STATUSES[fields[index][0]] ?? 'modified';
    if (status === 'renamed') {
      changes.push({
        path: fields[index + 2],
        status,
        from: fields[index + 1],
      });
      index += 3;
      continue;
    }
    changes.push({ path: fields[index + 1], status, from: null });
    index += 2;
  }
  return changes;
}

// The added lines of a `diff -U0` run. Each file's lines follow its `+++
// b/<path>` header; each hunk's header counts the lines that follow it, so a
// hunk line is never read as a header.
function addedLineRecords(output: string): GitAddedLine[] {
  const lines = output.split('\n');
  const added: GitAddedLine[] = [];
  let path = '';
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    index += 1;
    if (line.startsWith('+++ ')) {
      path = newSidePath(line.slice(4));
      continue;
    }
    const hunk = HUNK_HEADER.exec(line);
    if (hunk !== null) {
      index = readHunk(lines, index, hunk, path, added);
    }
  }
  return added;
}

// Reads the hunk whose header `hunk` matched and whose lines start at
// `start`, adding its `+` lines to `added`; the index past the hunk.
function readHunk(
  lines: readonly string[],
  start: number,
  hunk: RegExpExecArray,
  path: string,
  added: GitAddedLine[],
): number {
  let oldLeft = hunkCount(hunk[1]);
  let newLeft = hunkCount(hunk[3]);
  let newLine = Number.parseInt(hunk[2], 10);
  let index = start;
  while ((oldLeft > 0 || newLeft > 0) && index < lines.length) {
    const line = lines[index];
    index += 1;
    if (line.startsWith('+')) {
      added.push({ path, line: newLine, text: line.slice(1) });
      newLine += 1;
      newLeft -= 1;
    } else if (line.startsWith('-')) {
      oldLeft -= 1;
    }
  }
  return index;
}

function hunkCount(count: string | undefined): number {
  return count === undefined ? 1 : Number.parseInt(count, 10);
}

// The path of a `+++` header's text: git ends a path holding a space with a
// tab, and C-quotes one holding a quote, backslash or control character.
function newSidePath(header: string): string {
  const name = header.replace(/\t$/, '');
  const unquotedName = name.startsWith('"') ? cUnquoted(name) : name;
  return unquotedName.replace(/^b\//, '');
}

// The text of a C-quoted git path, its quotes dropped and its escapes read;
// with `core.quotepath=off` only ASCII bytes come octal-escaped.
function cUnquoted(quoted: string): string {
  return quoted.slice(1, -1).replace(/\\(?:[0-7]{3}|.)/g, (escape) => {
    const code = escape.slice(1);
    return code.length === 3
      ? String.fromCharCode(Number.parseInt(code, 8))
      : (C_ESCAPES[code] ?? code);
  });
}

// The commits of a `log --format=%H%x00%s` run, one `<sha>\0<subject>` line
// each, pushed unless `unpushed` holds them.
function rangeCommits(
  output: string,
  unpushed: ReadonlySet<string>,
): GitPushedCommit[] {
  const commits: GitPushedCommit[] = [];
  for (const line of output.split('\n')) {
    if (line === '') {
      continue;
    }
    const [sha, subject] = line.split('\0');
    commits.push({ sha, subject, pushed: !unpushed.has(sha) });
  }
  return commits;
}

// The records of a `log -z` run whose format prints `size` NUL-split fields
// per commit, empty fields included.
function nulRecords(output: string, size: number): string[][] {
  const fields = output.split('\0');
  const records: string[][] = [];
  for (let index = 0; index + size <= fields.length; index += size) {
    records.push(fields.slice(index, index + size));
  }
  return records;
}

// The commit a record starting with `AUTHORED_FORMAT`'s fields holds.
function authoredCommitOf(fields: readonly string[]): GitAuthoredCommit {
  const [sha, subject, author, authoredAt, committedAt] = fields;
  return {
    sha,
    subject,
    author,
    authoredAt: Number.parseInt(authoredAt, 10),
    committedAt: Number.parseInt(committedAt, 10),
  };
}

// The commits of a `log --format=AUTHORED_FORMAT -z` run, pushed unless
// `unpushed` holds them.
function refCommits(
  output: string,
  unpushed: ReadonlySet<string>,
): GitRefCommit[] {
  return nulRecords(output, AUTHORED_FIELDS).map((fields) => {
    const commit = authoredCommitOf(fields);
    return { ...commit, pushed: !unpushed.has(commit.sha) };
  });
}

// The moves of a `log --walk-reflogs --format=HEAD_MOVE_FORMAT -z` run.
function headMoveRecords(output: string): GitHeadMove[] {
  return nulRecords(output, HEAD_MOVE_FIELDS).map((fields) => {
    const [selector, message] = fields.slice(AUTHORED_FIELDS);
    const seconds = selector.slice(selector.lastIndexOf('{') + 1);
    return {
      commit: authoredCommitOf(fields),
      action: message.split(': ', 1)[0],
      movedAt: Number.parseInt(seconds, 10),
    };
  });
}

// One submodule entry of an index: its path and the commit it holds.
interface Gitlink {
  path: string;
  sha: string;
}

// The gitlinks (mode 160000) of an `ls-files --stage -z` run, whose records
// are `<mode> <sha> <stage>\t<path>`.
function gitlinks(output: string): Gitlink[] {
  const links: Gitlink[] = [];
  for (const record of nulFields(output)) {
    if (!record.startsWith('160000 ')) {
      continue;
    }
    const tab = record.indexOf('\t');
    const [, sha] = record.slice(0, tab).split(' ');
    links.push({ path: record.slice(tab + 1), sha });
  }
  return links;
}

// The heads of an `ls-remote --heads` run, one `<sha>\t<ref>` line each, in
// git's order.
function remoteHeadRecords(output: string): GitRemoteHead[] {
  const heads: GitRemoteHead[] = [];
  for (const line of output.split('\n')) {
    const tab = line.indexOf('\t');
    if (tab === -1) {
      continue;
    }
    heads.push({
      name: line.slice(tab + 1).replace(/^refs\/heads\//, ''),
      sha: line.slice(0, tab),
    });
  }
  return heads;
}

// The stdout of a git run; throws when it cannot start or exits non-zero.
async function gitOutput(
  processes: ProcessRunner,
  name: string,
  args: string[],
  options?: ProcessRunOptions,
): Promise<string> {
  const result = await processes.run('git', args, options);
  if (result.code !== 0) {
    throw new Error(
      `git ${name} exited ${String(result.code)}: ${result.stderr.trim()}`,
    );
  }
  return result.stdout;
}

// The text after a URL's or path's last `/`, `\` or `:`, past any trailing
// separators, without one `.git`; null when nothing is left.
function repoNameOfUrl(url: string): string | null {
  const name = url
    .trim()
    .replace(/[/\\]+$/, '')
    .replace(/^.*[/\\:]/, '')
    .replace(/\.git$/, '');
  return name === '' ? null : name;
}

function nulFields(output: string): string[] {
  return output.split('\0').filter((field) => field !== '');
}

// Every path a `status --porcelain=v1 -z` output names: each record is
// `XY <path>`, and a rename or copy (`R` or `C` in either column) is followed
// by the original path, which is named too.
function porcelainPaths(output: string): string[] {
  const fields = nulFields(output);
  const named: string[] = [];
  let index = 0;
  while (index < fields.length) {
    const record = fields[index];
    named.push(record.slice(3));
    const isRenameOrCopy = /[RC]/.test(record.slice(0, 2));
    if (isRenameOrCopy && index + 1 < fields.length) {
      named.push(fields[index + 1]);
      index += 1;
    }
    index += 1;
  }
  return named;
}

// Path → blob sha, from `ls-tree -z` records `<mode> <type> <sha>\t<path>`;
// only blobs count.
function treeBlobs(output: string): Map<string, string> {
  const blobs = new Map<string, string>();
  for (const record of nulFields(output)) {
    const tab = record.indexOf('\t');
    if (tab === -1) {
      continue;
    }
    const [, type, sha] = record.slice(0, tab).split(' ');
    if (type === 'blob') {
      blobs.set(record.slice(tab + 1), sha);
    }
  }
  return blobs;
}

// The file count and line sums of a `diff --numstat -z` run. Each record is
// `<added>\t<removed>\t<path>\0`; a rename leaves `<path>` empty and is
// followed by its old and new paths, each ending at a NUL; a binary file
// prints `-` for both counts.
function numstatTotals(output: string): DiffStat {
  const fields = output.split('\0');
  const totals: DiffStat = { files: 0, added: 0, removed: 0 };
  let index = 0;
  while (index < fields.length && fields[index] !== '') {
    const [added, removed, path] = fields[index].split('\t');
    totals.files += 1;
    totals.added += added === '-' ? 0 : Number.parseInt(added, 10);
    totals.removed += removed === '-' ? 0 : Number.parseInt(removed, 10);
    const isRename = path === '';
    index += isRename ? 3 : 1;
  }
  return totals;
}

// The commits of a `log` run, whose NUL-split fields are an empty field, then
// sha, date and subject by position, then paths up to the next empty field;
// git prints one `\n` before each commit's first path.
function logCommits(output: string): GitCommit[] {
  const fields = output.split('\0');
  const commits: GitCommit[] = [];
  let index = 0;
  while (index + 3 < fields.length) {
    const [sha, at, subject] = fields.slice(index + 1, index + 4);
    const paths: string[] = [];
    index += 4;
    while (index < fields.length && fields[index] !== '') {
      const isFirstPath = paths.length === 0;
      paths.push(
        isFirstPath ? fields[index].replace(/^\n/, '') : fields[index],
      );
      index += 1;
    }
    commits.push({ sha, subject, at, paths });
  }
  return commits;
}

// The branches of a `for-each-ref` run, one `<refname>\0<symref>\0<date>`
// line per ref; a symbolic ref (a remote's `HEAD`) is skipped.
function branchRecords(output: string): GitBranch[] {
  const branches: GitBranch[] = [];
  for (const line of output.split('\n')) {
    if (line === '') {
      continue;
    }
    const [refName, symref, at] = line.split('\0');
    if (symref !== '') {
      continue;
    }
    const isRemote = refName.startsWith('refs/remotes/');
    const name = refName.replace(/^refs\/(heads|remotes)\//, '');
    branches.push({ name, at, isRemote });
  }
  return branches;
}

// The checkouts of a `worktree list --porcelain` run, whose records end at an
// empty line and hold `<label>` or `<label> <value>` lines; git lists the main
// tree first. A record with no `worktree` line is skipped.
function worktreeRecords(output: string, paths: Paths): GitWorktree[] {
  const trees: GitWorktree[] = [];
  let path: string | null = null;
  let branch: string | null = null;
  const endRecord = () => {
    if (path !== null) {
      trees.push({ path, branch, isMain: trees.length === 0 });
    }
    path = null;
    branch = null;
  };
  for (const line of output.split('\n')) {
    if (line === '') {
      endRecord();
      continue;
    }
    const space = line.indexOf(' ');
    const label = space === -1 ? line : line.slice(0, space);
    const value = space === -1 ? '' : line.slice(space + 1);
    if (label === 'worktree') {
      path = paths.normalize(value);
    } else if (label === 'branch') {
      branch = value.replace(/^refs\/heads\//, '');
    }
  }
  endRecord();
  return trees;
}

// A path `git -C <root> rev-parse` printed, which is relative to `root`
// unless absolute.
function fullGitPath(root: string, gitPath: string, paths: Paths): string {
  return paths.isAbsolute(gitPath)
    ? paths.normalize(gitPath)
    : paths.join(root, gitPath);
}

async function lastFetch(
  root: string,
  deps: ProcessGitDeps,
): Promise<string | null> {
  try {
    const result = await deps.processes.run('git', [
      '-C',
      root,
      'rev-parse',
      '--git-path',
      'FETCH_HEAD',
    ]);
    if (result.code !== 0) {
      return null;
    }
    const fetchHead = fullGitPath(root, result.stdout.trim(), deps.paths);
    return new Date(await deps.files.modified(fetchHead)).toISOString();
  } catch {
    return null;
  }
}
