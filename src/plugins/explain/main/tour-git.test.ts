import { describe, expect, it } from 'vitest';
import type { Git } from '../../../contracts/git';
import type { TourStatusRequest } from '../contract';
import { sampleTour, tourLines, tourStatus } from './tour-git';

type Answer<T> = T | Error;

interface FakeGitOptions {
  // ref → sha; a ref missing here resolves to null.
  refs?: Record<string, string | undefined>;
  resolveError?: Error;
  branch?: string | null;
  diffStat?: Answer<{ files: number; added: number; removed: number } | null>;
  countCommits?: Answer<number | null>;
  fileAt?: Answer<string | null>;
}

// A `Git` holding only the members `tour-git.ts` reads; `calls` records each
// call as `<member> <args…>`.
function fakeGit(options: FakeGitOptions) {
  const calls: string[] = [];
  const answer = <T>(value: Answer<T>): Promise<T> =>
    value instanceof Error ? Promise.reject(value) : Promise.resolve(value);
  const git = {
    async currentBranch(folder: string) {
      calls.push(`currentBranch ${folder}`);
      return options.branch ?? null;
    },
    async resolveCommit(root: string, ref: string) {
      calls.push(`resolveCommit ${root} ${ref}`);
      if (options.resolveError !== undefined) {
        throw options.resolveError;
      }
      return options.refs?.[ref] ?? null;
    },
    diffStat(root: string, from: string, to: string) {
      calls.push(`diffStat ${root} ${from} ${to}`);
      return answer(options.diffStat ?? null);
    },
    countCommits(root: string, from: string, to: string) {
      calls.push(`countCommits ${root} ${from} ${to}`);
      return answer(options.countCommits ?? null);
    },
    fileAt(root: string, ref: string, path: string) {
      calls.push(`fileAt ${root} ${ref} ${path}`);
      return answer(options.fileAt ?? null);
    },
  };
  return { git: git as unknown as Git, calls };
}

const REQUEST: TourStatusRequest = {
  repo: '/r',
  branch: 'main',
  base: 'a1b2c3d',
  commit: '3f2a91c',
};
const SIZE = { files: 3, added: 10, removed: 2 };
const ALL_REFS = {
  '3f2a91c': 'c0ffee1',
  a1b2c3d: 'ba5e001',
  'refs/heads/main': '71b0001',
};
const NO_BRANCH_REFS = { '3f2a91c': 'c0ffee1', a1b2c3d: 'ba5e001' };

describe('tourStatus', () => {
  it.each([
    {
      name: 'tip equals commit',
      git: { refs: ALL_REFS, diffStat: SIZE, countCommits: 0 },
      status: { state: 'current', size: SIZE },
      sawBranchAndShas: true,
    },
    {
      name: 'branch two past',
      git: { refs: ALL_REFS, diffStat: SIZE, countCommits: 2 },
      status: { state: 'behind', commitsPast: 2, size: SIZE },
      sawBranchAndShas: true,
    },
    {
      name: 'commit unresolved',
      git: { refs: { a1b2c3d: 'ba5e001', 'refs/heads/main': '71b0001' } },
      status: { state: 'unreachable', reason: 'commit 3f2a91c is not in /r' },
    },
    {
      name: 'base unresolved',
      git: { refs: { '3f2a91c': 'c0ffee1', 'refs/heads/main': '71b0001' } },
      status: { state: 'unreachable', reason: 'base a1b2c3d is not in /r' },
    },
    {
      name: 'branch unresolved',
      git: { refs: NO_BRANCH_REFS, diffStat: SIZE },
      status: { state: 'no-branch', size: SIZE },
    },
    {
      name: 'resolveCommit rejects',
      git: { resolveError: new Error('not a git repository') },
      status: {
        state: 'unreachable',
        reason: 'git cannot read /r: not a git repository',
      },
    },
    {
      name: 'branch unresolved, diffStat null',
      git: { refs: NO_BRANCH_REFS, diffStat: null },
      status: { state: 'unreachable', reason: 'git cannot read /r' },
    },
    {
      name: 'branch resolved, diffStat null',
      git: { refs: ALL_REFS, diffStat: null, countCommits: 0 },
      status: { state: 'unreachable', reason: 'git cannot read /r' },
    },
    {
      name: 'countCommits null',
      git: { refs: ALL_REFS, diffStat: SIZE, countCommits: null },
      status: { state: 'unreachable', reason: 'git cannot read /r' },
    },
    {
      name: 'diffStat rejects',
      git: {
        refs: ALL_REFS,
        diffStat: new Error('bad object'),
        countCommits: 0,
      },
      status: {
        state: 'unreachable',
        reason: 'git cannot read /r: bad object',
      },
    },
    {
      name: 'countCommits rejects',
      git: {
        refs: ALL_REFS,
        diffStat: SIZE,
        countCommits: new Error('bad object'),
      },
      status: {
        state: 'unreachable',
        reason: 'git cannot read /r: bad object',
      },
    },
  ] satisfies {
    name: string;
    git: FakeGitOptions;
    status: unknown;
    sawBranchAndShas?: boolean;
  }[])('tourStatus_GitAnswers_ReturnsTheState: $name', async (row) => {
    const { git, calls } = fakeGit(row.git);

    expect(await tourStatus(git, REQUEST)).toEqual(row.status);

    if (row.sawBranchAndShas === true) {
      expect(calls).toContain('resolveCommit /r refs/heads/main');
      expect(calls).toContain('diffStat /r ba5e001 c0ffee1');
      expect(calls).toContain('countCommits /r c0ffee1 71b0001');
    }
  });
});

describe('tourLines', () => {
  const LINES = { repo: '/r', commit: '3f2a91c', path: 'src/a.ts' };

  it.each([
    { name: '2-3', start: 2, end: 3, git: {}, lines: ['b', 'c'] },
    {
      name: '3-9 cut to the last line',
      start: 3,
      end: 9,
      git: {},
      lines: ['c', 'd'],
    },
    { name: '1-1', start: 1, end: 1, git: {}, lines: ['a'] },
    { name: 'start past the last line', start: 7, end: 9, git: {}, lines: [] },
    {
      name: 'commit unresolved',
      start: 1,
      end: 2,
      git: { refs: {} },
      lines: null,
    },
    {
      name: 'fileAt null',
      start: 1,
      end: 2,
      git: { fileAt: null },
      lines: null,
    },
    {
      name: 'fileAt rejects',
      start: 1,
      end: 2,
      git: { fileAt: new Error('bad object') },
      lines: null,
    },
  ] satisfies {
    name: string;
    start: number;
    end: number;
    git: FakeGitOptions;
    lines: string[] | null;
  }[])('tourLines_FileText_CutsToTheRange: $name', async (row) => {
    const { git, calls } = fakeGit({
      refs: { '3f2a91c': 'c0ffee1' },
      fileAt: 'a\nb\nc\nd\n',
      ...row.git,
    });

    expect(
      await tourLines(git, { ...LINES, start: row.start, end: row.end }),
    ).toEqual(row.lines);

    const commitResolved = row.git.refs === undefined;
    expect(calls.some((call) => call.startsWith('fileAt'))).toBe(
      commitResolved,
    );
    if (commitResolved) {
      expect(calls).toContain('fileAt /r c0ffee1 src/a.ts');
    }
  });
});

describe('sampleTour', () => {
  const HEADS = { HEAD: 'he4d001', 'HEAD~3': 'ba5e003' };

  it.each([
    {
      name: 'no clone',
      cloneDir: null,
      git: { branch: 'main', refs: HEADS },
      tour: null,
    },
    {
      name: 'all resolve',
      cloneDir: '/app',
      git: { branch: 'main', refs: HEADS },
      tour: {
        repo: '/app',
        branch: 'main',
        base: 'ba5e003',
        commit: 'he4d001',
      },
    },
    {
      name: 'no branch',
      cloneDir: '/app',
      git: { branch: null, refs: HEADS },
      tour: null,
    },
    {
      name: 'HEAD~3 unresolved',
      cloneDir: '/app',
      git: { branch: 'main', refs: { HEAD: 'he4d001' } },
      tour: null,
    },
    {
      name: 'HEAD unresolved',
      cloneDir: '/app',
      git: { branch: 'main', refs: { 'HEAD~3': 'ba5e003' } },
      tour: null,
    },
    {
      name: 'resolveCommit rejects',
      cloneDir: '/app',
      git: { branch: 'main', resolveError: new Error('not a git repository') },
      tour: null,
    },
  ] satisfies {
    name: string;
    cloneDir: string | null;
    git: FakeGitOptions;
    tour: TourStatusRequest | null;
  }[])('sampleTour_Clone_StampsHeadOnItsBranch: $name', async (row) => {
    const { git } = fakeGit(row.git);

    expect(await sampleTour(git, row.cloneDir)).toEqual(row.tour);
  });
});
