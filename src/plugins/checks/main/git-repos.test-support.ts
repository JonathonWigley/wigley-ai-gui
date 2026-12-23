import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { vi } from 'vitest';
import { createNodeFiles } from '../../../main/files/node-files';
import { createProcessGit } from '../../../main/git/process-git';
import { hostNodeProcesses } from '../../../main/processes/node-processes.test-support';
import { createMemoryFiles } from '../../../shared/memory-files';
import { osPlatform } from '../../../shared/os-platform';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { windowsPaths } from '../../../shared/paths/windows-paths';
import type { SettledBashCall } from './check-runs';
import { createOwnCommits, type OwnCommitsDeps } from './own-commits';

export const gitOnPath = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const os = osPlatform(process.platform);
export const paths = os === 'windows' ? windowsPaths : posixPaths;
export const files = createNodeFiles({
  trashItem: () => Promise.reject(new Error('no checks test trashes')),
  os,
});
export const git = createProcessGit({
  processes: hostNodeProcesses(),
  files,
  paths,
});

let folders: string[] = [];
// Gives each new commit its own author date, so no two look like copies.
let commitCount = 0;
let callCount = 0;

export function removeRepos(): void {
  vi.unstubAllEnvs();
  for (const folder of folders) {
    rmSync(folder, { recursive: true, force: true });
  }
  folders = [];
}

export function newFolder(): string {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'commits-')));
  folders.push(folder);
  return folder;
}

export function run(folder: string, ...args: string[]): string {
  return execFileSync('git', ['-C', folder, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

// A new commit of `file` holding `subject` and its own number; its full sha.
export function commit(
  folder: string,
  subject: string,
  file = `${subject.replaceAll(' ', '-')}.txt`,
): string {
  commitCount += 1;
  writeFileSync(path.join(folder, file), `${subject} ${String(commitCount)}\n`);
  run(folder, 'add', '-A');
  const authoredAt = Math.floor(Date.now() / 1000) - 1000 + commitCount;
  run(
    folder,
    'commit',
    '--quiet',
    `--date=@${String(authoredAt)} +0000`,
    '-m',
    subject,
  );
  return run(folder, 'rev-parse', 'HEAD');
}

// Makes commits dated an hour back, so no call of a test made them.
export function anHourAgo<T>(make: () => T): T {
  const then = Math.floor(Date.now() / 1000) - 3600;
  vi.stubEnv('GIT_COMMITTER_DATE', `@${String(then)} +0000`);
  const made = make();
  vi.stubEnv('GIT_COMMITTER_DATE', undefined);
  return made;
}

// A bare remote and a clone of it on `main`, one pushed commit in it. Git
// reads no user or system config, so no signing or hook the user set runs.
export function newClone(): string {
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  vi.stubEnv('GIT_AUTHOR_NAME', 'Test');
  vi.stubEnv('GIT_AUTHOR_EMAIL', 'test@example.com');
  vi.stubEnv('GIT_COMMITTER_NAME', 'Test');
  vi.stubEnv('GIT_COMMITTER_EMAIL', 'test@example.com');
  const parent = newFolder();
  run(parent, 'init', '--quiet', '--bare', '--initial-branch=main', 'origin');
  const clone = path.join(parent, 'clone');
  run(parent, 'clone', '--quiet', 'origin', 'clone');
  run(clone, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  anHourAgo(() => commit(clone, 'first'));
  run(clone, 'push', '--quiet', '-u', 'origin', 'main');
  return clone;
}

export function ownCommits(overrides: Partial<OwnCommitsDeps> = {}) {
  const logs: string[] = [];
  const data = overrides.data ?? createMemoryFiles();
  const own = createOwnCommits({
    git,
    data,
    paths,
    homeDir: tmpdir(),
    now: () => Date.now(),
    log: (line) => {
      logs.push(line);
    },
    ...overrides,
  });
  return { own, data, logs };
}

// A live Bash call in `folder` that started a minute ago and ended just now.
export function call(
  folder: string,
  command: string,
  output = '',
  roots: SettledBashCall['roots'] = [],
): SettledBashCall {
  callCount += 1;
  return {
    toolUseId: `use-${String(callCount)}`,
    command,
    output,
    isError: false,
    startedAt: Date.now() - 60_000,
    endedAt: null,
    replayed: false,
    folder,
    isFolderReported: true,
    roots,
  };
}
