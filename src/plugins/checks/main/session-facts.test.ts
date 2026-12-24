import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatEntry } from '../../../contracts/agent';
import type {
  CheckCommand,
  ChecksContribution,
} from '../../../contracts/contributions';
import type { Git, GitChange } from '../../../contracts/git';
import { createNodeFiles } from '../../../main/files/node-files';
import { createProcessGit } from '../../../main/git/process-git';
import { hostNodeProcesses } from '../../../main/processes/node-processes.test-support';
import { osPlatform } from '../../../shared/os-platform';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { windowsPaths } from '../../../shared/paths/windows-paths';
import {
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { createRegistrations } from '../../../shared/registrations';
import { createSlotStore } from '../../../shared/state/slot-store';
import { chatEntriesSlot } from '../../chat/contract';
import {
  type ContributionsMainExports,
  contributionsMainKey,
} from '../../contributions/contract';
import {
  type SessionsMainExports,
  sessionsMainKey,
} from '../../sessions/contract';
import type { CheckState, ChecksMainExports } from '../contract';
import {
  type CheckRun,
  createCheckRuns,
  type SessionRoot,
  type UncountedCheckRun,
} from './check-runs';
import { createSessionFacts, type SessionFactsDeps } from './session-facts';
import { checksMainPart } from './start';

type ToolEntry = Extract<ChatEntry, { kind: 'tool' }>;

const SESSION = 'row-1';
const ROOT = '/r/app';
const OTHER = '/r/other';
const BASE = 'base-sha';
const EMPTY_TREE = 'empty-tree';
const CONTENT_NOW = 'tree-now';
const RUN_AT = 1_700_000_000_000;
// The main tree of the clone a linked worktree at ROOT belongs to.
const MAIN = '/r/main';
// A recorded linked worktree at ROOT, with the last live read the runs kept.
const LINKED_ROOT: SessionRoot = {
  root: ROOT,
  firstHead: 'first-head',
  mainClone: MAIN,
  lastHead: 'last-head',
  lastBranch: 'feat',
};
const NOT_A_CLONE = new Error('git exited 128: not a git repository');
const failedRead = async (): Promise<string> => {
  throw NOT_A_CLONE;
};

const COMMANDS: CheckCommand[] = [
  {
    kind: 'tests',
    program: 'npm',
    words: ['test'],
    valueFlags: [],
    paths: ['src/**'],
  },
  {
    kind: 'typecheck',
    program: 'npm',
    words: ['run', 'typecheck'],
    valueFlags: [],
  },
  {
    kind: 'live',
    repo: 'acme-app',
    program: 'npm',
    words: ['run', 'drive'],
    valueFlags: [],
    paths: ['src/page/**'],
  },
];
const CHECKS: ChecksContribution = { commands: COMMANDS, testFiles: [] };
const COMMAND_OF: Readonly<Record<string, string>> = {
  tests: 'npm test',
  typecheck: 'npm run typecheck',
  live: 'npm run drive',
};

// Every git read the facts and the runs make, answering for main clones at
// ROOT and OTHER whose working tree reads CONTENT_NOW.
function fakeGit(
  overrides: Partial<SessionFactsDeps['git']> = {},
): SessionFactsDeps['git'] & Pick<Git, 'topLevel' | 'worktrees'> {
  return {
    topLevel: async (folder) =>
      [ROOT, OTHER].find(
        (root) => folder === root || folder.startsWith(`${root}/`),
      ) ?? null,
    worktrees: async (root) => [{ path: root, branch: 'main', isMain: true }],
    originRepoName: async () => 'acme-app',
    resolveCommit: async () => 'head-sha',
    isAncestor: async () => true,
    worktreeContentId: async () => CONTENT_NOW,
    currentBranch: async () => 'main',
    defaultRemoteBranch: async () => 'origin/main',
    mergeBase: async () => BASE,
    emptyTree: async () => EMPTY_TREE,
    diffStat: async () => ({ files: 1, added: 1, removed: 0 }),
    changes: async () => [],
    addedLines: async () => [],
    fileAt: async () => null,
    commitsBetween: async () => [],
    ...overrides,
  };
}

// A stat that finds every root's folder there.
const foldersThere: SessionFactsDeps['files'] = {
  stat: async () => ({ isFolder: true, isLink: false }),
};

// A recorded main tree root at ROOT.
function mainRoot(firstHead: string | null): SessionRoot {
  return {
    root: ROOT,
    firstHead,
    mainClone: null,
    lastHead: null,
    lastBranch: null,
  };
}

function modified(file: string): GitChange {
  return { path: file, status: 'modified', from: null };
}

function runOf(
  kind: string,
  passed: boolean,
  contentId: string | null,
): CheckRun {
  return {
    kind,
    command: COMMAND_OF[kind] ?? kind,
    passed,
    at: RUN_AT,
    root: ROOT,
    contentId,
  };
}

// A run of `kind` in `root` whose `|` hid its exit code.
function uncountedOf(
  kind: string,
  root: string,
  command: string,
): UncountedCheckRun {
  const check = kind === 'tests' ? 'npm test' : `npm run ${kind}`;
  return { kind, root, command, check, at: RUN_AT, reason: 'exitHidden' };
}

function stateOf(
  kind: string,
  state: CheckState['state'],
  paths: string[],
): CheckState {
  const hasRun = state !== 'none';
  return {
    kind,
    root: ROOT,
    state,
    command: hasRun ? (COMMAND_OF[kind] ?? kind) : null,
    at: hasRun ? RUN_AT : null,
    paths,
    uncounted: null,
  };
}

// A macrotask, so every pending promise chain settles first.
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('createSessionFacts', () => {
  it.each<{
    name: string;
    sinceBase: GitChange[];
    runs: CheckRun[];
    // The changes since the run's content; an Error rejects the read.
    sinceRun?: GitChange[] | Error;
    origin?: string;
    uncounted?: UncountedCheckRun[];
    expected: CheckState[];
  }>([
    {
      name: 'a passing run of the content now is passed',
      sinceBase: [modified('src/a.ts')],
      runs: [runOf('tests', true, CONTENT_NOW)],
      expected: [stateOf('tests', 'passed', ['src/a.ts'])],
    },
    {
      name: 'a passing run, then a write in its paths, is stale',
      sinceBase: [modified('src/a.ts')],
      runs: [runOf('tests', true, 'tree-1')],
      sinceRun: [modified('src/b.ts')],
      expected: [stateOf('tests', 'stale', ['src/a.ts'])],
    },
    {
      name: 'a passing run, then a write outside its paths, is passed',
      sinceBase: [modified('src/a.ts'), modified('docs/a.md')],
      runs: [runOf('tests', true, 'tree-1')],
      sinceRun: [modified('docs/a.md')],
      expected: [stateOf('tests', 'passed', ['src/a.ts'])],
    },
    {
      name: 'a passing run, then a rename out of its paths, is stale',
      sinceBase: [modified('src/a.ts')],
      runs: [runOf('tests', true, 'tree-1')],
      sinceRun: [{ path: 'docs/a.ts', status: 'renamed', from: 'src/a.ts' }],
      expected: [stateOf('tests', 'stale', ['src/a.ts'])],
    },
    {
      name: 'a passing run whose content git cannot read is stale',
      sinceBase: [modified('src/a.ts')],
      runs: [runOf('tests', true, 'tree-pruned')],
      sinceRun: new Error('git diff exited 128: bad object'),
      expected: [stateOf('tests', 'stale', ['src/a.ts'])],
    },
    {
      name: 'a passing run whose content was not read is stale',
      sinceBase: [modified('src/a.ts')],
      runs: [runOf('tests', true, null)],
      expected: [stateOf('tests', 'stale', ['src/a.ts'])],
    },
    {
      name: 'a failing run is failed',
      sinceBase: [modified('src/a.ts')],
      runs: [runOf('tests', false, CONTENT_NOW)],
      expected: [stateOf('tests', 'failed', ['src/a.ts'])],
    },
    {
      name: 'the latest run of a kind counts',
      sinceBase: [modified('src/a.ts')],
      runs: [
        runOf('tests', false, 'tree-1'),
        runOf('tests', true, CONTENT_NOW),
      ],
      expected: [stateOf('tests', 'passed', ['src/a.ts'])],
    },
    {
      name: 'a change in the paths of kinds that never ran is none',
      sinceBase: [modified('src/page/x.ts')],
      runs: [],
      expected: [
        stateOf('tests', 'none', ['src/page/x.ts']),
        stateOf('live', 'none', ['src/page/x.ts']),
      ],
    },
    {
      name: 'the changed paths a kind matches are listed in git order, a rename by both its paths',
      sinceBase: [
        modified('src/b.ts'),
        modified('docs/a.md'),
        { path: 'src/c.ts', status: 'renamed', from: 'src/old.ts' },
      ],
      runs: [],
      expected: [
        stateOf('tests', 'none', ['src/b.ts', 'src/c.ts', 'src/old.ts']),
      ],
    },
    {
      name: 'a kind scoped to another repo is left out',
      sinceBase: [modified('src/page/x.ts')],
      runs: [],
      origin: 'other',
      expected: [stateOf('tests', 'none', ['src/page/x.ts'])],
    },
    {
      name: 'an unrequired passing run is left out',
      sinceBase: [modified('docs/a.md')],
      runs: [runOf('tests', true, CONTENT_NOW)],
      expected: [],
    },
    {
      name: 'a failing run of a kind with no paths is failed',
      sinceBase: [],
      runs: [runOf('typecheck', false, CONTENT_NOW)],
      expected: [stateOf('typecheck', 'failed', [])],
    },
    {
      name: 'a passing run of a kind with no paths is left out',
      sinceBase: [modified('src/a.ts')],
      runs: [runOf('typecheck', true, 'tree-1')],
      expected: [stateOf('tests', 'none', ['src/a.ts'])],
    },
    {
      name: "a required kind carries its last uncounted run in the root, not another kind's or root's",
      sinceBase: [modified('src/a.ts')],
      runs: [],
      uncounted: [
        uncountedOf('tests', ROOT, 'npm test | tail'),
        uncountedOf('tests', ROOT, 'npm test; echo done'),
        uncountedOf('typecheck', ROOT, 'npm run typecheck | tail'),
        uncountedOf('tests', '/elsewhere', 'npm test | head'),
      ],
      expected: [
        {
          ...stateOf('tests', 'none', ['src/a.ts']),
          uncounted: {
            command: 'npm test; echo done',
            check: 'npm test',
            at: RUN_AT,
            reason: 'exitHidden',
          },
        },
      ],
    },
  ])(
    '$name',
    async ({ sinceBase, runs, sinceRun, origin, uncounted, expected }) => {
      const facts = createSessionFacts({
        git: fakeGit({
          originRepoName: async () => origin ?? 'acme-app',
          changes: async (_root, from) => {
            if (from === BASE) {
              return sinceBase;
            }
            if (sinceRun instanceof Error) {
              throw sinceRun;
            }
            return sinceRun ?? [];
          },
        }),
        files: foldersThere,
        runs: {
          recorded: async () => ({
            roots: [mainRoot('first-head')],
            runs,
            uncounted: uncounted ?? [],
          }),
        },
        checks: () => CHECKS,
      });

      const { checks } = await facts.factsOf(SESSION, new Map());

      expect(checks).toEqual(expected);
    },
  );

  it.each<{
    name: string;
    remoteBranch: string | null;
    firstHead: string | null;
    since?: string;
    base: string;
    commitsFrom: string | null;
  }>([
    {
      name: 'a since sha naming a commit',
      remoteBranch: 'origin/main',
      firstHead: 'first-head',
      since: 'since-sha',
      base: BASE,
      commitsFrom: 'since-sha',
    },
    {
      name: 'a since sha naming nothing falls back to the base',
      remoteBranch: 'origin/main',
      firstHead: 'first-head',
      since: 'pruned-sha',
      base: BASE,
      commitsFrom: BASE,
    },
    {
      name: 'no remote takes the first HEAD',
      remoteBranch: null,
      firstHead: 'first-head',
      base: 'first-head',
      commitsFrom: 'first-head',
    },
    {
      name: 'no remote and an unborn first HEAD takes the empty tree and every commit',
      remoteBranch: null,
      firstHead: null,
      base: EMPTY_TREE,
      commitsFrom: null,
    },
  ])(
    'reads the base and commits: $name',
    async ({ remoteBranch, firstHead, since, base, commitsFrom }) => {
      const diffFrom: string[] = [];
      const commitsFroms: (string | null)[] = [];
      const facts = createSessionFacts({
        git: fakeGit({
          defaultRemoteBranch: async () => remoteBranch,
          resolveCommit: async (_root, ref) =>
            ref === 'pruned-sha' ? null : ref,
          diffStat: async (_root, from) => {
            diffFrom.push(from);
            return { files: 1, added: 1, removed: 0 };
          },
          commitsBetween: async (_root, from) => {
            commitsFroms.push(from);
            return [];
          },
        }),
        files: foldersThere,
        runs: {
          recorded: async () => ({
            roots: [mainRoot(firstHead)],
            runs: [],
            uncounted: [],
          }),
        },
        checks: () => CHECKS,
      });
      const sinceOf = new Map<string, string>(
        since === undefined ? [] : [[ROOT, since]],
      );

      const { roots } = await facts.factsOf(SESSION, sinceOf);

      expect(roots[0]?.base).toBe(base);
      expect(diffFrom).toEqual([base]);
      expect(commitsFroms).toEqual([commitsFrom]);
    },
  );

  it('waits for a run whose content read is still pending', async () => {
    let releaseContent: (contentId: string) => void = () => {};
    const pendingContent = new Promise<string>((resolve) => {
      releaseContent = resolve;
    });
    let contentReads = 0;
    const git = fakeGit({
      worktreeContentId: () => {
        contentReads += 1;
        return contentReads === 1
          ? pendingContent
          : Promise.resolve(CONTENT_NOW);
      },
      changes: async () => [modified('src/a.ts')],
    });
    const store = createSlotStore(() => undefined);
    const entries = store.publish(chatEntriesSlot);
    const runs = createCheckRuns({
      git,
      files: {
        ...foldersThere,
        read: () => Promise.reject(new Error('no file')),
        modified: () => Promise.reject(new Error('no file')),
      },
      entries: store.read(chatEntriesSlot, 'checks'),
      paths: posixPaths,
      homeDir: '/home/u',
      now: () => RUN_AT,
      log: () => {},
      commands: () => COMMANDS,
    });
    const facts = createSessionFacts({
      git,
      files: foldersThere,
      runs,
      checks: () => CHECKS,
    });
    runs.sessionOpened(SESSION, ROOT);
    const entry = (result: ToolEntry['result']) =>
      ({
        kind: 'tool',
        id: 'tool-1',
        at: 0,
        agentId: 'main',
        toolUseId: 'use-1',
        name: 'Bash',
        input: { command: 'npm test' },
        summary: 'npm test',
        result,
        raw: [],
      }) satisfies ChatEntry;
    entries.put(SESSION, entry(null));
    runs.agentEvent({
      sessionId: SESSION,
      profileDir: null,
      hostSessionId: 'host-1',
      event: {
        type: 'toolStarted',
        at: 0,
        agentId: 'main',
        toolUseId: 'use-1',
        tool: 'Bash',
        summary: 'npm test',
      },
      replayed: false,
    });
    entries.put(SESSION, entry({ text: '', isError: false }));
    let isAnswered = false;

    const answer = facts.factsOf(SESSION, new Map()).then((read) => {
      isAnswered = true;
      return read;
    });
    await settle();
    const wasAnsweredBeforeTheRead = isAnswered;
    releaseContent(CONTENT_NOW);

    expect(wasAnsweredBeforeTheRead).toBe(false);
    expect((await answer).checks).toEqual([
      stateOf('tests', 'passed', ['src/a.ts']),
    ]);
  });

  // Breaks when a root whose read failed is read in its main clone though its
  // folder is there, the stat failed, or the runs kept no main clone or HEAD.
  it.each<{
    given: string;
    root: SessionRoot;
    stat: SessionFactsDeps['files']['stat'];
  }>([
    {
      given: 'a folder still there',
      root: LINKED_ROOT,
      stat: foldersThere.stat,
    },
    {
      given: 'a gone folder with no main clone kept',
      root: { ...LINKED_ROOT, mainClone: null },
      stat: async () => null,
    },
    {
      given: 'a gone folder with no last HEAD kept',
      root: { ...LINKED_ROOT, lastHead: null },
      stat: async () => null,
    },
    {
      given: 'a stat that rejects',
      root: LINKED_ROOT,
      stat: async () => {
        throw new Error('EACCES: permission denied');
      },
    },
  ])(
    'keeps a root whose read failed unknown: $given',
    async ({ root, stat }) => {
      const facts = createSessionFacts({
        git: fakeGit({ worktreeContentId: failedRead }),
        files: { stat },
        runs: {
          recorded: async () => ({ roots: [root], runs: [], uncounted: [] }),
        },
        checks: () => CHECKS,
      });

      const { roots } = await facts.factsOf(SESSION, new Map());

      expect(roots).toEqual([
        {
          root: ROOT,
          branch: null,
          head: null,
          base: null,
          contentId: null,
          diff: null,
          deletedTests: [],
          skippedTests: [],
          commits: [],
          unknown: NOT_A_CLONE.message,
        },
      ]);
    },
  );

  // Breaks when a removed worktree's commits are read anywhere but its main
  // clone, past a branch tip that no longer holds the last HEAD, or from the
  // base when a `since` sha names a commit.
  it.each<{
    given: string;
    lastBranch: string | null;
    holdsLastHead?: boolean;
    since?: string;
    head: string;
    commitsFrom: string;
  }>([
    {
      given: 'its branch still holding the last HEAD',
      lastBranch: 'feat',
      holdsLastHead: true,
      head: 'branch-tip',
      commitsFrom: BASE,
    },
    {
      given: 'its branch rewound past the last HEAD',
      lastBranch: 'feat',
      holdsLastHead: false,
      head: 'last-head',
      commitsFrom: BASE,
    },
    {
      given: 'a detached HEAD',
      lastBranch: null,
      head: 'last-head',
      commitsFrom: BASE,
    },
    {
      given: 'a since sha',
      lastBranch: 'feat',
      holdsLastHead: true,
      since: 'since-sha',
      head: 'branch-tip',
      commitsFrom: 'since-sha',
    },
  ])(
    "reads a removed worktree's commits in its main clone: $given",
    async ({ lastBranch, holdsLastHead, since, head, commitsFrom }) => {
      const mergeBases: string[][] = [];
      const commitsReads: (string | null)[][] = [];
      const commits = [{ sha: head, subject: 'work', pushed: true }];
      const facts = createSessionFacts({
        git: fakeGit({
          worktreeContentId: failedRead,
          resolveCommit: async (_root, ref) =>
            ref.startsWith('refs/heads/') ? 'branch-tip' : ref,
          isAncestor: async () => holdsLastHead === true,
          mergeBase: async (root, a, b) => {
            mergeBases.push([root, a, b]);
            return BASE;
          },
          commitsBetween: async (root, from, to) => {
            commitsReads.push([root, from, to]);
            return commits;
          },
        }),
        files: { stat: async () => null },
        runs: {
          recorded: async () => ({
            roots: [{ ...LINKED_ROOT, lastBranch }],
            runs: [],
            uncounted: [],
          }),
        },
        checks: () => CHECKS,
      });
      const sinceOf = new Map<string, string>(
        since === undefined ? [] : [[ROOT, since]],
      );

      const { roots } = await facts.factsOf(SESSION, sinceOf);

      expect(roots).toEqual([
        {
          root: ROOT,
          branch: lastBranch,
          head,
          base: BASE,
          contentId: null,
          diff: null,
          deletedTests: [],
          skippedTests: [],
          commits,
          unknown: null,
        },
      ]);
      expect(mergeBases).toEqual([[MAIN, head, 'origin/main']]);
      expect(commitsReads).toEqual([[MAIN, commitsFrom, head]]);
    },
  );

  it('names an unreadable main clone of a removed worktree', async () => {
    const mainCloneGone = new Error('git exited 128: cannot change to it');
    const facts = createSessionFacts({
      git: fakeGit({
        worktreeContentId: failedRead,
        resolveCommit: async (root, ref) => {
          if (root === MAIN) {
            throw mainCloneGone;
          }
          return ref;
        },
      }),
      files: { stat: async () => null },
      runs: {
        recorded: async () => ({
          roots: [LINKED_ROOT],
          runs: [],
          uncounted: [],
        }),
      },
      checks: () => CHECKS,
    });

    const [root] = (await facts.factsOf(SESSION, new Map())).roots;

    expect(root?.unknown).toContain(NOT_A_CLONE.message);
    expect(root?.unknown).toContain(MAIN);
    expect(root?.unknown).toContain(mainCloneGone.message);
  });
});

// A contributions dependency serving no strategies.
const noContributions = fakeDependency(
  contributionsMainKey,
  (consumer): ContributionsMainExports => ({
    registerFeature: () => consumer.track({ dispose() {} }),
    strategies: () => [],
    onChanged: () => consumer.track({ dispose() {} }),
    ready: Promise.resolve(),
  }),
);

// A sessions dependency that takes hook handlers and never calls one.
const idleHookRoutes = fakeDependency(
  sessionsMainKey,
  (consumer): Pick<SessionsMainExports, 'addHookHandler'> => ({
    addHookHandler: () => consumer.track({ dispose() {} }),
  }),
);

describe('checksMainPart', () => {
  it.each<{ event: string; rootsAfter: string[] }>([
    { event: 'sessions.closed', rootsAfter: [] },
    { event: 'sessions.ended', rootsAfter: [] },
    { event: 'chat.sessionClosed', rootsAfter: [] },
    { event: 'chat.sessionCleared', rootsAfter: [ROOT] },
  ])('forgets a session on $event', async ({ event, rootsAfter }) => {
    const harness = startMainPart(checksMainPart, {
      dependencies: [noContributions, idleHookRoutes],
      services: { git: fakeGit() as unknown as Git },
    });
    const checks = harness
      .started()
      .exports?.(createRegistrations()) as ChecksMainExports;
    harness.emit('chat.sessionOpened', {
      sessionId: SESSION,
      hostSessionId: 'host-1',
      projectDir: ROOT,
    });
    harness.emit('chat.agentEvent', {
      sessionId: SESSION,
      profileDir: null,
      hostSessionId: 'host-1',
      event: {
        type: 'fileWritten',
        at: 0,
        agentId: 'main',
        path: `${OTHER}/a.md`,
      },
      replayed: false,
    });
    const rootsOf = async () =>
      (await checks.factsOf(SESSION, new Map())).roots.map(({ root }) => root);
    const rootsBefore = await rootsOf();

    harness.emit(event, { sessionId: SESSION, projectDir: ROOT });

    expect(rootsBefore).toEqual([ROOT, OTHER]);
    expect(await rootsOf()).toEqual(rootsAfter);
  });
});

// The real-clone tests run the machine's git, which a machine without git on
// the PATH cannot.
const gitOnPath = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

// Each test runs real git: a second or two alone, several under a full suite's
// load.
describe('createSessionFacts over real clones', { timeout: 30_000 }, () => {
  const processes = hostNodeProcesses();
  const os = osPlatform(process.platform);
  const paths = os === 'windows' ? windowsPaths : posixPaths;
  const files = createNodeFiles({
    trashItem: () => Promise.reject(new Error('no checks test trashes')),
    os,
  });
  const git = createProcessGit({ processes, files, paths });
  const TEST_FILES: ChecksContribution = {
    commands: [],
    testFiles: [
      { files: ['**/*.test.ts'], skipMarkers: ['it.skip(', '@unittest.skip'] },
    ],
  };
  let clones: string[] = [];

  afterEach(() => {
    vi.unstubAllEnvs();
    for (const clone of clones) {
      rmSync(clone, { recursive: true, force: true });
    }
    clones = [];
  });

  // A clone whose git reads no user or system config, so no signing or hook
  // the user set runs.
  async function newClone(): Promise<string> {
    vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    vi.stubEnv('GIT_AUTHOR_NAME', 'Test');
    vi.stubEnv('GIT_AUTHOR_EMAIL', 'test@example.com');
    vi.stubEnv('GIT_COMMITTER_NAME', 'Test');
    vi.stubEnv('GIT_COMMITTER_EMAIL', 'test@example.com');
    const clone = realpathSync(mkdtempSync(path.join(tmpdir(), 'checks-')));
    clones.push(clone);
    await run(clone, 'init', '--quiet', '--initial-branch=main');
    return clone;
  }

  async function run(clone: string, ...args: string[]): Promise<string> {
    const result = await processes.run('git', ['-C', clone, ...args]);
    expect(result.code).toBe(0);
    return result.stdout.trim();
  }

  async function commit(
    clone: string,
    subject: string,
    texts: Record<string, string>,
  ): Promise<string> {
    for (const [file, text] of Object.entries(texts)) {
      writeFileSync(path.join(clone, file), text);
    }
    await run(clone, 'add', '-A');
    await run(clone, 'commit', '--quiet', '-m', subject);
    return run(clone, 'rev-parse', 'HEAD');
  }

  // The runs and facts of a session opened in `folder`, with TEST_FILES.
  function sessionIn(folder: string) {
    const store = createSlotStore(() => undefined);
    store.publish(chatEntriesSlot);
    const runs = createCheckRuns({
      git,
      files,
      entries: store.read(chatEntriesSlot, 'checks'),
      paths,
      homeDir: tmpdir(),
      now: () => RUN_AT,
      log: () => {},
      commands: () => [],
    });
    runs.sessionOpened(SESSION, folder);
    const facts = createSessionFacts({
      git,
      files,
      runs,
      checks: () => TEST_FILES,
    });
    return { runs, facts };
  }

  // A main clone whose one commit `first` origin/main holds, and a linked
  // worktree of it on branch `feat` with commits `one` and `two`; `shas`
  // maps each subject to its commit.
  async function cloneWithWorktree() {
    const main = await newClone();
    const first = await commit(main, 'first', { 'a.ts': 'a\n' });
    await run(main, 'update-ref', 'refs/remotes/origin/main', first);
    const parent = realpathSync(mkdtempSync(path.join(tmpdir(), 'checks-')));
    clones.push(parent);
    const worktree = path.join(parent, 'feat');
    await run(main, 'worktree', 'add', '--quiet', '-b', 'feat', worktree);
    const shas = {
      first,
      one: await commit(worktree, 'one', { 'b.ts': 'b\n' }),
      two: await commit(worktree, 'two', { 'b.ts': 'c\n' }),
    };
    return { main, worktree, shas };
  }

  it.skipIf(!gitOnPath)(
    'reads deleted, renamed-away and skipped tests and pushed commits',
    async () => {
      const clone = await newClone();
      await commit(clone, 'first', {
        'a.test.ts': 'a\n',
        'b.test.ts': 'b1\nb2\nb3\nb4\n',
        'c.test.ts': 'c\n',
      });
      const first = await run(clone, 'rev-parse', 'HEAD');
      const pushed = await commit(clone, 'pushed', { 'd.ts': 'd\n' });
      await run(clone, 'update-ref', 'refs/remotes/origin/main', pushed);
      const unpushed = await commit(clone, 'unpushed', { 'e.ts': 'e\n' });
      const { facts } = sessionIn(clone);
      const inClone = (file: string) => path.join(clone, file);
      unlinkSync(inClone('a.test.ts'));
      renameSync(inClone('b.test.ts'), inClone('b.fixture.ts'));
      writeFileSync(inClone('c.test.ts'), "c\nit.skip('x', () => {});\n");

      const { roots } = await facts.factsOf(SESSION, new Map([[clone, first]]));

      expect(roots).toEqual([
        {
          root: clone,
          branch: 'main',
          head: unpushed,
          base: pushed,
          contentId: expect.any(String),
          diff: { files: 4, added: 2, removed: 1 },
          deletedTests: ['a.test.ts', 'b.test.ts'],
          skippedTests: ['c.test.ts:2'],
          commits: [
            { sha: unpushed, subject: 'unpushed', pushed: false },
            { sha: pushed, subject: 'pushed', pushed: true },
          ],
          unknown: null,
        },
      ]);
    },
  );

  it.skipIf(!gitOnPath)(
    'takes the first HEAD it saw as the base of a clone with no origin',
    async () => {
      const clone = await newClone();
      const seen = await commit(clone, 'seen', { 'a.ts': 'a\n' });
      const { runs, facts } = sessionIn(clone);
      await runs.recorded(SESSION);
      const later = await commit(clone, 'later', { 'a.ts': 'b\n' });

      const [root] = (await facts.factsOf(SESSION, new Map())).roots;

      expect(root?.base).toBe(seen);
      expect(root?.commits).toEqual([
        { sha: later, subject: 'later', pushed: false },
      ]);
    },
  );

  // Breaks when a skip marker inside a string literal or a comment flags a
  // skipped test, as test fixtures that write test files do.
  it.skipIf(!gitOnPath)(
    'counts a skip marker only where it is code',
    async () => {
      const clone = await newClone();
      await commit(clone, 'first', { 'c.test.ts': 'c\n' });
      const { facts } = sessionIn(clone);
      writeFileSync(
        path.join(clone, 'c.test.ts'),
        [
          'c',
          "write('it.skip(', () => {});",
          '// it.skip( is how a test is skipped',
          'const body = `',
          "it.skip('x', () => {});",
          '`;',
          "it.skip('real', () => {});",
          "wait.skip('b');",
          "$it.skip('c');",
          "wait.skip('d'); it.skip('e', () => {});",
          "vitest.it.skip('f', () => {});",
          "@unittest.skip('g')",
          "x@unittest.skip('h')",
          '',
        ].join('\n'),
      );

      const [root] = (await facts.factsOf(SESSION, new Map())).roots;

      expect(root?.skippedTests).toEqual([
        'c.test.ts:7',
        'c.test.ts:10',
        'c.test.ts:11',
        'c.test.ts:12',
        'c.test.ts:13',
      ]);
    },
  );

  it.skipIf(!gitOnPath)(
    'reads an unborn HEAD from the empty tree',
    async () => {
      const clone = await newClone();
      writeFileSync(path.join(clone, 'a.ts'), 'a\n');
      const emptyTree = await git.emptyTree(clone);
      const { facts } = sessionIn(clone);

      const { roots } = await facts.factsOf(SESSION, new Map());

      expect(roots).toEqual([
        {
          root: clone,
          branch: 'main',
          head: null,
          base: emptyTree,
          contentId: expect.any(String),
          diff: { files: 1, added: 1, removed: 0 },
          deletedTests: [],
          skippedTests: [],
          commits: [],
          unknown: null,
        },
      ]);
    },
  );

  it.skipIf(!gitOnPath)(
    'reads every commit made since an unborn first HEAD',
    async () => {
      const clone = await newClone();
      const { runs, facts } = sessionIn(clone);
      await runs.recorded(SESSION);
      const made = await commit(clone, 'made', { 'a.ts': 'a\n' });

      const [root] = (await facts.factsOf(SESSION, new Map())).roots;

      expect(root?.base).toBe(await git.emptyTree(clone));
      expect(root?.diff).toEqual({ files: 1, added: 1, removed: 0 });
      expect(root?.commits).toEqual([
        { sha: made, subject: 'made', pushed: false },
      ]);
    },
  );

  it.skipIf(!gitOnPath)(
    'takes the first HEAD as the base when origin shares no history',
    async () => {
      const clone = await newClone();
      const unrelated = await commit(clone, 'unrelated', { 'u.ts': 'u\n' });
      await run(clone, 'update-ref', 'refs/remotes/origin/main', unrelated);
      await run(clone, 'checkout', '--quiet', '--orphan', 'fresh');
      await run(clone, 'rm', '-r', '--quiet', '--cached', '.');
      unlinkSync(path.join(clone, 'u.ts'));
      const seen = await commit(clone, 'seen', { 'a.ts': 'a\n' });
      const { runs, facts } = sessionIn(clone);
      await runs.recorded(SESSION);
      const later = await commit(clone, 'later', { 'a.ts': 'b\n' });

      const [root] = (await facts.factsOf(SESSION, new Map())).roots;

      expect(root?.base).toBe(seen);
      expect(root?.commits).toEqual([
        { sha: later, subject: 'later', pushed: false },
      ]);
    },
  );

  it.skipIf(!gitOnPath)(
    'reads a removed clone as unknown and the others in order',
    async () => {
      const kept = await newClone();
      const removed = await newClone();
      await commit(removed, 'first', { 'a.ts': 'a\n' });
      const { runs, facts } = sessionIn(kept);
      runs.agentEvent({
        sessionId: SESSION,
        profileDir: null,
        hostSessionId: 'host-1',
        event: {
          type: 'fileWritten',
          at: 0,
          agentId: 'main',
          path: path.join(removed, 'a.ts'),
        },
        replayed: false,
      });
      await runs.recorded(SESSION);
      rmSync(removed, { recursive: true, force: true });

      const { roots } = await facts.factsOf(SESSION, new Map());

      expect(roots.map(({ root, unknown }) => ({ root, unknown }))).toEqual([
        { root: kept, unknown: null },
        { root: removed, unknown: expect.stringContaining('git') },
      ]);
    },
  );

  // Breaks when a removed linked worktree reads unknown, its commits' pushed
  // state is not read in its main clone, a commit made after the last live
  // read is missed while its branch stands, the commits are lost with the
  // branch, or a gone main clone reads as known.
  it.skipIf(!gitOnPath).each<{
    given: string;
    remoteFeatAt?: 'one' | 'two';
    commitAfterOpen?: boolean;
    deleteBranch?: boolean;
    deleteMainClone?: boolean;
    // Each commit read, newest first, as its subject and pushed state; null
    // when the main clone cannot be read.
    commits: [subject: string, pushed: boolean][] | null;
  }>([
    {
      given: 'every commit on a remote branch',
      remoteFeatAt: 'two',
      commits: [
        ['two', true],
        ['one', true],
      ],
    },
    {
      given: 'the last commit on no remote branch',
      remoteFeatAt: 'one',
      commits: [
        ['two', false],
        ['one', true],
      ],
    },
    {
      given: 'a commit made after the last live read, its branch kept',
      commitAfterOpen: true,
      commits: [
        ['three', false],
        ['two', false],
        ['one', false],
      ],
    },
    {
      given: 'its branch deleted after the removal',
      deleteBranch: true,
      commits: [
        ['two', false],
        ['one', false],
      ],
    },
    {
      given: 'its main clone deleted too',
      deleteMainClone: true,
      commits: null,
    },
  ])(
    'reads a removed worktree in its main clone: $given',
    async ({
      remoteFeatAt,
      commitAfterOpen,
      deleteBranch,
      deleteMainClone,
      commits,
    }) => {
      const { main, worktree, shas } = await cloneWithWorktree();
      const shaOf = new Map<string, string>(Object.entries(shas));
      if (remoteFeatAt !== undefined) {
        const tip = shas[remoteFeatAt];
        await run(main, 'update-ref', 'refs/remotes/origin/feat', tip);
      }
      const { runs, facts } = sessionIn(worktree);
      await runs.recorded(SESSION);
      if (commitAfterOpen === true) {
        shaOf.set('three', await commit(worktree, 'three', { 'b.ts': 'd\n' }));
      }
      await run(main, 'worktree', 'remove', '--force', worktree);
      if (deleteBranch === true) {
        await run(main, 'branch', '--quiet', '-D', 'feat');
      }
      if (deleteMainClone === true) {
        rmSync(main, { recursive: true, force: true });
      }

      const [root] = (await facts.factsOf(SESSION, new Map())).roots;

      if (commits === null) {
        expect(root?.unknown).toContain(`main clone ${main} not read`);
        return;
      }
      const read = commits.map(([subject, pushed]) => ({
        sha: shaOf.get(subject),
        subject,
        pushed,
      }));
      expect(root).toEqual({
        root: worktree,
        branch: 'feat',
        head: read[0]?.sha,
        base: shas.first,
        contentId: null,
        diff: null,
        deletedTests: [],
        skippedTests: [],
        commits: read,
        unknown: null,
      });
    },
  );
});
