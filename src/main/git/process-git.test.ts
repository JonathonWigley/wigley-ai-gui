import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { Git } from '../../contracts/git';
import type { ProcessResult, ProcessRunner } from '../../contracts/processes';
import { FakeProcesses } from '../../shared/fake-processes';
import { createMemoryFiles } from '../../shared/memory-files';
import { osPlatform } from '../../shared/os-platform';
import { posixPaths } from '../../shared/paths/posix-paths';
import { windowsPaths } from '../../shared/paths/windows-paths';
import { createNodeFiles } from '../files/node-files';
import { hostNodeProcesses } from '../processes/node-processes.test-support';
import { createProcessGit } from './process-git';

const ROOT = '/Users/u/dev/m';
const SHA_A = '78981922613b2afb6025042ff6bd878ac1994e85';
const SHA_B = 'bd0b5424fe275aa7a198b425a5621b5807b6da3a';

function git(...args: string[]): string[] {
  return ['-C', ROOT, ...args];
}

function exited(code: number, stdout = '', stderr = ''): ProcessResult {
  return { code, stdout, stderr, timedOut: false };
}

function setUp() {
  const clock = { time: 0, now: () => clock.time };
  const files = createMemoryFiles(clock);
  const processes = new FakeProcesses();
  const adapter = createProcessGit({ processes, files, paths: posixPaths });
  return { clock, files, processes, git: adapter };
}

describe('createProcessGit', () => {
  it('topLevel_InClone_NormalizedTopFolder', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      ['-C', `${ROOT}/docs`, 'rev-parse', '--show-toplevel'],
      exited(0, `${ROOT}/\n`),
    );

    expect(await test.git.topLevel(`${ROOT}/docs`)).toBe(ROOT);
  });

  it('topLevel_ExitsNonZero_Null', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      ['-C', '/tmp/x', 'rev-parse', '--show-toplevel'],
      exited(128, '', 'fatal: not a git repository'),
    );

    expect(await test.git.topLevel('/tmp/x')).toBeNull();
  });

  // A memory clone at `ROOT` holding `docs/api`, `git` answering it for that
  // folder, asked once.
  async function setUpRemembered() {
    const test = setUp();
    const folder = `${ROOT}/docs/api`;
    await test.files.write(`${ROOT}/.git/HEAD`, '');
    await test.files.write(`${folder}/a.md`, '');
    const answer = (result: ProcessResult) =>
      test.processes.script(
        'git',
        ['-C', folder, 'rev-parse', '--show-toplevel'],
        result,
      );
    answer(exited(0, `${ROOT}\n`));
    await test.git.topLevel(folder);
    return { ...test, folder, answer };
  }

  it('topLevel_AskedAgain_StartsNoGit', async () => {
    const test = await setUpRemembered();

    expect(await test.git.topLevel(test.folder)).toBe(ROOT);
    expect(test.processes.runs).toHaveLength(1);
  });

  it.each([
    {
      change: 'a clone made between the folder and its top',
      apply: (files: ReturnType<typeof setUp>['files']) =>
        files.write(`${ROOT}/docs/.git/HEAD`, ''),
      result: exited(0, `${ROOT}/docs\n`),
      top: `${ROOT}/docs`,
    },
    {
      change: 'the clone removed',
      apply: async (files: ReturnType<typeof setUp>['files']) =>
        files.remove(`${ROOT}/.git`),
      result: exited(128, '', 'fatal: not a git repository'),
      top: null,
    },
  ])(
    'topLevel_AfterARemembered_Sees $change',
    async ({ apply, result, top }) => {
      const test = await setUpRemembered();
      await apply(test.files);
      test.answer(result);

      expect(await test.git.topLevel(test.folder)).toBe(top);
    },
  );

  it('topLevel_NullAnswer_AskedAgain', async () => {
    const test = await setUpRemembered();
    await test.files.write(`${ROOT}/docs/.git/HEAD`, '');
    test.answer(exited(128, '', 'fatal: not a git repository'));
    await test.git.topLevel(test.folder);
    test.answer(exited(0, `${ROOT}/docs\n`));

    expect(await test.git.topLevel(test.folder)).toBe(`${ROOT}/docs`);
  });

  it.each([
    {
      answers: 'the outer clone while a nested one is half made',
      nested: true,
      first: ROOT,
      second: `${ROOT}/docs`,
    },
    {
      answers: 'a nested clone made during the run and removed after it',
      nested: false,
      first: `${ROOT}/docs`,
      second: ROOT,
    },
  ])(
    'topLevel_WhenGitAnswers $answers, is asked again',
    async ({ nested, first, second }) => {
      const test = setUp();
      const folder = `${ROOT}/docs/api`;
      const answer = (top: string) =>
        test.processes.script(
          'git',
          ['-C', folder, 'rev-parse', '--show-toplevel'],
          exited(0, `${top}\n`),
        );
      await test.files.write(`${ROOT}/.git/HEAD`, '');
      await test.files.write(`${folder}/a.md`, '');
      if (nested) {
        await test.files.write(`${ROOT}/docs/.git/HEAD`, '');
      }
      answer(first);
      await test.git.topLevel(folder);
      answer(second);

      expect(await test.git.topLevel(folder)).toBe(second);
    },
  );

  it('topLevel_EmptyGitFolderBelowTheTop_PassedOverUntilItHoldsHead', async () => {
    const test = await setUpRemembered();
    await test.files.makeFolder(`${ROOT}/docs/.git`);

    expect(await test.git.topLevel(test.folder)).toBe(ROOT);
    expect(test.processes.runs).toHaveLength(1);

    await test.files.write(`${ROOT}/docs/.git/HEAD`, '');
    test.answer(exited(0, `${ROOT}/docs\n`));

    expect(await test.git.topLevel(test.folder)).toBe(`${ROOT}/docs`);
  });

  it('topLevel_LinkedWorktreeWhoseMainCloneIsDeleted_Null', async () => {
    const test = setUp();
    const main = '/Users/u/dev/main';
    const answer = (result: ProcessResult) =>
      test.processes.script('git', git('rev-parse', '--show-toplevel'), result);
    await test.files.write(`${main}/.git/worktrees/m/HEAD`, '');
    await test.files.write(
      `${ROOT}/.git`,
      'gitdir: ../main/.git/worktrees/m\n',
    );
    answer(exited(0, `${ROOT}\n`));
    await test.git.topLevel(ROOT);
    await test.git.topLevel(ROOT);
    expect(test.processes.runs).toHaveLength(1);

    test.files.remove(main);
    answer(exited(128, '', 'fatal: not a git repository'));

    expect(await test.git.topLevel(ROOT)).toBeNull();
  });

  it.each([
    {
      case: 'scp-style with .git',
      result: exited(
        0,
        'git@github-personal:JonathonWigley/wigley-ai-gui.git\n',
      ),
      name: 'wigley-ai-gui',
    },
    {
      case: 'https without .git',
      result: exited(0, 'https://github.com/acme/new-games-prototypes\n'),
      name: 'new-games-prototypes',
    },
    {
      case: 'https with .git',
      result: exited(0, 'https://github.com/acme/Spacebreaker.git\n'),
      name: 'Spacebreaker',
    },
    {
      case: 'local path with trailing slash',
      result: exited(0, '/Users/someone/repos/local-bare.git/\n'),
      name: 'local-bare',
    },
    {
      case: 'Windows path',
      result: exited(0, 'C:\\repos\\tool.git\n'),
      name: 'tool',
    },
    {
      case: 'exits non-zero',
      result: exited(2, '', 'error: No such remote'),
      name: null,
    },
    {
      case: 'empty result',
      result: exited(0, '/\n'),
      name: null,
    },
  ])('originRepoName_$case', async ({ result, name }) => {
    const test = setUp();
    test.processes.script('git', git('remote', 'get-url', 'origin'), result);

    expect(await test.git.originRepoName(ROOT)).toBe(name);
  });

  // Each of these answers null or false on a failed run, not on a git that
  // cannot start: nothing is scripted, so the run rejects.
  it.each([
    { method: 'topLevel', call: (adapter: Git) => adapter.topLevel(ROOT) },
    {
      method: 'originRepoName',
      call: (adapter: Git) => adapter.originRepoName(ROOT),
    },
    {
      method: 'currentBranch',
      call: (adapter: Git) => adapter.currentBranch(ROOT),
    },
    {
      method: 'hasUpstream',
      call: (adapter: Git) => adapter.hasUpstream(ROOT),
    },
  ])('gitCannotStart_Rejects_$method', async ({ call }) => {
    const test = setUp();

    await expect(call(test.git)).rejects.toThrow();
  });

  it.each([
    {
      case: 'on a branch',
      symbolicRef: exited(0, 'main\n'),
      revParse: null,
      branch: 'main',
    },
    {
      case: 'detached',
      symbolicRef: exited(1),
      revParse: exited(0, 'abc1234\n'),
      branch: 'abc1234',
    },
    {
      case: 'in no clone',
      symbolicRef: exited(128, '', 'fatal: not a git repository'),
      revParse: exited(128, '', 'fatal: not a git repository'),
      branch: null,
    },
  ])(
    'currentBranch_$case',
    async ({ symbolicRef, revParse: revParseReply, branch }) => {
      const test = setUp();
      const shortCommit = git('rev-parse', '--short', 'HEAD');
      test.processes.script(
        'git',
        git('symbolic-ref', '--short', '-q', 'HEAD'),
        symbolicRef,
      );
      if (revParseReply !== null) {
        test.processes.script('git', shortCommit, revParseReply);
      }

      expect(await test.git.currentBranch(ROOT)).toBe(branch);
      const ranRevParse = test.processes.runs.some(
        (run) => JSON.stringify(run.args) === JSON.stringify(shortCommit),
      );
      expect(ranRevParse).toBe(revParseReply !== null);
    },
  );

  it('isLinkedWorktree_GitDirIsNotCommonDir_True', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git('rev-parse', '--git-dir', '--git-common-dir'),
      exited(0, '/Users/u/dev/main/.git/worktrees/m\n/Users/u/dev/main/.git\n'),
    );

    expect(await test.git.isLinkedWorktree(ROOT)).toBe(true);
  });

  it('isLinkedWorktree_RelativeAndAbsoluteSameFolder_False', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git('rev-parse', '--git-dir', '--git-common-dir'),
      exited(0, `.git\n${ROOT}/.git/\n`),
    );

    expect(await test.git.isLinkedWorktree(ROOT)).toBe(false);
  });

  it('isLinkedWorktree_RelativeCommonDirOutsideGitDir_True', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git('rev-parse', '--git-dir', '--git-common-dir'),
      exited(0, '/Users/u/dev/main/.git/worktrees/m\n../main/.git\n'),
    );

    expect(await test.git.isLinkedWorktree(ROOT)).toBe(true);
  });

  it.each([
    {
      name: 'main, a branch and a detached tree',
      output:
        `worktree /Users/u/dev/m\nHEAD ${SHA_A}\nbranch refs/heads/main\n\n` +
        `worktree /Users/u/dev/.worktrees/m-x/\nHEAD ${SHA_B}\nbranch refs/heads/feature/x\n\n` +
        `worktree /Users/u/dev/m-d\nHEAD ${SHA_A}\ndetached\n\n`,
      trees: [
        { path: '/Users/u/dev/m', branch: 'main', isMain: true },
        {
          path: '/Users/u/dev/.worktrees/m-x',
          branch: 'feature/x',
          isMain: false,
        },
        { path: '/Users/u/dev/m-d', branch: null, isMain: false },
      ],
    },
    {
      name: 'a bare main and a locked tree',
      output:
        'worktree /Users/u/dev/m.git\nbare\n\n' +
        `worktree /Users/u/dev/m-l\nHEAD ${SHA_A}\nbranch refs/heads/l\nlocked\n\n`,
      trees: [
        { path: '/Users/u/dev/m.git', branch: null, isMain: true },
        { path: '/Users/u/dev/m-l', branch: 'l', isMain: false },
      ],
    },
  ])(
    'worktrees_PorcelainOutput_MainFirstWithBranches ($name)',
    async ({ output, trees }) => {
      const test = setUp();
      test.processes.script(
        'git',
        git('worktree', 'list', '--porcelain'),
        exited(0, output),
      );

      expect(await test.git.worktrees(ROOT)).toEqual(trees);
    },
  );

  it('worktrees_ExitsNonZero_RejectsNamingTheRun', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git('worktree', 'list', '--porcelain'),
      exited(128, '', 'fatal: not a git repository'),
    );

    await expect(test.git.worktrees(ROOT)).rejects.toThrow(
      'git worktree exited 128: fatal: not a git repository',
    );
  });

  it.each([
    { name: 'relative', printed: '.git\n' },
    { name: 'absolute', printed: '/Users/u/dev/m/.git\n' },
    { name: 'relative through a parent', printed: '../m/.git\n' },
  ])('commonDir_PrintedPath_FullPath ($name)', async ({ printed }) => {
    const test = setUp();
    test.processes.script(
      'git',
      git('rev-parse', '--git-common-dir'),
      exited(0, printed),
    );

    expect(await test.git.commonDir(ROOT)).toBe('/Users/u/dev/m/.git');
  });

  it('hasUpstream_ExitCode_TrueOnlyOnZero', async () => {
    const test = setUp();
    const upstream = git(
      'rev-parse',
      '--abbrev-ref',
      '--symbolic-full-name',
      '@{u}',
    );
    test.processes.script('git', upstream, exited(0, 'origin/main\n'));
    const withUpstream = await test.git.hasUpstream(ROOT);
    test.processes.script('git', upstream, exited(128, '', 'no upstream'));

    expect(withUpstream).toBe(true);
    expect(await test.git.hasUpstream(ROOT)).toBe(false);
  });

  it('changedPaths_RenameAndUntracked_EveryPathNamed', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git(
        'status',
        '--porcelain=v1',
        '-z',
        '--untracked-files=all',
        '--',
        'plugins/w',
      ),
      exited(
        0,
        'R  plugins/w/new.md\0plugins/w/old.md\0' +
          '?? plugins/w/untracked.md\0' +
          ' M plugins/w/modified.md\0',
      ),
    );

    expect(await test.git.changedPaths(ROOT, 'plugins/w')).toEqual([
      'plugins/w/new.md',
      'plugins/w/old.md',
      'plugins/w/untracked.md',
      'plugins/w/modified.md',
    ]);
  });

  it('changedPaths_WorktreeRename_NextRecordStillRead', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git('status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.'),
      exited(0, ' R b.md\0hooks.json\0 M a.md\0'),
    );

    expect(await test.git.changedPaths(ROOT, '.')).toEqual([
      'b.md',
      'hooks.json',
      'a.md',
    ]);
  });

  it('changedPaths_ExitsNonZero_RejectsNamingTheRun', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git('status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.'),
      exited(128, '', 'fatal: bad\n'),
    );

    await expect(test.git.changedPaths(ROOT, '.')).rejects.toThrow(
      /128.*fatal: bad/,
    );
  });

  it('unpushedPaths_NameOnlyOutput_Paths', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git('diff', '--name-only', '-z', '@{u}...HEAD', '--', 'plugins/w'),
      exited(0, 'plugins/w/a.md\0plugins/w/hooks/hooks.json\0'),
    );

    expect(await test.git.unpushedPaths(ROOT, 'plugins/w')).toEqual([
      'plugins/w/a.md',
      'plugins/w/hooks/hooks.json',
    ]);
  });

  it('upstreamBlobs_LsTreeOutput_BlobsOnly', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git('ls-tree', '-r', '-z', '@{u}', '--', 'plugins/w'),
      exited(
        0,
        `100644 blob ${SHA_A}\tplugins/w/a.md\0` +
          `160000 commit ${SHA_B}\tplugins/w/sub\0` +
          `100755 blob ${SHA_B}\tplugins/w/run.sh\0`,
      ),
    );

    expect(await test.git.upstreamBlobs(ROOT, 'plugins/w')).toEqual(
      new Map([
        ['plugins/w/a.md', SHA_A],
        ['plugins/w/run.sh', SHA_B],
      ]),
    );
  });

  it.each([
    { case: 'exits 0', result: exited(0), failed: false },
    { case: 'exits 1', result: exited(1), failed: true },
    {
      case: 'times out',
      result: { code: -1, stdout: '', stderr: '', timedOut: true },
      failed: true,
    },
    { case: 'cannot start', result: null, failed: true },
  ])(
    'fetch when git $case: failed $failed, capped at the timeout',
    async ({ result, failed }) => {
      const test = setUp();
      if (result !== null) {
        test.processes.script('git', git('fetch', '--quiet'), result);
      }

      expect(await test.git.fetch(ROOT, 15000)).toBe(failed);
      expect(test.processes.runs[0].timeoutMs).toBe(15000);
    },
  );

  it.each([
    { case: 'names a commit', result: exited(0, `${SHA_A}\n`), sha: SHA_A },
    { case: 'names none', result: exited(1), sha: null },
  ])('resolveCommit when the ref $case: $sha', async ({ result, sha }) => {
    const test = setUp();
    test.processes.script(
      'git',
      git('rev-parse', '--verify', '--quiet', 'origin/main^{commit}'),
      result,
    );

    expect(await test.git.resolveCommit(ROOT, 'origin/main')).toBe(sha);
  });

  it('resolveCommit_ExitsAboveOne_RejectsNamingTheRun', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git('rev-parse', '--verify', '--quiet', 'origin/main^{commit}'),
      exited(128, '', 'fatal: not a git repository'),
    );

    await expect(test.git.resolveCommit(ROOT, 'origin/main')).rejects.toThrow(
      'git rev-parse exited 128: fatal: not a git repository',
    );
  });

  it.each([
    { case: 'exits 0', code: 0, isAncestor: true },
    { case: 'exits 1', code: 1, isAncestor: false },
  ])('isAncestor when git $case: $isAncestor', async ({ code, isAncestor }) => {
    const test = setUp();
    test.processes.script(
      'git',
      git('merge-base', '--is-ancestor', SHA_A, SHA_B),
      exited(code),
    );

    expect(await test.git.isAncestor(ROOT, SHA_A, SHA_B)).toBe(isAncestor);
  });

  it('isAncestor_ExitsAboveOne_RejectsNamingTheRun', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git('merge-base', '--is-ancestor', SHA_A, SHA_B),
      exited(128, '', 'fatal: Not a valid commit name'),
    );

    await expect(test.git.isAncestor(ROOT, SHA_A, SHA_B)).rejects.toThrow(
      'git merge-base exited 128: fatal: Not a valid commit name',
    );
  });

  it('lastFetch_RelativeFetchHead_ModifiedIso', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git('rev-parse', '--git-path', 'FETCH_HEAD'),
      exited(0, '.git/FETCH_HEAD\n'),
    );
    test.clock.time = Date.parse('2026-10-24T09:30:00.000Z');
    await test.files.write(`${ROOT}/.git/FETCH_HEAD`, '');

    expect(await test.git.lastFetch(ROOT)).toBe('2026-10-24T09:30:00.000Z');
  });

  it('lastFetch_NoFetchHead_Null', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git('rev-parse', '--git-path', 'FETCH_HEAD'),
      exited(0, '.git/FETCH_HEAD\n'),
    );

    expect(await test.git.lastFetch(ROOT)).toBeNull();
  });

  it('lastFetch_RevParseFails_Null', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git('rev-parse', '--git-path', 'FETCH_HEAD'),
      exited(128, '', 'fatal: not a git repository'),
    );
    await test.files.write(`${ROOT}/.git/FETCH_HEAD`, '');

    expect(await test.git.lastFetch(ROOT)).toBeNull();
  });

  it.each([
    {
      case: 'holds the path',
      listing: `100644 blob ${SHA_A}\tdocs/followups.md\0`,
      text: '# Follow-ups\n',
    },
    { case: 'lacks it', listing: '', text: null },
  ])('fileAt when the tree $case', async ({ listing, text }) => {
    const test = setUp();
    test.processes.script(
      'git',
      git(
        '--literal-pathspecs',
        'ls-tree',
        '-z',
        SHA_B,
        '--',
        'docs/followups.md',
      ),
      exited(0, listing),
    );
    test.processes.script(
      'git',
      git('cat-file', 'blob', SHA_A),
      exited(0, '# Follow-ups\n'),
    );

    expect(await test.git.fileAt(ROOT, SHA_B, 'docs/followups.md')).toBe(text);
  });

  // `countCommits` peels each ref to its commit, `diffStat` to its tree.
  function revParse(ref: string, kind: 'commit' | 'tree'): string[] {
    return git('rev-parse', '--verify', '--quiet', `${ref}^{${kind}}`);
  }
  const REV_LIST = git('rev-list', '--count', `${SHA_A}..${SHA_B}`);
  const NUMSTAT = git(
    'diff',
    '--numstat',
    '-z',
    '--find-renames',
    SHA_A,
    SHA_B,
  );

  // Scripts the `from` and `to` rev-parses; a null result is left unscripted,
  // so running it rejects.
  function scriptRange(
    test: ReturnType<typeof setUp>,
    kind: 'commit' | 'tree',
    from: ProcessResult,
    to: ProcessResult | null,
  ) {
    test.processes.script('git', revParse('origin/main', kind), from);
    if (to !== null) {
      test.processes.script('git', revParse('feature/x', kind), to);
    }
  }

  it.each([
    {
      case: 'both resolve',
      from: exited(0, `${SHA_A}\n`),
      to: exited(0, `${SHA_B}\n`),
      revList: exited(0, '7\n'),
      result: 7,
      runs: 3,
    },
    {
      case: 'to is behind from',
      from: exited(0, `${SHA_A}\n`),
      to: exited(0, `${SHA_B}\n`),
      revList: exited(0, '0\n'),
      result: 0,
      runs: 3,
    },
    {
      case: 'from names none',
      from: exited(1),
      to: null,
      revList: null,
      result: null,
      runs: 1,
    },
    {
      case: 'to names none',
      from: exited(0, `${SHA_A}\n`),
      to: exited(1),
      revList: null,
      result: null,
      runs: 2,
    },
  ])('countCommits when $case', async ({ from, to, revList, result, runs }) => {
    const test = setUp();
    scriptRange(test, 'commit', from, to);
    if (revList !== null) {
      test.processes.script('git', REV_LIST, revList);
    }

    expect(await test.git.countCommits(ROOT, 'origin/main', 'feature/x')).toBe(
      result,
    );
    expect(test.processes.runs.length).toBe(runs);
  });

  it.each([
    {
      case: 'text, binary and rename',
      from: exited(0, `${SHA_A}\n`),
      to: exited(0, `${SHA_B}\n`),
      numstat: exited(
        0,
        '12\t3\tsrc/a.ts\0-\t-\tassets/i.png\0' +
          '4\t9\t\0old/b.ts\0new/b.ts\0',
      ),
      result: { files: 3, added: 16, removed: 12 },
      runs: 3,
    },
    {
      case: 'empty diff',
      from: exited(0, `${SHA_A}\n`),
      to: exited(0, `${SHA_B}\n`),
      numstat: exited(0, ''),
      result: { files: 0, added: 0, removed: 0 },
      runs: 3,
    },
    {
      case: 'from names none',
      from: exited(1),
      to: null,
      numstat: null,
      result: null,
      runs: 1,
    },
    {
      case: 'to names none',
      from: exited(0, `${SHA_A}\n`),
      to: exited(1),
      numstat: null,
      result: null,
      runs: 2,
    },
  ])('diffStat when $case', async ({ from, to, numstat, result, runs }) => {
    const test = setUp();
    scriptRange(test, 'tree', from, to);
    if (numstat !== null) {
      test.processes.script('git', NUMSTAT, numstat);
    }

    expect(await test.git.diffStat(ROOT, 'origin/main', 'feature/x')).toEqual(
      result,
    );
    expect(test.processes.runs.length).toBe(runs);
  });

  const countCommitsCall = (adapter: Git) =>
    adapter.countCommits(ROOT, 'origin/main', 'feature/x');
  const diffStatCall = (adapter: Git) =>
    adapter.diffStat(ROOT, 'origin/main', 'feature/x');
  const BAD_REVISION = exited(128, '', 'fatal: bad revision');

  it.each([
    {
      case: 'countCommits, rev-list exits',
      call: countCommitsCall,
      from: exited(0, `${SHA_A}\n`),
      to: exited(0, `${SHA_B}\n`),
      run: 'rev-list',
      error: 'git rev-list exited 128: fatal: bad revision',
      ranRun: true,
    },
    {
      case: 'countCommits, from rev-parse exits',
      call: countCommitsCall,
      from: BAD_REVISION,
      to: null,
      run: 'rev-list',
      error: /^git rev-parse exited 128:/,
      ranRun: false,
    },
    {
      case: 'countCommits, to rev-parse exits',
      call: countCommitsCall,
      from: exited(0, `${SHA_A}\n`),
      to: BAD_REVISION,
      run: 'rev-list',
      error: /^git rev-parse exited 128:/,
      ranRun: false,
    },
    {
      case: 'diffStat, diff exits',
      call: diffStatCall,
      from: exited(0, `${SHA_A}\n`),
      to: exited(0, `${SHA_B}\n`),
      run: 'diff',
      error: 'git diff exited 128: fatal: bad revision',
      ranRun: true,
    },
    {
      case: 'diffStat, from rev-parse exits',
      call: diffStatCall,
      from: BAD_REVISION,
      to: null,
      run: 'diff',
      error: /^git rev-parse exited 128:/,
      ranRun: false,
    },
    {
      case: 'diffStat, to rev-parse exits',
      call: diffStatCall,
      from: exited(0, `${SHA_A}\n`),
      to: BAD_REVISION,
      run: 'diff',
      error: /^git rev-parse exited 128:/,
      ranRun: false,
    },
  ])(
    'countCommitsAndDiffStat_ExitsNonZero_RejectsNamingTheRun ($case)',
    async ({ call, from, to, run, error, ranRun }) => {
      const test = setUp();
      scriptRange(test, call === diffStatCall ? 'tree' : 'commit', from, to);
      test.processes.script('git', REV_LIST, BAD_REVISION);
      test.processes.script('git', NUMSTAT, BAD_REVISION);

      await expect(call(test.git)).rejects.toThrow(error);
      expect(test.processes.runs.some((ran) => ran.args[2] === run)).toBe(
        ranRun,
      );
    },
  );

  function logArgs(limit: number, ...paths: string[]): string[] {
    return git(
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
    );
  }

  it('log_ScriptedOutput_ParsesRecords', async () => {
    const test = setUp();
    const newer = '2026-11-05T10:00:00-06:00';
    const older = '2026-11-04T09:00:00Z';
    test.processes.script(
      'git',
      logArgs(5, 'x y.md', 'z.md'),
      exited(
        0,
        `\0${SHA_A}\0${newer}\0a | b\tc\0\nx y.md\0z.md\0` +
          `\0${SHA_B}\0${older}\0\0\nz.md\0`,
      ),
    );

    expect(await test.git.log(ROOT, ['x y.md', 'z.md'], 5)).toEqual([
      {
        sha: SHA_A,
        subject: 'a | b\tc',
        at: newer,
        paths: ['x y.md', 'z.md'],
      },
      { sha: SHA_B, subject: '', at: older, paths: ['z.md'] },
    ]);
  });

  it('log_ExitsZeroWithNoOutput_NoCommits', async () => {
    const test = setUp();
    test.processes.script('git', logArgs(5, 'a.md'), exited(0));

    expect(await test.git.log(ROOT, ['a.md'], 5)).toEqual([]);
  });

  it('log_NoPaths_RunsNothing', async () => {
    const test = setUp();

    expect(await test.git.log(ROOT, [], 5)).toEqual([]);
    expect(test.processes.runs).toEqual([]);
  });

  it('log_ExitsNonZero_Rejects', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      logArgs(5, 'a.md'),
      exited(128, '', 'fatal: bad\n'),
    );

    await expect(test.git.log(ROOT, ['a.md'], 5)).rejects.toThrow(
      'git log exited 128',
    );
  });

  function firstAddedArgs(filePath: string, text: string): string[] {
    return git(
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
      filePath,
    );
  }

  it('firstAdded_ScriptedOutput_OldestRecord', async () => {
    const test = setUp();
    const older = '2026-11-04T09:00:00Z';
    const newer = '2026-11-05T10:00:00-06:00';
    test.processes.script(
      'git',
      firstAddedArgs('docs/followups.md', '### Item'),
      exited(
        0,
        `\0${SHA_A}\0${older}\0add item\0\ndocs/followups.md\0` +
          `\0${SHA_B}\0${newer}\0re-add item\0\ndocs/followups.md\0`,
      ),
    );

    expect(
      await test.git.firstAdded(ROOT, 'docs/followups.md', '### Item'),
    ).toEqual({
      sha: SHA_A,
      subject: 'add item',
      at: older,
      paths: ['docs/followups.md'],
    });
  });

  it('firstAdded_ExitsZeroWithNoOutput_Null', async () => {
    const test = setUp();
    test.processes.script('git', firstAddedArgs('a.md', '### Item'), exited(0));

    expect(await test.git.firstAdded(ROOT, 'a.md', '### Item')).toBeNull();
  });

  it('firstAdded_EmptyText_RunsNothing', async () => {
    const test = setUp();

    expect(await test.git.firstAdded(ROOT, 'a.md', '')).toBeNull();
    expect(test.processes.runs).toEqual([]);
  });

  it('firstAdded_ExitsNonZero_Rejects', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      firstAddedArgs('a.md', '### Item'),
      exited(128, '', 'fatal: bad\n'),
    );

    await expect(test.git.firstAdded(ROOT, 'a.md', '### Item')).rejects.toThrow(
      'git log exited 128',
    );
  });

  it('firstAdded_TextStartingWithDash_AttachedToS', async () => {
    const test = setUp();
    const args = firstAddedArgs('a.md', '--x');
    const at = '2026-11-04T09:00:00Z';
    test.processes.script(
      'git',
      args,
      exited(0, `\0${SHA_A}\0${at}\0dash\0\na.md\0`),
    );

    expect((await test.git.firstAdded(ROOT, 'a.md', '--x'))?.sha).toBe(SHA_A);
  });

  it.each([
    {
      case: 'two heads',
      result: exited(
        0,
        `${SHA_A}\trefs/heads/releases/physics-fun/0.12\n` +
          `${SHA_B}\trefs/heads/releases/physics-fun/0.13\n`,
      ),
      expected: [
        { name: 'releases/physics-fun/0.12', sha: SHA_A },
        { name: 'releases/physics-fun/0.13', sha: SHA_B },
      ],
    },
    { case: 'no match', result: exited(0, ''), expected: [] },
    {
      case: 'exits 128',
      result: exited(
        128,
        '',
        "fatal: 'origin' does not appear to be a git repository",
      ),
      expected: null,
    },
    {
      case: 'times out',
      result: { code: -1, stdout: '', stderr: '', timedOut: true },
      expected: null,
    },
    {
      case: 'cannot start',
      result: new Error('Could not run git: spawn git ENOENT'),
      expected: null,
    },
  ])(
    'remoteHeads_Outcome_HeadsOrNull ($case)',
    async ({ result, expected }) => {
      const test = setUp();
      test.processes.script(
        'git',
        git(
          'ls-remote',
          '--heads',
          'origin',
          'refs/heads/releases/physics-fun/*',
        ),
        result,
      );

      expect(
        await test.git.remoteHeads(ROOT, 'releases/physics-fun/*'),
      ).toEqual(expected);
      expect(test.processes.runs[0].timeoutMs).toBe(15000);
    },
  );

  it.each([
    {
      case: 'held',
      sha: SHA_A,
      result: exited(0, 'Fix the level loader\n'),
      expected: 'Fix the level loader',
      runs: 1,
    },
    {
      case: 'missing',
      sha: SHA_B,
      result: exited(128, '', 'fatal: bad object'),
      expected: null,
      runs: 1,
    },
    {
      case: 'option text',
      sha: '--output=x',
      result: null,
      expected: null,
      runs: 0,
    },
    { case: 'ref name', sha: 'HEAD', result: null, expected: null, runs: 0 },
  ])(
    'commitSubject_Outcome_SubjectOrNull ($case)',
    async ({ sha, result, expected, runs }) => {
      const test = setUp();
      const show = git(
        'show',
        '-s',
        '--no-show-signature',
        '--format=%s',
        `${sha}^{commit}`,
        '--',
      );
      if (result !== null) {
        test.processes.script('git', show, result);
      }

      expect(await test.git.commitSubject(ROOT, sha)).toBe(expected);
      expect(test.processes.runs.map((run) => run.args)).toEqual(
        Array.from({ length: runs }, () => show),
      );
    },
  );

  it('commitSubject_CannotStart_Rejects', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      git(
        'show',
        '-s',
        '--no-show-signature',
        '--format=%s',
        `${SHA_A}^{commit}`,
        '--',
      ),
      new Error('Could not run git: spawn git ENOENT'),
    );

    await expect(test.git.commitSubject(ROOT, SHA_A)).rejects.toThrow(
      'Could not run git',
    );
  });

  function branchesArgs(): string[] {
    return git(
      'for-each-ref',
      '--sort=-committerdate',
      '--format=%(refname)%00%(symref)%00%(committerdate:iso-strict)',
      'refs/heads',
      'refs/remotes',
    );
  }

  function matchingArgs(pattern: string, since: string | null): string[] {
    return git(
      'log',
      '--exclude=refs/stash',
      '--all',
      '--no-show-signature',
      '--regexp-ignore-case',
      '--extended-regexp',
      `--grep=${pattern}`,
      ...(since === null ? [] : [`--since=${since}`]),
      '--format=%x00%H%x00%cI%x00%s',
      '-z',
    );
  }

  it('branches_ForEachRefOutput_LocalAndRemoteWithoutSymbolicHead', async () => {
    const test = setUp();
    const newer = '2026-11-05T10:00:00-06:00';
    const older = '2026-11-04T09:00:00Z';
    test.processes.script(
      'git',
      branchesArgs(),
      exited(
        0,
        `refs/heads/main\0\0${newer}\n` +
          `refs/remotes/origin/PROJ-7-x\0\0${older}\n` +
          `refs/remotes/origin/HEAD\0refs/remotes/origin/main\0${older}\n`,
      ),
    );

    expect(await test.git.branches(ROOT)).toEqual([
      { name: 'main', at: newer, isRemote: false },
      { name: 'origin/PROJ-7-x', at: older, isRemote: true },
    ]);
  });

  it('branches_ExitsNonZero_RejectsNamingTheRun', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      branchesArgs(),
      exited(128, '', 'fatal: not a git repository'),
    );

    await expect(test.git.branches(ROOT)).rejects.toThrow(
      'git for-each-ref exited 128',
    );
  });

  it('commitsMatching_ScriptedOutput_ParsesRecordsWithNoPaths', async () => {
    const test = setUp();
    const since = '2026-11-01T00:00:00Z';
    const newer = '2026-11-05T10:00:00-06:00';
    const older = '2026-11-04T09:00:00Z';
    test.processes.script(
      'git',
      matchingArgs('PROJ-7', since),
      exited(
        0,
        `\0${SHA_A}\0${newer}\0Merge PROJ-7\0\0${SHA_B}\0${older}\0fix\0`,
      ),
    );

    expect(await test.git.commitsMatching(ROOT, 'PROJ-7', since)).toEqual([
      { sha: SHA_A, subject: 'Merge PROJ-7', at: newer, paths: [] },
      { sha: SHA_B, subject: 'fix', at: older, paths: [] },
    ]);
  });

  it('commitsMatching_NullSince_NoSinceArg', async () => {
    const test = setUp();
    test.processes.script('git', matchingArgs('PROJ-7', null), exited(0));

    expect(await test.git.commitsMatching(ROOT, 'PROJ-7', null)).toEqual([]);
  });

  it('commitsMatching_EmptyPattern_RunsNothing', async () => {
    const test = setUp();

    expect(await test.git.commitsMatching(ROOT, '', null)).toEqual([]);
    expect(test.processes.runs).toEqual([]);
  });

  it('commitsMatching_ExitsNonZero_Rejects', async () => {
    const test = setUp();
    test.processes.script(
      'git',
      matchingArgs('PROJ-7', null),
      exited(128, '', 'fatal: bad\n'),
    );

    await expect(
      test.git.commitsMatching(ROOT, 'PROJ-7', null),
    ).rejects.toThrow('git log exited 128');
  });

  it('addedLines_NoPaths_RunsNothing', async () => {
    const test = setUp();

    expect(await test.git.addedLines(ROOT, SHA_A, SHA_B, [])).toEqual([]);
    expect(test.processes.runs).toEqual([]);
  });
});

// The real-clone test runs the machine's git, which a machine without git on
// the PATH cannot.
const gitOnPath = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const isWindows = osPlatform(process.platform) === 'windows';

// Each test runs real git: a second or two alone, past 5 s on a busy machine.
describe('createProcessGit over a real clone', { timeout: 30_000 }, () => {
  const processes = hostNodeProcesses();
  // The real clone's paths are this machine's, so its OS's adapters read and
  // copy them.
  const deps = {
    files: createNodeFiles({
      trashItem: () => Promise.reject(new Error('no git test trashes')),
      os: osPlatform(process.platform),
    }),
    paths: isWindows ? windowsPaths : posixPaths,
  };
  const adapter = createProcessGit({ processes, ...deps });
  let root = '';

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  async function run(...args: string[]): Promise<string> {
    const result = await processes.run('git', ['-C', root, ...args]);
    expect(result.code).toBe(0);
    return result.stdout;
  }

  // A clone whose git reads no user or system config, so no signing or hook
  // the user set runs.
  function isolateGitConfig() {
    vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    vi.stubEnv('GIT_AUTHOR_NAME', 'Test');
    vi.stubEnv('GIT_AUTHOR_EMAIL', 'test@example.com');
    vi.stubEnv('GIT_COMMITTER_NAME', 'Test');
    vi.stubEnv('GIT_COMMITTER_EMAIL', 'test@example.com');
  }

  it.skipIf(!gitOnPath)(
    'resolveCommitAndIsAncestor_TwoCommits_OlderIsAncestorOfNewer',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      await run('init', '--quiet', '--initial-branch=main');
      await run('commit', '--quiet', '--allow-empty', '-m', 'first');
      const first = (await run('rev-parse', 'HEAD')).trim();
      await run('commit', '--quiet', '--allow-empty', '-m', 'second');

      const second = await adapter.resolveCommit(root, 'main');

      expect(second).not.toBe(first);
      expect(second).toBe((await run('rev-parse', 'HEAD')).trim());
      expect(await adapter.resolveCommit(root, 'origin/main')).toBeNull();
      expect(await adapter.isAncestor(root, first, second ?? '')).toBe(true);
      expect(await adapter.isAncestor(root, second ?? '', first)).toBe(false);
    },
  );

  it.skipIf(!gitOnPath)(
    'currentBranch_RealClone_BranchThenShortCommitWhenDetached',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      await run('init', '--quiet', '--initial-branch=trunk');
      writeFileSync(path.join(root, 'a.md'), '');
      await run('add', '--', 'a.md');
      await run('commit', '--quiet', '-m', 'first');

      expect(await adapter.currentBranch(root)).toBe('trunk');

      await run('checkout', '--quiet', '--detach');
      const shortCommit = (await run('rev-parse', '--short', 'HEAD')).trim();
      expect(await adapter.currentBranch(root)).toBe(shortCommit);
    },
  );

  it.skipIf(!gitOnPath)(
    'isLinkedWorktree_MainCloneAndWorktreeAdded_OnlyTheWorktree',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      const linked = path.join(root, 'linked');
      const main = path.join(root, 'main');
      mkdirSync(main);
      await run('-C', main, 'init', '--quiet');
      writeFileSync(path.join(main, 'a.md'), '');
      await run('-C', main, 'add', '--', 'a.md');
      await run('-C', main, 'commit', '--quiet', '-m', 'first');
      await run('-C', main, 'worktree', 'add', '--quiet', linked);

      expect(await adapter.isLinkedWorktree(main)).toBe(false);
      expect(await adapter.isLinkedWorktree(linked)).toBe(true);
    },
  );

  it.skipIf(!gitOnPath)(
    'worktreesAndCommonDir_MainCloneAndWorktreeAdded_MainFirstAndOneCommonDir',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      const linked = path.join(root, 'linked');
      const main = path.join(root, 'main');
      mkdirSync(main);
      await run('-C', main, 'init', '--quiet');
      writeFileSync(path.join(main, 'a.md'), '');
      await run('-C', main, 'add', '--', 'a.md');
      await run('-C', main, 'commit', '--quiet', '-m', 'first');
      await run('-C', main, 'worktree', 'add', '--quiet', linked);

      expect(
        (await adapter.worktrees(main)).map((tree) => [
          realpathSync(tree.path),
          tree.isMain,
        ]),
      ).toEqual([
        [realpathSync(main), true],
        [realpathSync(linked), false],
      ]);
      const commonDir = realpathSync(path.join(main, '.git'));
      expect(realpathSync(await adapter.commonDir(main))).toBe(commonDir);
      expect(realpathSync(await adapter.commonDir(linked))).toBe(commonDir);
    },
  );

  it.skipIf(!gitOnPath)(
    'log_RealRepo_NewestFirstAndOnlyAskedPaths',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      const subject = 'sub | with\ttab';
      await run('init', '--quiet');
      writeFileSync(path.join(root, 'a b.md'), '');
      writeFileSync(path.join(root, 'c.md'), '');
      writeFileSync(path.join(root, 'other.md'), '');
      await run('add', '--', 'a b.md', 'c.md', 'other.md');
      await run('commit', '--quiet', '-m', 'first');
      writeFileSync(path.join(root, 'a b.md'), 'changed\n');
      writeFileSync(path.join(root, 'other.md'), 'changed\n');
      await run('add', '--', 'a b.md', 'other.md');
      await run('commit', '--quiet', '-m', subject);

      const commits = await adapter.log(root, ['a b.md', 'c.md'], 5);

      expect(commits.map((commit) => commit.subject)).toEqual([
        subject,
        'first',
      ]);
      expect(commits.map((commit) => commit.paths)).toEqual([
        ['a b.md'],
        ['a b.md', 'c.md'],
      ]);
      for (const commit of commits) {
        expect(Date.parse(commit.at)).not.toBeNaN();
      }
      expect(await adapter.log(root, ['a b.md', 'c.md'], 1)).toHaveLength(1);
    },
  );

  it.skipIf(!gitOnPath)(
    'firstAdded_RealRepo_FirstCommitAddingTheText',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      const commitTexts = async (
        subject: string,
        texts: Record<string, string>,
      ) => {
        for (const [file, text] of Object.entries(texts)) {
          writeFileSync(path.join(root, file), text);
        }
        await run('add', '--', ...Object.keys(texts));
        await run('commit', '--quiet', '-m', subject);
      };
      await run('init', '--quiet');
      await commitTexts('first', { 'a.md': '', 'b.md': 'x\n', 'c.md': '' });
      await commitTexts('item in other file', { 'b.md': 'x\n### Item\n' });
      await commitTexts('add item', { 'a.md': '### Item\n' });
      await commitTexts('edit other', { 'b.md': 'y\n### Item\n' });
      await commitTexts('remove item', { 'a.md': '' });
      await commitTexts('re-add item', { 'a.md': '### Item\n' });
      await commitTexts('longer title', { 'c.md': '### Item two\n' });
      await commitTexts('short title', { 'c.md': '### Item two\n### Item\n' });

      const added = await adapter.firstAdded(root, 'a.md', '### Item');

      expect(added?.subject).toBe('add item');
      expect(added?.paths).toEqual(['a.md']);
      expect(await adapter.firstAdded(root, 'a.md', '### Never')).toBeNull();
      expect(
        (await adapter.firstAdded(root, 'c.md', '### Item'))?.subject,
      ).toBe('longer title');
      expect(
        (await adapter.firstAdded(root, 'c.md', '### Item\n'))?.subject,
      ).toBe('short title');
    },
  );

  it.skipIf(!gitOnPath)(
    'remoteHeadsAndCommitSubject_BareOrigin_AnchoredHeadsAndSubject',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      const origin = path.join(root, 'origin.git');
      const clone = path.join(root, 'clone');
      await run('init', '--quiet', '--bare', origin);
      await run('clone', '--quiet', origin, clone);
      writeFileSync(path.join(clone, 'a.md'), '');
      await run('-C', clone, 'add', '--', 'a.md');
      await run('-C', clone, 'commit', '--quiet', '-m', 'first');
      await run(
        '-C',
        clone,
        'push',
        '--quiet',
        'origin',
        'HEAD:refs/heads/main',
        'HEAD:refs/heads/feature/main',
        'HEAD:refs/heads/releases/x/1',
      );
      const sha = (await run('-C', clone, 'rev-parse', 'HEAD')).trim();

      expect(await adapter.remoteHeads(clone, 'main')).toEqual([
        { name: 'main', sha },
      ]);
      expect(await adapter.remoteHeads(clone, 'releases/x/*')).toEqual([
        { name: 'releases/x/1', sha },
      ]);
      expect(await adapter.remoteHeads(clone, 'nope')).toEqual([]);
      expect(await adapter.commitSubject(clone, sha)).toBe('first');
      expect(await adapter.commitSubject(clone, '0'.repeat(40))).toBeNull();
      const tree = (await run('-C', clone, 'rev-parse', 'HEAD^{tree}')).trim();
      expect(await adapter.commitSubject(clone, tree)).toBeNull();
    },
  );

  // `main` with `first` and `main work`, and `side` with `side work`, not
  // yet merged.
  async function initMainAndSide() {
    root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
    await run('init', '--quiet', '--initial-branch=main');
    await run('commit', '--quiet', '--allow-empty', '-m', 'first');
    await run('checkout', '--quiet', '-b', 'side');
    await run('commit', '--quiet', '--allow-empty', '-m', 'side work');
    await run('checkout', '--quiet', 'main');
    await run('commit', '--quiet', '--allow-empty', '-m', 'main work');
  }

  it.skipIf(!gitOnPath)(
    'commitsMatching_RealClone_MergeBodyMatchesCaseInsensitively',
    async () => {
      isolateGitConfig();
      await initMainAndSide();
      await run(
        'merge',
        '--quiet',
        '--no-ff',
        'side',
        '-m',
        'Merge side',
        '-m',
        'Closes proj-7',
      );
      const merge = (await run('rev-parse', 'HEAD')).trim();

      const commits = await adapter.commitsMatching(root, 'PROJ-7', null);

      expect(commits).toHaveLength(1);
      expect(commits[0]).toMatchObject({
        sha: merge,
        subject: 'Merge side',
        paths: [],
      });
      const dayAhead = new Date(Date.now() + 86_400_000).toISOString();
      expect(await adapter.commitsMatching(root, 'PROJ-7', dayAhead)).toEqual(
        [],
      );
    },
  );

  it.skipIf(!gitOnPath)('commitsMatching_RealClone_StashLeftOut', async () => {
    isolateGitConfig();
    root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
    await run('init', '--quiet', '--initial-branch=main');
    writeFileSync(path.join(root, 'a.txt'), 'first\n');
    await run('add', '--', 'a.txt');
    await run('commit', '--quiet', '-m', 'first');
    await run('checkout', '--quiet', '-b', 'proj-7-x');
    writeFileSync(path.join(root, 'a.txt'), 'changed\n');
    await run('stash', 'push', '--quiet');

    expect(await adapter.commitsMatching(root, 'PROJ-7', null)).toEqual([]);
  });

  it.skipIf(!gitOnPath)(
    'countCommitsAndDiffStat_RealClone_CountsCommitsAndFiles',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      await run('init', '--quiet', '--initial-branch=main');
      writeFileSync(path.join(root, 'a.md'), 'one\ntwo\n');
      writeFileSync(path.join(root, 'old.md'), '1\n2\n3\n4\n5\n');
      await run('add', '--', 'a.md', 'old.md');
      await run('commit', '--quiet', '-m', 'base');
      const base = (await run('rev-parse', 'HEAD')).trim();
      writeFileSync(path.join(root, 'a.md'), 'one\ntwo\nthree\n');
      await run('add', '--', 'a.md');
      await run('commit', '--quiet', '-m', 'add a line');
      writeFileSync(path.join(root, 'b.bin'), new Uint8Array([0, 1, 2, 0]));
      await run('mv', 'old.md', 'new.md');
      await run('add', '--', 'b.bin');
      await run('commit', '--quiet', '-m', 'binary and rename');

      expect(await adapter.countCommits(root, base, 'HEAD')).toBe(2);
      expect(await adapter.countCommits(root, 'HEAD', base)).toBe(0);
      expect(await adapter.diffStat(root, base, 'HEAD')).toEqual({
        files: 3,
        added: 1,
        removed: 0,
      });
      expect(await adapter.fileAt(root, base, 'a.md')).toBe('one\ntwo\n');
    },
  );

  it.skipIf(!gitOnPath)(
    'branches_RealClone_LocalAndRemoteWithDates',
    async () => {
      isolateGitConfig();
      await initMainAndSide();
      await run('update-ref', 'refs/remotes/origin/side', 'side');
      await run(
        'symbolic-ref',
        'refs/remotes/origin/HEAD',
        'refs/remotes/origin/side',
      );

      const branches = await adapter.branches(root);

      const named = branches.map(
        (branch) => `${branch.name} ${String(branch.isRemote)}`,
      );
      expect(new Set(named)).toEqual(
        new Set(['main false', 'side false', 'origin/side true']),
      );
      expect(branches).toHaveLength(3);
      for (const branch of branches) {
        expect(Date.parse(branch.at)).not.toBeNaN();
      }
    },
  );

  function writeFiles(texts: Record<string, string>) {
    for (const [file, text] of Object.entries(texts)) {
      writeFileSync(path.join(root, file), text);
    }
  }

  async function commitFiles(subject: string, texts: Record<string, string>) {
    writeFiles(texts);
    await run('add', '--', ...Object.keys(texts));
    await run('commit', '--quiet', '-m', subject);
  }

  // The temp index files and their copies' temp files left in the git folder.
  function contentIdLeftovers(): string[] {
    return readdirSync(path.join(root, '.git')).filter((name) =>
      name.includes('wigley-content-id-'),
    );
  }

  async function treePaths(tree: string): Promise<string[]> {
    const listing = await run('ls-tree', '-r', '--name-only', '-z', tree);
    return listing.split('\0').filter((name) => name !== '');
  }

  it.skipIf(!gitOnPath)(
    'worktreeContentId_StagedUnstagedAndUntracked_TreeHoldsAllIndexUntouched',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      await run('init', '--quiet', '--initial-branch=main');
      await commitFiles('base', {
        '.gitignore': 'ignored.md\n',
        'a.md': '1\n',
      });
      writeFiles({ 'staged.md': 's\n' });
      await run('add', '--', 'staged.md');
      writeFiles({ 'a.md': '1\n2\n', 'new.md': 'n\n', 'ignored.md': 'i\n' });
      // `status` may refresh the index, so it runs before the bytes are read.
      const statusBefore = await run('status', '--porcelain');
      const indexPath = path.join(root, '.git', 'index');
      const indexBefore = readFileSync(indexPath);

      const contentId = await adapter.worktreeContentId(root);

      expect(readFileSync(indexPath).equals(indexBefore)).toBe(true);
      expect(await run('status', '--porcelain')).toBe(statusBefore);
      expect(await treePaths(contentId)).toEqual([
        '.gitignore',
        'a.md',
        'new.md',
        'staged.md',
      ]);
      expect(await run('show', `${contentId}:a.md`)).toBe('1\n2\n');
      expect(contentIdLeftovers()).toEqual([]);
      expect(await adapter.worktreeContentId(root)).toBe(contentId);
    },
  );

  it.skipIf(!gitOnPath)(
    'worktreeContentId_NoIndexYet_TreeHoldsUntrackedFile',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      await run('init', '--quiet');
      writeFiles({ 'a.md': 'a\n' });

      const contentId = await adapter.worktreeContentId(root);

      expect(await treePaths(contentId)).toEqual(['a.md']);
      expect(contentIdLeftovers()).toEqual([]);
    },
  );

  it.skipIf(!gitOnPath)(
    'worktreeContentId_WriteTreeFails_RejectsAndLeavesNoTempIndex',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      await run('init', '--quiet');
      await commitFiles('base', { 'a.md': 'a\n' });
      writeFiles({ 'b.md': 'b\n' });
      const failingWriteTree: ProcessRunner = {
        ...processes,
        run: (command, args, options) =>
          args.includes('write-tree')
            ? Promise.resolve(exited(128, '', 'fatal: forced'))
            : processes.run(command, args, options),
      };
      const failing = createProcessGit({
        processes: failingWriteTree,
        ...deps,
      });

      await expect(failing.worktreeContentId(root)).rejects.toThrow(
        'git write-tree exited 128: fatal: forced',
      );
      expect(contentIdLeftovers()).toEqual([]);
    },
  );

  it.skipIf(!gitOnPath)(
    'changesAddedLinesAndDiffStat_HeadToContentId_DeletedRenamedAndSkipLine',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      await run('init', '--quiet');
      await commitFiles('base', {
        'a.test.ts': "it('a');\n",
        'b.test.ts': "describe('b', () => {\n  it('y');\n});\n",
        'old.md': 'one\ntwo\nthree\n',
      });
      rmSync(path.join(root, 'a.test.ts'));
      renameSync(path.join(root, 'old.md'), path.join(root, 'new.md'));
      writeFiles({
        'b.test.ts':
          "describe('b', () => {\n  it('y');\n  it.skip('x');\n});\n++ x\n",
        'q t.ts': 'q\n',
      });
      const contentId = await adapter.worktreeContentId(root);

      const changes = await adapter.changes(root, 'HEAD', contentId);
      const added = await adapter.addedLines(root, 'HEAD', contentId, [
        'a.test.ts',
        'b.test.ts',
        'q t.ts',
      ]);

      const sorted = [...changes].toSorted((x, y) =>
        x.path.localeCompare(y.path),
      );
      expect(sorted).toEqual([
        { path: 'a.test.ts', status: 'deleted', from: null },
        { path: 'b.test.ts', status: 'modified', from: null },
        { path: 'new.md', status: 'renamed', from: 'old.md' },
        { path: 'q t.ts', status: 'added', from: null },
      ]);
      expect(added).toEqual([
        { path: 'b.test.ts', line: 3, text: "  it.skip('x');" },
        { path: 'b.test.ts', line: 5, text: '++ x' },
        { path: 'q t.ts', line: 1, text: 'q' },
      ]);
      expect(await adapter.diffStat(root, 'HEAD', contentId)).toEqual({
        files: 4,
        added: 3,
        removed: 1,
      });
    },
  );

  // Windows refuses a `"` in a file name.
  it.skipIf(!gitOnPath || isWindows)(
    'changesAndAddedLines_QuotedName_PathReadUnquoted',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      await run('init', '--quiet');
      await commitFiles('base', { 'a.md': 'a\n' });
      writeFiles({ 'q "t".ts': 'q\n' });
      const contentId = await adapter.worktreeContentId(root);

      expect(await adapter.changes(root, 'HEAD', contentId)).toEqual([
        { path: 'q "t".ts', status: 'added', from: null },
      ]);
      expect(
        await adapter.addedLines(root, 'HEAD', contentId, ['q "t".ts']),
      ).toEqual([{ path: 'q "t".ts', line: 1, text: 'q' }]);
    },
  );

  it.skipIf(!gitOnPath)(
    'emptyTree_RealClone_StoredTreeWithNoFiles',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      await run('init', '--quiet');
      await commitFiles('base', { 'a.md': 'a\n' });

      const emptyTree = await adapter.emptyTree(root);

      expect(await run('cat-file', '-t', emptyTree)).toBe('tree\n');
      expect(await treePaths(emptyTree)).toEqual([]);
      expect(await adapter.diffStat(root, emptyTree, 'HEAD')).toEqual({
        files: 1,
        added: 1,
        removed: 0,
      });
    },
  );

  it.skipIf(!gitOnPath || isWindows)(
    'changes_FileTurnedSymlink_Modified',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      await run('init', '--quiet');
      await commitFiles('base', { 'a.md': 'a\n', 'link.md': 'l\n' });
      rmSync(path.join(root, 'link.md'));
      symlinkSync('a.md', path.join(root, 'link.md'));

      const contentId = await adapter.worktreeContentId(root);

      expect(await adapter.changes(root, 'HEAD', contentId)).toEqual([
        { path: 'link.md', status: 'modified', from: null },
      ]);
    },
  );

  it.skipIf(!gitOnPath).each([
    {
      case: 'origin/HEAD set',
      refs: ['origin/trunk', 'origin/main'],
      originHead: 'refs/remotes/origin/trunk',
      branch: 'origin/trunk',
    },
    {
      case: 'only origin/main',
      refs: ['origin/main'],
      originHead: null,
      branch: 'origin/main',
    },
    { case: 'no origin', refs: [], originHead: null, branch: null },
    {
      case: 'origin/HEAD dangling',
      refs: ['origin/main'],
      originHead: 'refs/remotes/origin/gone',
      branch: 'origin/main',
    },
    {
      case: 'origin/HEAD dangling, no origin/main',
      refs: [],
      originHead: 'refs/remotes/origin/gone',
      branch: null,
    },
  ])(
    'defaultRemoteBranch_RemoteRefs_TargetOrMainOrNull ($case)',
    async ({ refs, originHead, branch }) => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      await run('init', '--quiet', '--initial-branch=main');
      await run('commit', '--quiet', '--allow-empty', '-m', 'first');
      for (const ref of refs) {
        await run('update-ref', `refs/remotes/${ref}`, 'HEAD');
      }
      if (originHead !== null) {
        await run('symbolic-ref', 'refs/remotes/origin/HEAD', originHead);
      }

      expect(await adapter.defaultRemoteBranch(root)).toBe(branch);
    },
  );

  it.skipIf(!gitOnPath)('mergeBase_RealClone_ForkPointOrNull', async () => {
    isolateGitConfig();
    await initMainAndSide();
    const first = (await run('rev-parse', 'main~1')).trim();
    await run('checkout', '--quiet', '--orphan', 'unrelated');
    await run('commit', '--quiet', '--allow-empty', '-m', 'unrelated');

    expect(await adapter.mergeBase(root, 'main', 'side')).toBe(first);
    expect(await adapter.mergeBase(root, 'main', 'unrelated')).toBeNull();
    expect(await adapter.mergeBase(root, 'main', 'nope')).toBeNull();
  });

  it.skipIf(!gitOnPath)(
    'commitsBetween_OnePushedOneNot_NewestFirstWithPushed',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      const origin = path.join(root, 'origin.git');
      const clone = path.join(root, 'clone');
      await run('init', '--quiet', '--bare', origin);
      await run('clone', '--quiet', origin, clone);
      const inClone = (...args: string[]) => run('-C', clone, ...args);
      await inClone('commit', '--quiet', '--allow-empty', '-m', 'zero');
      const zero = (await inClone('rev-parse', 'HEAD')).trim();
      await inClone('commit', '--quiet', '--allow-empty', '-m', 'pushed');
      await inClone('push', '--quiet', 'origin', 'HEAD:refs/heads/main');
      const pushed = (await inClone('rev-parse', 'HEAD')).trim();
      await inClone('commit', '--quiet', '--allow-empty', '-m', 'local');
      const local = (await inClone('rev-parse', 'HEAD')).trim();

      expect(await adapter.commitsBetween(clone, zero, 'HEAD')).toEqual([
        { sha: local, subject: 'local', pushed: false },
        { sha: pushed, subject: 'pushed', pushed: true },
      ]);
      expect(await adapter.commitsBetween(clone, null, 'HEAD')).toEqual([
        { sha: local, subject: 'local', pushed: false },
        { sha: pushed, subject: 'pushed', pushed: true },
        { sha: zero, subject: 'zero', pushed: true },
      ]);
    },
  );

  const AUTHOR = 'Test <test@example.com>';

  async function initRepo(folder: string) {
    mkdirSync(folder, { recursive: true });
    await run('-C', folder, 'init', '--quiet', '--initial-branch=main');
  }

  async function commitIn(folder: string, subject: string): Promise<string> {
    await run(
      '-C',
      folder,
      'commit',
      '--quiet',
      '--allow-empty',
      '-m',
      subject,
    );
    return (await run('-C', folder, 'rev-parse', 'HEAD')).trim();
  }

  it.skipIf(!gitOnPath)(
    'headMoves_CommitAmendReset_NewestFirstWithActions',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      vi.stubEnv('GIT_AUTHOR_DATE', '1700000000 +0000');
      vi.stubEnv('GIT_COMMITTER_DATE', '1700000100 +0000');
      await initRepo(root);
      const first = await commitIn(root, 'first');
      const second = await commitIn(root, 'second');
      await run('commit', '--quiet', '--allow-empty', '--amend', '-m', 'third');
      const amended = (await run('rev-parse', 'HEAD')).trim();
      await run('reset', '--quiet', first);

      const moves = await adapter.headMoves(root, 10);

      expect(moves.map((move) => [move.action, move.commit.sha])).toEqual([
        ['reset', first],
        ['commit (amend)', amended],
        ['commit', second],
        ['commit (initial)', first],
      ]);
      expect(moves[0]).toEqual({
        commit: {
          sha: first,
          subject: 'first',
          author: AUTHOR,
          authoredAt: 1700000000,
          committedAt: 1700000100,
        },
        action: 'reset',
        movedAt: 1700000100,
      });
      expect(await adapter.headMoves(root, 2)).toEqual(moves.slice(0, 2));
    },
  );

  it.skipIf(!gitOnPath)(
    'headMoves_LinkedWorktree_OnlyItsOwnMoves',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      const main = path.join(root, 'main');
      const linked = path.join(root, 'linked');
      await initRepo(main);
      await commitIn(main, 'first');
      await run('-C', main, 'worktree', 'add', '--quiet', linked);
      await commitIn(main, 'main work');
      await commitIn(linked, 'linked work');

      const moves = await adapter.headMoves(linked, 10);

      const subjects = moves.map((move) => move.commit.subject);
      expect(subjects).toContain('linked work');
      expect(subjects).not.toContain('main work');
    },
  );

  it.skipIf(!gitOnPath)(
    'hasRemote_NoRemoteThenOneAdded_FalseThenTrue',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      await initRepo(root);

      expect(await adapter.hasRemote(root)).toBe(false);
      await run('remote', 'add', 'upstream', root);
      expect(await adapter.hasRemote(root)).toBe(true);
    },
  );

  it.skipIf(!gitOnPath)(
    'headMovesAndCommitsOnRefs_UnbornHead_Empty',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      await initRepo(root);

      expect(await adapter.headMoves(root, 10)).toEqual([]);
      expect(await adapter.commitsOnRefs(root, 0)).toEqual([]);
    },
  );

  it.skipIf(!gitOnPath)(
    'commitsOnRefs_PushedUnpushedStashAndOlder_RecentRefCommitsWithPushed',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      const origin = path.join(root, 'origin.git');
      const clone = path.join(root, 'clone');
      await run('init', '--quiet', '--bare', origin);
      await run('clone', '--quiet', origin, clone);
      vi.stubEnv('GIT_COMMITTER_DATE', '1700000000 +0000');
      await commitIn(clone, 'older');
      vi.stubEnv('GIT_COMMITTER_DATE', '1700000100 +0000');
      const pushed = await commitIn(clone, 'pushed');
      await run('-C', clone, 'push', '--quiet', 'origin', 'HEAD:main');
      await run('-C', clone, 'checkout', '--quiet', '-b', 'side');
      const local = await commitIn(clone, 'local');
      writeFileSync(path.join(clone, 'a.md'), 'a\n');
      await run('-C', clone, 'stash', 'push', '--quiet', '-u');

      const commits = await adapter.commitsOnRefs(clone, 1700000100);

      expect(commits).toHaveLength(2);
      expect(commits).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ sha: local, pushed: false }),
          expect.objectContaining({ sha: pushed, pushed: true }),
        ]),
      );
    },
  );

  it.skipIf(!gitOnPath)(
    'commitsOnRefs_RebasedCopy_KeepsAuthoredAt',
    async () => {
      isolateGitConfig();
      vi.stubEnv('GIT_AUTHOR_DATE', '1700000000 +0000');
      vi.stubEnv('GIT_COMMITTER_DATE', '1700000000 +0000');
      await initMainAndSide();
      vi.stubEnv('GIT_COMMITTER_DATE', '1700000500 +0000');
      await run('rebase', '--quiet', '--keep-empty', 'main', 'side');

      const commits = await adapter.commitsOnRefs(root, 1700000500);

      expect(commits).toEqual([
        {
          sha: (await run('rev-parse', 'side')).trim(),
          subject: 'side work',
          author: AUTHOR,
          authoredAt: 1700000000,
          committedAt: 1700000500,
          pushed: false,
        },
      ]);
    },
  );

  it.skipIf(!gitOnPath)(
    'authoredCommit_ShortUnknownTreeAndNonHex_CommitOrNull',
    async () => {
      isolateGitConfig();
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      await initRepo(root);
      const sha = await commitIn(root, 'first');
      const tree = (await run('rev-parse', 'HEAD^{tree}')).trim();

      expect(await adapter.authoredCommit(root, sha.slice(0, 8))).toMatchObject(
        { sha, subject: 'first', author: AUTHOR },
      );
      for (const absent of ['0'.repeat(40), tree, 'HEAD', '--all']) {
        expect(await adapter.authoredCommit(root, absent)).toBeNull();
      }
    },
  );

  describe.skipIf(!gitOnPath)('with nested submodules', () => {
    // `root/main` with the submodule `sub`, which holds the submodule `deep`,
    // all committed and clean.
    async function initNestedSubmodules() {
      for (const name of ['deep', 'sub', 'main']) {
        const folder = path.join(root, name);
        await initRepo(folder);
        writeFileSync(path.join(folder, 'a.md'), 'a\n');
        await run('-C', folder, 'add', '--', 'a.md');
        await commitIn(folder, 'first');
      }
      const submodule = (parent: string, ...args: string[]) =>
        run(
          '-C',
          path.join(root, parent),
          '-c',
          'protocol.file.allow=always',
          'submodule',
          '--quiet',
          ...args,
        );
      await submodule('sub', 'add', path.join(root, 'deep'), 'deep');
      await commitIn(path.join(root, 'sub'), 'add deep');
      await submodule('main', 'add', path.join(root, 'sub'), 'sub');
      await commitIn(path.join(root, 'main'), 'add sub');
      await submodule('main', 'update', '--init', '--recursive');
    }

    let built = '';

    beforeAll(async () => {
      isolateGitConfig();
      built = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      root = built;
      await initNestedSubmodules();
      vi.unstubAllEnvs();
    }, 30_000);

    afterAll(() => {
      rmSync(built, { recursive: true, force: true });
    });

    function copyNestedSubmodules(): string {
      root = mkdtempSync(path.join(tmpdir(), 'process-git-'));
      cpSync(built, root, { recursive: true });
      return path.join(root, 'main');
    }

    it.each([
      { case: 'edited file', file: 'sub/a.md', before: 'a\n' },
      { case: 'untracked file', file: 'sub/new.md', before: null },
      { case: 'nested edit', file: 'sub/deep/a.md', before: 'a\n' },
    ])(
      'worktreeContentId_SubmoduleEditThenUndone_ChangesThenReturns ($case)',
      async ({ file, before }) => {
        isolateGitConfig();
        const main = copyNestedSubmodules();
        const headTree = await run('-C', main, 'rev-parse', 'HEAD^{tree}');
        const indexPath = path.join(main, '.git', 'modules', 'sub', 'index');
        const clean = await adapter.worktreeContentId(main);
        const indexBefore = readFileSync(indexPath);
        const target = path.join(main, file);

        writeFileSync(target, 'edited\n');
        const edited = await adapter.worktreeContentId(main);

        expect(clean).toBe(headTree.trim());
        expect(edited).not.toBe(clean);
        expect(await adapter.changes(main, 'HEAD', edited)).toEqual([
          { path: 'sub', status: 'modified', from: null },
        ]);
        expect(readFileSync(indexPath).equals(indexBefore)).toBe(true);
        if (before === null) {
          rmSync(target);
        } else {
          writeFileSync(target, before);
        }
        expect(await adapter.worktreeContentId(main)).toBe(clean);
      },
    );

    it('worktreeContentId_UninitializedSubmodule_HeadTree', async () => {
      isolateGitConfig();
      const main = copyNestedSubmodules();
      await run('-C', main, 'submodule', '--quiet', 'deinit', '--all');

      expect(await adapter.worktreeContentId(main)).toBe(
        (await run('-C', main, 'rev-parse', 'HEAD^{tree}')).trim(),
      );
    });
  });
});
