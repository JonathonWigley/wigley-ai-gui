import type { TaskProcesses } from '../../../contracts/agent';
import type { OpenFile } from '../../../contracts/process-inspector';
import type { ProcessSample } from '../../../contracts/system-stats';

export const STDOUT_FD = 1;

export function taskShellOf(
  taskId: string,
  files: readonly OpenFile[],
  processes: readonly ProcessSample[],
): TaskProcesses | null {
  const outputSuffix = `/tasks/${taskId}.output`;
  const outputs = files.filter(
    (file) =>
      file.fd === STDOUT_FD &&
      file.kind === 'regularFile' &&
      file.name.endsWith(outputSuffix),
  );
  const outputPids = new Set(outputs.map((file) => file.pid));
  const parentPids = new Map(
    processes.map((process) => [process.pid, process.ppid]),
  );
  const shell = outputs.find((file) => {
    const parentPid = parentPids.get(file.pid);
    return parentPid === undefined || !outputPids.has(parentPid);
  });
  return shell === undefined
    ? null
    : { rootPid: shell.pid, outputPath: shell.name };
}

export function descendantsOf(
  rootPid: number,
  processes: readonly ProcessSample[],
): number[] {
  const childPids = new Map<number, number[]>();
  for (const { pid, ppid } of processes) {
    const siblings = childPids.get(ppid);
    if (siblings === undefined) {
      childPids.set(ppid, [pid]);
    } else {
      siblings.push(pid);
    }
  }
  const descendants: number[] = [];
  const pending = [rootPid];
  for (const parentPid of pending) {
    const children = childPids.get(parentPid) ?? [];
    descendants.push(...children);
    pending.push(...children);
  }
  return descendants;
}
