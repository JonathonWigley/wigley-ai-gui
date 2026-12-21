import { describe, expect, it } from 'vitest';
import type { Files } from '../../../contracts/files';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { createRoleCatalog, parseRulesFile } from './roles';

const HOME = '/home/me';

describe('parseRulesFile', () => {
  it.each([
    {
      text: 'frontmatter and body',
      file: '---\nname: worker\ndescription: Builds things.\n---\n\nRule one.\n\nRule two.\n\n',
      body: 'Rule one.\n\nRule two.',
    },
    {
      text: 'frontmatter only',
      file: '---\ndescription: Builds things.\n---\n',
      body: null,
    },
    {
      text: 'CRLF line ends',
      file: '---\r\ndescription: Builds.\r\n---\r\nRule one.\r\nRule two.\r\n',
      body: 'Rule one.\nRule two.',
    },
    { text: 'no frontmatter', file: '\nRule one.\n', body: 'Rule one.' },
    {
      text: 'an unclosed frontmatter block',
      file: '---\ndescription: Builds.\nRule one.',
      body: '---\ndescription: Builds.\nRule one.',
    },
  ])('parseRulesFile_$text', ({ file, body }) => {
    expect(parseRulesFile(file)).toBe(body);
  });
});

// `/roles` holding `worker` with rules, `manager` with frontmatter only,
// `reviewer` with no rules.md, a dot folder and a loose file, made out of name
// order.
async function rolesFolderFiles(root = '/roles'): Promise<Files> {
  const files = createMemoryFiles();
  await files.write(
    `${root}/worker/rules.md`,
    '---\ndescription: Builds.\n---\nWork in one session.\n',
  );
  await files.makeFolder(`${root}/reviewer`);
  await files.write(
    `${root}/manager/rules.md`,
    '---\ndescription: Runs.\n---\n',
  );
  await files.makeFolder(`${root}/.git`);
  await files.write(`${root}/notes.txt`, 'notes');
  return files;
}

async function refreshedCatalog(
  files: Pick<Files, 'list' | 'stat' | 'read'>,
  settings: { rolesFolder: string; defaultRole: string },
) {
  const logged: string[] = [];
  const catalog = createRoleCatalog({
    files,
    paths: posixPaths,
    homeDir: HOME,
    settings: () => settings,
    log: (line) => logged.push(line),
  });
  await catalog.refresh();
  return { catalog, logged };
}

const WORKER = { name: 'worker', preloadTools: [] };
const MANAGER = { name: 'manager', preloadTools: [] };
const REVIEWER = { name: 'reviewer', preloadTools: [] };

describe('createRoleCatalog', () => {
  it.each([
    {
      defaultRole: 'worker',
      listed: [MANAGER, REVIEWER, WORKER],
      logged: [],
    },
    {
      defaultRole: 'manager',
      listed: [MANAGER, REVIEWER, WORKER],
      logged: [],
    },
    {
      defaultRole: 'boss',
      listed: [MANAGER, REVIEWER, WORKER],
      logged: ['defaultRole boss not found in /roles'],
    },
  ])(
    'list_DefaultRole$defaultRole_ByName',
    async ({ defaultRole, listed, logged }) => {
      const run = await refreshedCatalog(await rolesFolderFiles(), {
        rolesFolder: '/roles',
        defaultRole,
      });

      expect(run.catalog.list()).toEqual(listed);
      expect(run.logged).toEqual(logged);
    },
  );

  it('refresh_TildeFolder_ReadsUnderTheHomeFolder', async () => {
    const files = await rolesFolderFiles(`${HOME}/roles`);
    const run = await refreshedCatalog(files, {
      rolesFolder: '~/roles',
      defaultRole: 'worker',
    });

    expect(run.catalog.folder()).toBe(`${HOME}/roles`);
    expect(run.catalog.list()).toEqual([MANAGER, REVIEWER, WORKER]);
  });

  it.each([
    { given: 'an empty rolesFolder', rolesFolder: '', folder: '' },
    { given: 'a missing folder', rolesFolder: '/gone', folder: '/gone' },
  ])('refresh_$given_ListsNoRoles', async ({ rolesFolder, folder }) => {
    const run = await refreshedCatalog(await rolesFolderFiles(), {
      rolesFolder,
      defaultRole: 'worker',
    });

    expect(run.catalog.folder()).toBe(folder);
    expect(run.catalog.list()).toEqual([]);
    expect(run.logged).toEqual([]);
  });

  it('refresh_ReadFails_LogsAndListsNoRoles', async () => {
    const files = await rolesFolderFiles();
    const failing: Pick<Files, 'list' | 'stat' | 'read'> = {
      ...files,
      list: () => Promise.reject(new Error('EACCES: permission denied')),
    };

    const run = await refreshedCatalog(failing, {
      rolesFolder: '/roles',
      defaultRole: 'worker',
    });

    expect(run.catalog.list()).toEqual([]);
    expect(run.logged).toEqual([
      expect.stringMatching(/^roles not read from \/roles: .*EACCES/),
    ]);
  });

  it.each([
    {
      name: 'worker',
      resolved: {
        name: 'worker',
        folder: '/roles/worker',
        rules: 'Work in one session.',
      },
    },
    {
      name: 'manager',
      resolved: { name: 'manager', folder: '/roles/manager', rules: null },
    },
    { name: 'boss', resolved: null },
    { name: '../x', resolved: null },
    { name: null, resolved: null },
  ])('resolve_$name', async ({ name, resolved }) => {
    const run = await refreshedCatalog(await rolesFolderFiles(), {
      rolesFolder: '/roles',
      defaultRole: 'worker',
    });

    expect(run.catalog.resolve(name)).toEqual(resolved);
  });

  it.each([
    { given: 'a new folder', rolesFolder: '/other' },
    { given: 'an empty setting', rolesFolder: '' },
  ])(
    'resolve_SettingChangedTo$given_AnswersFromTheLastRead',
    async ({ rolesFolder }) => {
      const settings = { rolesFolder: '/roles', defaultRole: 'worker' };
      const run = await refreshedCatalog(await rolesFolderFiles(), settings);

      settings.rolesFolder = rolesFolder;

      expect(run.catalog.folder()).toBe('/roles');
      expect(run.catalog.resolve('worker')).toEqual({
        name: 'worker',
        folder: '/roles/worker',
        rules: 'Work in one session.',
      });
    },
  );

  it('list_MixedCaseNames_SortsAsTheyRead', async () => {
    const files = createMemoryFiles();
    await files.makeFolder('/roles/Zed');
    await files.makeFolder('/roles/alpha');

    const run = await refreshedCatalog(files, {
      rolesFolder: '/roles',
      defaultRole: 'alpha',
    });

    expect(run.catalog.list()).toEqual([
      { name: 'alpha', preloadTools: [] },
      { name: 'Zed', preloadTools: [] },
    ]);
  });

  it.each([
    { given: 'no role.json', roleFile: null, preloadTools: [], logged: [] },
    { given: 'an empty object', roleFile: '{}', preloadTools: [], logged: [] },
    {
      given: 'an empty name among names',
      roleFile: '{"preloadTools": ["", "ask_round"]}',
      preloadTools: ['ask_round'],
      logged: [],
    },
    {
      given: 'a file that cannot be read',
      roleFile: '{"preloadTools": ["ask_round"]}',
      isUnreadable: true,
      preloadTools: [],
      logged: [
        expect.stringMatching(
          /^\/roles\/worker\/role\.json not read: .*EACCES/,
        ),
      ],
    },
    {
      given: 'a list of names',
      roleFile: '{"preloadTools": ["ask_round", "read_board"]}',
      preloadTools: ['ask_round', 'read_board'],
      logged: [],
    },
    {
      given: 'a name that is no list',
      roleFile: '{"preloadTools": "ask_round"}',
      preloadTools: [],
      logged: [expect.stringMatching(/^\/roles\/worker\/role\.json ignored/)],
    },
    {
      given: 'malformed JSON',
      roleFile: '{"preloadTools": [',
      preloadTools: [],
      logged: [expect.stringMatching(/^\/roles\/worker\/role\.json ignored/)],
    },
  ])(
    'list_RoleFileHolds$given_PreloadToolsRead',
    async ({ roleFile, isUnreadable, preloadTools, logged }) => {
      const files = createMemoryFiles();
      await files.write('/roles/worker/rules.md', 'Work.\n');
      if (roleFile !== null) {
        await files.write('/roles/worker/role.json', roleFile);
      }

      const readable: Pick<Files, 'list' | 'stat' | 'read'> =
        isUnreadable === true
          ? {
              ...files,
              read: (path) =>
                path === '/roles/worker/role.json'
                  ? Promise.reject(new Error('EACCES: permission denied'))
                  : files.read(path),
            }
          : files;

      const run = await refreshedCatalog(readable, {
        rolesFolder: '/roles',
        defaultRole: 'worker',
      });

      expect(run.catalog.list()).toEqual([{ name: 'worker', preloadTools }]);
      expect(run.logged).toEqual(logged);
    },
  );

  it('refresh_OneRoleUnreadable_LogsAndSkipsThatRole', async () => {
    const files = await rolesFolderFiles();
    const failing: Pick<Files, 'list' | 'stat' | 'read'> = {
      ...files,
      stat: (path) =>
        path === '/roles/worker'
          ? Promise.reject(new Error('EACCES: permission denied'))
          : files.stat(path),
    };

    const run = await refreshedCatalog(failing, {
      rolesFolder: '/roles',
      defaultRole: 'manager',
    });

    expect(run.catalog.list()).toEqual([MANAGER, REVIEWER]);
    expect(run.logged).toEqual([
      expect.stringMatching(/^role worker not read from \/roles: .*EACCES/),
    ]);
  });

  it('refresh_DefaultRoleMissingAtEachRefresh_LogsOnce', async () => {
    const run = await refreshedCatalog(await rolesFolderFiles(), {
      rolesFolder: '/roles',
      defaultRole: 'boss',
    });

    await run.catalog.refresh();

    expect(run.logged).toEqual(['defaultRole boss not found in /roles']);
  });

  it('refresh_OvertakenByANewerRefresh_WaitsForItsRead', async () => {
    const files = await rolesFolderFiles();
    const releases: (() => void)[] = [];
    const holding: Pick<Files, 'list' | 'stat' | 'read'> = {
      ...files,
      list: (folder) =>
        new Promise((resolve) => {
          releases.push(() => resolve(files.list(folder)));
        }),
    };
    const catalog = createRoleCatalog({
      files: holding,
      paths: posixPaths,
      homeDir: HOME,
      settings: () => ({ rolesFolder: '/roles', defaultRole: 'worker' }),
      log: () => undefined,
    });
    let isFirstDone = false;
    const first = catalog.refresh().then(() => {
      isFirstDone = true;
    });
    const second = catalog.refresh();

    releases[0]();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const isDoneBeforeTheNewestRead = isFirstDone;
    releases[1]();
    await first;

    expect(isDoneBeforeTheNewestRead).toBe(false);
    expect(catalog.list()).toEqual([MANAGER, REVIEWER, WORKER]);
    await second;
  });
});
