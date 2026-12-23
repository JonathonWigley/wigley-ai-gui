import { describe, expect, it, vi } from 'vitest';
import type { SessionControl } from '../../../contracts/agent';
import type { FileStat } from '../../../contracts/files';
import { writtenBy } from '../../../shared/written-by';
import type {
  ChatProject,
  LaunchCheck,
  LaunchCheckInput,
  LaunchRequest,
  RoleEntry,
} from '../contract';
import {
  createLaunchChecks,
  START_SESSION_TOOL,
  startSessionToolSession,
} from './start-session-tool';

const CONTEXT = { toolUseId: null, signal: new AbortController().signal };
const FOLDER: FileStat = { isFolder: true, isLink: false };
const FILE: FileStat = { isFolder: false, isLink: false };

interface Row {
  name: string;
  args: unknown;
  callerFolder?: string | null;
  // Whether the calling session is headless; false when absent.
  callerHeadless?: boolean;
  // Chat's default profile for the caller.
  defaultProfile?: string | null;
  profiles?: string[];
  // The start controls of each profile's harness; CLAUDE_CONTROLS for 'work'
  // and 'home' when absent.
  controls?: Record<string, SessionControl[]>;
  // Chat's projects; AI_DEV_TOOL and NEW_GAMES_TOOL when absent.
  projects?: ChatProject[];
  // What `stat` answers, or the error it rejects with.
  stat?: FileStat | null | Error;
  // What `roles` answers, or the error it rejects with; none when absent.
  roles?: string[] | Error;
  rolesCalled?: boolean;
  // What `launchRefusal` answers; null when absent.
  refusal?: string | null;
  // What `launchRefusal` was asked with; when given, the call must ask it once.
  checked?: LaunchCheckInput;
  // Whether `launchRefusal` was asked; not checked when absent.
  checkCalled?: boolean;
  launchError?: string;
  launched?: LaunchRequest;
  success?: string;
  // Fragments of the error text.
  errors?: string[];
  statCalled?: boolean;
  // What `extraFolderOwner` answers, or the error it rejects with; null when
  // absent.
  owner?: ChatProject | null | Error;
  // The folder `extraFolderOwner` was asked about; when given, asked once.
  ownerAsked?: string;
  // Whether `extraFolderOwner` was asked; not checked when absent.
  ownerCalled?: boolean;
  // Fragments of the one log line the call writes.
  logged?: string[];
}

const CALLER_TITLE = 'Planner';

function message(text: string) {
  return { text: writtenBy({ session: CALLER_TITLE }, text), images: [] };
}

const AI_DEV_TOOL: ChatProject = {
  kind: 'folder',
  name: 'AI Dev',
  folder: '/dev/ai',
  profile: null,
};
const NEW_GAMES_TOOL: ChatProject = {
  kind: 'pool',
  name: 'New Games',
  pool: 'ng',
  profile: 'work',
};

function control(id: string, role: string, values: string[]): SessionControl {
  return {
    id,
    label: id,
    role,
    value: null,
    choices: values.map((value) => ({ value, label: value })),
  };
}

// Ids unlike the roles, so a row proves the call maps an argument to its
// control by role.
const CLAUDE_CONTROLS: SessionControl[] = [
  control('pick-model', 'model', ['opus', 'sonnet']),
  control('pick-effort', 'effort', ['low', 'medium']),
];

const ROWS: Row[] = [
  {
    name: 'a named model and effort start the session on them',
    args: { prompt: 'go', model: 'sonnet', effort: 'medium' },
    launched: {
      projectDir: '/caller',
      profile: 'home',
      controls: { 'pick-model': 'sonnet', 'pick-effort': 'medium' },
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in /caller under profile home, model sonnet, effort medium. A failure to start shows on its row.',
  },
  {
    name: 'a named model alone leaves the effort to the profile',
    args: { prompt: 'go', project: 'New Games', model: 'sonnet' },
    launched: {
      project: 'New Games',
      profile: 'work',
      controls: { 'pick-model': 'sonnet' },
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in project New Games under profile work, model sonnet. A failure to start shows on its row.',
    statCalled: false,
  },
  {
    name: 'a valid title is passed to the launch',
    args: { prompt: 'go', title: 'Worker Start Packet' },
    launched: {
      projectDir: '/caller',
      profile: 'home',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
      title: 'Worker Start Packet',
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  },
  {
    name: 'a title past the length setting names the limit and launches nothing',
    args: {
      prompt: 'go',
      title: 'A heading well past the thirty character limit',
    },
    errors: ['the limit is 30'],
    checkCalled: false,
  },
  {
    name: 'a non-string title',
    args: { prompt: 'go', title: 4 },
    errors: ['title must be a string.'],
  },
  {
    name: 'a null model and effort take the profile’s defaults',
    args: { prompt: 'go', model: null, effort: null },
    launched: {
      projectDir: '/caller',
      profile: 'home',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  },
  {
    name: 'a model the profile offers no choice of names the choices',
    args: { prompt: 'go', model: 'gpt' },
    errors: ['Unknown model "gpt" for profile home. Choices: opus, sonnet.'],
    checkCalled: false,
  },
  {
    name: 'an effort the profile offers no choice of names the choices',
    args: { prompt: 'go', effort: 'max' },
    errors: ['Unknown effort "max" for profile home. Choices: low, medium.'],
  },
  {
    name: 'a model on a profile whose harness has no model setting',
    args: { prompt: 'go', model: 'sonnet' },
    controls: { home: [control('mode', 'permissionMode', ['auto'])] },
    errors: ['Profile home has no model setting.'],
  },
  {
    name: 'a blank effort',
    args: { prompt: 'go', effort: ' ' },
    errors: ['effort must be a non-empty string.'],
  },
  {
    name: 'a non-string model',
    args: { prompt: 'go', model: 4 },
    errors: ['model must be a non-empty string.'],
  },
  {
    name: 'a prompt alone uses the caller’s folder and default profile',
    args: { prompt: '  review the diff  ' },
    launched: {
      projectDir: '/caller',
      profile: 'home',
      message: message('  review the diff  '),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  },
  {
    name: 'a slash prompt with arguments keeps its command first',
    args: { prompt: '/review the diff' },
    launched: {
      projectDir: '/caller',
      profile: 'home',
      message: message('/review the diff'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  },
  {
    name: 'a null folder and profile take the same defaults',
    args: { prompt: 'go', profile: null, folder: null },
    launched: {
      projectDir: '/caller',
      profile: 'home',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  },
  {
    name: 'a named folder and profile win over the caller’s',
    args: { prompt: 'go', folder: '/other', profile: 'work' },
    launched: {
      projectDir: '/other',
      profile: 'work',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in /other under profile work. A failure to start shows on its row.',
  },
  {
    name: 'a headless caller launches headless',
    args: { prompt: 'go' },
    callerHeadless: true,
    launched: {
      projectDir: '/caller',
      profile: 'home',
      message: message('go'),
      headless: true,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  },
  {
    name: 'an unknown profile names the known ones',
    args: { prompt: 'go', profile: 'nope' },
    errors: ['nope', 'work, home'],
    statCalled: false,
  },
  {
    name: 'an unknown profile when chat has none says so',
    args: { prompt: 'go', profile: 'x' },
    profiles: [],
    errors: ['none'],
    statCalled: false,
  },
  {
    name: 'a blank profile',
    args: { prompt: 'go', profile: '  ' },
    errors: ['profile'],
    statCalled: false,
  },
  {
    name: 'a non-string profile',
    args: { prompt: 'go', profile: 7 },
    errors: ['profile'],
    statCalled: false,
  },
  {
    name: 'no folder given and the caller has none',
    args: { prompt: 'go' },
    callerFolder: null,
    errors: ['folder'],
    statCalled: false,
  },
  {
    name: 'a blank folder',
    args: { prompt: 'go', folder: '  ' },
    errors: ['folder'],
    statCalled: false,
  },
  {
    name: 'a non-string folder',
    args: { prompt: 'go', folder: 7 },
    errors: ['folder'],
    statCalled: false,
  },
  {
    name: 'a relative folder',
    args: { prompt: 'go', folder: 'relative/dir' },
    errors: ['relative/dir'],
    statCalled: false,
  },
  {
    name: 'a missing folder names the path',
    args: { prompt: 'go', folder: '/gone' },
    stat: null,
    errors: ['/gone'],
  },
  {
    name: 'a path that is a file names the path',
    args: { prompt: 'go', folder: '/a-file' },
    stat: FILE,
    errors: ['/a-file'],
  },
  {
    name: 'a rejected stat carries its message',
    args: { prompt: 'go' },
    stat: new Error('disk gone'),
    errors: ['disk gone'],
    logged: ['/caller', 'disk gone'],
  },
  {
    name: "another project's extra folder names the project and starts nothing",
    args: { prompt: 'go', folder: '/dev/app' },
    owner: AI_DEV_TOOL,
    ownerAsked: '/dev/app',
    errors: ['/dev/app', 'project AI Dev', 'project: "AI Dev"'],
    checkCalled: false,
  },
  {
    name: "the caller's own folder is checked when no folder is named",
    args: { prompt: 'go' },
    owner: NEW_GAMES_TOOL,
    ownerAsked: '/caller',
    errors: ['/caller', 'project New Games'],
  },
  {
    name: 'a failed extra-folder read lets the start go on and logs',
    args: { prompt: 'go' },
    owner: new Error('settings gone'),
    logged: ['/caller', 'settings gone'],
    launched: {
      projectDir: '/caller',
      profile: 'home',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  },
  {
    name: 'a named project asks for no extra folders',
    args: { prompt: 'go', project: 'AI Dev' },
    owner: NEW_GAMES_TOOL,
    ownerCalled: false,
    launched: {
      project: 'AI Dev',
      profile: 'home',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in project AI Dev under profile home. A failure to start shows on its row.',
  },
  {
    name: 'a missing prompt',
    args: {},
    errors: ['prompt'],
    statCalled: false,
  },
  {
    name: 'a non-string prompt',
    args: { prompt: 7 },
    errors: ['prompt'],
    statCalled: false,
  },
  {
    name: 'a blank prompt',
    args: { prompt: '  ' },
    errors: ['prompt'],
    statCalled: false,
  },
  {
    name: 'null args',
    args: null,
    errors: ['prompt'],
    statCalled: false,
  },
  {
    name: 'a launch that throws carries its message',
    args: { prompt: 'go' },
    launchError: 'profile removed',
    errors: ['profile removed'],
    logged: ['profile removed'],
  },
  {
    name: 'no profiles and none named',
    args: { prompt: 'go' },
    defaultProfile: null,
    errors: ['profiles'],
    statCalled: false,
  },
  {
    name: 'a folder project takes the caller’s default profile',
    args: { prompt: 'go', project: 'AI Dev' },
    launched: {
      project: 'AI Dev',
      profile: 'home',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in project AI Dev under profile home. A failure to start shows on its row.',
    statCalled: false,
  },
  {
    name: 'a pool project’s own profile beats the caller’s default',
    args: { prompt: 'go', project: 'New Games' },
    launched: {
      project: 'New Games',
      profile: 'work',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in project New Games under profile work. A failure to start shows on its row.',
    statCalled: false,
  },
  {
    name: 'a named profile beats the caller’s default',
    args: { prompt: 'go', project: 'AI Dev', profile: 'work' },
    launched: {
      project: 'AI Dev',
      profile: 'work',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in project AI Dev under profile work. A failure to start shows on its row.',
    statCalled: false,
  },
  {
    name: 'a named profile wins over the project’s own',
    args: { prompt: 'go', project: 'New Games', profile: 'home' },
    launched: {
      project: 'New Games',
      profile: 'home',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in project New Games under profile home. A failure to start shows on its row.',
    statCalled: false,
  },
  {
    name: 'folder and project together',
    args: { prompt: 'go', folder: '/other', project: 'AI Dev' },
    errors: ['folder', 'project'],
    statCalled: false,
  },
  {
    name: 'a blank project',
    args: { prompt: 'go', project: '  ' },
    errors: ['project'],
    statCalled: false,
  },
  {
    name: 'a null project is absent',
    args: { prompt: 'go', project: null },
    launched: {
      projectDir: '/caller',
      profile: 'home',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  },
  {
    name: 'a known role goes into the launch request',
    args: { prompt: 'go', role: 'manager' },
    roles: ['worker', 'manager'],
    launched: {
      projectDir: '/caller',
      profile: 'home',
      role: 'manager',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  },
  {
    name: 'no role reads no roles and leaves role out of the request',
    args: { prompt: 'go' },
    roles: new Error('unread'),
    rolesCalled: false,
    launched: {
      projectDir: '/caller',
      profile: 'home',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  },
  {
    name: 'an unknown role lists the roles',
    args: { prompt: 'go', role: 'boss' },
    roles: ['worker', 'manager'],
    errors: ['Unknown role "boss". Roles: worker, manager.'],
  },
  {
    name: 'an unknown role with no roles set up says so',
    args: { prompt: 'go', role: 'boss' },
    roles: [],
    errors: ['Unknown role "boss". No roles are set up.'],
  },
  {
    name: 'a blank role',
    args: { prompt: 'go', role: '' },
    errors: ['role must be a non-empty string.'],
    rolesCalled: false,
  },
  {
    name: 'a non-string role',
    args: { prompt: 'go', role: 5 },
    errors: ['role must be a non-empty string.'],
    rolesCalled: false,
  },
  {
    name: 'roles that cannot be read fail the call and log',
    args: { prompt: 'go', role: 'worker' },
    roles: new Error('disk gone'),
    errors: ['Roles not read: disk gone'],
    logged: ['disk gone'],
  },
  {
    name: 'a launch check’s refusal starts nothing',
    args: { prompt: 'go' },
    refusal: 'no workers',
    errors: ['no workers'],
  },
  {
    name: 'the check reads the caller and the named role',
    args: { prompt: 'go', role: 'manager' },
    roles: ['worker', 'manager'],
    checked: { callerRowId: 'caller', role: 'manager', cards: [] },
    launched: {
      projectDir: '/caller',
      profile: 'home',
      role: 'manager',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  },
  {
    name: 'the check reads the named cards',
    args: { prompt: 'go', cards: ['managers/I29'] },
    checked: { callerRowId: 'caller', role: null, cards: ['managers/I29'] },
    launched: {
      projectDir: '/caller',
      profile: 'home',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
      cards: ['managers/I29'],
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  },
  {
    name: 'the check reads no cards as []',
    args: { prompt: 'go' },
    checked: { callerRowId: 'caller', role: null, cards: [] },
    launched: {
      projectDir: '/caller',
      profile: 'home',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  },
  {
    name: 'a bad argument is reported before the check',
    args: { prompt: 'go', role: '' },
    refusal: 'no workers',
    errors: ['role must be a non-empty string.'],
    checkCalled: false,
  },
  {
    name: 'a missing folder is reported before the check',
    args: { prompt: 'go', folder: '/gone' },
    stat: null,
    refusal: 'no workers',
    errors: ['/gone'],
    checkCalled: false,
  },
  {
    name: 'named cards ride the request',
    args: { prompt: 'go', cards: ['managers/I29', 'auri/I3'] },
    launched: {
      projectDir: '/caller',
      profile: 'home',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
      cards: ['managers/I29', 'auri/I3'],
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  },
  ...[[], null].map((cards) => ({
    name: `cards ${JSON.stringify(cards)} pass none`,
    args: { prompt: 'go', cards },
    launched: {
      projectDir: '/caller',
      profile: 'home',
      message: message('go'),
      headless: false,
      startedBy: 'caller',
    },
    success:
      'Launched session row-7 in /caller under profile home. A failure to start shows on its row.',
  })),
  ...['x', [''], [' ']].map((cards) => ({
    name: `cards ${JSON.stringify(cards)} fail`,
    args: { prompt: 'go', cards },
    errors: ['cards must be a list of card ids, such as managers/I29.'],
  })),
];

function toolSession(row: Row) {
  const launch = vi.fn<(request: LaunchRequest) => Promise<string>>(() =>
    row.launchError !== undefined
      ? Promise.reject(new Error(row.launchError))
      : Promise.resolve('row-7'),
  );
  const roles = vi.fn<() => Promise<RoleEntry[]>>(() => {
    const answer = row.roles ?? [];
    return answer instanceof Error
      ? Promise.reject(answer)
      : Promise.resolve(answer.map((name) => ({ name, preloadTools: [] })));
  });
  const stat = vi.fn<(path: string) => Promise<FileStat | null>>(() => {
    const answer = row.stat === undefined ? FOLDER : row.stat;
    return answer instanceof Error
      ? Promise.reject(answer)
      : Promise.resolve(answer);
  });
  const extraFolderOwner = vi.fn<
    (folder: string) => Promise<ChatProject | null>
  >(() => {
    const answer = row.owner ?? null;
    return answer instanceof Error
      ? Promise.reject(answer)
      : Promise.resolve(answer);
  });
  const log = vi.fn<(line: string) => void>();
  const launchRefusal = vi.fn<(input: LaunchCheckInput) => string | null>(
    () => row.refusal ?? null,
  );
  const session = startSessionToolSession({
    launch,
    roles,
    isHeadless: (sessionId) =>
      sessionId === 'caller' && row.callerHeadless === true,
    callerTitle: (sessionId) =>
      sessionId === 'caller' ? CALLER_TITLE : sessionId,
    defaultProfile: (sessionId) =>
      sessionId === 'caller' && row.defaultProfile !== null
        ? (row.defaultProfile ?? 'home')
        : null,
    profileNames: () => row.profiles ?? ['work', 'home'],
    startControls: (profile) =>
      (row.controls ?? { work: CLAUDE_CONTROLS, home: CLAUDE_CONTROLS })[
        profile
      ] ?? [],
    projects: () => row.projects ?? [AI_DEV_TOOL, NEW_GAMES_TOOL],
    titleProblem: (title) =>
      title.length > 30
        ? `The title is ${title.length} characters; the limit is 30.`
        : null,
    isAbsolute: (path) => path.startsWith('/'),
    stat,
    extraFolderOwner,
    launchRefusal,
    log,
  })({
    id: 'caller',
    info: {
      sessionId: 'host-1',
      projectDir: row.callerFolder === undefined ? '/caller' : row.callerFolder,
      harness: 'claude',
      rowId: null,
    },
  });
  return {
    launch,
    roles,
    stat,
    extraFolderOwner,
    launchRefusal,
    log,
    session,
  };
}

describe('start_session', () => {
  it.each(ROWS)('$name', async (row) => {
    const {
      launch,
      roles,
      stat,
      extraFolderOwner,
      launchRefusal,
      log,
      session,
    } = toolSession(row);

    const result = await session.call(
      START_SESSION_TOOL.name,
      row.args,
      CONTEXT,
    );

    const text = result.content[0]?.text;
    if (row.rolesCalled === false) {
      expect(roles).not.toHaveBeenCalled();
    }
    if (row.checked !== undefined) {
      expect(launchRefusal).toHaveBeenCalledExactlyOnceWith(row.checked);
    }
    if (row.checkCalled === false) {
      expect(launchRefusal).not.toHaveBeenCalled();
    }
    if (row.statCalled === false) {
      expect(stat).not.toHaveBeenCalled();
    }
    if (row.ownerAsked !== undefined) {
      expect(extraFolderOwner).toHaveBeenCalledExactlyOnceWith(row.ownerAsked);
    }
    if (row.ownerCalled === false) {
      expect(extraFolderOwner).not.toHaveBeenCalled();
    }
    for (const fragment of row.logged ?? []) {
      expect(log).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining(fragment),
      );
    }
    if (row.success !== undefined) {
      expect(result.isError ?? false).toBe(false);
      expect(text).toBe(row.success);
      expect(launch).toHaveBeenCalledExactlyOnceWith(row.launched);
      return;
    }
    expect(result.isError).toBe(true);
    for (const fragment of row.errors ?? []) {
      expect(text).toContain(fragment);
    }
    if (row.launchError === undefined) {
      expect(launch).not.toHaveBeenCalled();
    }
  });

  it('rejects any other tool name', async () => {
    const { session } = toolSession({ name: 'other', args: {} });

    await expect(session.call('other', {}, CONTEXT)).rejects.toThrow('other');
  });

  // Breaks if the checks are asked out of order, a later check is asked after a refusal, a throw stops the rest, or a
  // disposed check is still asked.
  it.each<{
    given: string;
    // Each check's answer, or the error it throws.
    answers: (string | null | Error)[];
    // The checks disposed before the call, by index.
    disposed?: number[];
    expected: string | null;
    asked: number[];
    logged: string[];
  }>([
    {
      given: 'none registered',
      answers: [],
      expected: null,
      asked: [],
      logged: [],
    },
    {
      given: 'a null then a refusal',
      answers: [null, 'b'],
      expected: 'b',
      asked: [0, 1],
      logged: [],
    },
    {
      given: 'two refusals',
      answers: ['a', 'b'],
      expected: 'a',
      asked: [0],
      logged: [],
    },
    {
      given: 'a throwing first check',
      answers: [new Error('boom'), 'b'],
      expected: 'b',
      asked: [0, 1],
      logged: ['launch check threw: boom'],
    },
    {
      given: 'a disposed refusal',
      answers: ['a', null],
      disposed: [0],
      expected: null,
      asked: [1],
      logged: [],
    },
  ])('createLaunchChecks_FirstRefusalWins: $given', (test) => {
    const log = vi.fn<(line: string) => void>();
    const checks = createLaunchChecks(log);
    const asked: number[] = [];
    const handles = test.answers.map((answer, index) => {
      const check: LaunchCheck = () => {
        asked.push(index);
        if (answer instanceof Error) {
          throw answer;
        }
        return answer;
      };
      return checks.add(check);
    });
    for (const index of test.disposed ?? []) {
      handles[index].dispose();
    }

    const refusal = checks.refusal({
      callerRowId: 'caller',
      role: null,
      cards: [],
    });

    expect({
      refusal,
      asked,
      logged: log.mock.calls.map(([line]) => line),
    }).toEqual({
      refusal: test.expected,
      asked: test.asked,
      logged: test.logged,
    });
  });

  it('startSessionTool_Description_NamesNoHarness', () => {
    expect(START_SESSION_TOOL.description).not.toContain('Claude');
    expect(START_SESSION_TOOL.description).toContain(
      'It runs on the agent harness of the profile it starts under',
    );
  });
});
