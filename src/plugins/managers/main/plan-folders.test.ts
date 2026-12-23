import { describe, expect, it, vi } from 'vitest';
import type { Files } from '../../../contracts/files';
import type { Git } from '../../../contracts/git';
import type { PluginLog } from '../../../contracts/log';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { createPlanFolders } from './plan-folders';

const PLAN = 'docs/features/x/plan-a';
const OTHER_PLAN = 'docs/features/x/plan-b';

const COMMON_DIRS = new Map([
  ['/r', '/r/.git'],
  ['/w1', '/r/.git'],
  ['/w2', '/r/.git'],
  ['/second', '/second/.git'],
]);

const LINK = '/link';

function unlinked(path: string): string {
  return path.startsWith(`${LINK}/`) ? path.slice(LINK.length) : path;
}

async function setUp(options: { failsUnder?: string } = {}) {
  const memory = createMemoryFiles();
  for (const path of [
    '/r/.git/HEAD',
    '/second/.git/HEAD',
    `/r/${PLAN}/plan.md`,
    `/r/${OTHER_PLAN}/plan.md`,
    '/r/plan-a/plan.md',
    `/w1/${PLAN}/plan.md`,
    `/w1/${OTHER_PLAN}/plan.md`,
    '/w1/plan-a/plan.md',
    '/w2/README.md',
    `/second/${PLAN}/plan.md`,
    '/o/plan-a/plan.md',
  ]) {
    await memory.write(path, '');
  }
  const git = {
    topLevel: vi.fn<Git['topLevel']>(async (folder) => {
      if (options.failsUnder !== undefined) {
        if (posixPaths.isInside(folder, options.failsUnder)) {
          throw new Error('git cannot start');
        }
      }
      const tops = [...COMMON_DIRS.keys()];
      return tops.find((top) => posixPaths.isInside(folder, top)) ?? null;
    }),
    commonDir: vi.fn<Git['commonDir']>(async (top) => {
      const commonDir = COMMON_DIRS.get(top);
      if (commonDir === undefined) {
        throw new Error(`no clone at ${top}`);
      }
      return commonDir;
    }),
  };
  const files: Pick<Files, 'realPath' | 'stat'> = {
    stat: (path) => memory.stat(unlinked(path)),
    realPath: (path) => memory.realPath(unlinked(path)),
  };
  const log = vi.fn<PluginLog>();
  const planFolders = createPlanFolders({
    git,
    files,
    paths: posixPaths,
    log,
  });
  return { planFolders, log };
}

describe('matching', () => {
  it.each([
    {
      name: 'the same folder',
      reported: `/r/${PLAN}`,
      folder: `/r/${PLAN}`,
      matches: true,
    },
    {
      name: 'a symlinked spelling outside any clone',
      reported: '/o/plan-a',
      folder: `${LINK}/o/plan-a`,
      matches: true,
    },
    {
      name: 'a worktree of the same clone',
      reported: `/r/${PLAN}`,
      folder: `/w1/${PLAN}`,
      matches: true,
    },
    {
      name: 'another plan in a worktree',
      reported: `/r/${PLAN}`,
      folder: `/w1/${OTHER_PLAN}`,
      matches: false,
    },
    {
      name: "a plan at a worktree's top",
      reported: '/r/plan-a',
      folder: '/w1/plan-a',
      matches: true,
    },
    {
      name: 'a removed worktree outside any clone',
      reported: `/r/${PLAN}`,
      folder: `/w/gone/${PLAN}`,
      matches: true,
    },
    {
      name: 'a removed worktree inside the clone',
      reported: `/r/${PLAN}`,
      folder: `/r/.worktrees/gone/${PLAN}`,
      matches: true,
    },
    {
      name: 'a reported folder deleted from its worktree',
      reported: `/w2/${PLAN}`,
      folder: `/r/${PLAN}`,
      matches: true,
    },
    {
      name: 'another plan in a removed worktree',
      reported: `/r/${PLAN}`,
      folder: `/w/gone/${OTHER_PLAN}`,
      matches: false,
    },
    {
      name: "a removed worktree's plan at its top",
      reported: '/r/plan-a',
      folder: '/w/gone/plan-a',
      matches: false,
    },
    {
      name: 'a second clone holding the same folder',
      reported: `/r/${PLAN}`,
      folder: `/second/${PLAN}`,
      matches: false,
    },
    {
      name: 'a gone folder against a reported folder outside any clone',
      reported: '/o/plan-a',
      folder: '/w/gone/o/plan-a',
      matches: false,
    },
  ])('$name', async ({ reported, folder, matches }) => {
    const { planFolders, log } = await setUp();

    const matched = await planFolders.matching(reported, [folder]);

    expect([...matched]).toEqual(matches ? [folder] : []);
    expect(log).not.toHaveBeenCalled();
  });

  it('judges the other folders when git fails for one, and logs it', async () => {
    const { planFolders, log } = await setUp({ failsUnder: '/second' });
    const folders = [`/w1/${PLAN}`, `/second/${PLAN}`, `/r/${PLAN}`];

    const matched = await planFolders.matching(`/r/${PLAN}`, folders);

    expect([...matched]).toEqual([`/w1/${PLAN}`, `/r/${PLAN}`]);
    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(`/second/${PLAN}`),
    );
  });

  it('matches nothing and logs when git fails for the reported folder', async () => {
    const { planFolders, log } = await setUp({ failsUnder: '/r' });

    const matched = await planFolders.matching(`/r/${PLAN}`, [`/r/${PLAN}`]);

    expect([...matched]).toEqual([]);
    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(`/r/${PLAN}`),
    );
  });
});
