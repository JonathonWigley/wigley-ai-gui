import { createHash } from 'node:crypto';
import type { PagePictures } from '../../contracts/agent-forms';
import type { Files } from '../../contracts/files';
import { pagePathsIn } from '../page-block';
import { type PageFileDeps, readPageFile } from '../page-file';
import { FORM_PAGES_FOLDER, type SavedFormPages } from './form-store';

// Copies every page file the html blocks in `args` name into the
// `FORM_PAGES_FOLDER` of the saved-form folder `dir`, each copy named by its
// content, and returns the copies by the path as written. Rejects with one
// error naming every page that cannot be shown, copying none.
export type KeepFormPages = (args: unknown) => Promise<SavedFormPages>;

// Takes the pictures the live pages in a form's args count through. `needs`
// is false when `take` would take none; `take` draws a page file from its copy
// in `copies` and rejects with an error naming every page that cannot count.
// Both read the args as sent, as a held form shows them.
export interface TakePagePictures {
  needs(args: unknown): boolean;
  take(args: unknown, copies: SavedFormPages): Promise<PagePictures>;
}

export function createFormPages(
  deps: Omit<PageFileDeps, 'files'> & {
    files: PageFileDeps['files'] & Pick<Files, 'write'>;
    dir: string;
  },
): KeepFormPages {
  const { files, paths, dir } = deps;
  return async (args) => {
    const problems: string[] = [];
    const htmlByPath = new Map<string, string>();
    for (const path of pagePathsIn(args)) {
      const read = await readPageFile(deps, path);
      if ('html' in read) {
        htmlByPath.set(path, read.html);
      } else {
        problems.push(`${path}: ${read.problem}`);
      }
    }
    if (problems.length > 0) {
      throw new Error(
        `Nothing was opened: an html block names a page that cannot be shown. ` +
          `Fix its path or write the file, then send again; a form sent before ` +
          `keeps its copy, so collect its answers instead. ${problems.join('; ')}.`,
      );
    }
    const pages: Record<string, string> = {};
    for (const [path, html] of htmlByPath) {
      const name = createHash('sha256').update(html).digest('hex');
      const copy = paths.join(dir, FORM_PAGES_FOLDER, `${name}.html`);
      await files.write(copy, html);
      pages[path] = copy;
    }
    return pages;
  };
}
