import { describe, expect, it } from 'vitest';
import type { Paths } from '../../../contracts/paths';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { windowsPaths } from '../../../shared/paths/windows-paths';
import type { ChatProject, PoolProvider, ProjectSetting } from '../contract';
import {
  createPoolProviders,
  extraFolderOwner,
  projectOf,
  readProjects,
} from './projects';

function read(raw: readonly ProjectSetting[]) {
  const logged: string[] = [];
  const projects = readProjects(raw, (line) => logged.push(line));
  return { projects, logged };
}

describe('readProjects', () => {
  it.each<{
    name: string;
    raw: ProjectSetting[];
    expected: ChatProject[];
    skipped: number[];
  }>([
    {
      name: 'a folder project keeps ~ and takes a null profile',
      raw: [{ name: 'Wigley AI Dev', folder: '~/Documents/ai-dev' }],
      expected: [
        {
          kind: 'folder',
          name: 'Wigley AI Dev',
          folder: '~/Documents/ai-dev',
          profile: null,
        },
      ],
      skipped: [],
    },
    {
      name: 'a hand-written null profile and pool count as absent',
      raw: [
        { name: 'A', folder: '/a', profile: null, pool: null },
      ] as unknown as ProjectSetting[],
      expected: [{ kind: 'folder', name: 'A', folder: '/a', profile: null }],
      skipped: [],
    },
    {
      name: 'a pool project keeps its profile',
      raw: [{ name: 'New Games', pool: 'ngp', profile: 'work' }],
      expected: [
        { kind: 'pool', name: 'New Games', pool: 'ngp', profile: 'work' },
      ],
      skipped: [],
    },
    {
      name: 'a key no project reads is ignored',
      raw: [
        { name: 'New Games', pool: 'ngp', pinnedBranches: ['main'] },
      ] as unknown as ProjectSetting[],
      expected: [
        { kind: 'pool', name: 'New Games', pool: 'ngp', profile: null },
      ],
      skipped: [],
    },
    {
      name: 'neither folder nor pool',
      raw: [{ name: 'A' }],
      expected: [],
      skipped: [0],
    },
    {
      name: 'both folder and pool',
      raw: [{ name: 'A', folder: '/a', pool: 'p' }],
      expected: [],
      skipped: [0],
    },
    {
      name: 'a name an earlier entry took, the first kept',
      raw: [
        { name: 'A', folder: '/a' },
        { name: 'A', pool: 'p' },
      ],
      expected: [{ kind: 'folder', name: 'A', folder: '/a', profile: null }],
      skipped: [1],
    },
    {
      name: 'a name only a skipped entry held is free',
      raw: [{ name: 'A' }, { name: 'A', folder: '/a' }],
      expected: [{ kind: 'folder', name: 'A', folder: '/a', profile: null }],
      skipped: [0],
    },
    {
      name: 'a non-object entry',
      raw: ['New Games'] as unknown as ProjectSetting[],
      expected: [],
      skipped: [0],
    },
    {
      name: 'a missing or empty name',
      raw: [{ folder: '/a' }, { name: '', folder: '/b' }] as ProjectSetting[],
      expected: [],
      skipped: [0, 1],
    },
    {
      name: 'a folder, pool or profile of the wrong kind',
      raw: [
        { name: 'A', folder: 3 },
        { name: 'B', pool: '' },
        { name: 'C', folder: '/c', profile: true },
        { name: 'D', pool: 'p', profile: '' },
      ] as unknown as ProjectSetting[],
      expected: [],
      skipped: [0, 1, 2, 3],
    },
    {
      name: 'a skipped entry leaves the rest in order',
      raw: [
        { name: 'A', folder: '/a' },
        { name: 'Bad' },
        { name: 'C', pool: 'p' },
      ],
      expected: [
        { kind: 'folder', name: 'A', folder: '/a', profile: null },
        { kind: 'pool', name: 'C', pool: 'p', profile: null },
      ],
      skipped: [1],
    },
  ])(
    'readProjects_KeepsOrSkipsEachEntry: $name',
    ({ raw, expected, skipped }) => {
      const { projects, logged } = read(raw);

      expect(projects).toEqual(expected);
      expect(logged).toEqual(
        skipped.map((index) =>
          expect.stringMatching(new RegExp('^projects\\[' + index + '\\] ')),
        ),
      );
    },
  );

  it('readProjects_LogLine_NamesTheEntry', () => {
    const { logged } = read([
      { name: 'New Games', folder: '/a', pool: 'p' },
      { folder: '/b' } as ProjectSetting,
    ]);

    expect(logged).toEqual([
      expect.stringMatching(/^projects\[0\] "New Games" skipped: /),
      expect.stringMatching(/^projects\[1\] unnamed skipped: /),
    ]);
  });
});

describe('projectOf', () => {
  const WIGLEY: ChatProject = {
    kind: 'folder',
    name: 'Wigley AI Dev',
    folder: '~/Documents/ai-dev',
    profile: null,
  };
  const NEW_GAMES: ChatProject = {
    kind: 'pool',
    name: 'New Games',
    pool: 'ngp',
    profile: 'work',
  };
  const DEV: ChatProject = {
    kind: 'folder',
    name: 'Dev',
    folder: '~/dev',
    profile: null,
  };
  const poolFolders = (pool: string) =>
    pool === 'ngp' ? ['/Users/u/dev/ngp', '/Users/u/dev/ngp-2'] : [];

  it.each<{
    name: string;
    folder: string;
    projects?: ChatProject[];
    paths?: Paths;
    homeDir?: string;
    expected: string | null;
  }>([
    {
      name: "the folder project's folder",
      folder: '/Users/u/Documents/ai-dev',
      expected: 'Wigley AI Dev',
    },
    {
      name: "below the folder project's folder",
      folder: '/Users/u/Documents/ai-dev/wigley-ai-gui/.worktrees/x',
      expected: 'Wigley AI Dev',
    },
    {
      name: "a sibling sharing the folder's prefix",
      folder: '/Users/u/Documents/ai-development',
      expected: null,
    },
    {
      name: 'a pool clone other than the first',
      folder: '/Users/u/dev/ngp-2',
      expected: 'New Games',
    },
    {
      name: 'below a pool clone',
      folder: '/Users/u/dev/ngp/Assets',
      expected: 'New Games',
    },
    {
      name: "the clones' parent folder",
      folder: '/Users/u/dev',
      expected: null,
    },
    {
      name: 'a pool the provider does not know',
      folder: '/Users/u/dev/ngp',
      projects: [{ kind: 'pool', name: 'Other', pool: 'other', profile: null }],
      expected: null,
    },
    {
      name: 'the first of two covering projects wins',
      folder: '/Users/u/dev/ngp',
      projects: [DEV, NEW_GAMES],
      expected: 'Dev',
    },
    {
      name: 'settings order decides, not depth',
      folder: '/Users/u/dev/ngp',
      projects: [NEW_GAMES, DEV],
      expected: 'New Games',
    },
    {
      name: "compared as the OS's paths compare",
      folder: 'c:\\users\\u\\documents\\ai-dev\\x',
      paths: windowsPaths,
      homeDir: 'C:\\Users\\u',
      expected: 'Wigley AI Dev',
    },
  ])(
    'projectOf_FindsTheCoveringProject: $name',
    ({ folder, projects, paths, homeDir, expected }) => {
      const found = projectOf(
        folder,
        projects ?? [WIGLEY, NEW_GAMES],
        poolFolders,
        homeDir ?? '/Users/u',
        paths ?? posixPaths,
      );

      expect(found?.name ?? null).toBe(expected);
    },
  );
});

describe('extraFolderOwner', () => {
  const AI: ChatProject = {
    kind: 'folder',
    name: 'Wigley AI Dev',
    folder: '~/Documents/ai',
    profile: null,
  };
  const NEW_GAMES: ChatProject = {
    kind: 'pool',
    name: 'New Games',
    pool: 'ngp',
    profile: 'work',
  };
  const TOOLS: ChatProject = {
    kind: 'folder',
    name: 'Tools',
    folder: '/Users/u/tools',
    profile: null,
  };
  const poolFolders = (pool: string) =>
    pool === 'ngp' ? ['/Users/u/dev/ngp', '/Users/u/dev/ngp-2'] : [];
  // Each root's extra folders: the app clone beside `ai`, a scratch folder
  // beside the second clone, and the tools project from `ai` too.
  const EXTRAS: Record<string, string[]> = {
    '/Users/u/Documents/ai': ['/Users/u/Documents/app', '/Users/u/tools'],
    '/Users/u/dev/ngp-2': ['/Users/u/scratch'],
  };

  it.each<{ name: string; folder: string; expected: string | null }>([
    {
      name: "a folder project's extra folder",
      folder: '/Users/u/Documents/app',
      expected: 'Wigley AI Dev',
    },
    {
      name: 'below an extra folder',
      folder: '/Users/u/Documents/app/src',
      expected: 'Wigley AI Dev',
    },
    {
      name: "a pool clone's extra folder",
      folder: '/Users/u/scratch',
      expected: 'New Games',
    },
    {
      name: 'an extra folder that is a project of its own',
      folder: '/Users/u/tools',
      expected: null,
    },
    {
      name: 'a project folder',
      folder: '/Users/u/Documents/ai',
      expected: null,
    },
    {
      name: 'a folder no project knows',
      folder: '/Users/u/elsewhere',
      expected: null,
    },
  ])(
    'extraFolderOwner_FindsTheOwningProject: $name',
    async ({ folder, expected }) => {
      const found = await extraFolderOwner(
        folder,
        [AI, NEW_GAMES, TOOLS],
        poolFolders,
        '/Users/u',
        posixPaths,
        async (_project, root) => EXTRAS[root] ?? [],
      );

      expect(found?.name ?? null).toBe(expected);
    },
  );

  it('extraFolderOwner_StopsAskingOnceAnOwnerIsFound', async () => {
    const asked: string[] = [];
    await extraFolderOwner(
      '/Users/u/Documents/app',
      [AI, NEW_GAMES],
      poolFolders,
      '/Users/u',
      posixPaths,
      async (_project, root) => {
        asked.push(root);
        return EXTRAS[root] ?? [];
      },
    );

    expect(asked).toEqual(['/Users/u/Documents/ai']);
  });
});

describe('createPoolProviders', () => {
  type Step = 'add A' | 'add B' | 'dispose A' | 'dispose B';

  it.each<{ name: string; steps: Step[]; current: 'A' | 'B' | null }>([
    { name: 'none registered', steps: [], current: null },
    { name: 'the newer of two', steps: ['add A', 'add B'], current: 'B' },
    {
      name: 'the older after the newer disposes',
      steps: ['add A', 'add B', 'dispose B'],
      current: 'A',
    },
    {
      name: 'the newer after the older disposes',
      steps: ['add A', 'add B', 'dispose A'],
      current: 'B',
    },
    {
      name: 'none after every one disposes',
      steps: ['add A', 'dispose A'],
      current: null,
    },
    {
      name: 'a second dispose removes nothing',
      steps: ['add A', 'dispose A', 'add B', 'dispose A'],
      current: 'B',
    },
  ])(
    'poolProviders_NewestStillRegisteredAnswers: $name',
    ({ steps, current }) => {
      const providers = { A: {} as PoolProvider, B: {} as PoolProvider };
      const registry = createPoolProviders();
      const handles: Partial<Record<'A' | 'B', { dispose(): void }>> = {};
      for (const step of steps) {
        const [verb, which] = step.split(' ') as ['add' | 'dispose', 'A' | 'B'];
        if (verb === 'add') {
          handles[which] = registry.add(providers[which]);
        } else {
          handles[which]?.dispose();
        }
      }

      expect(registry.current()).toBe(
        current === null ? null : providers[current],
      );
    },
  );
});
