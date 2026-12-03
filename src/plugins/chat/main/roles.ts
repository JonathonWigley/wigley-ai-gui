// The roles catalog: the role folders under chat's `rolesFolder` setting,
// read through `Files` at each `refresh()` and answered synchronously from the
// last one.
import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import { errorText } from '../../../shared/error-text';
import type { RoleEntry } from '../contract';

const RULES_FILE = 'rules.md';

// `folder` is the role's folder, `~` expanded; `rules` is its `rules.md` body,
// the frontmatter stripped, or null when the file is missing or holds none.
export interface ResolvedRole {
  name: string;
  folder: string;
  rules: string | null;
}

export interface RoleCatalog {
  // Reads the roles folder again; never rejects. A read that fails logs and
  // leaves no roles.
  refresh(): Promise<void>;
  // The roles at the last refresh, by name.
  list(): RoleEntry[];
  // Null for a null name, a name that is not one plain folder name, or a name
  // no role had at the last refresh.
  resolve(name: string | null): ResolvedRole | null;
  defaultRole(): string;
  // The `~`-expanded `rolesFolder`; '' when the setting is empty.
  folder(): string;
}

export interface RoleCatalogDeps {
  files: Pick<Files, 'list' | 'stat' | 'read'>;
  paths: Pick<Paths, 'expandTilde' | 'join'>;
  homeDir: string;
  settings: () => { rolesFolder: string; defaultRole: string };
  log: PluginLog;
}

interface ReadRole {
  name: string;
  description: string | null;
  rules: string | null;
}

export function createRoleCatalog(deps: RoleCatalogDeps): RoleCatalog {
  const { files, paths, homeDir, settings, log } = deps;
  const folder = () => {
    const setting = settings().rolesFolder;
    return setting === '' ? '' : paths.expandTilde(setting, homeDir);
  };
  let roles = new Map<string, ReadRole>();
  // Counts refreshes started, so only the latest one stores what it read.
  let refreshes = 0;
  return {
    async refresh() {
      refreshes += 1;
      const refreshNumber = refreshes;
      const rolesFolder = folder();
      const read = await readRoles(rolesFolder, files, paths, log);
      if (refreshNumber !== refreshes) {
        return;
      }
      roles = new Map(read.map((role) => [role.name, role]));
      const defaultName = settings().defaultRole;
      if (roles.size > 0 && !roles.has(defaultName)) {
        log(`defaultRole ${defaultName} not found in ${rolesFolder}`);
      }
    },
    list() {
      return [...roles.values()]
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .map((role) => ({ name: role.name, description: role.description }));
    },
    resolve(name) {
      if (name === null || !isPlainFolderName(name)) {
        return null;
      }
      const role = roles.get(name);
      if (role === undefined) {
        return null;
      }
      return { name, folder: paths.join(folder(), name), rules: role.rules };
    },
    defaultRole: () => settings().defaultRole,
    folder,
  };
}

// The frontmatter's `description` and the text after the frontmatter. A
// frontmatter block opens on a first line `---` and closes on a later `---`
// line; an unclosed block is body text.
export function parseRulesFile(text: string): {
  description: string | null;
  body: string | null;
} {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const closing = lines[0] === '---' ? lines.indexOf('---', 1) : -1;
  const frontmatter = closing === -1 ? [] : lines.slice(1, closing);
  const bodyLines = closing === -1 ? lines : lines.slice(closing + 1);
  const descriptionLine = frontmatter.find((line) =>
    line.startsWith('description:'),
  );
  const description =
    descriptionLine === undefined
      ? ''
      : withoutQuotes(descriptionLine.slice('description:'.length).trim());
  const body = withoutBlankEndLines(bodyLines).join('\n');
  return {
    description: description === '' ? null : description,
    body: body === '' ? null : body,
  };
}

// Every entry of `rolesFolder` whose name does not start with `.` and that is
// a folder, its links followed; [] for an empty setting, a missing folder, or
// a read that fails (logged).
async function readRoles(
  rolesFolder: string,
  files: RoleCatalogDeps['files'],
  paths: RoleCatalogDeps['paths'],
  log: PluginLog,
): Promise<ReadRole[]> {
  if (rolesFolder === '') {
    return [];
  }
  try {
    const entries = await files.list(rolesFolder);
    const named = entries.filter((entry) => !entry.path.startsWith('.'));
    const read = await Promise.all(
      named.map((entry) => readRole(rolesFolder, entry.path, files, paths)),
    );
    return read.filter((role) => role !== null);
  } catch (error) {
    log(`roles not read from ${rolesFolder}: ${errorText(error)}`);
    return [];
  }
}

// The role `name` under `rolesFolder`; null when it is not a folder.
async function readRole(
  rolesFolder: string,
  name: string,
  files: RoleCatalogDeps['files'],
  paths: RoleCatalogDeps['paths'],
): Promise<ReadRole | null> {
  const roleFolder = paths.join(rolesFolder, name);
  const stat = await files.stat(roleFolder);
  if (stat === null || !stat.isFolder) {
    return null;
  }
  const rulesText = await readIfPresent(
    files,
    paths.join(roleFolder, RULES_FILE),
  );
  const parsed =
    rulesText === null
      ? { description: null, body: null }
      : parseRulesFile(rulesText);
  return { name, description: parsed.description, rules: parsed.body };
}

function isPlainFolderName(name: string): boolean {
  const isDotName = name === '' || name === '.' || name === '..';
  return !isDotName && !name.includes('/') && !name.includes('\\');
}

function withoutQuotes(text: string): string {
  const quote = text[0];
  const isQuoted =
    text.length >= 2 &&
    (quote === '"' || quote === "'") &&
    text.at(-1) === quote;
  return isQuoted ? text.slice(1, -1) : text;
}

function withoutBlankEndLines(lines: readonly string[]): string[] {
  let first = 0;
  let last = lines.length;
  while (first < last && lines[first].trim() === '') {
    first += 1;
  }
  while (last > first && lines[last - 1].trim() === '') {
    last -= 1;
  }
  return lines.slice(first, last);
}
