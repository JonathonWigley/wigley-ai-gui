import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Git } from '../../../contracts/git';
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

  // The part's hook-up: chat's events record, and closing the session drops
  // its runs and roots but not its commits.
  it('answers pushStateOf for a session since closed', async () => {
    const clone = newClone();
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
    } as const;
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
    const sha = commit(clone, 'mine');
    entries.put(SESSION, { ...entry, result: { text: '', isError: false } });
    harness.emit('sessions.closed', { sessionId: SESSION });

    expect(await checks.pushStateOf(SESSION, [])).toEqual([
      { sha, subject: 'mine', branch: 'main', reason: 'unpushed' },
    ]);
  });
});
