import { describe, expect, it } from 'vitest';
import type { Files } from '../contracts/files';
import { createMemoryFiles } from './memory-files';
import { MAX_PAGE_BYTES, readPageFile } from './page-file';
import { posixPaths } from './paths/posix-paths';

// Two bytes in UTF-8, so a count of characters reads as half the size.
const WIDE = 'é';

async function pageFiles(): Promise<Files> {
  const files = createMemoryFiles();
  await files.write('/home/me/pages/a.html', '<p>a</p>');
  await files.write('/work/limit.html', WIDE.repeat(MAX_PAGE_BYTES / 2));
  await files.write('/work/over.html', `${WIDE.repeat(MAX_PAGE_BYTES / 2)}x`);
  await files.write('/work/secret.key', 'secret');
  await files.write('/work/utf-16.html', '<\0p\0>\0');
  await files.write('//server/share/b.html', '<p>b</p>');
  await files.makeFolder('/work/folder.html');
  const links: Record<string, string> = {
    '/work/link.html': '/home/me/pages/a.html',
    '/work/sly.html': '/work/secret.key',
    '/drive/b.html': '//server/share/b.html',
  };
  return {
    ...files,
    realPath: (path) => files.realPath(links[path] ?? path),
  };
}

describe('readPageFile', () => {
  it.each([
    { path: '~/pages/a.html', read: { html: '<p>a</p>' } },
    { path: '/work/link.html', read: { html: '<p>a</p>' } },
    { path: '/drive/b.html', read: { html: '<p>b</p>' } },
    {
      path: '/work/limit.html',
      read: { html: WIDE.repeat(MAX_PAGE_BYTES / 2) },
    },
    { path: '/work/over.html', read: { problem: expect.any(String) } },
    { path: '/work/sly.html', read: { problem: expect.any(String) } },
    { path: '/work/utf-16.html', read: { problem: expect.any(String) } },
    { path: '/work/secret.key', read: { problem: expect.any(String) } },
    { path: 'pages/a.html', read: { problem: expect.any(String) } },
    { path: '/work/folder.html', read: { problem: expect.any(String) } },
    { path: '/work/gone.html', read: { problem: 'no such file' } },
  ])('reads $path only when it is a page', async ({ path, read }) => {
    const files = await pageFiles();

    const deps = { files, paths: posixPaths, homeDir: '/home/me' };

    expect(await readPageFile(deps, path)).toEqual(read);
  });

  it('says why a file it may not open cannot be read', async () => {
    const files = await pageFiles();
    files.readStart = () => Promise.reject(new Error('EACCES'));

    const deps = { files, paths: posixPaths, homeDir: '/home/me' };

    expect(await readPageFile(deps, '~/pages/a.html')).toEqual({
      problem: expect.stringContaining('EACCES'),
    });
  });
});
