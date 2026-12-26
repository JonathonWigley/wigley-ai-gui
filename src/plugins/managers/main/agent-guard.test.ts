import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Files } from '../../../contracts/files';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import type { SessionInfo } from '../../sessions/contract';
import {
  type AgentGuard,
  createAgentGuard,
  GIT_REFUSAL,
  GUARDED_COMMANDS,
  LOOKUP_COMMANDS,
  LOOKUP_NUDGE,
  OWN_RUN_REFUSAL,
  WRITE_REFUSAL,
} from './agent-guard';

const DOMAIN = '/r/domains/d';
// `/link` is a symlink to `/r/domains`, and `out` in the domain folder one to `/r/src`.
const LINKS: Record<string, string> = {
  '/link': '/r/domains',
  [`${DOMAIN}/out`]: '/r/src',
};
const HOME = '/r';

function gitRefusal(command: string): Record<string, unknown> {
  return { refuse: GIT_REFUSAL.replace('{command}', command) };
}

function writeRefusal(path: string): Record<string, unknown> {
  return { refuse: WRITE_REFUSAL.replace('{path}', path) };
}

function bash(command: string, cwd?: string): Record<string, unknown> {
  return { mode: 'bash', command, cwd: cwd ?? '/x' };
}

// A domain-file commit from the domain folder, `flags` between `commit` and `--`.
function domainCommit(flags: string): Record<string, unknown> {
  return bash(`git -C ${DOMAIN} commit ${flags} -- worker-rules.md`);
}

const THROWING_FILES: Pick<Files, 'stat' | 'realPath'> = {
  stat: () => Promise.reject(new Error('EIO')),
  realPath: () => Promise.reject(new Error('EIO')),
};

function write(path: string): Record<string, unknown> {
  return { mode: 'write', path };
}

const LOOKUP: Record<string, unknown> = { mode: 'lookup' };

function nudge(count: number): Record<string, unknown> {
  return { nudge: LOOKUP_NUDGE.replace('{count}', String(count)) };
}

// The guard of manager `m`, with the manager's domain listed, nudging past `lookupNudgeAfter` lookups.
async function managerGuard(lookupNudgeAfter: number): Promise<AgentGuard> {
  return createAgentGuard({
    isManager: (rowId) => rowId === 'm',
    domainFoldersOf: () => [DOMAIN],
    files: await guardFiles(),
    paths: posixPaths,
    homeDir: HOME,
    lookupNudgeAfter: () => lookupNudgeAfter,
  });
}

// The replies to `request` asked `times` times in a row by session `sessionId`.
async function askTimes(
  guard: AgentGuard,
  request: Record<string, unknown>,
  times: number,
  sessionId = 'm',
): Promise<Record<string, unknown>[]> {
  const replies: Record<string, unknown>[] = [];
  for (let i = 0; i < times; i += 1) {
    replies.push(
      await guard.handler({ id: sessionId, info: {} as SessionInfo }, request),
    );
  }
  return replies;
}

function passes(times: number): Record<string, unknown>[] {
  return Array.from({ length: times }, () => ({}));
}

// `/r` a clone, `/wt` a worktree, the domain folder `/r/domains/d` holding `worker-rules.md`, and each of `LINKS`
// read through to its target, as a symlink resolves.
async function guardFiles(): Promise<Pick<Files, 'stat' | 'realPath'>> {
  const files = createMemoryFiles();
  await files.makeFolder('/r/.git');
  await files.write('/r/src/a.ts', '');
  await files.write('/wt/.git', 'gitdir: /r/.git/worktrees/wt\n');
  await files.write(`${DOMAIN}/worker-rules.md`, '');
  await files.makeFolder('/tmp/scratch');
  const unlinked = (path: string): string => {
    for (const [link, target] of Object.entries(LINKS)) {
      if (path === link || path.startsWith(`${link}/`)) {
        return target + path.slice(link.length);
      }
    }
    return path;
  };
  return {
    stat: (path) => files.stat(unlinked(path)),
    realPath: (path) => files.realPath(unlinked(path)),
  };
}

describe('createAgentGuard', () => {
  // Breaks if a manager's history-writing git run, `wigley-push` or transport passes, a read-only git run or a quoted
  // `git push` is refused, a domain-file commit is refused or one reaching outside its domain passes, an edit in a
  // clone or worktree outside the manager's domains passes, an edit in a domain folder by either spelling or a scratch
  // edit outside every repo is refused, a worker is refused anything, or a manager's own run passes;
  // or if a commit exemption holds for a pathspec before `--`, a widening flag, a cd or `-C` folder outside the domain,
  // a pathspec only the shell spells out, another repo or a symlink out of the domain, a redirection reads as a
  // pathspec, a joined `-S` or `-u` value reads as flags, `~/` is not read as home, a lookup failure or a malformed
  // request refuses, or a domain edit or commit is refused before the first ledger scan has run.
  it.each<{
    case: string;
    sessionId?: string;
    domains?: string[] | null;
    files?: Pick<Files, 'stat' | 'realPath'>;
    request: Record<string, unknown>;
    reply: Record<string, unknown>;
  }>([
    {
      case: 'git push',
      request: bash('git push'),
      reply: {
        refuse:
          'A manager does no repo work, so `git push` is refused here. Hand the change to a worker: a new one on the `worker` route, or a running worker that passes the amend test (`manager-reference/routing.md`). When the user approved a push, forward that approval to the worker (`manager-reference/approvals.md`), and the worker runs it and resolves any conflict itself.',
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
      case: 'domain commit with a pathspec before --',
      request: domainCommit('-m y ../../src/a.ts'),
      reply: gitRefusal('git commit'),
    },
    ...[
      '-i',
      '--include',
      '--interactive',
      '-p',
      '--patch',
      '--amend',
      '--amen',
      '--pathspec-from-file=list.txt',
      '-vi',
    ].map((flag) => ({
      case: `domain commit with ${flag}`,
      request: domainCommit(`${flag} -m y`),
      reply: gitRefusal('git commit'),
    })),
    {
      case: 'domain commit with short value flags',
      request: domainCommit('-vm y -F msg.txt -C HEAD -c HEAD -t t.txt -mfix'),
      reply: {},
    },
    {
      case: 'domain commit with joined -S and -u values',
      request: domainCommit('-Spubkey -vSkeyid -S -uno -m y'),
      reply: {},
    },
    {
      case: 'domain commit with long value flags',
      request: domainCommit(
        '--message y --file f --author a --date now --cleanup strip --fixup x --squash x --trailer k:v --template t --reuse-message x --reedit-message x --author=a',
      ),
      reply: {},
    },
    {
      case: 'domain commit from a cd folder',
      request: bash(`cd ${DOMAIN} && git commit -m y -- worker-rules.md`),
      reply: {},
    },
    {
      case: 'commit from a cd folder outside the domain',
      request: bash('cd /r && git commit -m y -- src/a.ts'),
      reply: gitRefusal('git commit'),
    },
    {
      case: 'domain commit through chained -C',
      request: bash('git -C /r -C domains/d commit -m y -- worker-rules.md'),
      reply: {},
    },
    {
      case: 'domain commit from a ~/ folder',
      request: bash('git -C ~/domains commit -m x -- d/worker-rules.md'),
      reply: {},
    },
    {
      case: 'domain commit from a ~user folder',
      request: bash('git -C ~r/domains commit -m x -- d/worker-rules.md'),
      reply: gitRefusal('git commit'),
    },
    {
      case: 'domain commit with a variable pathspec',
      request: bash(`git -C ${DOMAIN} commit -m y -- $F`),
      reply: gitRefusal('git commit'),
    },
    {
      case: 'domain commit with a magic pathspec',
      request: bash(`git -C ${DOMAIN} commit -m y -- :/worker-rules.md`),
      reply: gitRefusal('git commit'),
    },
    {
      case: 'domain commit with --work-tree',
      request: bash(
        `git --work-tree=/r -C ${DOMAIN} commit -m y -- worker-rules.md`,
      ),
      reply: gitRefusal('git commit'),
    },
    {
      case: 'domain commit with a GIT_ variable',
      request: bash(
        `GIT_DIR=/r/.git git -C ${DOMAIN} commit -m y -- worker-rules.md`,
      ),
      reply: gitRefusal('git commit'),
    },
    {
      case: 'domain commit through a symlink into the domain',
      request: bash('git -C /link/d commit -m y -- worker-rules.md'),
      reply: {},
    },
    {
      case: 'domain commit through a symlink out of the domain',
      request: bash(`git -C ${DOMAIN} commit -m y -- out/a.ts`),
      reply: gitRefusal('git commit'),
    },
    {
      case: 'domain commit with 2>&1',
      request: bash(`git -C ${DOMAIN} commit -m y -- worker-rules.md 2>&1`),
      reply: {},
    },
    {
      case: 'domain commit with a heredoc message',
      request: bash(
        `git -C ${DOMAIN} commit -F - -- worker-rules.md <<'EOF'\nmsg\nEOF`,
      ),
      reply: {},
    },
    {
      case: 'push after a domain commit',
      request: bash(
        `git -C ${DOMAIN} commit -m y -- worker-rules.md && git push`,
      ),
      reply: gitRefusal('git push'),
    },
    {
      case: 'a bash call with no cwd',
      request: { mode: 'bash', command: 'git push' },
      reply: {},
    },
    {
      case: 'a bash call with a relative cwd',
      request: bash('git push', 'x'),
      reply: {},
    },
    {
      case: 'a failing file lookup',
      files: THROWING_FILES,
      request: write('/r/src/a.ts'),
      reply: {},
    },
    {
      case: 'commit before the ledgers are listed',
      domains: null,
      request: bash('git -C /r commit -m y'),
      reply: {},
    },
    {
      case: 'push before the ledgers are listed',
      domains: null,
      request: bash('git push'),
      reply: gitRefusal('git push'),
    },
    {
      case: 'edit before the ledgers are listed',
      domains: null,
      request: write('/r/src/a.ts'),
      reply: {},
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
          "A manager does no repo work, so this edit of /r/src/a.ts is refused: it lies in a git working tree outside your domains' folders. Hand the change to a worker: a new one on the `worker` route, or a running worker that passes the amend test (`manager-reference/routing.md`), a one-line docs or follow-ups fix included.",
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
      request: write('/link/d/worker-rules.md'),
      reply: {},
    },
    {
      case: 'edit in the domain folder named through the link',
      domains: ['/link/d'],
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
      case: "the manager's own run",
      request: { mode: 'own-run' },
      reply: { refuse: OWN_RUN_REFUSAL },
    },
    {
      case: "a worker's own run",
      sessionId: 'w',
      request: { mode: 'own-run' },
      reply: {},
    },
    {
      case: 'a command left running with &',
      request: bash('nohup npm test > out.log 2>&1 &'),
      reply: { refuse: OWN_RUN_REFUSAL },
    },
    {
      case: "a worker's command left running with &",
      sessionId: 'w',
      request: bash('npm test &'),
      reply: {},
    },
  ])('agentGuard_RefusesManagerRepoWork: $case', async (row) => {
    const guard = createAgentGuard({
      isManager: (rowId) => rowId === 'm',
      domainFoldersOf: () =>
        row.domains === undefined ? [DOMAIN] : row.domains,
      files: row.files ?? (await guardFiles()),
      paths: posixPaths,
      homeDir: HOME,
      lookupNudgeAfter: () => 6,
    });

    const reply = await guard.handler(
      { id: row.sessionId ?? 'm', info: {} as SessionInfo },
      row.request,
    );

    expect(reply).toEqual(row.reply);
  });

  // Breaks if a lookup tool call, a Bash lookup program or a git lookup behind `-C` goes uncounted, a Bash line with no
  // lookup program (`intake update`, `git status`) counts, the nudge comes at the setting rather than past it, comes
  // twice in a turn, or its text misses the count.
  it.each<{
    case: string;
    request: Record<string, unknown>;
    counted: boolean;
  }>([
    { case: 'Read-mode', request: LOOKUP, counted: true },
    { case: 'Bash grep', request: bash('grep x a.ts'), counted: true },
    { case: 'Bash git log', request: bash('git log'), counted: true },
    { case: 'Bash git -C x log', request: bash('git -C x log'), counted: true },
    {
      case: 'Bash intake update',
      request: bash('intake update I1'),
      counted: false,
    },
    { case: 'Bash git status', request: bash('git status'), counted: false },
  ])('lookup_NudgesOnceAfterSetting: $case', async (row) => {
    const guard = await managerGuard(6);

    const replies = [
      ...(await askTimes(guard, LOOKUP, 6)),
      ...(await askTimes(guard, row.request, 2)),
    ];

    expect(replies).toEqual([
      ...passes(6),
      ...(row.counted ? [nudge(7), {}] : passes(2)),
    ]);
    if (row.counted) {
      expect(replies[6]).toEqual({
        nudge: expect.stringMatching(/^Lookup 7 this turn\./),
      });
    }
  });

  // Breaks if a Bash line running several lookup programs counts each of them.
  it('lookup_BashLineWithSeveralLookups_CountsOnce', async () => {
    const guard = await managerGuard(6);

    const replies = [
      ...(await askTimes(guard, bash('cat a.ts | grep x && git log && ls'), 6)),
      ...(await askTimes(guard, LOOKUP, 1)),
    ];

    expect(replies).toEqual([...passes(6), nudge(7)]);
  });

  // Breaks if a new turn keeps the last turn's count, or leaves the nudge spent.
  it('lookup_TurnStarted_ResetsCountAndNudged', async () => {
    const guard = await managerGuard(6);
    await askTimes(guard, LOOKUP, 7);

    guard.turnStarted('m');
    const replies = await askTimes(guard, LOOKUP, 7);

    expect(replies).toEqual([...passes(6), nudge(7)]);
  });

  // Breaks if a setting of 0 sends a nudge.
  it('lookup_SettingZero_NeverNudges', async () => {
    const guard = await managerGuard(0);

    const replies = await askTimes(guard, LOOKUP, 20);

    expect(replies).toEqual(passes(20));
  });

  // Breaks if a refused line counts as a lookup, though it also runs a lookup program, or its refusal is lost.
  it('lookup_RefusedCall_NotCounted', async () => {
    const guard = await managerGuard(6);

    const replies = [
      ...(await askTimes(guard, LOOKUP, 6)),
      ...(await askTimes(guard, bash('git log && git push'), 1)),
      ...(await askTimes(guard, LOOKUP, 1)),
    ];

    expect(replies).toEqual([...passes(6), gitRefusal('git push'), nudge(7)]);
  });

  // Breaks if a session that is no real manager is counted or nudged, or its lookup gets the `other` reply.
  it('lookup_NonManager_Empty', async () => {
    const guard = await managerGuard(6);

    const replies = [
      ...(await askTimes(guard, LOOKUP, 10, 'w')),
      ...(await askTimes(guard, bash('grep x a.ts'), 10, 'w')),
    ];

    expect(replies).toEqual(passes(20));
  });

  // Breaks if a Bash lookup stops counting while the domain folders are still null, before the first ledger scan.
  it('lookup_DomainFoldersNull_StillCounts', async () => {
    const guard = createAgentGuard({
      isManager: (rowId) => rowId === 'm',
      domainFoldersOf: () => null,
      files: await guardFiles(),
      paths: posixPaths,
      homeDir: HOME,
      lookupNudgeAfter: () => 6,
    });

    const replies = [
      ...(await askTimes(guard, LOOKUP, 6)),
      ...(await askTimes(guard, bash('grep x a.ts'), 1)),
    ];

    expect(replies).toEqual([...passes(6), nudge(7)]);
  });

  // Breaks if hook.py's GUARDED_WORDS pre-filter lacks a program the app guards or counts, so the app never hears it.
  it('hookGuardedWords_HoldEveryGuardedAndLookupProgram', () => {
    const hook = readFileSync(
      'agent-plugin/scripts/agent-guard/hook.py',
      'utf8',
    );
    const words = /GUARDED_WORDS = re\.compile\(([\s\S]*?)\n\)/.exec(hook)?.[1];
    const hookPrograms = new Set((words ?? '').match(/[\w-]{2,}/g));
    const programs = new Set(
      [...GUARDED_COMMANDS, ...LOOKUP_COMMANDS].map((c) => c.program),
    );

    expect(words).toBeDefined();
    expect([...programs].filter((p) => !hookPrograms.has(p))).toEqual([]);
  });
});
