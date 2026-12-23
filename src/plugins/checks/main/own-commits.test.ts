import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Git } from '../../../contracts/git';
import type { ChatEntry } from '../../../contracts/agent';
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
import type { OwnCommit } from './own-commits';
import { checksMainPart } from './start';

const SESSION = 'row-1';
const DAY_MS = 24 * 60 * 60 * 1000;

const lineOf = (sha: string, subject: string, branch = 'main'): string =>
  `[${branch} ${sha.slice(0, 7)}] ${subject}\n 1 file changed\n`;

describe.skipIf(!gitOnPath)('createOwnCommits', () => {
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
    expect((await data.read('commits.jsonl')).split('\n')).toHaveLength(3);
  });
});

// The checks part, started with a session opened in `clone`. `runGitCall` runs
// one live Bash call as chat reports it, `commitInto` committing while it runs;
// `hook` sends the Bash call hook's request first.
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
  const runGitCall = (commitInto: string): string => {
    entries.put(SESSION, entry);
    harness.emit('chat.agentEvent', {
      sessionId: SESSION,
      profileDir: null,
      hostSessionId: 'host-1',
      event: {
        type: 'toolStarted',
        at: Date.now() - 2000,
        agentId: 'main',
        toolUseId: 'use-1',
        tool: 'Bash',
        summary: command,
      },
      replayed: false,
    });
    const sha = commit(commitInto, 'mine');
    entries.put(SESSION, { ...entry, result: { text: '', isError: false } });
    return sha;
  };
  return { harness, checks, hook, runGitCall };
}

describe.skipIf(!gitOnPath)('checksMainPart', () => {
  afterEach(removeRepos);

  // The part's hook-up: chat's events record, and closing the session drops
  // its runs and roots but not its commits.
  it('answers pushStateOf for a session since closed', async () => {
    const clone = newClone();
    const { harness, checks, runGitCall } = startedChecks(clone);

    const sha = runGitCall(clone);
    harness.emit('sessions.closed', { sessionId: SESSION });

    expect(await checks.pushStateOf(SESSION, [])).toEqual([
      { sha, subject: 'mine', branch: 'main', reason: 'unpushed' },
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
      (await checks.pushStateOf(SESSION, [])).map((each) => each.sha),
    ).toEqual(row.isRecorded ? [sha] : []);
  });
});
