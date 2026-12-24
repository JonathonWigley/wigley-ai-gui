import { type Files, isMissingFile } from '../contracts/files';
import type { PageRead } from '../contracts/page-file';
import type { Paths } from '../contracts/paths';
import { errorText } from './error-text';
import { isPageFile, pagePathOf } from './page-block';

// The largest page file the app reads.
export const MAX_PAGE_BYTES = 5 * 1024 * 1024;

export interface PageFileDeps {
  files: Pick<Files, 'realPath' | 'stat' | 'readStart'>;
  paths: Paths;
  homeDir: string;
}

// Reads the page file an html block names by `path`, `~` standing for the
// home. The one place the app opens such a file: `path` is text an agent or a
// document wrote, so only an html file by its full path is read, a link only
// when it leads to one, and at most MAX_PAGE_BYTES. Never rejects.
export async function readPageFile(
  { files, paths, homeDir }: PageFileDeps,
  path: string,
): Promise<PageRead> {
  const file = paths.expandTilde(path, homeDir);
  if (pagePathOf(file) === null || !paths.isAbsolute(file)) {
    return { problem: 'not the full path of an html file' };
  }
  try {
    const real = await files.realPath(file);
    // By its ending alone: a mapped Windows drive's real path is a network one.
    if (!isPageFile(real)) {
      return { problem: 'a link to a file that is not html' };
    }
    const found = await files.stat(real);
    if (found?.isFolder) {
      return { problem: 'a folder, not a file' };
    }
    // Four bytes past the limit, so a character cut at the end still leaves
    // more than the limit.
    const html = await files.readStart(real, MAX_PAGE_BYTES + 4);
    // UTF-16 text, which Windows tools write, holds zero bytes.
    if (html.includes('\0')) {
      return { problem: 'not saved as UTF-8 text' };
    }
    return new TextEncoder().encode(html).length > MAX_PAGE_BYTES
      ? { problem: 'larger than 5 MB' }
      : { html };
  } catch (error) {
    return {
      problem: isMissingFile(error)
        ? 'no such file'
        : `cannot be read (${errorText(error)})`,
    };
  }
}
