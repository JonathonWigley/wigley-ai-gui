import type {
  OpenFile,
  ProcessInspector,
} from '../../../contracts/process-inspector';
import type { ProcessSample } from '../../../contracts/system-stats';
import { descendantsOf } from '../../../shared/process-tree';

const LAST_FD = 999;
const FIRST_EXTRA_FD = 3;
const SHELLS: ReadonlySet<string> = new Set([
  'sh',
  'bash',
  'zsh',
  'dash',
  'ksh',
]);

export type StuckCause =
  | { how: 'reading'; program: string }
  | { how: 'opening'; program: string; pipe: string };

type ProcessClass = StuckCause | 'waitingOnNeighbour' | 'other';

export function treeOf(
  rootPid: number,
  processes: readonly ProcessSample[],
): ProcessSample[] {
  const root = processes.find((process) => process.pid === rootPid);
  return root === undefined
    ? []
    : [root, ...descendantsOf(rootPid, processes)];
}

export async function stuckCauseOf(
  rootPid: number,
  tree: readonly ProcessSample[],
  inspector: ProcessInspector,
): Promise<StuckCause | null> {
  if (tree.length === 0) {
    return null;
  }
  const parentPids = new Set(tree.map((process) => process.ppid));
  const hasParentOtherThanShell = tree.some(
    (process) => parentPids.has(process.pid) && !SHELLS.has(process.name),
  );
  if (hasParentOtherThanShell) {
    return null;
  }
  const childless = tree.filter((process) => !parentPids.has(process.pid));
  const pids = new Set([rootPid, ...childless.map((process) => process.pid)]);
  let files: OpenFile[];
  try {
    files = await inspector.openFiles([...pids], LAST_FD);
  } catch {
    return null;
  }
  const shellInput = files.find(
    (file) => file.pid === rootPid && file.fd === 0,
  );
  let firstCause: StuckCause | null = null;
  for (const process of childless) {
    const processClass = await classOf(
      process,
      files.filter((file) => file.pid === process.pid),
      shellInput,
      inspector,
    );
    if (processClass === 'other') {
      return null;
    }
    if (processClass !== 'waitingOnNeighbour') {
      firstCause ??= processClass;
    }
  }
  return firstCause;
}

async function classOf(
  process: ProcessSample,
  files: readonly OpenFile[],
  shellInput: OpenFile | undefined,
  inspector: ProcessInspector,
): Promise<ProcessClass> {
  const input = files.find((file) => file.fd === 0);
  const isShellOtherThanZsh =
    SHELLS.has(process.name) && process.name !== 'zsh';
  if (input === undefined || isShellOtherThanZsh) {
    return 'other';
  }
  const call = await inspector.mainThreadCall(process.pid);
  if (call === 'open') {
    const pipe = await inspector.pipeMetByGrep(process.pid);
    return pipe === null
      ? 'other'
      : { how: 'opening', program: process.name, pipe };
  }
  const holdsAnotherInput = files.some(
    (file) =>
      file.fd >= FIRST_EXTRA_FD &&
      file.kind !== 'folder' &&
      file.kind !== 'nullDevice',
  );
  if (call !== 'read' || holdsAnotherInput) {
    return 'other';
  }
  if (input.kind === 'pipe') {
    return 'waitingOnNeighbour';
  }
  const isOnShellSocket =
    input.kind === 'unixSocket' &&
    shellInput?.kind === 'unixSocket' &&
    input.name === shellInput.name;
  return isOnShellSocket ? { how: 'reading', program: process.name } : 'other';
}
