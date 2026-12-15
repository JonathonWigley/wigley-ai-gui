import { describe, expect, it } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { readExtraFolders } from './extra-folders';

const HOME = '/home/u';
const PROJECT = '/home/u/ai';

// Reads `PROJECT`'s extra folders with `files` (path to text) written first.
async function readWith(files: Record<string, string>) {
  const memory = createMemoryFiles();
  for (const [path, text] of Object.entries(files)) {
    await memory.write(path, text);
  }
  const logged: string[] = [];
  const folders = await readExtraFolders(
    {
      files: memory,
      paths: posixPaths,
      homeDir: HOME,
      log: (_source, message) => logged.push(message),
    },
    PROJECT,
  );
  return { folders, logged };
}

function grants(...folders: string[]): string {
  return JSON.stringify({ permissions: { additionalDirectories: folders } });
}

describe('readExtraFolders', () => {
  it('readExtraFolders_ReadsSharedThenLocalSettings_ResolvingTildeAndRelative', async () => {
    const { folders, logged } = await readWith({
      [`${PROJECT}/.claude/settings.json`]: grants('/srv/shared/'),
      [`${PROJECT}/.claude/settings.local.json`]: grants('~/app', '../tools'),
    });
    expect(folders).toEqual(['/srv/shared', '/home/u/app', '/home/u/tools']);
    expect(logged).toEqual([]);
  });

  it.each([
    ['no settings files', {}, []],
    [
      'settings without permissions',
      { [`${PROJECT}/.claude/settings.json`]: '{"env":{}}' },
      [],
    ],
    [
      'a non-string entry',
      {
        [`${PROJECT}/.claude/settings.json`]:
          '{"permissions":{"additionalDirectories":[3,"/a"]}}',
      },
      ['/a'],
    ],
  ])(
    'readExtraFolders_%s_HoldsOnlyTheStringEntries',
    async (_name, files, expected) => {
      const { folders, logged } = await readWith(files);
      expect(folders).toEqual(expected);
      expect(logged).toEqual([]);
    },
  );

  it('readExtraFolders_FileUnreadable_LogsItsPathAndReadsTheOther', async () => {
    const memory = createMemoryFiles();
    await memory.write(`${PROJECT}/.claude/settings.local.json`, grants('/a'));
    const shared = `${PROJECT}/.claude/settings.json`;
    const logged: string[] = [];
    const folders = await readExtraFolders(
      {
        files: {
          ...memory,
          read: (path) =>
            path === shared
              ? Promise.reject(new Error('EACCES'))
              : memory.read(path),
        },
        paths: posixPaths,
        homeDir: HOME,
        log: (_source, message) => logged.push(message),
      },
      PROJECT,
    );
    expect(folders).toEqual(['/a']);
    expect(logged).toEqual([`extra folders not read from ${shared}: EACCES`]);
  });

  it('readExtraFolders_FileNotJson_LogsAndReadsTheOther', async () => {
    const { folders, logged } = await readWith({
      [`${PROJECT}/.claude/settings.json`]: '{not json',
      [`${PROJECT}/.claude/settings.local.json`]: grants('/a'),
    });
    expect(folders).toEqual(['/a']);
    expect(logged).toEqual([
      `extra folders not read: ${PROJECT}/.claude/settings.json is not JSON`,
    ]);
  });
});
