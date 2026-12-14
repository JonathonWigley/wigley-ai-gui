import { describe, expect, it } from 'vitest';
import type { Files } from '../../../contracts/files';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import type { SessionInfo } from '../../sessions/contract';
import { createAgentGuard, GIT_REFUSAL, WRITE_REFUSAL } from './agent-guard';

const DOMAIN = '/r/domains/d';
// `/link` is a symlink to `/r/domains`.
const LINK = '/link';
const LINK_TARGET = '/r/domains';

function gitRefusal(command: string): Record<string, unknown> {
  return { refuse: GIT_REFUSAL.replace('{command}', command) };
}

function writeRefusal(path: string): Record<string, unknown> {
  return { refuse: WRITE_REFUSAL.replace('{path}', path) };
}

function bash(command: string): Record<string, unknown> {
  return { mode: 'bash', command, cwd: '/x' };
}

function write(path: string): Record<string, unknown> {
  return { mode: 'write', path };
}

// `/r` a clone, `/wt` a worktree, the domain folder `/r/domains/d` holding `worker-rules.md`, and `/link` read
// through to `/r/domains`, as a symlink resolves.
async function guardFiles(): Promise<Pick<Files, 'stat' | 'realPath'>> {
  const files = createMemoryFiles();
  await files.makeFolder('/r/.git');
  await files.write('/r/src/a.ts', '');
  await files.write('/wt/.git', 'gitdir: /r/.git/worktrees/wt\n');
  await files.write(`${DOMAIN}/worker-rules.md`, '');
  await files.makeFolder('/tmp/scratch');
  const unlinked = (path: string): string =>
    path === LINK || path.startsWith(`${LINK}/`)
      ? LINK_TARGET + path.slice(LINK.length)
      : path;
  return {
    stat: (path) => files.stat(unlinked(path)),
    realPath: (path) => files.realPath(unlinked(path)),
  };
}

describe('createAgentGuard', () => {
  // Breaks if a manager's history-writing git run, `wigley-push` or transport passes, a read-only git run or a quoted
  // `git push` is refused, a domain-file commit is refused or one reaching outside its domain passes, an edit in a
  // clone or worktree outside the manager's domains passes, an edit in a domain folder by either spelling or a scratch
  // edit outside every repo is refused, a worker is refused anything, or the Agent call's background answer changes.
  it.each<{
    case: string;
    sessionId?: string;
    domains?: string[];
    request: Record<string, unknown>;
    reply: Record<string, unknown>;
  }>([
    {
      case: 'git push',
      request: bash('git push'),
      reply: {
        refuse:
          'A manager does no repo work, so `git push` is refused here. Hand the change to a worker: a new one on the `worker` route, or a running worker that passes the amend test (Intake). When the user approved a push, forward that approval to the worker (Forwarding an approval), and the worker runs it and resolves any conflict itself.',
      },
    },
    {
      case: 'git -C commit',
      request: bash('git -C /r commit -m x'),
      reply: gitRefusal('git commit'),
    },
    {
      case: 'cd then git rebase',
      request: bash('cd /r && git rebase main'),
      reply: gitRefusal('git rebase'),
    },
    {
      case: 'git merge',
      request: bash('git merge feature'),
      reply: gitRefusal('git merge'),
    },
    {
      case: 'wigley-push',
      request: bash('wigley-push /r'),
      reply: gitRefusal('wigley-push'),
    },
    {
      case: 'transport by its path',
      request: bash('.agents/skills/branch-merges/scripts/transport merge'),
      reply: gitRefusal('transport'),
    },
    {
      case: 'git status and git log',
      request: bash('git status && git log'),
      reply: {},
    },
    {
      case: 'git checkout',
      request: bash('git checkout feature'),
      reply: gitRefusal('git checkout'),
    },
    {
      case: 'git cherry-pick',
      request: bash('git cherry-pick abc'),
      reply: gitRefusal('git cherry-pick'),
    },
    { case: 'git show', request: bash('git show main:a.ts'), reply: {} },
    {
      case: 'git --git-dir= commit',
      request: bash('git --git-dir=/x commit -m y'),
      reply: gitRefusal('git commit'),
    },
    {
      case: 'domain-file commit',
      request: bash(`git -C ${DOMAIN} commit -m y -- worker-rules.md`),
      reply: {},
    },
    {
      case: 'domain commit with a pathspec outside the domain',
      request: bash(
        `git -C ${DOMAIN} commit -m y -- worker-rules.md ../../src/a.ts`,
      ),
      reply: gitRefusal('git commit'),
    },
    {
      case: 'domain commit with no pathspecs',
      request: bash(`git -C ${DOMAIN} commit -m y`),
      reply: gitRefusal('git commit'),
    },
    {
      case: 'push from the domain folder',
      request: bash(`git -C ${DOMAIN} push`),
      reply: gitRefusal('git push'),
    },
    { case: 'quoted git push', request: bash('echo "git push"'), reply: {} },
    {
      case: 'edit in a clone',
      request: write('/r/src/a.ts'),
      reply: {
        refuse:
          "A manager does no repo work, so this edit of /r/src/a.ts is refused: it lies in a git working tree outside your domains' folders. Hand the change to a worker: a new one on the `worker` route, or a running worker that passes the amend test (Intake), a one-line docs or follow-ups fix included.",
      },
    },
    {
      case: 'edit in a worktree',
      request: write('/wt/a.ts'),
      reply: writeRefusal('/wt/a.ts'),
    },
    {
      case: 'edit in the domain folder',
      request: write(`${DOMAIN}/worker-rules.md`),
      reply: {},
    },
    {
      case: 'edit in the domain folder through the link',
      request: write(`${LINK}/d/worker-rules.md`),
      reply: {},
    },
    {
      case: 'edit in the domain folder named through the link',
      domains: [`${LINK}/d`],
      request: write(`${DOMAIN}/worker-rules.md`),
      reply: {},
    },
    {
      case: 'new file in a new folder of the domain',
      request: write(`${DOMAIN}/new/x.md`),
      reply: {},
    },
    {
      case: 'scratch outside every repo',
      request: write('/tmp/scratch/a.md'),
      reply: {},
    },
    {
      case: 'manager with no domain',
      domains: [],
      request: write('/r/src/a.ts'),
      reply: writeRefusal('/r/src/a.ts'),
    },
    {
      case: "a worker's git push",
      sessionId: 'w',
      request: bash('git push'),
      reply: {},
    },
    {
      case: "a worker's edit in a clone",
      sessionId: 'w',
      request: write('/r/src/a.ts'),
      reply: {},
    },
    {
      case: "the manager's Agent call",
      request: { mode: 'agent' },
      reply: { background: true },
    },
    {
      case: "a worker's Agent call",
      sessionId: 'w',
      request: { mode: 'agent' },
      reply: { background: false },
    },
  ])('agentGuard_RefusesManagerRepoWork: $case', async (row) => {
    const guard = createAgentGuard({
      isManager: (rowId) => rowId === 'm',
      domainFoldersOf: () => row.domains ?? [DOMAIN],
      files: await guardFiles(),
      paths: posixPaths,
    });

    const reply = await guard(
      { id: row.sessionId ?? 'm', info: {} as SessionInfo },
      row.request,
    );

    expect(reply).toEqual(row.reply);
  });
});
