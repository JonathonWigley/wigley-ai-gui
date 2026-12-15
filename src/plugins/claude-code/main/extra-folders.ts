import { type Files, readIfPresent } from '../../../contracts/files';
import type { Log } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import { errorText } from '../../../shared/error-text';
import { asJson, parsed, stringItems } from './json-fields';

// The project's own settings files, shared then local, in `.claude` under the
// project folder. The profile's user-wide `settings.json` is not one: its extra
// folders belong to every project, not to this one.
const PROJECT_SETTINGS_FILES = ['settings.json', 'settings.local.json'];

// The extra working folders `projectDir`'s own settings files grant through
// `permissions.additionalDirectories`, in file order, normalized: a `~` entry
// expands against `homeDir`, a relative one joins onto `projectDir`. A missing
// file holds none; a file that cannot be read or is not JSON holds none and
// logs a line. Never rejects.
export async function readExtraFolders(
  deps: { files: Files; paths: Paths; homeDir: string; log: Log },
  projectDir: string,
): Promise<string[]> {
  const folders: string[] = [];
  for (const name of PROJECT_SETTINGS_FILES) {
    const path = deps.paths.join(projectDir, '.claude', name);
    let text: string | null;
    try {
      text = await readIfPresent(deps.files, path);
    } catch (error) {
      deps.log(
        'claude',
        `extra folders not read from ${path}: ${errorText(error)}`,
      );
      continue;
    }
    if (text === null) {
      continue;
    }
    const json = parsed(text);
    if (!json.ok) {
      deps.log('claude', `extra folders not read: ${path} is not JSON`);
      continue;
    }
    const entries = stringItems(
      asJson(asJson(json.value).permissions).additionalDirectories,
    );
    for (const entry of entries) {
      const expanded = deps.paths.expandTilde(entry, deps.homeDir);
      folders.push(
        deps.paths.isAbsolute(expanded)
          ? deps.paths.normalize(expanded)
          : deps.paths.join(projectDir, expanded),
      );
    }
  }
  return folders;
}
