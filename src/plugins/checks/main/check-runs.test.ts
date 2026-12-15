import { describe, expect, it } from 'vitest';
import type { ChatEntry } from '../../../contracts/agent';
import type { CheckCommand } from '../../../contracts/contributions';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { createSlotStore } from '../../../shared/state/slot-store';
import { CHAT_PREVIEW_HOST_ID, chatEntriesSlot } from '../../chat/contract';
import type { UncountedReason } from '../contract';
import {
  type CheckRun,
  type CheckRunsDeps,
  createCheckRuns,
  type UncountedCheckRun,
} from './check-runs';

const SESSION = 'row-1';
const AT = 1_700_000_000_000;
const APP = '/r/app';
const OTHER = '/r/other';
// Each fake clone's top folder → its origin repo name.
const CLONES: Readonly<Record<string, string>> = {
  [APP]: 'acme-app',
  [OTHER]: 'other',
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
};

interface CallOptions {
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
// entry's summary is cut as chat cuts it.
function setUp(commands: readonly CheckCommand[]) {
  const store = createSlotStore(() => undefined);
  const entries = store.publish(chatEntriesSlot);
  const runs = createCheckRuns({
    git: fakeGit,
    entries: store.read(chatEntriesSlot, 'checks'),
    paths: posixPaths,
    homeDir: '/home/u',
    now: () => AT,
    log: () => {},
    commands: () => commands,
  });
  runs.sessionOpened(SESSION, APP);
  const runCall = (n: number, command: string, options: CallOptions = {}) => {
    const {
      agentId = 'main',
      hostSessionId = 'host-1',
      replayed = false,
      isError = false,
      background = false,
      startedAfterResult = false,
      startedAgain = false,
    } = options;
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
    if (startedAfterResult) {
      entries.put(SESSION, entry({ text: '', isError }));
      started();
    } else {
      entries.put(SESSION, entry(null));
      started();
      entries.put(SESSION, entry({ text: '', isError }));
    }
    if (startedAgain) {
      started();
    }
  };
  return { runs, runCall };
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
});
