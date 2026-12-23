import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionCommit } from '../contract';
import { judgedCommits } from './commit-push-state';
import {
  call,
  commit,
  git,
  gitOnPath,
  newClone,
  newFolder,
  ownCommits,
  paths,
  removeRepos,
  run,
} from './git-repos.test-support';

const SESSION = 'row-1';

// The session's record over one clone: `record` notes the commits `folder`'s
// HEAD got by the subjects given, `judge` judges them and the shas given, and
// `held` is what it did not find pushed.
function session(clone: string) {
  const { own } = ownCommits();
  const root = { root: clone, mainClone: null };
  const judge = async (named: string[] = [], unresolved: string[] = []) => {
    const recorded = await own.commitsOf(SESSION);
    const shas = unresolved.map((sha) => ({ sha, branch: null, at: 0 }));
    return judgedCommits({ git, paths }, recorded, shas, named, [root]);
  };
  return {
    record(folder: string, ...subjects: string[]) {
      const command = subjects.map((s) => `git commit -m '${s}'`).join(' && ');
      own.bashCall(SESSION, call(folder, command));
    },
    judge,
    async held(named: string[] = []) {
      const commits = await judge(named);
      return commits.filter(({ state }) => state !== 'pushed');
    },
    recorded: () => own.commitsOf(SESSION),
  };
}

type Session = ReturnType<typeof session>;

const head = (folder: string): string => run(folder, 'rev-parse', 'HEAD');

const unpushed = (
  latestSha: string,
  subject: string,
  branch = 'main',
): Partial<SessionCommit> => ({
  latestSha,
  subject,
  branch,
  state: 'unpushed',
});

// A worktree of `clone` on branch `feat`, whose commit `work` is rebased onto a
// moved main, merged into it, and the worktree and branch removed. `leave` is
// given the removed worktree's path.
async function landFromWorktree(
  clone: string,
  push: boolean,
  leave: (worktree: string) => void = () => {},
) {
  const worktree = path.join(newFolder(), 'feat');
  run(clone, 'worktree', 'add', '--quiet', '-b', 'feat', worktree);
  const test = session(clone);
  commit(worktree, 'work');
  test.record(worktree, 'work');
  expect((await test.recorded()).map(({ subject }) => subject)).toEqual([
    'work',
  ]);
  commit(clone, 'peer moved main');
  run(worktree, 'rebase', '--quiet', 'main');
  run(clone, 'merge', '--quiet', '--ff-only', 'feat');
  if (push) {
    run(clone, 'push', '--quiet', 'origin', 'main');
  }
  run(clone, 'worktree', 'remove', worktree);
  run(clone, 'branch', '--quiet', '-D', 'feat');
  leave(worktree);
  return test;
}

// Dates the commits made from now on past any made so far, so a copy or an
// amend is newer than its source by the second git records.
function commitLater(): void {
  const later = Math.floor(Date.now() / 1000) + 60;
  vi.stubEnv('GIT_COMMITTER_DATE', `@${String(later)} +0000`);
}

function pushMain(clone: string): void {
  run(clone, 'push', '--quiet', 'origin', 'main');
}

// Commits `<prefix>! fix` onto `fix` and squashes the two, as one commit.
async function autosquash(
  clone: string,
  test: Session,
  prefix: 'fixup' | 'squash' = 'fixup',
): Promise<void> {
  writeFileSync(path.join(clone, 'more.txt'), 'more\n');
  run(clone, 'add', '-A');
  run(clone, 'commit', '--quiet', `--${prefix}=HEAD`, '--no-edit');
  test.record(clone, `${prefix}! fix`);
  await test.recorded();
  commitLater();
  run(
    clone,
    '-c',
    'sequence.editor=true',
    '-c',
    'core.editor=true',
    'rebase',
    '--quiet',
    '-i',
    '--autosquash',
    'HEAD~2',
  );
}

// Each test runs real git: a second or two alone, past 5 s on a busy machine.
describe.skipIf(!gitOnPath)('judgedCommits', { timeout: 30_000 }, () => {
  afterEach(removeRepos);

  it("leaves out another session's unpushed commit on the shared main", async () => {
    const clone = newClone();
    const test = session(clone);
    commit(clone, 'mine');
    test.record(clone, 'mine');
    await test.recorded();
    run(clone, 'push', '--quiet', 'origin', 'main');
    commit(clone, 'theirs');

    expect(await test.held()).toEqual([]);
  });

  const leaveDriveFile = (worktree: string): void => {
    mkdirSync(worktree);
    writeFileSync(path.join(worktree, '.drive'), '');
  };

  // A clone checked out as a submodule of another.
  const newSubmodule = (): string => {
    const outer = newClone();
    const origin = path.join(path.dirname(newClone()), 'origin');
    const allow = 'protocol.file.allow=always';
    run(outer, '-c', allow, 'submodule', 'add', '--quiet', origin, 'sub');
    return path.join(outer, 'sub');
  };

  it.each<{
    name: string;
    leave?: (worktree: string) => void;
    cloned?: () => string;
  }>([
    { name: 'removed' },
    { name: 'removed but for its folder', leave: leaveDriveFile },
    {
      name: 'removed but for its folder, inside another repo',
      leave: (worktree) => {
        leaveDriveFile(worktree);
        run(path.dirname(worktree), 'init', '--quiet');
      },
    },
    {
      name: 'of a submodule removed but for its folder',
      leave: leaveDriveFile,
      cloned: newSubmodule,
    },
  ])(
    'finds a commit pushed after a rebase, its worktree $name',
    async (row) => {
      const clone = (row.cloned ?? newClone)();
      const test = await landFromWorktree(clone, true, row.leave);

      expect(await test.held()).toEqual([]);
    },
  );

  it('names the rebased copy of a commit whose push never landed', async () => {
    const clone = newClone();
    const test = await landFromWorktree(clone, false);

    expect(await test.held()).toMatchObject([
      unpushed(head(clone), 'work', 'feat'),
    ]);
  });

  it('names an unpushed commit on a branch the session left', async () => {
    const clone = newClone();
    run(clone, 'switch', '--quiet', '-c', 'side');
    const test = session(clone);
    const sha = commit(clone, 'left behind');
    test.record(clone, 'left behind');
    await test.recorded();
    run(clone, 'switch', '--quiet', 'main');

    expect(await test.held()).toMatchObject([
      unpushed(sha, 'left behind', 'side'),
    ]);
  });

  it.each<{
    name: string;
    after: (clone: string, sha: string, test: Session) => void | Promise<void>;
    expected: (sha: string, clone: string) => Partial<SessionCommit>[];
  }>([
    {
      name: 'finds a commit amended with a new message, then pushed',
      after: (clone) => {
        run(clone, 'commit', '--quiet', '--amend', '-m', 'reworded');
        run(clone, 'push', '--quiet', 'origin', 'main');
      },
      expected: () => [],
    },
    {
      name: 'names the reworded copy of an amended, unpushed commit',
      after: (clone) => {
        run(clone, 'commit', '--quiet', '--amend', '-m', 'reworded');
      },
      expected: (_sha, clone) => [
        { latestSha: head(clone), state: 'unpushed' },
      ],
    },
    {
      name: 'finds a commit reset and made again, then pushed',
      after: (clone) => {
        run(clone, 'reset', '--quiet', '--hard', 'HEAD~1');
        commit(clone, 'fix');
        run(clone, 'push', '--quiet', 'origin', 'main');
      },
      expected: () => [],
    },
    {
      name: 'keeps a commit a local branch holds, its subject reused by a pushed one',
      after: (clone) => {
        run(clone, 'branch', '--quiet', 'kept');
        run(clone, 'reset', '--quiet', '--hard', 'HEAD~1');
        commit(clone, 'fix');
        run(clone, 'push', '--quiet', 'origin', 'main');
      },
      expected: (sha) => [{ latestSha: sha, state: 'unpushed' }],
    },
    {
      name: 'names an amend of a pushed commit that was not pushed',
      after: (clone, _sha, test) => {
        pushMain(clone);
        writeFileSync(path.join(clone, 'fix.txt'), 'amended\n');
        commitLater();
        run(clone, 'commit', '--quiet', '-a', '--amend', '--no-edit');
        test.record(clone, 'fix');
      },
      expected: (_sha, clone) => [
        { latestSha: head(clone), state: 'unpushed' },
      ],
    },
    {
      name: 'names an amend of a pushed commit that was then rebased',
      after: async (clone, _sha, test) => {
        pushMain(clone);
        writeFileSync(path.join(clone, 'fix.txt'), 'amended\n');
        commitLater();
        run(clone, 'commit', '--quiet', '-a', '--amend', '--no-edit');
        test.record(clone, 'fix');
        await test.recorded();
        run(clone, 'switch', '--quiet', '-c', 'side', 'HEAD~1');
        commit(clone, 'peer moved on');
        run(clone, 'rebase', '--quiet', '--onto', 'side', 'main~1', 'main');
      },
      expected: (_sha, clone) => [
        { latestSha: head(clone), state: 'unpushed' },
      ],
    },
    {
      name: 'names an amend made in the same second as its pushed original',
      after: (clone, sha, test) => {
        pushMain(clone);
        const at = run(clone, 'log', '-1', '--format=%ct', sha);
        vi.stubEnv('GIT_COMMITTER_DATE', `@${at} +0000`);
        writeFileSync(path.join(clone, 'fix.txt'), 'amended\n');
        run(clone, 'commit', '--quiet', '-a', '--amend', '--no-edit');
        test.record(clone, 'fix');
      },
      expected: (_sha, clone) => [
        { latestSha: head(clone), state: 'unpushed' },
      ],
    },
    {
      name: 'finds an amend dropped by a reset back to its pushed original',
      after: async (clone, sha, test) => {
        pushMain(clone);
        commitLater();
        run(
          clone,
          'commit',
          '--quiet',
          '--allow-empty',
          '--amend',
          '--no-edit',
        );
        test.record(clone, 'fix');
        await test.recorded();
        run(clone, 'reset', '--quiet', '--hard', sha);
      },
      expected: () => [],
    },
    {
      name: 'names an unpushed cherry-pick of a pushed commit',
      after: (clone, sha, test) => {
        pushMain(clone);
        run(clone, 'switch', '--quiet', '-c', 'release', 'HEAD~1');
        commitLater();
        run(clone, 'cherry-pick', sha);
        test.record(clone, 'fix');
      },
      expected: (_sha, clone) => [
        { latestSha: head(clone), branch: 'release' },
      ],
    },
    {
      name: 'keeps a local commit of the same author second as a pushed one',
      after: (clone, sha, test) => {
        pushMain(clone);
        run(clone, 'switch', '--quiet', '-c', 'side');
        const at = run(clone, 'log', '-1', '--format=%at', sha);
        const date = `--date=@${at} +0000`;
        run(clone, 'commit', '--quiet', '--allow-empty', date, '-m', 'other');
        test.record(clone, 'other');
      },
      expected: (_sha, clone) => [{ latestSha: head(clone), subject: 'other' }],
    },
    {
      name: 'finds a rebased copy pushed while an old branch holds the commit',
      after: (clone, sha) => {
        run(clone, 'branch', '--quiet', 'old');
        run(clone, 'reset', '--quiet', '--hard', 'HEAD~1');
        commit(clone, 'peer moved main');
        commitLater();
        run(clone, 'cherry-pick', sha);
        pushMain(clone);
      },
      expected: () => [],
    },
    {
      name: 'finds a fixup squashed into its commit, then pushed',
      after: async (clone, _sha, test) => {
        await autosquash(clone, test);
        pushMain(clone);
      },
      expected: () => [],
    },
    {
      name: 'finds a squash! commit squashed into its commit, then pushed',
      after: async (clone, _sha, test) => {
        await autosquash(clone, test, 'squash');
        pushMain(clone);
      },
      expected: () => [],
    },
    {
      name: 'names the unpushed commit a fixup was squashed into, for both',
      after: (clone, _sha, test) => autosquash(clone, test),
      expected: (sha, clone) => [
        { sha, latestSha: head(clone), state: 'unpushed' },
        { subject: 'fixup! fix', latestSha: head(clone), state: 'unpushed' },
      ],
    },
    {
      name: 'calls a dropped commit lost',
      after: (clone) => {
        run(clone, 'reset', '--quiet', '--hard', 'HEAD~1');
      },
      expected: (sha) => [{ sha, state: 'lost' }],
    },
    {
      name: 'calls a commit of a clone no longer on disk lost',
      after: (clone) => {
        rmSync(clone, { recursive: true, force: true });
      },
      expected: (sha) => [{ sha, state: 'lost' }],
    },
  ])('$name', async ({ after, expected }) => {
    const clone = newClone();
    const test = session(clone);
    const sha = commit(clone, 'fix');
    test.record(clone, 'fix');
    await test.recorded();

    await after(clone, sha, test);

    const found = await test.held();
    const wanted = expected(sha, clone);
    expect(found).toHaveLength(wanted.length);
    expect(found).toMatchObject(wanted);
  });

  // A named run of digits may be a count; one git printed is a sha.
  it('judges named and unresolved shas it never recorded, short or full', async () => {
    const clone = newClone();
    const test = session(clone);
    const pushed = head(clone);
    const sha = commit(clone, 'by script');

    const named = [pushed, sha.slice(0, 8), 'feedface', '12345'];

    const unknown = { subject: null, repo: null, state: 'unknown' };
    expect(await test.judge(named, ['feedface', '1234567'])).toMatchObject([
      { ...unknown, sha: 'feedface', latestSha: 'feedface' },
      { ...unknown, sha: '1234567', latestSha: '1234567' },
      { sha: pushed, latestSha: pushed, state: 'pushed' },
      { sha, latestSha: sha, subject: 'by script', state: 'unpushed' },
    ]);
  });

  it('leaves out a named sha only a clone with no remote holds', async () => {
    const clone = newClone();
    const sha = commit(clone, 'local only');
    run(clone, 'remote', 'remove', 'origin');

    expect(await session(clone).judge([sha])).toEqual([]);
  });

  it('lists the recorded commits that reached a remote as pushed', async () => {
    const clone = newClone();
    const test = session(clone);
    const sent = commit(clone, 'sent');
    test.record(clone, 'sent');
    await test.recorded();
    pushMain(clone);
    const kept = commit(clone, 'kept local');
    test.record(clone, 'kept local');

    expect(await test.judge()).toMatchObject([
      { sha: sent, latestSha: sent, state: 'pushed' },
      unpushed(kept, 'kept local'),
    ]);
  });

  it('looks for a clone once, however many commits it holds', async () => {
    const clone = newClone();
    const test = session(clone);
    for (const subject of ['a', 'b', 'c']) {
      commit(clone, subject);
    }
    test.record(clone, 'a', 'b', 'c');
    const recorded = await test.recorded();
    const topLevel = vi.fn(git.topLevel);

    await judgedCommits(
      { git: { ...git, topLevel }, paths },
      recorded,
      [],
      ['feedface'],
      [],
    );

    // One for the named sha's lookup, one for the clone's refs.
    expect(recorded).toHaveLength(3);
    expect(topLevel).toHaveBeenCalledTimes(2);
  });

  it('returns a recorded commit named again once', async () => {
    const clone = newClone();
    const test = session(clone);
    const sha = commit(clone, 'mine');
    test.record(clone, 'mine');

    expect(await test.judge([sha.slice(0, 8), sha])).toMatchObject([
      unpushed(sha, 'mine'),
    ]);
  });
});
