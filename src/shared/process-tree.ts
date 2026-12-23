import type { ProcessSample } from '../contracts/system-stats';

export function descendantsOf(
  rootPid: number,
  processes: readonly ProcessSample[],
): ProcessSample[] {
  const childrenByPid = new Map<number, ProcessSample[]>();
  for (const sample of processes) {
    const siblings = childrenByPid.get(sample.ppid);
    if (siblings === undefined) {
      childrenByPid.set(sample.ppid, [sample]);
    } else {
      siblings.push(sample);
    }
  }
  const descendants = [...(childrenByPid.get(rootPid) ?? [])];
  for (const parent of descendants) {
    descendants.push(...(childrenByPid.get(parent.pid) ?? []));
  }
  return descendants;
}
