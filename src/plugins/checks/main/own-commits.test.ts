import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Git } from '../../../contracts/git';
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
import type { SettledBashCall } from './check-runs';
import type { OwnCommit } from './own-commits';
import { checksMainPart } from './start';

const SESSION = 'row-1';
const DAY_MS = 24 * 60 * 60 * 1000;

const lineOf = (sha: string, subject: string, branch = 'main'): string =>
  `[${branch} ${sha.slice(0, 7)}] ${subject}\n 1 file changed\n`;

// Each test runs real git: a second or two alone, several under a full suite's
// load.
describe.skipIf(!gitOnPath)('createOwnCommits', { timeout: 30_000 }, () => {
  afterEach(removeRepos);

  // Each case commits `mine` in a clone, then `peer`'s commit in the same one.
  it.each<{
    name: string;
    command: (clone: string) => string;
    output: (sha: string) => string;
    folder?: () => string;
  }>([
    {
      name: 'a commit by its printed line, not a peer’s in the same second',
      command: () => 'git commit -F msg.txt',
      output: (sha) => lineOf(sha, 'mine'),
    },
    {
      name: 'a quiet commit by its subject in the command',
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
  ])('records $name', async ({ command, output, folder }) => {
    const clone = newClone();
    const sha = commit(clone, 'mine');
    commit(clone, 'peer');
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
        branch: 'main',
      },
    ]);
    expect(await own.commitsOf(SESSION)).toHaveLength(1);
  });

  // `first` is the clone's own first commit, made while the call ran, as a
  // peer's not yet recorded would be; `peer` is recorded.
  it('records what a commit command shows no trace of from its folder’s reflog', async () => {
    const startedAt = Date.now();
    const clone = newClone();
    commit(clone, 'peer');
    const { own: peer, data } = ownCommits();
    peer.bashCall('row-2', call(clone, 'git commit -qm peer'));
    await peer.settled();
    commit(clone, 'Fix `foo`');
    const recordedFrom = async (command: string) => {
      const saved = createMemoryFiles();
      await saved.write('commits.jsonl', await data.read('commits.jsonl'));
      const { own } = ownCommits({ data: saved });
      own.bashCall(SESSION, { ...call(clone, command), startedAt });
      return (await own.commitsOf(SESSION)).map(({ subject }) => subject);
    };

    const recorded = {
      messageFile: await recordedFrom('git commit -qF msg.txt'),
      escaped: await recordedFrom('git commit -qm "Fix \\`foo\\`"'),
      afterKeyword: await recordedFrom(
        'if true; then git commit -qF msg.txt; fi',
      ),
      unreadableCd: await recordedFrom('cd "$(pwd)" && git commit -qF msg.txt'),
    };

    expect(recorded).toEqual({
      messageFile: ['first', 'Fix `foo`'],
      escaped: ['first', 'Fix `foo`'],
      afterKeyword: ['first', 'Fix `foo`'],
      unreadableCd: ['first', 'Fix `foo`'],
    });
  });

  // The clone's own first commit is made while the call runs, as a peer's not
  // yet recorded would be.
  it.each<{
    name: string;
    command: string;
    printed: string[];
    expected: string[];
  }>([
    {
      name: 'every commit of its folder when one of two commands shows none',
      command: 'git commit -qm mine && git commit -qF msg.txt',
      printed: [],
      expected: ['first', 'mine', 'other'],
    },
    {
      name: 'no peer’s commit when each command’s commit is told',
      command: 'git commit -F a.txt && git commit -qm other',
      printed: ['mine'],
      expected: ['mine', 'other'],
    },
  ])('records $name', async ({ command, printed, expected }) => {
    const startedAt = Date.now();
    const clone = newClone();
    const shas = new Map(
      ['mine', 'other'].map((subject) => [subject, commit(clone, subject)]),
    );
    const output = printed
      .map((subject) => lineOf(shas.get(subject) ?? '', subject))
      .join('');
    const { own } = ownCommits();

    own.bashCall(SESSION, { ...call(clone, command, output), startedAt });

    const recorded = await own.commitsOf(SESSION);
    expect(recorded.map(({ subject }) => subject).toSorted()).toEqual(expected);
  });

  it('keeps a told commit, unread, when a second is missing and a clone is not read', async () => {
    const clone = newClone();
    commit(clone, 'mine');
    const unreadable = newClone();
    const { own } = ownCommits({
      git: {
        ...git,
        headMoves: async (folder, limit) => {
          if (folder === unreadable) {
            throw new Error('git exited 128');
          }
          const moves = await git.headMoves(folder, limit);
          return moves.filter((move) => move.commit.subject === 'mine');
        },
      },
    });
    const command = `git -C ${unreadable} log; git commit -qm mine && git commit -qF msg.txt`;

    own.bashCall(SESSION, call(clone, command));

    expect(await own.unreadOf(SESSION)).toHaveLength(1);
    expect(await own.commitsOf(SESSION)).toMatchObject([{ subject: 'mine' }]);
  });

  it('records no commit in a clone with no remote, and says so once', async () => {
    const clone = newClone();
    commit(clone, 'mine');
    const { own, logs } = ownCommits({
      git: { ...git, hasRemote: async () => false },
    });

    own.bashCall(SESSION, call(clone, 'git commit -qm mine'));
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

      expect(await reloaded.unresolvedOf(SESSION)).toEqual(unresolved);
    },
  );

  it.each<{
    name: string;
    settled: Partial<SettledBashCall>;
    isReadFailed?: boolean;
    unreadCount: number;
  }>([
    {
      name: 'a replayed call that tells nothing',
      settled: { replayed: true },
      unreadCount: 1,
    },
    {
      name: 'no replayed call that failed',
      settled: { replayed: true, isError: true },
      unreadCount: 0,
    },
    { name: 'no live call that tells nothing', settled: {}, unreadCount: 0 },
    {
      name: 'a live call git could not be read for',
      settled: {},
      isReadFailed: true,
      unreadCount: 1,
    },
  ])('has an unread sentence for $name', async (row) => {
    const { own } = ownCommits({
      git: {
        ...git,
        topLevel: async (folder) => folder,
        headMoves: async () => {
          if (row.isReadFailed === true) {
            throw new Error('git exited 128');
          }
          return [];
        },
      },
    });

    own.bashCall(SESSION, {
      ...call('/r/app', 'git commit -qF msg.txt'),
      ...row.settled,
    });

    expect(await own.unreadOf(SESSION)).toHaveLength(row.unreadCount);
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

  it('leaves out a commit made before the call started', async () => {
    const clone = newClone();
    commit(clone, 'mine');
    const { own } = ownCommits();

    own.bashCall(SESSION, {
      ...call(clone, 'git commit -qm mine'),
      startedAt: Date.now() + 5000,
    });

    expect(await own.commitsOf(SESSION)).toEqual([]);
  });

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
  it('answers pushStateOf for a session since closed', async () => {
    const clone = newClone();
    const { harness, checks, runGitCall } = startedChecks(clone);

    const sha = runGitCall(clone);
    harness.emit('sessions.closed', { sessionId: SESSION });

    expect(await checks.pushStateOf(SESSION, [])).toEqual({
      unpushed: [{ sha, subject: 'mine', branch: 'main', reason: 'unpushed' }],
      unread: [],
    });
  });

  it('answers pushStateOf with the commit of a call that still runs when asked', async () => {
    const clone = newClone();
    const { checks, startCall, endCall } = startedChecks(clone);
    startCall();

    const asked = checks.pushStateOf(SESSION, []);
    // Time for an answer that does not wait to miss the commit.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const sha = commit(clone, 'mine');
    endCall();

    expect((await asked).unpushed).toMatchObject([{ sha }]);
  });

  it('answers pushStateOf with the commit of a replayed call', async () => {
    const clone = newClone();
    const sha = commit(clone, 'mine');
    const { checks, replayCall } = startedChecks(clone);

    replayCall();

    expect(await checks.pushStateOf(SESSION, [])).toMatchObject({
      unpushed: [{ sha }],
      unread: [],
    });
  });

  it('keeps a commit pushed once its branch is squash-merged and deleted', async () => {
    const clone = newClone();
    run(clone, 'switch', '--quiet', '-c', 'feat');
    const { checks, runGitCall } = startedChecks(clone);
    const sha = runGitCall(clone);
    run(clone, 'push', '--quiet', 'origin', 'feat');
    const allPushed = { unpushed: [], unread: [] };
    expect(await checks.pushStateOf(SESSION, [])).toEqual(allPushed);

    run(clone, 'switch', '--quiet', 'main');
    run(clone, 'merge', '--quiet', '--squash', 'feat');
    commit(clone, 'A PR title');
    run(clone, 'push', '--quiet', 'origin', 'main', ':feat');
    run(clone, 'branch', '--quiet', '-D', 'feat');

    expect(await checks.pushStateOf(SESSION, [sha.slice(0, 7)])).toEqual(
      allPushed,
    );
  });

  it('has an unread sentence for a session it never opened, not for one since closed', async () => {
    const { harness, checks } = startedChecks(newFolder());
    harness.emit('sessions.closed', { sessionId: SESSION });

    const closed = await checks.pushStateOf(SESSION, []);
    const neverOpened = await checks.pushStateOf('row-2', []);

    expect(closed).toEqual({ unpushed: [], unread: [] });
    expect(neverOpened.unread).toHaveLength(1);
  });

  it('answers pushStateOf unknown for a printed sha no clone holds', async () => {
    const { checks, startCall, printLine } = startedChecks(newFolder());
    startCall();
    printLine('abc1234');

    expect((await checks.pushStateOf(SESSION, [])).unpushed).toMatchObject([
      { sha: 'abc1234', reason: 'unknown' },
    ]);
  });

  // The call starts in a clone other than the session's folder: only a whole
  // request records its commit there.
  it.each<{
    name: string;
    request: (cwd: string) => unknown;
    isRecorded: boolean;
  }>([
    {
      name: 'a whole request',
      request: (cwd) => ({ toolUseId: 'use-1', cwd }),
      isRecorded: true,
    },
    { name: 'no object', request: () => null, isRecorded: false },
    {
      name: 'no tool use id',
      request: (cwd) => ({ cwd }),
      isRecorded: false,
    },
    {
      name: 'a cwd that is no string',
      request: () => ({ toolUseId: 'use-1', cwd: 5 }),
      isRecorded: false,
    },
    {
      name: 'an empty cwd',
      request: () => ({ toolUseId: 'use-1', cwd: '' }),
      isRecorded: false,
    },
  ])('answers the Bash call hook for $name', async (row) => {
    const other = newClone();
    const { checks, hook, runGitCall } = startedChecks(newClone());

    expect(await hook(row.request(other))).toEqual({});
    const sha = runGitCall(other);

    expect(
      (await checks.pushStateOf(SESSION, [])).unpushed.map((each) => each.sha),
    ).toEqual(row.isRecorded ? [sha] : []);
  });
});
