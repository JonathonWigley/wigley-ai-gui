import { rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Git, GitHeadMove } from '../../../contracts/git';
import type { AgentEvent, ChatEntry } from '../../../contracts/agent';
import { createMemoryFiles } from '../../../shared/memory-files';
import {
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { createRegistrations } from '../../../shared/registrations';
import { chatEntriesSlot } from '../../chat/contract';
import {
  type ContributionsMainExports,
  contributionsMainKey,
} from '../../contributions/contract';
import {
  type AgentSession,
  type HookHandler,
  type SessionsMainExports,
  sessionsMainKey,
} from '../../sessions/contract';
import type { ChecksMainExports } from '../contract';
import {
  anHourAgo,
  call,
  commit,
  files,
  git,
  gitOnPath,
  newClone,
  newFolder,
  ownCommits,
  paths,
  removeRepos,
  run,
} from './git-repos.test-support';
import type { SessionRoot, SettledBashCall } from './check-runs';
import type { OwnCommit } from './own-commits';
import { createSessionCommits } from './session-commits';
import { checksMainPart } from './start';

const SESSION = 'row-1';
const DAY_MS = 24 * 60 * 60 * 1000;

const lineOf = (sha: string, subject: string, branch = 'main'): string =>
  `[${branch} ${sha.slice(0, 7)}] ${subject}\n 1 file changed\n`;

// Each test runs real git: a second or two alone, several under a full suite's
// load.
describe.skipIf(!gitOnPath)('createOwnCommits', { timeout: 30_000 }, () => {
  afterEach(removeRepos);

  // Each case commits `mine` in a clone.
  it.each<{
    name: string;
    command: (clone: string) => string;
    output: (sha: string) => string;
    folder?: () => string;
    branch?: string | null;
  }>([
    {
      name: 'a commit by its printed line',
      command: () => 'git commit -F msg.txt',
      output: (sha) => lineOf(sha, 'mine'),
    },
    {
      name: 'a commit by its printed detached HEAD line',
      command: () => 'git commit -F msg.txt',
      output: (sha) => `[detached HEAD ${sha.slice(0, 7)}] mine\n`,
      branch: null,
    },
    {
      name: 'a quiet commit',
      command: () => "git commit -q -m 'mine'",
      output: () => '',
    },
    {
      name: 'a commit in a clone the line cds into',
      command: (clone) => `cd ${clone} && git commit -qm mine`,
      output: () => '',
      folder: newFolder,
    },
    {
      name: 'a commit in a clone -C names',
      command: (clone) => `W=${clone}; git -C "$W" commit -qm mine`,
      output: () => '',
      folder: newFolder,
    },
  ])('records $name', async ({ command, output, folder, branch = 'main' }) => {
    const clone = newClone();
    const sha = commit(clone, 'mine');
    const { own } = ownCommits();

    own.bashCall(
      SESSION,
      call(folder?.() ?? clone, command(clone), output(sha)),
    );

    expect(await own.commitsOf(SESSION)).toMatchObject([
      {
        row: SESSION,
        sha,
        subject: 'mine',
        root: clone,
        mainClone: null,
        branch,
      },
    ]);
    expect(await own.commitsOf(SESSION)).toHaveLength(1);
  });

  it('reads the session’s clones too when the call’s folder was not reported', async () => {
    const folder = newClone();
    const clone = newClone();
    commit(clone, 'mine');
    const { own } = ownCommits();

    own.bashCall(SESSION, {
      ...call(folder, 'git commit -qm mine', '', [
        { root: clone, mainClone: null },
      ]),
      isFolderReported: false,
    });

    expect(await own.commitsOf(SESSION)).toMatchObject([{ subject: 'mine' }]);
    expect(await own.commitsOf(SESSION)).toHaveLength(1);
  });

  it('records what a commit command shows no trace of from its folder’s reflog', async () => {
    const clone = newClone();
    commit(clone, 'Fix `foo`');
    const recordedFrom = async (command: string, folder = clone) => {
      const { own } = ownCommits();
      own.bashCall(SESSION, call(folder, command));
      return (await own.commitsOf(SESSION)).map(({ subject }) => subject);
    };

    const reverted = newClone();
    commit(reverted, 'mine');
    run(reverted, 'revert', '--no-edit', 'HEAD');

    const recorded = {
      revert: await recordedFrom('git revert --no-edit HEAD', reverted),
      messageFile: await recordedFrom('git commit -qF msg.txt'),
      escaped: await recordedFrom('git commit -qm "Fix \\`foo\\`"'),
      afterKeyword: await recordedFrom(
        'if true; then git commit -qF msg.txt; fi',
      ),
      unreadableCd: await recordedFrom('cd "$(pwd)" && git commit -qF msg.txt'),
    };

    expect(recorded).toEqual({
      revert: ['mine', 'Revert "mine"'],
      messageFile: ['Fix `foo`'],
      escaped: ['Fix `foo`'],
      afterKeyword: ['Fix `foo`'],
      unreadableCd: ['Fix `foo`'],
    });
  });

  it('records each of two sessions’ quiet commits in one checkout for both', async () => {
    const clone = newClone();
    commit(clone, 'mine');
    commit(clone, 'theirs');
    const { own } = ownCommits();

    own.bashCall(SESSION, call(clone, 'git commit -qm mine'));
    own.bashCall('row-2', call(clone, 'git commit -qm theirs'));

    for (const row of [SESSION, 'row-2']) {
      const recorded = await own.commitsOf(row);
      expect(recorded.map(({ subject }) => subject)).toEqual([
        'mine',
        'theirs',
      ]);
    }
  });

  it('records a quiet commit after a cherry-pick that prints its two', async () => {
    const clone = newClone();
    run(clone, 'switch', '--quiet', '-c', 'side');
    const picked = anHourAgo(() => [commit(clone, 'a'), commit(clone, 'b')]);
    run(clone, 'switch', '--quiet', 'main');
    const copies = picked.map((sha, index) => {
      run(clone, 'cherry-pick', sha);
      return lineOf(run(clone, 'rev-parse', 'HEAD'), ['a', 'b'][index] ?? '');
    });
    commit(clone, 'c');
    const { own } = ownCommits();
    const command = `git cherry-pick ${picked.join(' ')} && git commit -qF m`;

    own.bashCall(SESSION, call(clone, command, copies.join('')));

    const recorded = await own.commitsOf(SESSION);
    expect(recorded.map(({ subject }) => subject)).toEqual(['a', 'b', 'c']);
  });

  it('records the other clones’ commits, unread, when one clone cannot be read', async () => {
    const unreadable = newClone();
    const clone = newClone();
    commit(clone, 'mine');
    const { own } = ownCommits({
      git: {
        ...git,
        headMoves: async (folder, limit) => {
          if (folder === unreadable) {
            throw new Error('git exited 128');
          }
          return git.headMoves(folder, limit);
        },
      },
    });
    const command = `git -C ${unreadable} commit -qm x; git commit -qm mine`;

    own.bashCall(SESSION, call(clone, command));

    expect(await own.unreadOf(SESSION)).toHaveLength(1);
    expect(await own.commitsOf(SESSION)).toMatchObject([{ subject: 'mine' }]);
  });

  it('records no commit in a clone with no remote, and says so once', async () => {
    const clone = newClone();
    const sha = commit(clone, 'mine');
    const { own, logs } = ownCommits({
      git: { ...git, hasRemote: async () => false },
    });

    const printed = lineOf(sha, 'mine');
    own.bashCall(SESSION, call(clone, 'git commit -qm mine', printed));
    own.bashCall(SESSION, call(clone, 'git commit -qF msg.txt'));

    expect(await own.commitsOf(SESSION)).toEqual([]);
    expect(await own.unresolvedOf(SESSION)).toEqual([]);
    expect(logs).toEqual([expect.stringContaining(clone)]);
  });

  it.each<{
    name: string;
    command: string;
    output?: string;
    unresolved: string[];
  }>([
    {
      name: 'keeps',
      command: 'cd "$(cat dir)" && git commit -m x',
      unresolved: ['abc1234'],
    },
    {
      name: 'drops, from a call that makes a repo,',
      command: 'cd "$(mktemp -d)" && git init && git commit -m x',
      unresolved: [],
    },
    {
      name: 'drops, from a call that runs no commit command,',
      command: 'cat old.log',
      unresolved: [],
    },
    {
      name: 'reads no log line’s number as',
      command: 'npm test && git commit -m x',
      output: '[pid 12345] started\n',
      unresolved: [],
    },
  ])(
    '$name a printed sha no clone holds',
    async ({ command, output = lineOf('abc1234', 'x'), unresolved }) => {
      const { own, data } = ownCommits({
        git: { ...git, topLevel: async () => null },
      });
      own.bashCall(SESSION, call('/r/app', command, output));
      await own.settled();

      const { own: reloaded } = ownCommits({ data });

      const kept = await reloaded.unresolvedOf(SESSION);
      expect(kept.map(({ sha }) => sha)).toEqual(unresolved);
    },
  );

  // The commit command's folder is no clone unless `moves` gives its reflog,
  // and the record started before every call unless `isBeforeRecord`.
  it.each<{
    name: string;
    settled?: Partial<SettledBashCall>;
    moves?: () => Promise<GitHeadMove[]>;
    isBeforeRecord?: boolean;
    unreadCount: number;
  }>([
    { name: 'a live call that leaves no trace', unreadCount: 1 },
    {
      name: 'a replayed call that leaves no trace',
      settled: { replayed: true },
      unreadCount: 1,
    },
    {
      name: 'no replayed call older than the record',
      settled: { replayed: true },
      isBeforeRecord: true,
      unreadCount: 0,
    },
    {
      name: 'no call that failed with output',
      settled: { isError: true, output: 'error: pathspec\n' },
      moves: async () => [],
      unreadCount: 0,
    },
    {
      name: 'a call that failed with output, its checkout gone',
      settled: { isError: true, output: 'error: failed to push\n' },
      unreadCount: 1,
    },
    {
      name: 'no failed call whose folder was never there',
      settled: { isError: true, output: 'cd: x: No such file or directory\n' },
      unreadCount: 0,
    },
    {
      name: 'no failed call whose folder is no repository',
      settled: { isError: true, output: 'fatal: not a git repository\n' },
      unreadCount: 0,
    },
    {
      name: 'a call that ended with no result',
      settled: { isError: true },
      unreadCount: 1,
    },
    {
      name: 'no call that had nothing to commit',
      settled: { output: 'nothing to commit, working tree clean\n' },
      unreadCount: 0,
    },
    {
      name: 'no call with no changes added to commit',
      settled: { output: 'no changes added to commit\n' },
      unreadCount: 0,
    },
    {
      name: 'no call with only untracked files to add',
      settled: {
        output: 'nothing added to commit but untracked files present\n',
      },
      unreadCount: 0,
    },
    {
      name: 'no call that makes a repo',
      settled: { command: 'git init && git commit -qF msg.txt' },
      unreadCount: 0,
    },
    {
      name: 'no folder read back past the call with no commit',
      moves: async () => [
        {
          commit: {
            sha: 'f'.repeat(40),
            subject: 'earlier',
            author: 'Test <test@example.com>',
            authoredAt: 1,
            committedAt: 1,
          },
          action: 'commit',
          movedAt: 1,
        },
      ],
      unreadCount: 0,
    },
    {
      name: 'a reflog that does not reach back to the call',
      moves: async () =>
        Array.from({ length: 200 }, () => ({
          commit: {
            sha: 'f'.repeat(40),
            subject: 'later',
            author: 'Test <test@example.com>',
            authoredAt: 1,
            committedAt: 1,
          },
          action: 'reset',
          movedAt: Math.floor(Date.now() / 1000) + 100,
        })),
      unreadCount: 1,
    },
    {
      name: 'a call git could not be read for',
      moves: () => Promise.reject(new Error('git exited 128')),
      unreadCount: 1,
    },
  ])('has an unread sentence for $name', async (row) => {
    const data = createMemoryFiles();
    if (row.isBeforeRecord !== true) {
      await data.write('commits.jsonl', '{"kind":"started","at":0}\n');
    }
    const { own } = ownCommits({
      data,
      git: {
        ...git,
        topLevel: async (folder) => (row.moves === undefined ? null : folder),
        headMoves: row.moves ?? (async () => []),
      },
    });

    own.bashCall(SESSION, {
      ...call('/r/app', 'git commit -qF msg.txt'),
      ...row.settled,
    });

    expect(await own.unreadOf(SESSION)).toHaveLength(row.unreadCount);
  });

  // One replayed call printed a commit no clone holds, and one committed quietly
  // in a worktree since removed.
  it.each<{
    name: string;
    startedAt: () => number;
    unresolved: string[];
    unreadCount: number;
  }>([
    {
      name: 'neither for calls older than the record',
      startedAt: () => Date.now() + 60_000,
      unresolved: [],
      unreadCount: 0,
    },
    {
      name: 'both for calls newer than it',
      startedAt: () => 0,
      unresolved: ['abc1234'],
      unreadCount: 1,
    },
  ])('leaves an unresolved sha and a sentence: $name', async (row) => {
    const clone = newClone();
    const gone = path.join(newFolder(), 'gone');
    const data = createMemoryFiles();
    const started = { kind: 'started', at: row.startedAt() };
    await data.write('commits.jsonl', `${JSON.stringify(started)}\n`);
    const { own } = ownCommits({ data });
    const command = `git -C ${gone} commit -qm x`;

    for (const output of [lineOf('abc1234', 'x'), '']) {
      own.bashCall(SESSION, {
        ...call(clone, command, output),
        replayed: true,
      });
    }

    const unresolved = await own.unresolvedOf(SESSION);
    expect(unresolved.map(({ sha }) => sha)).toEqual(row.unresolved);
    expect(await own.unreadOf(SESSION)).toHaveLength(row.unreadCount);
  });

  // A commit of `work` in a worktree of `clone`, removed after `land`.
  const inRemovedWorktree = (clone: string, land = () => {}): string => {
    const worktree = path.join(newFolder(), 'feat');
    run(clone, 'worktree', 'add', '--quiet', '-b', 'feat', worktree);
    commit(worktree, 'work');
    land();
    run(clone, 'worktree', 'remove', worktree);
    return worktree;
  };

  it.each<{
    name: string;
    setUp: (clone: string) => string;
    settled?: Partial<SettledBashCall>;
    unreadCount?: number;
  }>([
    {
      name: 'whose worktree the call removed',
      setUp: (clone) =>
        `git -C ${inRemovedWorktree(clone)} commit -qm work && git worktree remove feat`,
    },
    {
      name: 'whose worktree the call removed, a peer committing in the main clone',
      setUp: (clone) => {
        const worktree = inRemovedWorktree(clone);
        commit(clone, 'peer');
        return `git -C ${worktree} commit -qm work && git worktree remove feat`;
      },
    },
    {
      name: 'merged and its worktree removed before a push that was rejected',
      setUp: (clone) => {
        const worktree = inRemovedWorktree(clone, () =>
          run(clone, 'merge', '--quiet', '--ff-only', 'feat'),
        );
        return `git -C ${worktree} commit -qF m && git merge --ff-only feat && git worktree remove ${worktree} && git push`;
      },
      settled: { isError: true, output: ' ! [rejected] main -> main\n' },
    },
    {
      name: 'in a folder the command does not spell out, its commit recorded',
      setUp: (clone) => {
        commit(clone, 'work');
        return 'cd "$DIR" && git commit -qm work';
      },
      unreadCount: 0,
    },
    {
      name: 'in a checkout that keeps no reflog',
      setUp: (clone) => {
        run(clone, 'config', 'core.logAllRefUpdates', 'false');
        rmSync(path.join(clone, '.git', 'logs'), { recursive: true });
        commit(clone, 'work');
        return 'git commit -qm work';
      },
    },
  ])('counts the sentences for a quiet commit $name', async (row) => {
    const clone = newClone();
    const command = row.setUp(clone);
    const { own } = ownCommits();

    own.bashCall(SESSION, { ...call(clone, command), ...row.settled });

    expect(await own.unreadOf(SESSION)).toHaveLength(row.unreadCount ?? 1);
  });

  const failingGit = () => {
    let isFailing = true;
    return {
      ...git,
      headMoves: async (folder: string, limit: number) => {
        if (isFailing) {
          isFailing = false;
          throw new Error('git exited 128');
        }
        return git.headMoves(folder, limit);
      },
    };
  };

  it('keeps a sentence over a restart until a replay deals with its call', async () => {
    const clone = newClone();
    commit(clone, 'mine');
    const data = createMemoryFiles();
    await data.write('commits.jsonl', '{"kind":"started","at":0}\n');
    const made = call(clone, 'git commit -qm mine');
    const first = ownCommits({ data, git: failingGit() });
    first.own.bashCall(SESSION, made);
    await first.own.settled();

    const second = ownCommits({ data });
    expect(await second.own.unreadOf(SESSION)).toHaveLength(1);
    second.own.bashCall(SESSION, { ...made, replayed: true });
    expect(await second.own.unreadOf(SESSION)).toEqual([]);
    await second.own.settled();

    const third = ownCommits({ data });
    expect(await third.own.unreadOf(SESSION)).toEqual([]);
  });

  it('reads a call git failed for again on the next read, up to its first try', async () => {
    const clone = newClone();
    const sha = commit(clone, 'mine');
    const { own } = ownCommits({ git: failingGit() });
    const { commitsOf } = createSessionCommits({
      git,
      paths,
      ownCommits: own,
      runs: {
        commitCallsHeard: async () => {},
        recorded: async () => ({ roots: [], runs: [], uncounted: [] }),
        wasOpened: () => true,
      },
    });
    own.bashCall(SESSION, call(clone, 'git commit -qm mine'));
    expect(await own.unreadOf(SESSION)).toHaveLength(1);
    const later = Math.floor(Date.now() / 1000) + 60;
    vi.stubEnv('GIT_COMMITTER_DATE', `@${String(later)} +0000`);
    commit(clone, 'later');

    expect(await commitsOf(SESSION, [])).toMatchObject({
      commits: [{ sha }],
      unread: [],
    });
    expect(await own.commitsOf(SESSION)).toHaveLength(1);
  });

  it('saves a printed sha as pushed once its clone joins, and keeps it so', async () => {
    const clone = newClone();
    const sha = commit(clone, 'mine');
    run(clone, 'push', '--quiet', 'origin', 'main');
    const { own } = ownCommits();
    const roots: SessionRoot[] = [];
    const { commitsOf } = createSessionCommits({
      git,
      paths,
      ownCommits: own,
      runs: {
        commitCallsHeard: async () => {},
        recorded: async () => ({ roots, runs: [], uncounted: [] }),
        wasOpened: () => true,
      },
    });
    const printed = lineOf(sha, 'mine');
    own.bashCall(SESSION, call(newFolder(), 'git commit -qm mine', printed));
    const short = sha.slice(0, 7);
    expect((await commitsOf(SESSION, [])).commits).toMatchObject([
      { sha: short, latestSha: short, repo: null, state: 'unknown' },
    ]);

    roots.push({ root: clone, mainClone: null } as SessionRoot);
    const pushed = [{ sha, latestSha: sha, repo: clone, state: 'pushed' }];
    expect((await commitsOf(SESSION, [])).commits).toMatchObject(pushed);
    roots.length = 0;
    rmSync(clone, { recursive: true, force: true });

    expect((await commitsOf(SESSION, [])).commits).toMatchObject(pushed);
  });

  it('skips the replay of a call it dealt with, over a restart', async () => {
    const clone = newClone();
    commit(clone, 'mine');
    const made = call(clone, 'git commit -qm mine');
    const first = ownCommits();
    first.own.bashCall(SESSION, made);
    await first.own.settled();
    const { own, logs } = ownCommits({ data: first.data, git: {} as Git });

    own.bashCall(SESSION, { ...made, replayed: true });

    expect(await own.commitsOf(SESSION)).toHaveLength(1);
    expect(await own.unreadOf(SESSION)).toEqual([]);
    expect(logs).toEqual([]);
  });

  // The load rewrites the file, since it holds a line that is dropped.
  it.each<{ failing: 'read' | 'write'; unreadCount: number }>([
    { failing: 'read', unreadCount: 1 },
    { failing: 'write', unreadCount: 0 },
  ])(
    'has $unreadCount unread sentences when the record’s $failing fails',
    async ({ failing, unreadCount }) => {
      const saved = createMemoryFiles();
      await saved.write('commits.jsonl', 'not json\n');
      const data = {
        ...saved,
        [failing]: () => Promise.reject(new Error('EACCES')),
      };

      const { own } = ownCommits({ data });

      expect(await own.unreadOf(SESSION)).toHaveLength(unreadCount);
    },
  );

  it.each<{ name: string; output: (sha: string) => string }>([
    { name: 'its reflog holds', output: () => '' },
    { name: 'its output prints', output: (sha) => lineOf(sha, 'mine') },
  ])(
    'leaves out a commit made before the call started that $name',
    async (row) => {
      const clone = newClone();
      const sha = commit(clone, 'mine');
      const { own } = ownCommits();

      own.bashCall(SESSION, {
        ...call(clone, 'git commit -qm mine', row.output(sha)),
        startedAt: Date.now() + 5000,
      });

      expect(await own.commitsOf(SESSION)).toEqual([]);
    },
  );

  it('records from the main clone a commit whose worktree the call removed', async () => {
    const clone = newClone();
    const worktree = path.join(newFolder(), 'feat');
    run(clone, 'worktree', 'add', '--quiet', '-b', 'feat', worktree);
    const sha = commit(worktree, 'work');
    run(clone, 'worktree', 'remove', worktree);
    const { own } = ownCommits();

    own.bashCall(
      SESSION,
      call(
        clone,
        'git commit -qm work && git worktree remove feat',
        lineOf(sha, 'work', 'feat'),
        [{ root: worktree, mainClone: clone }],
      ),
    );

    expect(await own.commitsOf(SESSION)).toMatchObject([
      { sha, root: worktree, mainClone: clone, branch: 'feat' },
    ]);
  });

  it('reads no git for a call that makes no commit', async () => {
    const { own, logs } = ownCommits({ git: {} as Git });

    own.bashCall(SESSION, call('/r/app', 'git status && git log -1', 'clean'));

    expect(await own.commitsOf(SESSION)).toEqual([]);
    expect(logs).toEqual([]);
  });

  it('keeps its commits over a reload, dropping old and unreadable lines', async () => {
    const saved = (sha: string, age: number): OwnCommit => ({
      row: SESSION,
      sha,
      author: 'Test <test@example.com>',
      authoredAt: 1,
      committedAt: 1,
      subject: sha,
      root: '/r/app',
      mainClone: null,
      branch: null,
      at: Date.now() - age,
    });
    const recent = saved('recent', DAY_MS);
    const data = createMemoryFiles();
    await data.write(
      'commits.jsonl',
      `${JSON.stringify(saved('old', 31 * DAY_MS))}\nnot json\n${JSON.stringify(recent)}\n`,
    );
    const clone = newClone();
    const sha = commit(clone, 'mine');
    const first = ownCommits({ data });
    first.own.bashCall(SESSION, call(clone, 'git commit -qm mine'));
    await first.own.settled();

    const { own } = ownCommits({ data });

    expect((await own.commitsOf(SESSION)).map((each) => each.sha)).toEqual([
      'recent',
      sha,
    ]);
    const text = await data.read('commits.jsonl');
    expect(text).not.toContain('"old"');
    expect(text).not.toContain('not json');
  });
});

// The checks part, started with a session opened in `clone`. `startCall` and
// `endCall` report one live commit call as chat does, and `runGitCall` runs it
// whole, `commitInto` committing while it runs; `replayCall` replays it as a
// re-attach does, its entry holding its result from the start. `hook` sends the
// Bash call hook's request.
function startedChecks(clone: string) {
  const handlers = new Map<string, HookHandler>();
  const harness = startMainPart(checksMainPart, {
    dependencies: [
      fakeDependency(
        contributionsMainKey,
        (consumer): ContributionsMainExports => ({
          registerFeature: () => consumer.track({ dispose() {} }),
          strategies: () => [],
          onChanged: () => consumer.track({ dispose() {} }),
          ready: Promise.resolve(),
        }),
      ),
      fakeDependency(
        sessionsMainKey,
        (consumer): Pick<SessionsMainExports, 'addHookHandler'> => ({
          addHookHandler(name, handler) {
            handlers.set(name, handler);
            return consumer.track({ dispose() {} });
          },
        }),
      ),
    ],
    services: { git, files, paths },
  });
  const entries = harness.state.publish(chatEntriesSlot);
  const checks = harness
    .started()
    .exports?.(createRegistrations()) as ChecksMainExports;
  harness.emit('chat.sessionOpened', {
    sessionId: SESSION,
    hostSessionId: 'host-1',
    projectDir: clone,
  });
  const command = 'git commit -qm mine';
  const entry = {
    kind: 'tool',
    id: 'tool-1',
    at: 0,
    agentId: 'main',
    toolUseId: 'use-1',
    name: 'Bash',
    input: { command },
    summary: command,
    result: null,
    raw: [],
  } satisfies ChatEntry;
  const hook = (request: unknown) =>
    handlers.get('checks.bashCall')?.({ id: SESSION } as AgentSession, request);
  const ended = { ...entry, result: { text: '', isError: false } };
  const emit = (event: AgentEvent, replayed: boolean) =>
    harness.emit('chat.agentEvent', {
      sessionId: SESSION,
      profileDir: null,
      hostSessionId: 'host-1',
      event,
      replayed,
    });
  const started = (): AgentEvent => ({
    type: 'toolStarted',
    at: Date.now() - 2000,
    agentId: 'main',
    toolUseId: 'use-1',
    tool: 'Bash',
    summary: command,
  });
  const startCall = () => {
    entries.put(SESSION, entry);
    emit(started(), false);
  };
  const endCall = () => entries.put(SESSION, ended);
  const printLine = (sha: string) =>
    entries.put(SESSION, {
      ...entry,
      result: { text: lineOf(sha, 'mine'), isError: false },
    });
  const runGitCall = (commitInto: string): string => {
    startCall();
    const sha = commit(commitInto, 'mine');
    endCall();
    return sha;
  };
  const replayCall = () => {
    entries.put(SESSION, ended);
    emit(started(), true);
    emit(
      {
        type: 'toolFinished',
        at: Date.now(),
        agentId: 'main',
        toolUseId: 'use-1',
        ok: true,
      },
      true,
    );
  };
  return {
    harness,
    checks,
    hook,
    startCall,
    endCall,
    printLine,
    runGitCall,
    replayCall,
  };
}

// Each test runs real git: a second or two alone, several under a full suite's
// load.
describe.skipIf(!gitOnPath)('checksMainPart', { timeout: 30_000 }, () => {
  afterEach(removeRepos);

  // The part's hook-up: chat's events record, and closing the session drops
  // its runs and roots but not its commits.
  it('answers commitsOf for a session since closed', async () => {
    const clone = newClone();
    const { harness, checks, runGitCall } = startedChecks(clone);

    const sha = runGitCall(clone);
    harness.emit('sessions.closed', { sessionId: SESSION });

    expect(await checks.commitsOf(SESSION, [])).toEqual({
      commits: [
        {
          sha,
          latestSha: sha,
          subject: 'mine',
          branch: 'main',
          repo: clone,
          state: 'unpushed',
        },
      ],
      unread: [],
    });
  });

  it('answers commitsOf with the commit of a call that still runs when asked', async () => {
    const clone = newClone();
    const { checks, startCall, endCall } = startedChecks(clone);
    startCall();

    const asked = checks.commitsOf(SESSION, []);
    // Time for an answer that does not wait to miss the commit.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const sha = commit(clone, 'mine');
    endCall();

    expect((await asked).commits).toMatchObject([{ sha }]);
  });

  it('answers commitsOf with the commit of a replayed call', async () => {
    const clone = newClone();
    const sha = commit(clone, 'mine');
    const { checks, replayCall } = startedChecks(clone);

    replayCall();

    expect(await checks.commitsOf(SESSION, [])).toMatchObject({
      commits: [{ sha }],
      unread: [],
    });
  });

  it('keeps a commit pushed once its branch is squash-merged and deleted', async () => {
    const clone = newClone();
    run(clone, 'switch', '--quiet', '-c', 'feat');
    const { checks, runGitCall } = startedChecks(clone);
    const sha = runGitCall(clone);
    run(clone, 'push', '--quiet', 'origin', 'feat');
    const allPushed = {
      commits: [{ sha, latestSha: sha, state: 'pushed' }],
      unread: [],
    };
    expect(await checks.commitsOf(SESSION, [])).toMatchObject(allPushed);

    run(clone, 'switch', '--quiet', 'main');
    run(clone, 'merge', '--quiet', '--squash', 'feat');
    commit(clone, 'A PR title');
    run(clone, 'push', '--quiet', 'origin', 'main', ':feat');
    run(clone, 'branch', '--quiet', '-D', 'feat');

    expect(await checks.commitsOf(SESSION, [sha.slice(0, 7)])).toMatchObject(
      allPushed,
    );
  });

  it('has an unread sentence for a session it never opened, not for one since closed', async () => {
    const { harness, checks } = startedChecks(newFolder());
    harness.emit('sessions.closed', { sessionId: SESSION });

    const closed = await checks.commitsOf(SESSION, []);
    const neverOpened = await checks.commitsOf('row-2', []);

    expect(closed).toEqual({ commits: [], unread: [] });
    expect(neverOpened.unread).toHaveLength(1);
  });

  it('answers commitsOf unknown for a printed sha no clone holds', async () => {
    const { checks, startCall, printLine } = startedChecks(newFolder());
    startCall();
    printLine('abc1234');

    expect((await checks.commitsOf(SESSION, [])).commits).toMatchObject([
      { sha: 'abc1234', state: 'unknown' },
    ]);
  });

  // The call starts in a clone other than the session's folder: only a whole
  // request records its commit there.
  it.each<{
    name: string;
    request: (cwd: string) => unknown;
    isFoundThere: boolean;
  }>([
    {
      name: 'a whole request',
      request: (cwd) => ({ toolUseId: 'use-1', cwd }),
      isFoundThere: true,
    },
    { name: 'no object', request: () => null, isFoundThere: false },
    {
      name: 'no tool use id',
      request: (cwd) => ({ cwd }),
      isFoundThere: false,
    },
    {
      name: 'a cwd that is no string',
      request: () => ({ toolUseId: 'use-1', cwd: 5 }),
      isFoundThere: false,
    },
    {
      name: 'an empty cwd',
      request: () => ({ toolUseId: 'use-1', cwd: '' }),
      isFoundThere: false,
    },
  ])('answers the Bash call hook for $name', async (row) => {
    const other = newClone();
    const { checks, hook, runGitCall } = startedChecks(newClone());

    expect(await hook(row.request(other))).toEqual({});
    const sha = runGitCall(other);

    expect(
      (await checks.commitsOf(SESSION, [])).commits.map((each) => each.sha),
    ).toEqual(row.isFoundThere ? [sha] : []);
  });
});
