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
      parsed: { description: 'Builds things.', body: 'Rule one.\n\nRule two.' },
    },
    {
      text: 'frontmatter only',
      file: '---\ndescription: Builds things.\n---\n',
      parsed: { description: 'Builds things.', body: null },
    },
    {
      text: 'a double-quoted description',
      file: '---\ndescription: "Runs: workers"\n---\nRule.',
      parsed: { description: 'Runs: workers', body: 'Rule.' },
    },
    {
      text: 'a single-quoted description',
      file: "---\ndescription: 'Runs workers'\n---\nRule.",
      parsed: { description: 'Runs workers', body: 'Rule.' },
    },
    {
      text: 'CRLF line ends',
      file: '---\r\ndescription: Builds.\r\n---\r\nRule one.\r\nRule two.\r\n',
      parsed: { description: 'Builds.', body: 'Rule one.\nRule two.' },
    },
    {
      text: 'no frontmatter',
      file: '\nRule one.\n',
      parsed: { description: null, body: 'Rule one.' },
    },
    {
      text: 'an unclosed frontmatter block',
      file: '---\ndescription: Builds.\nRule one.',
      parsed: {
        description: null,
        body: '---\ndescription: Builds.\nRule one.',
      },
    },
    {
      text: 'an empty description',
      file: '---\ndescription:\n---\nRule.',
      parsed: { description: null, body: 'Rule.' },
    },
    {
      text: 'an empty quoted description',
      file: '---\ndescription: ""\n---\nRule.',
      parsed: { description: null, body: 'Rule.' },
    },
  ])('parseRulesFile_$text', ({ file, parsed }) => {
    expect(parseRulesFile(file)).toEqual(parsed);
  });
});

// `/roles` holding `worker` and `manager` with descriptions, `reviewer` with
// no rules.md, a dot folder and a loose file, made out of name order.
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

const WORKER = { name: 'worker', description: 'Builds.' };
const MANAGER = { name: 'manager', description: 'Runs.' };
const REVIEWER = { name: 'reviewer', description: null };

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
});
