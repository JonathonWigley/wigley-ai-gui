import { describe, expect, it } from 'vitest';
import type { AgentEvent, ChatEntry } from '../../../contracts/agent';
import type { CheckCommand } from '../../../contracts/contributions';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { createSlotStore } from '../../../shared/state/slot-store';
import { CHAT_PREVIEW_HOST_ID, chatEntriesSlot } from '../../chat/contract';
import type { UncountedReason } from '../contract';
import {
  type CheckRun,
  type CheckRunsDeps,
  createCheckRuns,
  type SessionRoot,
  type SettledBashCall,
  type UncountedCheckRun,
} from './check-runs';

const SESSION = 'row-1';
const AT = 1_700_000_000_000;
const APP = '/r/app';
const OTHER = '/r/other';
// A linked worktree of APP, on branch `feat`.
const LINKED = '/r/app-feat';
// Each fake clone's top folder → its origin repo name.
const CLONES: Readonly<Record<string, string>> = {
  [APP]: 'acme-app',
  [OTHER]: 'other',
  [LINKED]: 'acme-app',
};

const TESTS: CheckCommand = {
  kind: 'tests',
  program: 'npm',
  words: ['test'],
  valueFlags: [],
  paths: ['src/**'],
  whole: true,
};
const TYPECHECK: CheckCommand = {
  kind: 'typecheck',
  program: 'npm',
  words: ['run', 'typecheck'],
  valueFlags: [],
};
const LIVE: CheckCommand = {
  kind: 'live',
  repo: 'acme-app',
  program: 'npm',
  words: ['run', 'drive'],
  valueFlags: [],
  paths: ['src/page/**'],
};
const COMMANDS = [TESTS, TYPECHECK, LIVE];

// A command past the 80 characters a tool entry's summary keeps.
const LONG_TEST = `VERY_LONG_SETTING=${'x'.repeat(100)} npm test`;

const fakeGit: CheckRunsDeps['git'] = {
  topLevel: async (folder) =>
    Object.keys(CLONES).find(
      (root) => folder === root || folder.startsWith(`${root}/`),
    ) ?? null,
  originRepoName: async (root) => CLONES[root] ?? null,
  worktreeContentId: async (root) => `tree:${root}`,
  resolveCommit: async () => 'head-1',
  worktrees: async (root) =>
    root === LINKED
      ? [
          { path: APP, branch: 'main', isMain: true },
          { path: LINKED, branch: 'feat', isMain: false },
        ]
      : [{ path: root, branch: 'main', isMain: true }],
};

// Every folder is there.
const foldersThere: CheckRunsDeps['files'] = {
  stat: async () => ({ isFolder: true, isLink: false }),
  read: async (path) => {
    throw new Error(`no file ${path}`);
  },
  modified: async (path) => {
    throw new Error(`no file ${path}`);
  },
};

interface SetUpOptions {
  git?: CheckRunsDeps['git'];
  files?: CheckRunsDeps['files'];
  folder?: string;
  onBashCall?: CheckRunsDeps['onBashCall'];
}

interface CallOptions {
  // The folder the Bash call hook reports, before `toolStarted` or, with
  // `cwdAfterStart`, after it.
  cwd?: string;
  cwdAfterStart?: boolean;
  agentId?: string;
  hostSessionId?: string;
  replayed?: boolean;
  isError?: boolean;
  background?: boolean;
  startedAfterResult?: boolean;
  startedAgain?: boolean;
}

// Runs Bash call n as chat writes a live one: its entry, its `toolStarted`,
// its result; with `startedAfterResult`, the entry holds its result before
// `toolStarted`, and with `startedAgain`, a second `toolStarted` follows. The
// entry's summary is cut as chat cuts it. The session opens in
// `options.folder`, APP by default, and `logs` holds every line the runs log.
function setUp(commands: readonly CheckCommand[], options: SetUpOptions = {}) {
  const store = createSlotStore(() => undefined);
  const entries = store.publish(chatEntriesSlot);
  const logs: string[] = [];
  const runs = createCheckRuns({
    git: options.git ?? fakeGit,
    files: options.files ?? foldersThere,
    entries: store.read(chatEntriesSlot, 'checks'),
    paths: posixPaths,
    homeDir: '/home/u',
    now: () => AT,
    log: (line) => {
      logs.push(line);
    },
    commands: () => commands,
    onBashCall: options.onBashCall,
  });
  runs.sessionOpened(SESSION, options.folder ?? APP);
  const runCall = (
    n: number,
    command: string,
    callOptions: CallOptions = {},
  ) => {
    const {
      cwd,
      cwdAfterStart = false,
      agentId = 'main',
      hostSessionId = 'host-1',
      replayed = false,
      isError = false,
      background = false,
      startedAfterResult = false,
      startedAgain = false,
    } = callOptions;
    const entry = (result: { text: string; isError: boolean } | null) =>
      ({
        kind: 'tool',
        id: `tool-${String(n)}`,
        at: 0,
        agentId,
        toolUseId: `use-${String(n)}`,
        name: 'Bash',
        input: background ? { command, run_in_background: true } : { command },
        summary: command.slice(0, 80),
        result,
        raw: [],
      }) satisfies ChatEntry;
    const reportCwd = () => {
      if (cwd !== undefined) {
        runs.bashCallCwd(SESSION, `use-${String(n)}`, cwd);
      }
    };
    const started = () =>
      runs.agentEvent({
        sessionId: SESSION,
        profileDir: null,
        hostSessionId,
        event: {
          type: 'toolStarted',
          at: 0,
          agentId,
          toolUseId: `use-${String(n)}`,
          tool: 'Bash',
          summary: command.slice(0, 80),
        },
        replayed,
      });
    if (!cwdAfterStart) {
      reportCwd();
    }
    if (startedAfterResult) {
      entries.put(SESSION, entry({ text: '', isError }));
      started();
    } else {
      entries.put(SESSION, entry(null));
      started();
      if (cwdAfterStart) {
        reportCwd();
      }
      entries.put(SESSION, entry({ text: '', isError }));
    }
    if (startedAgain) {
      started();
    }
  };
  return { runs, runCall, logs };
}

const STARTED: AgentEvent = {
  type: 'toolStarted',
  at: AT,
  agentId: 'main',
  toolUseId: 'use-1',
  tool: 'Bash',
  summary: '',
};
const FINISHED: AgentEvent = {
  type: 'toolFinished',
  at: AT,
  agentId: 'main',
  toolUseId: 'use-1',
  ok: true,
};

// A session opened in APP whose one Bash call the test reports step by step:
// `put` writes its entry, `event` reports an agent event, and `heard` holds
// each call `onBashCall` heard.
function commitCallSetUp() {
  const store = createSlotStore(() => undefined);
  const entries = store.publish(chatEntriesSlot);
  const heard: SettledBashCall[] = [];
  const runs = createCheckRuns({
    git: fakeGit,
    files: foldersThere,
    entries: store.read(chatEntriesSlot, 'checks'),
    paths: posixPaths,
    homeDir: '/home/u',
    now: () => AT,
    log: () => {},
    commands: () => COMMANDS,
    onBashCall: (_sessionId, call) => {
      heard.push(call);
    },
  });
  runs.sessionOpened(SESSION, APP);
  const put = (
    command: string,
    result: { text: string; isError: boolean } | null,
  ) =>
    entries.put(SESSION, {
      kind: 'tool',
      id: 'tool-1',
      at: 0,
      agentId: 'main',
      toolUseId: 'use-1',
      name: 'Bash',
      input: { command },
      summary: command,
      result,
      raw: [],
    });
  const event = (agentEvent: AgentEvent, replayed: boolean) =>
    runs.agentEvent({
      sessionId: SESSION,
      profileDir: null,
      hostSessionId: 'host-1',
      event: agentEvent,
      replayed,
    });
  return { runs, heard, put, event };
}

// A run of `kind` recorded from `command`, with its root's fake content id.
function runOf(
  kind: string,
  passed: boolean,
  root: string,
  command: string,
): CheckRun {
  return { kind, command, passed, at: AT, root, contentId: `tree:${root}` };
}

// An uncounted run of TESTS in `root`, recorded from `command`.
function uncountedTestsOf(
  reason: UncountedReason,
  command: string,
  root = APP,
): UncountedCheckRun {
  return {
    kind: 'tests',
    root,
    command,
    check: 'npm test',
    at: AT,
    reason,
  };
}

describe('createCheckRuns', () => {
  it.each<{
    name: string;
    command: string;
    options?: CallOptions;
    commands?: readonly CheckCommand[];
    forgotten?: boolean;
    expected: [kind: string, passed: boolean, root: string][];
    uncounted?: UncountedReason;
  }>([
    {
      name: 'a passing check in the session folder',
      command: 'npm test',
      expected: [['tests', true, APP]],
    },
    {
      name: 'a failing check',
      command: 'npm test',
      options: { isError: true },
      expected: [['tests', false, APP]],
    },
    {
      name: 'a replayed call',
      command: 'npm test',
      options: { replayed: true },
      expected: [],
    },
    {
      name: "chat's preview row",
      command: 'npm test',
      options: { hostSessionId: CHAT_PREVIEW_HOST_ID },
      expected: [],
    },
    {
      name: "a subagent's call",
      command: 'npm test',
      options: { agentId: 'agent-7' },
      expected: [['tests', true, APP]],
    },
    {
      name: 'a command longer than the summary',
      command: LONG_TEST,
      expected: [['tests', true, APP]],
    },
    {
      name: 'a passing && chain',
      command: 'npm run typecheck && npm test',
      expected: [
        ['typecheck', true, APP],
        ['tests', true, APP],
      ],
    },
    {
      name: 'a failing && chain',
      command: 'npm run typecheck && npm test',
      options: { isError: true },
      expected: [['tests', false, APP]],
    },
    {
      name: 'a pipe after the check',
      command: 'npm test 2>&1 | tail -5',
      expected: [],
      uncounted: 'exitHidden',
    },
    {
      name: 'a semicolon after the check',
      command: 'npm test >out.txt 2>&1; echo $?',
      expected: [],
      uncounted: 'exitHidden',
    },
    {
      name: 'a pipe after the check on a passing pipefail line',
      command: 'set -o pipefail; npm test | tail -5',
      expected: [['tests', true, APP]],
    },
    {
      name: 'a pipe after the check on a failing pipefail line',
      command: 'set -o pipefail; npm test | tail -5',
      options: { isError: true },
      expected: [],
      uncounted: 'pipeFailed',
    },
    {
      name: 'a background call',
      command: 'npm test',
      options: { background: true },
      expected: [],
      uncounted: 'backgrounded',
    },
    {
      name: 'a filtered run of a whole command',
      command: 'npm test -- src/a.test.ts',
      expected: [],
      uncounted: 'filtered',
    },
    {
      name: 'a filtered run then a whole run on one line',
      command: 'npm test -- src/a.test.ts && npm test',
      expected: [['tests', true, APP]],
    },
    {
      name: 'a relative cd below the session folder',
      command: 'cd src && npm test',
      expected: [['tests', true, APP]],
    },
    {
      name: 'a cd into another clone',
      command: `cd ${OTHER} && npm test`,
      expected: [['tests', true, OTHER]],
    },
    {
      name: 'a command scoped to another repo',
      command: `cd ${OTHER} && npm run drive`,
      expected: [],
    },
    {
      name: 'a command scoped to this repo listed after one scoped to another',
      command: `cd ${OTHER} && npm test`,
      commands: [
        { ...TESTS, repo: 'acme-app' },
        { ...TESTS, repo: 'other' },
      ],
      expected: [['tests', true, OTHER]],
    },
    {
      name: 'one run of a kind run twice in one clone',
      command: 'npm test && npm test',
      expected: [['tests', true, APP]],
    },
    {
      name: 'a run of a kind in each of two clones',
      command: `npm test && cd ${OTHER} && npm test`,
      expected: [
        ['tests', true, APP],
        ['tests', true, OTHER],
      ],
    },
    {
      name: 'a cd into an unset variable',
      command: 'cd "$X" && npm test',
      expected: [],
    },
    {
      name: 'a filtered run whose program is a variable',
      command: 'NPM=npm; $NPM test -- src/a.test.ts',
      expected: [],
      uncounted: 'filtered',
    },
    {
      name: 'a toolStarted after the entry holds its result',
      command: 'npm test',
      options: { startedAfterResult: true },
      expected: [['tests', true, APP]],
    },
    {
      name: 'a second toolStarted for a done call',
      command: 'npm test',
      options: { startedAgain: true },
      expected: [['tests', true, APP]],
    },
    {
      name: 'a call of a forgotten session',
      command: `cd ${APP} && npm test`,
      forgotten: true,
      expected: [],
    },
  ])(
    'records $name',
    async ({ command, options, commands, forgotten, expected, uncounted }) => {
      const { runs, runCall } = setUp(commands ?? COMMANDS);
      if (forgotten === true) {
        runs.forget(SESSION);
      }

      runCall(1, command, options);

      const recorded = await runs.recorded(SESSION);
      expect(recorded.runs).toEqual(
        expected.map(([kind, passed, root]) =>
          runOf(kind, passed, root, command),
        ),
      );
      expect(recorded.uncounted).toEqual(
        uncounted === undefined ? [] : [uncountedTestsOf(uncounted, command)],
      );
    },
  );

  it.each<{ name: string; calls: string[]; uncounted: string | null }>([
    {
      name: 'keeps an uncounted run after the last counted one',
      calls: ['npm test', 'npm test | tail'],
      uncounted: 'npm test | tail',
    },
    {
      name: 'drops an uncounted run a later counted one follows',
      calls: ['npm test | tail', 'npm test'],
      uncounted: null,
    },
  ])('$name', async ({ calls, uncounted }) => {
    const { runs, runCall } = setUp(COMMANDS);

    calls.forEach((command, index) => runCall(index + 1, command));

    expect((await runs.recorded(SESSION)).uncounted).toEqual(
      uncounted === null ? [] : [uncountedTestsOf('exitHidden', uncounted)],
    );
  });

  // The session's folder is APP throughout.
  it.each<{ name: string; command: string; call: CallOptions }>([
    {
      name: 'reported before the call starts',
      command: 'npm test',
      call: { cwd: OTHER },
    },
    {
      name: 'reported after the call starts',
      command: 'npm test',
      call: { cwd: OTHER, cwdAfterStart: true },
    },
    {
      name: 'of a call whose result came before its start',
      command: 'npm test',
      call: { cwd: OTHER, startedAfterResult: true },
    },
    {
      name: 'a relative cd resolves from',
      command: 'cd other && npm test',
      call: { cwd: '/r' },
    },
  ])('books a run to the clone of the folder $name', async (row) => {
    const { runs, runCall } = setUp(COMMANDS);

    runCall(1, row.command, row.call);

    expect((await runs.recorded(SESSION)).runs).toEqual([
      runOf('tests', true, OTHER, row.command),
    ]);
  });

  it('passes on a commit with the folder its call started in', () => {
    const folders: (string | null)[] = [];
    const { runCall } = setUp(COMMANDS, {
      onBashCall: (_sessionId, { folder }) => {
        folders.push(folder);
      },
    });

    runCall(1, 'git commit -qm mine', { cwd: OTHER });
    runCall(2, 'git commit -qm mine');

    expect(folders).toEqual([OTHER, APP]);
  });

  it('passes on a replayed commit call with its own times and the roots of its replay', async () => {
    const { heard, runs, event, put } = commitCallSetUp();

    put('git commit -qm mine', { text: '', isError: false });
    event({ ...STARTED, at: AT - 9000 }, true);
    event({ ...FINISHED, at: AT - 5000 }, true);
    event(
      {
        type: 'fileWritten',
        at: AT - 4000,
        agentId: 'main',
        path: `${OTHER}/a.ts`,
      },
      true,
    );
    await runs.commitCallsHeard(SESSION);

    expect(heard).toEqual([
      expect.objectContaining({
        toolUseId: 'use-1',
        startedAt: AT - 9000,
        endedAt: AT - 5000,
        replayed: true,
        isFolderReported: false,
        roots: [
          { root: APP, mainClone: null },
          { root: OTHER, mainClone: null },
        ],
      }),
    ]);
    expect((await runs.recorded(SESSION)).runs).toEqual([]);
  });

  it.each<{ name: string; command: string; output: string }>([
    { name: 'commit call', command: 'git commit -qm mine', output: '' },
    {
      name: 'call that prints a commit line',
      command: './release.sh',
      output: '[main abc1234] mine\n',
    },
  ])('passes on a replayed $name whose result comes live', async (row) => {
    const { heard, runs, event, put } = commitCallSetUp();
    put(row.command, null);
    event(STARTED, true);

    put(row.command, { text: row.output, isError: false });
    await runs.commitCallsHeard(SESSION);

    expect(heard).toMatchObject([{ endedAt: null, replayed: true }]);
  });

  // Each row starts one live call, with no result, and asks.
  it.each<{
    name: string;
    command: string | null;
    after?: (session: ReturnType<typeof commitCallSetUp>) => void;
    agentId?: string;
    isWaiting: boolean;
  }>([
    {
      name: 'waits for a running commit call',
      command: 'git commit -qm mine',
      isWaiting: true,
    },
    {
      name: 'waits for a call whose command is not known yet',
      command: null,
      isWaiting: true,
    },
    {
      name: 'waits for no other call',
      command: 'npm test',
      isWaiting: false,
    },
    {
      name: 'stops waiting once the command shows no commit',
      command: null,
      after: ({ put }) => put('npm test', null),
      isWaiting: false,
    },
    {
      name: 'stops waiting once the call has its result',
      command: 'git commit -qm mine',
      after: ({ put }) =>
        put('git commit -qm mine', { text: '', isError: false }),
      isWaiting: false,
    },
    {
      name: 'stops waiting once the turn ends',
      command: 'git commit -qm mine',
      after: ({ event }) => event({ type: 'turnEnded', at: AT }, false),
      isWaiting: false,
    },
    {
      name: 'waits on for a subagent’s commit call once the main turn ends',
      command: 'git commit -qm mine',
      agentId: 'agent-7',
      after: ({ event }) => event({ type: 'turnEnded', at: AT }, false),
      isWaiting: true,
    },
    {
      name: 'stops waiting once the call ends with no result',
      command: 'git commit -qm mine',
      after: ({ event }) => event(FINISHED, false),
      isWaiting: false,
    },
    {
      name: 'stops waiting once another process starts',
      command: 'git commit -qm mine',
      after: ({ event }) => event({ type: 'sessionStarted', at: AT }, false),
      isWaiting: false,
    },
    {
      name: 'stops waiting once the process ends',
      command: 'git commit -qm mine',
      after: ({ event }) => event({ type: 'sessionEnded', at: AT }, false),
      isWaiting: false,
    },
    {
      name: 'stops waiting once the session is forgotten',
      command: 'git commit -qm mine',
      after: ({ runs }) => runs.forget(SESSION),
      isWaiting: false,
    },
  ])('$name', async ({ command, after, agentId = 'main', isWaiting }) => {
    const session = commitCallSetUp();
    if (command !== null) {
      session.put(command, null);
    }
    session.event({ ...STARTED, agentId }, false);

    let isHeard = false;
    void session.runs.commitCallsHeard(SESSION).then(() => {
      isHeard = true;
    });
    after?.(session);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(isHeard).toBe(!isWaiting);
  });

  // Each row starts one live call with no result, ends it, then writes a
  // result late.
  it.each<{
    name: string;
    command?: string;
    end: (session: ReturnType<typeof commitCallSetUp>) => void;
    passedOn?: Partial<SettledBashCall>[];
  }>([
    {
      name: 'the call finishes',
      end: ({ event }) => event(FINISHED, false),
    },
    {
      name: 'the turn ends',
      end: ({ event }) => event({ type: 'turnEnded', at: AT }, false),
    },
    {
      name: 'another process starts',
      end: ({ event }) => event({ type: 'sessionStarted', at: AT }, false),
    },
    {
      name: 'the session is forgotten',
      end: ({ runs }) => runs.forget(SESSION),
    },
    {
      name: 'it makes no commit',
      command: 'npm test',
      end: ({ event }) => event(FINISHED, false),
      passedOn: [{ isError: false, endedAt: null }],
    },
    {
      name: 'a re-attach replays the end of an earlier turn',
      end: ({ event }) => event({ type: 'turnEnded', at: AT - 1 }, true),
      passedOn: [{ isError: false, endedAt: null }],
    },
  ])(
    'passes a call on once when $name',
    async ({
      command = 'git commit -qm mine',
      end,
      passedOn = [{ output: '', isError: true, endedAt: AT, replayed: false }],
    }) => {
      const session = commitCallSetUp();
      session.put(command, null);
      session.event(STARTED, false);

      end(session);
      session.put(command, { text: '', isError: false });
      await session.runs.commitCallsHeard(SESSION);

      expect(session.heard).toMatchObject(passedOn);
    },
  );

  it('passes on a replayed commit call with no result, its session forgotten at once', async () => {
    const { heard, runs, event, put } = commitCallSetUp();
    put('git commit -qm mine', null);
    event({ ...STARTED, at: AT - 9000 }, true);
    const asked = runs.commitCallsHeard(SESSION);

    event({ ...FINISHED, ok: false, at: AT - 5000 }, true);
    runs.forget(SESSION);
    await asked;

    expect(heard).toMatchObject([
      {
        output: '',
        isError: true,
        startedAt: AT - 9000,
        endedAt: AT - 5000,
        replayed: true,
        roots: [{ root: APP, mainClone: null }],
      },
    ]);
  });

  it('names a script check as Python runs it', async () => {
    const script: CheckCommand = {
      kind: 'tests',
      program: 'unity.py',
      words: ['run'],
    };
    const { runs, runCall } = setUp([script]);

    runCall(1, 'python3 tools/unity.py run | tail');

    expect((await runs.recorded(SESSION)).uncounted).toEqual([
      {
        ...uncountedTestsOf('exitHidden', 'python3 tools/unity.py run | tail'),
        check: 'python3 unity.py run',
      },
    ]);
  });

  it("joins an uncounted run's clone to the session's roots", async () => {
    const { runs, runCall } = setUp(COMMANDS);
    const command = `cd ${OTHER} && npm test | tail`;

    runCall(1, command);

    const recorded = await runs.recorded(SESSION);
    expect(recorded.roots.map(({ root }) => root)).toContain(OTHER);
    expect(recorded.uncounted).toEqual([
      uncountedTestsOf('exitHidden', command, OTHER),
    ]);
  });

  // Breaks when a root's live state is not read at its join or at a settled
  // call, a failed or HEAD-less read overwrites the last good one, a failed
  // read with the folder there goes unlogged, logs again before a good read or
  // stays silent after one, one with the folder gone logs, a failed join read
  // is never read again, a main tree is read again, or a removed root that had
  // a good read is read again.
  it.each<{
    given: string;
    folder: string;
    joinReadFails?: boolean;
    joinFolderGone?: boolean;
    // The git state each Bash call after the join settles in, in order.
    calls?: {
      head: string | null;
      readFails?: boolean;
      folderGone?: boolean;
    }[];
    expected: Pick<SessionRoot, 'mainClone' | 'lastBranch' | 'lastHead'>;
    worktreeReads: number;
    logged?: string[];
  }>([
    {
      given: 'a linked worktree at its join',
      folder: LINKED,
      expected: { mainClone: APP, lastBranch: 'feat', lastHead: 'head-1' },
      worktreeReads: 1,
    },
    {
      given: 'a Bash call settling after HEAD moved',
      folder: LINKED,
      calls: [{ head: 'head-2' }],
      expected: { mainClone: APP, lastBranch: 'feat', lastHead: 'head-2' },
      worktreeReads: 2,
    },
    {
      given: 'two reads that reject with the folder there',
      folder: LINKED,
      calls: [
        { head: 'head-2', readFails: true },
        { head: 'head-2', readFails: true },
      ],
      expected: { mainClone: APP, lastBranch: 'feat', lastHead: 'head-1' },
      worktreeReads: 3,
      logged: [
        `${SESSION}: live state of ${LINKED} not read: git worktree list exited 128`,
      ],
    },
    {
      given:
        'a read that rejects with the folder there, a good read, then another that rejects',
      folder: LINKED,
      calls: [
        { head: 'head-2', readFails: true },
        { head: 'head-2' },
        { head: 'head-3', readFails: true },
      ],
      expected: { mainClone: APP, lastBranch: 'feat', lastHead: 'head-2' },
      worktreeReads: 4,
      logged: [
        `${SESSION}: live state of ${LINKED} not read: git worktree list exited 128`,
        `${SESSION}: live state of ${LINKED} not read: git worktree list exited 128`,
      ],
    },
    {
      given: 'a read that rejects with the folder gone, then another Bash call',
      folder: LINKED,
      calls: [
        { head: null, readFails: true, folderGone: true },
        { head: null, readFails: true, folderGone: true },
      ],
      expected: { mainClone: APP, lastBranch: 'feat', lastHead: 'head-1' },
      worktreeReads: 2,
    },
    {
      given: 'a read that finds no HEAD',
      folder: LINKED,
      calls: [{ head: null }],
      expected: { mainClone: APP, lastBranch: 'feat', lastHead: 'head-1' },
      worktreeReads: 2,
    },
    {
      given: 'a linked worktree whose join read rejected, then a Bash call',
      folder: LINKED,
      joinReadFails: true,
      calls: [{ head: 'head-1' }],
      expected: { mainClone: APP, lastBranch: 'feat', lastHead: 'head-1' },
      worktreeReads: 2,
      logged: [
        `${SESSION}: live state of ${LINKED} not read: git worktree list exited 128`,
      ],
    },
    {
      given:
        'a linked worktree whose join read rejected with the folder gone, then a Bash call',
      folder: LINKED,
      joinReadFails: true,
      joinFolderGone: true,
      calls: [{ head: 'head-1' }],
      expected: { mainClone: APP, lastBranch: 'feat', lastHead: 'head-1' },
      worktreeReads: 2,
    },
    {
      given: 'a main tree, then a Bash call',
      folder: APP,
      calls: [{ head: 'head-2' }],
      expected: { mainClone: null, lastBranch: 'main', lastHead: 'head-1' },
      worktreeReads: 1,
    },
  ])(
    "keeps a root's last good live read: $given",
    async ({
      folder,
      joinReadFails,
      joinFolderGone,
      calls = [],
      expected,
      worktreeReads,
      logged = [],
    }) => {
      const live = {
        head: 'head-1' as string | null,
        readFails: false,
        folderGone: false,
      };
      let reads = 0;
      const git: CheckRunsDeps['git'] = {
        ...fakeGit,
        resolveCommit: async () => live.head,
        worktrees: async (root) => {
          reads += 1;
          if (live.readFails) {
            throw new Error('git worktree list exited 128');
          }
          return fakeGit.worktrees(root);
        },
      };
      const files: CheckRunsDeps['files'] = {
        ...foldersThere,
        stat: async () =>
          live.folderGone ? null : { isFolder: true, isLink: false },
      };
      live.readFails = joinReadFails === true;
      live.folderGone = joinFolderGone === true;
      const { runs, runCall, logs } = setUp(COMMANDS, { git, files, folder });
      await runs.recorded(SESSION);
      for (const [index, call] of calls.entries()) {
        live.head = call.head;
        live.readFails = call.readFails === true;
        live.folderGone = call.folderGone === true;
        runCall(index + 1, 'ls');
        await runs.recorded(SESSION);
      }

      const { roots } = await runs.recorded(SESSION);

      expect(roots).toEqual([
        { root: folder, firstHead: 'head-1', ...expected },
      ]);
      expect(reads).toBe(worktreeReads);
      expect(logs).toEqual(logged);
    },
  );

  it('reads a root again at a Bash call only once its HEAD moved on disk', async () => {
    let head = 'head-1';
    let reads = 0;
    const texts = (): Record<string, string> => ({
      [`${LINKED}/.git`]: `gitdir: ${APP}/.git/worktrees/feat\n`,
      [`${APP}/.git/worktrees/feat/HEAD`]: 'ref: refs/heads/feat\n',
      [`${APP}/.git/worktrees/feat/commondir`]: '../..\n',
      [`${APP}/.git/refs/heads/feat`]: `${head}\n`,
    });
    const files: CheckRunsDeps['files'] = {
      ...foldersThere,
      read: async (path) => texts()[path] ?? foldersThere.read(path),
    };
    const git: CheckRunsDeps['git'] = {
      ...fakeGit,
      resolveCommit: async () => head,
      worktrees: (root) => {
        reads += 1;
        return fakeGit.worktrees(root);
      },
    };
    const { runs, runCall } = setUp(COMMANDS, { git, files, folder: LINKED });
    await runs.recorded(SESSION);
    const readsAfterCall = async (n: number) => {
      runCall(n, 'ls');
      await runs.recorded(SESSION);
      return reads;
    };
    const unchanged = await readsAfterCall(1);
    // A commit no Bash call of the session made.
    head = 'head-2';
    const moved = await readsAfterCall(2);

    const { roots } = await runs.recorded(SESSION);
    expect([unchanged, moved, roots[0]?.lastHead]).toEqual([1, 2, 'head-2']);
  });

  // Breaks when a root's live reads run side by side, so an older read that
  // answers last overwrites a newer HEAD.
  it("applies a root's live reads in call order", async () => {
    let answerFirstCall: (head: string) => void = () => {};
    // The join's first HEAD and live read, then one read per call.
    const heads: Promise<string>[] = [
      Promise.resolve('head-1'),
      Promise.resolve('head-1'),
      new Promise((resolve) => {
        answerFirstCall = resolve;
      }),
      Promise.resolve('head-3'),
    ];
    const git: CheckRunsDeps['git'] = {
      ...fakeGit,
      resolveCommit: () =>
        heads.shift() ?? Promise.reject(new Error('an unplanned HEAD read')),
    };
    const { runs, runCall } = setUp(COMMANDS, { git, folder: LINKED });
    await runs.recorded(SESSION);

    runCall(1, 'ls');
    runCall(2, 'ls');
    answerFirstCall('head-2');

    const { roots } = await runs.recorded(SESSION);
    expect(roots[0]?.lastHead).toBe('head-3');
  });
});
