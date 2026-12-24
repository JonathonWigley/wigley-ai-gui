import { describe, expect, it } from 'vitest';
import type { ProcessResult } from '../../../contracts/processes';
import { FakeProcesses } from '../../../shared/fake-processes';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import {
  type CarryOver,
  createCarryOver,
  type DecideFacts,
  type LiveFacts,
  type OnFailed,
} from './carry-over';

const PRIVATE = 'private words';
const NOTE = `${PRIVATE} of the note`;
const FOLDER = '/tmp/own-restart-u1';
const LIVE_PATH = `${FOLDER}/live.json`;

const DECIDE_FACTS: DecideFacts = {
  version: 1,
  event: 'rest',
  now: 5000,
  row: PRIVATE,
  role: 'worker',
  tier: 'strong',
  contextTokens: 202000,
  startTokens: 24000,
  cacheExpiresAt: 9000,
  cacheLifetimeSeconds: 3600,
  sizes: {
    weakest: 100000,
    weak: 150000,
    strong: 200000,
    strongest: 210000,
    unplaced: 160000,
  },
  coldSendTokens: 140000,
  busy: { turn: false, subagents: 0, background: 0, pendingPrompt: false },
  workflow: null,
  openForms: 0,
  scheduledRun: false,
  noteReady: false,
  noteFailures: 0,
  text: null,
};

const LIVE_FACTS: LiveFacts = {
  version: 1,
  row: 'row-1',
  role: 'worker',
  ledgers: [],
  workflow: null,
  forms: [],
  approvals: [],
  claims: [],
  workers: [],
  needsUser: [PRIVATE],
  hosts: [{ id: 'host-1', transcript: '/logs/host-1.jsonl' }],
  configDir: '/config',
  cwd: '/repo',
};

const VERDICT = { version: 1, action: 'note', reason: 'auto', checkAt: 7000 };
const BUILT = {
  version: 1,
  text: PRIVATE,
  path: '/carried/3.md',
  number: 3,
  tokens: 9400,
  unread: [],
  approvals: [{ roundId: null, action: 'push main' }],
};

type Method = 'decide' | 'notePrompt' | 'checkNote' | 'build';

const unheard: OnFailed = () => undefined;

const CALLS: Record<
  Method,
  (carryOver: CarryOver, onFailed?: OnFailed) => Promise<unknown>
> = {
  decide: (carryOver) => carryOver.decide(DECIDE_FACTS),
  notePrompt: (carryOver, onFailed = unheard) =>
    carryOver.notePrompt('manager', onFailed),
  checkNote: (carryOver, onFailed = unheard) =>
    carryOver.checkNote(LIVE_FACTS, NOTE, onFailed),
  build: (carryOver, onFailed = unheard) =>
    carryOver.build(LIVE_FACTS, onFailed),
};

const ARGS: Record<Method, string[]> = {
  decide: ['decide'],
  notePrompt: ['note-prompt', '--role', 'manager'],
  checkNote: ['note', '--live', LIVE_PATH],
  build: ['build', '--live', LIVE_PATH],
};

function finished(changes: Partial<ProcessResult> = {}): ProcessResult {
  return { code: 0, stdout: '', stderr: '', timedOut: false, ...changes };
}

function answered(answer: unknown): ProcessResult {
  return finished({ stdout: JSON.stringify(answer) });
}

function setUp(options: { tempFolders?: string[]; writeError?: Error } = {}) {
  const processes = new FakeProcesses();
  const files = createMemoryFiles();
  const logged: string[] = [];
  const liveTexts: string[] = [];
  const looked = { count: 0 };
  const carryOver = createCarryOver({
    processes: {
      resolveProgram: (name) => {
        looked.count += 1;
        return processes.resolveProgram(name);
      },
      run: async (command, args, runOptions) => {
        const flagAt = args.indexOf('--live');
        if (flagAt !== -1) {
          liveTexts.push(await files.read(args[flagAt + 1]));
        }
        return processes.run(command, args, runOptions);
      },
    },
    files: {
      makeFolder: (path) => files.makeFolder(path),
      removeFolder: (path) => files.removeFolder(path),
      writePrivate: async (path, text) => {
        if (options.writeError !== undefined) {
          throw options.writeError;
        }
        await files.writePrivate(path, text);
      },
    },
    tempFolders: options.tempFolders ?? ['/tmp', '/other-temp'],
    dataFolder: '/data',
    paths: posixPaths,
    randomUuid: () => 'u1',
    log: (line) => logged.push(line),
  });
  return { processes, files, logged, liveTexts, looked, carryOver };
}

describe('createCarryOver', () => {
  it.each<{
    method: Method;
    result: ProcessResult;
    input: string | undefined;
    timeoutMs: number;
    expected: unknown;
  }>([
    {
      method: 'decide',
      result: answered({ ...VERDICT, extra: true }),
      input: JSON.stringify(DECIDE_FACTS),
      timeoutMs: 2000,
      expected: { action: 'note', reason: 'auto', checkAt: 7000 },
    },
    {
      method: 'notePrompt',
      result: finished({ stdout: 'Write a note.\n' }),
      input: undefined,
      timeoutMs: 2000,
      expected: 'Write a note.\n',
    },
    {
      method: 'checkNote',
      result: finished(),
      input: NOTE,
      timeoutMs: 5000,
      expected: true,
    },
    {
      method: 'build',
      result: answered({ ...BUILT, extra: true }),
      input: undefined,
      timeoutMs: 60000,
      expected: {
        text: PRIVATE,
        path: '/carried/3.md',
        number: 3,
        tokens: 9400,
        unread: [],
        approvals: [{ roundId: null, action: 'push main' }],
      },
    },
  ])('calls_Program_ArgsInputAndLimit: $method', async (row) => {
    const test = setUp();
    test.processes.scriptProgram('carry-over', {
      command: '/bin/node',
      args: ['stand-in.js'],
    });
    const args = ['stand-in.js', ...ARGS[row.method]];
    test.processes.script('/bin/node', args, row.result);

    const answer = await CALLS[row.method](test.carryOver);

    expect(answer).toEqual(row.expected);
    expect(test.processes.runs).toEqual([
      expect.objectContaining({
        command: '/bin/node',
        args,
        input: row.input,
        timeoutMs: row.timeoutMs,
      }),
    ]);
    expect(test.logged).toEqual([]);
  });

  it.each<{
    given: string;
    method: Method;
    result: ProcessResult | Error;
    logged: string;
  }>([
    {
      given: 'a rejected run',
      method: 'decide',
      result: new Error('Could not run carry-over: EACCES'),
      logged: 'EACCES',
    },
    {
      given: 'a timeout',
      method: 'build',
      result: finished({ code: -1, stdout: PRIVATE, timedOut: true }),
      logged: 'timed out',
    },
    {
      given: 'a refused note',
      method: 'checkNote',
      result: finished({
        code: 1,
        stdout: PRIVATE,
        stderr: 'first line\nthe note is empty\n\n',
      }),
      logged: 'the note is empty',
    },
    {
      given: 'a bad input',
      method: 'decide',
      result: finished({ code: 2, stdout: PRIVATE }),
      logged: 'exited 2',
    },
    {
      given: 'a failed prompt',
      method: 'notePrompt',
      result: finished({ code: 2, stderr: 'no such role' }),
      logged: 'no such role',
    },
    {
      given: 'a blank prompt',
      method: 'notePrompt',
      result: finished({ stdout: ' \n' }),
      logged: 'blank',
    },
    {
      given: 'a verdict that is not JSON',
      method: 'decide',
      result: finished({ stdout: PRIVATE }),
      logged: 'JSON',
    },
    {
      given: 'a text that is not JSON',
      method: 'build',
      result: finished({ stdout: PRIVATE }),
      logged: 'JSON',
    },
    {
      given: 'verdict version 2',
      method: 'decide',
      result: answered({ ...VERDICT, version: 2 }),
      logged: 'version',
    },
    {
      given: 'an unknown action',
      method: 'decide',
      result: answered({ ...VERDICT, action: PRIVATE }),
      logged: 'action',
    },
    {
      given: 'a verdict with no reason',
      method: 'decide',
      result: answered({ ...VERDICT, reason: undefined }),
      logged: 'reason',
    },
    {
      given: 'a checkAt that is text',
      method: 'decide',
      result: answered({ ...VERDICT, checkAt: '7000' }),
      logged: 'checkAt',
    },
    {
      given: 'a checkAt past every number',
      method: 'decide',
      result: finished({
        stdout: '{"version":1,"action":"note","reason":"auto","checkAt":1e999}',
      }),
      logged: 'checkAt',
    },
    {
      given: 'text version 2',
      method: 'build',
      result: answered({ ...BUILT, version: 2 }),
      logged: 'version',
    },
    {
      given: 'a blank text',
      method: 'build',
      result: answered({ ...BUILT, text: ' ' }),
      logged: 'text',
    },
    {
      given: 'a blank path',
      method: 'build',
      result: answered({ ...BUILT, path: '' }),
      logged: 'path',
    },
    {
      given: 'a number that is text',
      method: 'build',
      result: answered({ ...BUILT, number: '3' }),
      logged: 'number',
    },
    {
      given: 'tokens that are null',
      method: 'build',
      result: answered({ ...BUILT, tokens: null }),
      logged: 'tokens',
    },
    {
      given: 'an unread item that is no text',
      method: 'build',
      result: answered({ ...BUILT, unread: [PRIVATE, 4] }),
      logged: 'unread',
    },
    {
      given: 'an approval with no round id',
      method: 'build',
      result: answered({ ...BUILT, approvals: [{ action: PRIVATE }] }),
      logged: 'approvals',
    },
    {
      given: 'an approval with no action',
      method: 'build',
      result: answered({ ...BUILT, approvals: [{ roundId: 'r1' }] }),
      logged: 'approvals',
    },
  ])('calls_Failure_AnswersNullAndTellsWhyOnce: $given', async (row) => {
    const test = setUp();
    test.processes.script('carry-over', ARGS[row.method], row.result);
    const whys: string[] = [];

    const answer = await CALLS[row.method](test.carryOver, (why) =>
      whys.push(why),
    );

    expect(answer).toBe(row.method === 'checkNote' ? false : null);
    expect(test.logged).toEqual([expect.stringContaining(row.logged)]);
    expect(test.logged[0]).toContain(`carry-over ${ARGS[row.method][0]} `);
    expect(test.logged[0]).not.toContain(PRIVATE);
    expect(whys).toEqual(row.method === 'decide' ? [] : test.logged);
    expect(test.carryOver.isMissing()).toBe(false);
  });

  it('missingProgram_OffUntilRestart', async () => {
    const test = setUp();
    test.processes.scriptProgram('carry-over', null);
    expect(test.carryOver.isMissing()).toBe(false);
    const whys: string[] = [];
    const tell = (why: string) => {
      whys.push(why);
    };

    const answers = [
      await test.carryOver.decide(DECIDE_FACTS),
      await test.carryOver.build(LIVE_FACTS, tell),
      await test.carryOver.notePrompt('none', tell),
      await test.carryOver.checkNote(LIVE_FACTS, NOTE, tell),
    ];

    expect(answers).toEqual([null, null, null, false]);
    expect(whys).toEqual(
      Array.from({ length: 3 }, () => programNotFoundMessage('carry-over')),
    );
    expect(test.carryOver.isMissing()).toBe(true);
    expect(test.looked.count).toBe(1);
    expect(test.processes.runs).toEqual([]);
    expect(test.logged).toEqual([
      expect.stringContaining(programNotFoundMessage('carry-over')),
    ]);
  });

  it.each<{
    outcome: string;
    method: 'checkNote' | 'build';
    result: ProcessResult | Error;
    writeError?: Error;
    liveTexts: string[];
  }>([
    {
      outcome: 'a good build',
      method: 'build',
      result: answered(BUILT),
      liveTexts: [JSON.stringify(LIVE_FACTS)],
    },
    {
      outcome: 'an accepted note',
      method: 'checkNote',
      result: finished(),
      liveTexts: [JSON.stringify(LIVE_FACTS)],
    },
    {
      outcome: 'exit 1',
      method: 'build',
      result: finished({ code: 1 }),
      liveTexts: [JSON.stringify(LIVE_FACTS)],
    },
    {
      outcome: 'a timeout',
      method: 'build',
      result: finished({ code: -1, timedOut: true }),
      liveTexts: [JSON.stringify(LIVE_FACTS)],
    },
    {
      outcome: 'a rejected run',
      method: 'checkNote',
      result: new Error('Could not run carry-over: EACCES'),
      liveTexts: [JSON.stringify(LIVE_FACTS)],
    },
    {
      outcome: 'a failed write',
      method: 'build',
      result: answered(BUILT),
      writeError: new Error('disk full'),
      liveTexts: [],
    },
  ])('liveFile_EveryOutcome_FolderRemoved: $outcome', async (row) => {
    const test = setUp({ writeError: row.writeError });
    test.processes.script('carry-over', ARGS[row.method], row.result);

    await CALLS[row.method](test.carryOver);

    expect(test.liveTexts).toEqual(row.liveTexts);
    expect(test.processes.runs).toHaveLength(row.liveTexts.length);
    await expect(test.files.stat(FOLDER)).resolves.toBeNull();
  });

  it('liveFile_NoTempFolder_UsesTheDataFolder', async () => {
    const test = setUp({ tempFolders: [] });
    const args = ['build', '--live', '/data/own-restart-u1/live.json'];
    test.processes.script('carry-over', args, answered(BUILT));

    const built = await test.carryOver.build(LIVE_FACTS, unheard);

    expect(built?.path).toBe('/carried/3.md');
    await expect(test.files.stat('/data/own-restart-u1')).resolves.toBeNull();
  });

  it('build_Unread_LoggedAndAnswered', async () => {
    const test = setUp();
    const unread = [
      'records: memory resume --row d10c0f57: unavailable: memory: not found',
      'hooks: timed out',
    ];
    test.processes.script(
      'carry-over',
      ARGS.build,
      answered({ ...BUILT, unread }),
    );

    const built = await test.carryOver.build(LIVE_FACTS, unheard);

    expect(built?.unread).toEqual(unread);
    expect(test.logged).toHaveLength(1);
    expect(test.logged[0]).toContain(unread[0]);
    expect(test.logged[0]).toContain(unread[1]);
  });
});
