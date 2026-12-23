import type { Files } from '../../../contracts/files';
import type { Git } from '../../../contracts/git';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import { errorText } from '../../../shared/error-text';

export interface PlanFolders {
  matching(
    reported: string,
    folders: readonly string[],
  ): Promise<ReadonlySet<string>>;
}

interface PlanFolderDeps {
  git: Pick<Git, 'topLevel' | 'commonDir'>;
  files: Pick<Files, 'realPath' | 'stat'>;
  paths: Paths;
  log: PluginLog;
}

interface Placed {
  readonly anchor: string;
  readonly path: string;
  readonly exists: boolean;
}

interface Checkout {
  readonly top: string;
  readonly below: readonly string[];
  readonly commonDir: string;
}

interface Reported {
  readonly path: string;
  readonly checkout: Checkout | null;
}

export function createPlanFolders(deps: PlanFolderDeps): PlanFolders {
  return {
    async matching(reported, folders) {
      let source: Reported;
      try {
        const placed = await place(reported, deps);
        source = {
          path: placed.path,
          checkout: await checkoutOf(placed, deps),
        };
      } catch (error) {
        deps.log(`plan folder not matched: ${reported}: ${errorText(error)}`);
        return new Set();
      }
      const matches = await Promise.all(
        folders.map(async (folder) => {
          try {
            return await isSamePlan(source, folder, deps);
          } catch (error) {
            deps.log(`plan folder not judged: ${folder}: ${errorText(error)}`);
            return false;
          }
        }),
      );
      return new Set(folders.filter((_, index) => matches[index]));
    },
  };
}

async function isSamePlan(
  reported: Reported,
  folder: string,
  deps: PlanFolderDeps,
): Promise<boolean> {
  const { paths } = deps;
  const card = await place(folder, deps);
  if (paths.samePath(card.path, reported.path)) {
    return true;
  }
  if (reported.checkout === null) {
    return false;
  }
  const { below, commonDir } = reported.checkout;
  const isGoneWithSameEnd =
    !card.exists && below.length >= 2 && endsWith(card.path, below, paths);
  if (isGoneWithSameEnd) {
    return true;
  }
  const checkout = await checkoutOf(card, deps);
  return (
    checkout !== null &&
    paths.samePath(checkout.commonDir, commonDir) &&
    paths.samePath(paths.join(checkout.top, ...below), card.path)
  );
}

async function place(folder: string, deps: PlanFolderDeps): Promise<Placed> {
  const { files, paths } = deps;
  const rest: string[] = [];
  let anchor = folder;
  while (!(await files.stat(anchor))?.isFolder) {
    const parent = paths.parent(anchor);
    if (parent === anchor) {
      break;
    }
    rest.unshift(paths.base(anchor));
    anchor = parent;
  }
  return {
    anchor,
    path: paths.join(await files.realPath(anchor), ...rest),
    exists: rest.length === 0,
  };
}

async function checkoutOf(
  placed: Placed,
  deps: PlanFolderDeps,
): Promise<Checkout | null> {
  const { git, files, paths } = deps;
  const top = await git.topLevel(placed.anchor);
  if (top === null) {
    return null;
  }
  const realTop = await files.realPath(top);
  const below = paths.segmentsBelow(placed.path, realTop);
  if (below === null) {
    return null;
  }
  return {
    top: realTop,
    below,
    commonDir: await files.realPath(await git.commonDir(top)),
  };
}

function endsWith(
  path: string,
  segments: readonly string[],
  paths: Paths,
): boolean {
  let above = path;
  for (let step = 0; step < segments.length; step++) {
    above = paths.parent(above);
  }
  return paths.samePath(paths.join(above, ...segments), path);
}
