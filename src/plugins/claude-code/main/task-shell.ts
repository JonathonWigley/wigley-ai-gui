import type { TaskProcesses } from '../../../contracts/agent';
import type { OpenFile } from '../../../contracts/process-inspector';

export const STDOUT_FD = 1;

export function taskShellOf(
  taskId: string,
  files: readonly OpenFile[],
  topDownPids: readonly number[],
): TaskProcesses | null {
  const outputSuffix = `/tasks/${taskId}.output`;
  const outputs = files.filter(
    (file) =>
      file.fd === STDOUT_FD &&
      file.kind === 'regularFile' &&
      file.name.endsWith(outputSuffix),
  );
  for (const pid of topDownPids) {
    const output = outputs.find((file) => file.pid === pid);
    if (output !== undefined) {
      return { rootPid: pid, outputPath: output.name };
    }
  }
  return null;
}
