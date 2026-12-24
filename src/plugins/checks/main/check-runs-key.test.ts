import { rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ChatEntry } from '../../../contracts/agent';
import { createSlotStore } from '../../../shared/state/slot-store';
import { chatEntriesSlot } from '../../chat/contract';
import { createCheckRuns } from './check-runs';
import {
  commit,
  files,
  git,
  gitOnPath,
  newClone,
  newFolder,
  paths,
  removeRepos,
  run,
} from './git-repos.test-support';

const SESSION = 'row-1';

// A session opened in a new linked worktree on branch `feat` of a new clone,
// its refs packed. `bashCall` settles one Bash call and returns the live git
// reads it started.
async function setUp() {
  const clone = newClone();
  const linked = path.join(newFolder(), 'linked');
  run(clone, 'worktree', 'add', '--quiet', '-b', 'feat', linked);
  run(clone, 'pack-refs', '--all');
  let liveReads = 0;
  const store = createSlotStore(() => undefined);
  const entries = store.publish(chatEntriesSlot);
  const runs = createCheckRuns({
    git: {
      ...git,
      worktrees: (root) => {
        liveReads += 1;
        return git.worktrees(root);
      },
    },
    files,
    entries: store.read(chatEntriesSlot, 'checks'),
    paths,
    homeDir: '/home/u',
    now: () => 0,
    log: () => {},
    commands: () => [],
  });
  runs.sessionOpened(SESSION, linked);
  await runs.recorded(SESSION);
  let calls = 0;
  const bashCall = async (): Promise<number> => {
    calls += 1;
    const toolUseId = `use-${String(calls)}`;
    const entry = (result: { text: string; isError: boolean } | null) =>
      ({
        kind: 'tool',
        id: toolUseId,
        at: 0,
        agentId: 'main',
        toolUseId,
        name: 'Bash',
        input: { command: 'ls' },
        summary: 'ls',
        result,
        raw: [],
      }) satisfies ChatEntry;
    const before = liveReads;
    entries.put(SESSION, entry(null));
    runs.agentEvent({
      sessionId: SESSION,
      profileDir: null,
      hostSessionId: 'host-1',
      event: {
        type: 'toolStarted',
        at: 0,
        agentId: 'main',
        toolUseId,
        tool: 'Bash',
        summary: 'ls',
      },
      replayed: false,
    });
    entries.put(SESSION, entry({ text: '', isError: false }));
    await runs.recorded(SESSION);
    return liveReads - before;
  };
  const kept = async () => {
    const [{ lastHead, lastBranch }] = (await runs.recorded(SESSION)).roots;
    return { lastHead, lastBranch };
  };
  return { clone, linked, bashCall, kept };
}

type Repo = Awaited<ReturnType<typeof setUp>>;

// A new commit that `feat` does not have.
const elsewhere = ({ clone }: Repo) => commit(clone, 'from the main clone');

describe.skipIf(!gitOnPath)(
  'createCheckRuns live state reads',
  { timeout: 30_000 },
  () => {
    afterEach(removeRepos);

    it('starts no git read with nothing changed, its branch packed or loose', async () => {
      const repo = await setUp();
      const packed = await repo.bashCall();
      commit(repo.linked, 'mine');
      await repo.bashCall();

      expect([packed, await repo.bashCall()]).toEqual([0, 0]);
    });

    it.each<{
      change: string;
      make: (repo: Repo) => void;
      branch: string | null;
    }>([
      {
        change: 'a commit of its session',
        make: ({ linked }) => commit(linked, 'mine'),
        branch: 'feat',
      },
      {
        change: 'a git update-ref of its branch from the main clone',
        make: (repo) => {
          run(repo.clone, 'update-ref', 'refs/heads/feat', elsewhere(repo));
        },
        branch: 'feat',
      },
      {
        change: 'a branch switch',
        make: ({ linked }) => {
          run(linked, 'switch', '--quiet', '-c', 'next');
        },
        branch: 'next',
      },
      {
        change: 'a detached HEAD',
        make: ({ linked }) => {
          run(linked, 'switch', '--quiet', '--detach');
        },
        branch: null,
      },
      {
        change: 'a branch rename from the main clone',
        make: ({ clone }) => {
          run(clone, 'branch', '-m', 'feat', 'renamed');
        },
        branch: 'renamed',
      },
      {
        change: 'a move of its branch left packed',
        make: (repo) => {
          run(repo.clone, 'update-ref', 'refs/heads/feat', elsewhere(repo));
          run(repo.clone, 'pack-refs', '--all');
        },
        branch: 'feat',
      },
    ])(
      'reads $change at the next Bash call and keeps it once removed',
      async ({ make, branch }) => {
        const repo = await setUp();

        make(repo);
        const head = run(repo.linked, 'rev-parse', 'HEAD');
        const reads = await repo.bashCall();
        rmSync(repo.linked, { recursive: true, force: true });
        await repo.bashCall();

        expect({ reads, ...(await repo.kept()) }).toEqual({
          reads: 1,
          lastHead: head,
          lastBranch: branch,
        });
      },
    );
  },
);
