// The roles catalog: the role folders under chat's `rolesFolder` setting,
// read through `Files` at each `refresh()` and answered synchronously from the
// snapshot of the last one.
import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import { errorText } from '../../../shared/error-text';
import { isStringArray, parsedObject } from '../../../shared/json';
import type { RoleEntry } from '../contract';

const RULES_FILE = 'rules.md';
const ROLE_FILE = 'role.json';

// `folder` is the role's folder, `~` expanded; `rules` is its `rules.md` body,
// the frontmatter stripped, or null when the file is missing or holds none.
export interface ResolvedRole {
  name: string;
  folder: string;
  rules: string | null;
}

export interface RoleCatalog {
  // Reads the roles folder again; never rejects. A read that fails logs and
  // leaves no roles. Resolves once a read that started after the call stored
  // its snapshot.
  refresh(): Promise<void>;
  // The roles of the snapshot, by name.
  list(): RoleEntry[];
  // Null for a null name, a name that is not one plain folder name, or a name
  // the snapshot lacks.
  resolve(name: string | null): ResolvedRole | null;
  defaultRole(): string;
  // The snapshot's `~`-expanded `rolesFolder`; '' when the setting was empty
  // and before the first refresh.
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
  rules: string | null;
  preloadTools: readonly string[];
}

// The folder one refresh read and the roles it found there.
interface RolesSnapshot {
  folder: string;
  roles: Map<string, ReadRole>;
}

export function createRoleCatalog(deps: RoleCatalogDeps): RoleCatalog {
  const { files, paths, homeDir, settings, log } = deps;
  const settingFolder = () => {
    const setting = settings().rolesFolder;
    return setting === '' ? '' : paths.expandTilde(setting, homeDir);
  };
  let snapshot: RolesSnapshot = { folder: '', roles: new Map() };
  // Counts refreshes started, so only the latest one stores what it read.
  let refreshes = 0;
  let newestRead: Promise<void> = Promise.resolve();
  let lastDefaultRoleLog: string | null = null;
  const logMissingDefaultRole = () => {
    const defaultName = settings().defaultRole;
    const isMissing =
      snapshot.roles.size > 0 && !snapshot.roles.has(defaultName);
    const line = isMissing
      ? `defaultRole ${defaultName} not found in ${snapshot.folder}`
      : null;
    if (line !== null && line !== lastDefaultRoleLog) {
      log(line);
    }
    lastDefaultRoleLog = line;
  };
  const readAndStore = async (refreshNumber: number) => {
    const folder = settingFolder();
    const read = await readRoles(folder, files, paths, log);
    if (refreshNumber !== refreshes) {
      return;
    }
    snapshot = {
      folder,
      roles: new Map(read.map((role) => [role.name, role])),
    };
    logMissingDefaultRole();
  };
  return {
    async refresh() {
      refreshes += 1;
      const read = readAndStore(refreshes);
      newestRead = read;
      let awaited = read;
      await awaited;
      while (awaited !== newestRead) {
        awaited = newestRead;
        await awaited;
      }
    },
    list() {
      return [...snapshot.roles.values()]
        .toSorted((a, b) => a.name.localeCompare(b.name))
        .map((role) => ({ name: role.name, preloadTools: role.preloadTools }));
    },
    resolve(name) {
      if (name === null || !isPlainFolderName(name)) {
        return null;
      }
      const role = snapshot.roles.get(name);
      if (role === undefined) {
        return null;
      }
      return {
        name,
        folder: paths.join(snapshot.folder, name),
        rules: role.rules,
      };
    },
    defaultRole: () => settings().defaultRole,
    folder: () => snapshot.folder,
  };
}

// The text after the frontmatter, null when it holds nothing. A frontmatter
// block opens on a first line `---` and closes on a later `---` line; an
// unclosed block is body text.
export function parseRulesFile(text: string): string | null {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const closing = lines[0] === '---' ? lines.indexOf('---', 1) : -1;
  const bodyLines = closing === -1 ? lines : lines.slice(closing + 1);
  const body = withoutBlankEndLines(bodyLines).join('\n');
  return body === '' ? null : body;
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
      named.map((entry) =>
        readRole(rolesFolder, entry.path, files, paths, log),
      ),
    );
    return read.filter((role) => role !== null);
  } catch (error) {
    log(`roles not read from ${rolesFolder}: ${errorText(error)}`);
    return [];
  }
}

// `role.json`'s `preloadTools`, a list of bare tool names with empty names
// dropped; [] with no log when the key is absent, and [] after logging when
// the text is no JSON object or that key is no list of strings.
function parsePreloadTools(
  text: string,
  path: string,
  log: PluginLog,
): readonly string[] {
  const parsed = parsedObject(text);
  const preloadTools = parsed?.preloadTools;
  if (parsed !== null && preloadTools === undefined) {
    return [];
  }
  if (!isStringArray(preloadTools)) {
    log(
      `${path} ignored: it must be a JSON object whose preloadTools is a list of tool names`,
    );
    return [];
  }
  return preloadTools.filter((tool) => tool !== '');
}

// The text of `role.json`, null when the file is missing; null after logging
// when it cannot be read, so the role keeps its rules and settings.
async function readRoleFile(
  files: RoleCatalogDeps['files'],
  path: string,
  log: PluginLog,
): Promise<string | null> {
  try {
    return await readIfPresent(files, path);
  } catch (error) {
    log(`${path} not read: ${errorText(error)}`);
    return null;
  }
}

// The role `name` under `rolesFolder`, its `role.json` read beside its
// `rules.md`; null when it is not a folder, and after logging when it cannot
// be read.
async function readRole(
  rolesFolder: string,
  name: string,
  files: RoleCatalogDeps['files'],
  paths: RoleCatalogDeps['paths'],
  log: PluginLog,
): Promise<ReadRole | null> {
  const roleFolder = paths.join(rolesFolder, name);
  try {
    const stat = await files.stat(roleFolder);
    if (stat === null || !stat.isFolder) {
      return null;
    }
    const rulesText = await readIfPresent(
      files,
      paths.join(roleFolder, RULES_FILE),
    );
    const roleFile = paths.join(roleFolder, ROLE_FILE);
    const roleText = await readRoleFile(files, roleFile, log);
    return {
      name,
      rules: rulesText === null ? null : parseRulesFile(rulesText),
      preloadTools:
        roleText === null ? [] : parsePreloadTools(roleText, roleFile, log),
    };
  } catch (error) {
    log(`role ${name} not read from ${rolesFolder}: ${errorText(error)}`);
    return null;
  }
}

function isPlainFolderName(name: string): boolean {
  const isDotName = name === '' || name === '.' || name === '..';
  return !isDotName && !name.includes('/') && !name.includes('\\');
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
