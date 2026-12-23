import { rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { UnpushedCommit } from '../contract';
import { unpushedCommits } from './commit-push-state';
import {
  call,
  commit,
  files,
  git,
  gitOnPath,
  newClone,
  newFolder,
  ownCommits,
  removeRepos,
  run,
} from './git-repos.test-support';

const SESSION = 'row-1';

// The session's record over one clone: `record` notes the commits `folder`'s
// HEAD got by the subjects given, and `judge` asks what no remote holds.
function session(clone: string) {
  const { own } = ownCommits();
  const root = { root: clone, mainClone: null };
  return {
    record(folder: string, ...subjects: string[]) {
      const command = subjects.map((s) => `git commit -m '${s}'`).join(' && ');
      own.bashCall(SESSION, call(folder, command));
    },
    async judge(named: string[] = []): Promise<UnpushedCommit[]> {
      const recorded = await own.commitsOf(SESSION);
      return unpushedCommits({ git, files }, recorded, named, [root]);
    },
    recorded: () => own.commitsOf(SESSION),
  };
}

const head = (folder: string): string => run(folder, 'rev-parse', 'HEAD');

const unpushed = (
  sha: string,
  subject: string,
  branch = 'main',
): UnpushedCommit => ({ sha, subject, branch, reason: 'unpushed' });

// A worktree of `clone` on branch `feat`, whose commit `work` is rebased onto a
// moved main, merged into it, and the worktree and branch removed.
async function landFromWorktree(clone: string, push: boolean) {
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
  return test;
}

describe.skipIf(!gitOnPath)('unpushedCommits', () => {
  afterEach(removeRepos);

  it("leaves out another session's unpushed commit on the shared main", async () => {
    const clone = newClone();
    const test = session(clone);
    commit(clone, 'mine');
    test.record(clone, 'mine');
    await test.recorded();
    run(clone, 'push', '--quiet', 'origin', 'main');
    commit(clone, 'theirs');

    expect(await test.judge()).toEqual([]);
  });

  it('finds a commit pushed after a rebase, its worktree and branch removed', async () => {
    const test = await landFromWorktree(newClone(), true);

    expect(await test.judge()).toEqual([]);
  });

  it('names the rebased copy of a commit whose push never landed', async () => {
    const clone = newClone();
    const test = await landFromWorktree(clone, false);

    expect(await test.judge()).toEqual([unpushed(head(clone), 'work', 'feat')]);
  });

  it('names an unpushed commit on a branch the session left', async () => {
    const clone = newClone();
    run(clone, 'switch', '--quiet', '-c', 'side');
    const test = session(clone);
    const sha = commit(clone, 'left behind');
    test.record(clone, 'left behind');
    await test.recorded();
    run(clone, 'switch', '--quiet', 'main');

    expect(await test.judge()).toEqual([unpushed(sha, 'left behind', 'side')]);
  });

  it.each<{
    name: string;
    after: (clone: string) => void;
    expected: (
      sha: string,
      clone: string,
    ) => Partial<UnpushedCommit>[];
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
      expected: (_sha, clone) => [{ sha: head(clone), reason: 'unpushed' }],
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
      expected: (sha) => [{ sha, reason: 'unpushed' }],
    },
    {
      name: 'calls a dropped commit lost',
      after: (clone) => {
        run(clone, 'reset', '--quiet', '--hard', 'HEAD~1');
      },
      expected: (sha) => [{ sha, reason: 'lost' }],
    },
    {
      name: 'calls a commit of a clone no longer on disk lost',
      after: (clone) => {
        rmSync(clone, { recursive: true, force: true });
      },
      expected: (sha) => [{ sha, reason: 'lost' }],
    },
  ])('$name', async ({ after, expected }) => {
    const clone = newClone();
    const test = session(clone);
    const sha = commit(clone, 'fix');
    test.record(clone, 'fix');
    await test.recorded();

    after(clone);

    const found = await test.judge();
    const wanted = expected(sha, clone);
    expect(found).toHaveLength(wanted.length);
    expect(found).toMatchObject(wanted);
  });

  it('judges named shas it never recorded, short or full', async () => {
    const clone = newClone();
    const test = session(clone);
    const pushed = head(clone);
    const sha = commit(clone, 'by script');

    expect(
      await test.judge([pushed, sha.slice(0, 8), 'feedface', '12345']),
    ).toEqual([
      { sha, subject: 'by script', branch: null, reason: 'unpushed' },
      { sha: 'feedface', subject: null, branch: null, reason: 'unknown' },
    ]);
  });

  it('returns a recorded commit named again once', async () => {
    const clone = newClone();
    const test = session(clone);
    const sha = commit(clone, 'mine');
    test.record(clone, 'mine');

    expect(await test.judge([sha.slice(0, 8), sha])).toEqual([
      unpushed(sha, 'mine'),
    ]);
  });
});
