import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
    async judge(named: string[] = [], unresolved: string[] = []) {
      const recorded = await own.commitsOf(SESSION);
      const deps = { git, files };
      return unpushedCommits(deps, recorded, named, unresolved, [root]);
    },
    recorded: () => own.commitsOf(SESSION),
  };
}

type Session = ReturnType<typeof session>;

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

// Dates the commits made from now on past any made so far, so a copy or an
// amend is newer than its source by the second git records.
function commitLater(): void {
  const later = Math.floor(Date.now() / 1000) + 60;
  vi.stubEnv('GIT_COMMITTER_DATE', `@${String(later)} +0000`);
}

function pushMain(clone: string): void {
  run(clone, 'push', '--quiet', 'origin', 'main');
}

// Commits `fixup! fix` onto `fix` and squashes the two, as one commit.
async function autosquash(clone: string, test: Session): Promise<void> {
  commit(clone, 'fixup! fix', 'more.txt');
  test.record(clone, 'fixup! fix');
  await test.recorded();
  commitLater();
  const editor = 'sequence.editor=true';
  run(clone, '-c', editor, 'rebase', '--quiet', '-i', '--autosquash', 'HEAD~2');
}

// Each test runs real git: a second or two alone, past 5 s on a busy machine.
describe.skipIf(!gitOnPath)('unpushedCommits', { timeout: 30_000 }, () => {
  afterEach(removeRepos);

  it("leaves out another session's unpushed commit on the shared main", async () => {
    const clone = newClone();
    const test = session(clone);
    commit(clone, 'mine');
    test.record(clone, 'mine');
    await test.recorded();
    run(clone, 'push', '--quiet', 'origin', 'main');
    commit(clone, 'theirs');

    expect((await test.judge()).unpushed).toEqual([]);
  });

  it('finds a commit pushed after a rebase, its worktree and branch removed', async () => {
    const test = await landFromWorktree(newClone(), true);

    expect((await test.judge()).unpushed).toEqual([]);
  });

  it('names the rebased copy of a commit whose push never landed', async () => {
    const clone = newClone();
    const test = await landFromWorktree(clone, false);

    expect((await test.judge()).unpushed).toEqual([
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

    expect((await test.judge()).unpushed).toEqual([
      unpushed(sha, 'left behind', 'side'),
    ]);
  });

  it.each<{
    name: string;
    after: (clone: string, sha: string, test: Session) => void | Promise<void>;
    expected: (sha: string, clone: string) => Partial<UnpushedCommit>[];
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
      name: 'names an amend of a pushed commit that was not pushed',
      after: (clone, _sha, test) => {
        pushMain(clone);
        writeFileSync(path.join(clone, 'fix.txt'), 'amended\n');
        commitLater();
        run(clone, 'commit', '--quiet', '-a', '--amend', '--no-edit');
        test.record(clone, 'fix');
      },
      expected: (_sha, clone) => [{ sha: head(clone), reason: 'unpushed' }],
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
      expected: (_sha, clone) => [{ sha: head(clone), branch: 'release' }],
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
      expected: (_sha, clone) => [{ sha: head(clone), subject: 'other' }],
    },
    {
      name: 'finds a rebased copy pushed while an old branch holds the commit',
      after: (clone, sha) => {
        run(clone, 'branch', '--quiet', 'old');
        run(clone, 'reset', '--quiet', '--hard', 'HEAD~1');
        commit(clone, 'peer moved main');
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
      name: 'names the unpushed commit a fixup was squashed into',
      after: (clone, _sha, test) => autosquash(clone, test),
      expected: (_sha, clone) => [{ sha: head(clone), reason: 'unpushed' }],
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

    await after(clone, sha, test);

    const { unpushed: found } = await test.judge();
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

    expect(await test.judge(named, ['feedface', '1234567'])).toEqual({
      unpushed: [
        { sha, subject: 'by script', branch: null, reason: 'unpushed' },
        { sha: 'feedface', subject: null, branch: null, reason: 'unknown' },
        { sha: '1234567', subject: null, branch: null, reason: 'unknown' },
      ],
      pushed: [],
    });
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

    expect(await test.judge()).toEqual({
      unpushed: [unpushed(kept, 'kept local')],
      pushed: [sent],
    });
  });

  it('returns a recorded commit named again once', async () => {
    const clone = newClone();
    const test = session(clone);
    const sha = commit(clone, 'mine');
    test.record(clone, 'mine');

    expect((await test.judge([sha.slice(0, 8), sha])).unpushed).toEqual([
      unpushed(sha, 'mine'),
    ]);
  });
});
