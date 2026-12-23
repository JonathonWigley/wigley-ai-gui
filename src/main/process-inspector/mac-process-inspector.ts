import type { ProcessInspector } from '../../contracts/process-inspector';
import type { ProcessRunner } from '../../contracts/processes';
import { posixPaths } from '../../shared/paths/posix-paths';
import { requiredStdout } from '../processes/required-stdout';
import {
  parseMainThreadCall,
  parseOpenFiles,
  parseRecursiveGrep,
  parseWorkingFolder,
} from './mac-inspector-parsers';

const LSOF = '/usr/sbin/lsof';
const LSOF_TIMEOUT_MS = 5000;
const PS = '/bin/ps';
const PS_TIMEOUT_MS = 5000;
const SAMPLE = '/usr/bin/sample';
const SAMPLE_TIMEOUT_MS = 10_000;
const FIND = '/usr/bin/find';
const FIND_TIMEOUT_MS = 10_000;

export function createMacProcessInspector(
  processes: ProcessRunner,
): ProcessInspector {
  return {
    async openFiles(pids, lastFd) {
      if (pids.length === 0) {
        return [];
      }
      const stdout = await requiredStdout(
        processes,
        LSOF,
        ['-a', '-p', pids.join(','), '-d', `0-${lastFd}`, '-Fftn'],
        { timeoutMs: LSOF_TIMEOUT_MS, anyExitCode: true },
      );
      return parseOpenFiles(stdout);
    },

    async mainThreadCall(pid) {
      try {
        const stdout = await requiredStdout(
          processes,
          SAMPLE,
          [String(pid), '1', '100', '-mayDie', '-file', '/dev/stdout'],
          { timeoutMs: SAMPLE_TIMEOUT_MS },
        );
        return parseMainThreadCall(stdout);
      } catch {
        return null;
      }
    },

    async pipeMetByGrep(pid) {
      try {
        return await findPipeMetByGrep(processes, pid);
      } catch {
        return null;
      }
    },
  };
}

async function findPipeMetByGrep(
  processes: ProcessRunner,
  pid: number,
): Promise<string | null> {
  const commandLine = await requiredStdout(
    processes,
    PS,
    ['-ww', '-o', 'args=', '-p', String(pid)],
    { timeoutMs: PS_TIMEOUT_MS },
  );
  const search = parseRecursiveGrep(commandLine);
  if (search === null) {
    return null;
  }
  const workingFolder = parseWorkingFolder(
    await requiredStdout(
      processes,
      LSOF,
      ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'],
      { timeoutMs: LSOF_TIMEOUT_MS },
    ),
  );
  if (workingFolder === null) {
    return null;
  }
  const paths = search.paths.map((path) => resolveFrom(workingFolder, path));
  const namedPipes = await findNamed(
    processes,
    [resolveFrom(workingFolder, search.pattern), ...paths],
    ['-type', 'p'],
  );
  if (namedPipes !== '') {
    return null;
  }
  const existing = await findNamed(processes, paths, []);
  const existingCount = existing
    .split('\n')
    .filter((line) => line !== '').length;
  if (existingCount !== paths.length) {
    return null;
  }
  const metPipes = await findStdout(processes, [
    '-x',
    ...paths,
    '-type',
    'p',
    '-print',
    '-quit',
  ]);
  const [firstPipe] = metPipes.split('\n');
  return firstPipe === '' ? null : firstPipe;
}

function resolveFrom(folder: string, path: string): string {
  return posixPaths.isAbsolute(path) ? path : posixPaths.join(folder, path);
}

function findNamed(
  processes: ProcessRunner,
  paths: string[],
  tests: string[],
): Promise<string> {
  return findStdout(processes, [
    '-H',
    '-x',
    ...paths,
    '-maxdepth',
    '0',
    ...tests,
    '-print',
  ]);
}

function findStdout(processes: ProcessRunner, args: string[]): Promise<string> {
  return requiredStdout(processes, FIND, args, {
    timeoutMs: FIND_TIMEOUT_MS,
    anyExitCode: true,
  });
}
