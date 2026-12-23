import { describe, expect, it } from 'vitest';
import type { ProcessSample } from '../contracts/system-stats';
import { descendantsOf } from './process-tree';

function sampled(pid: number, ppid: number): ProcessSample {
  return {
    pid,
    ppid,
    name: 'zsh',
    path: '/bin/zsh',
    cpuTimeMs: 0,
    rssBytes: 0,
    gpuTimeNs: null,
  };
}

const PROCESSES = [
  sampled(40, 30),
  sampled(30, 20),
  sampled(20, 10),
  sampled(25, 10),
  sampled(50, 1),
];

describe('descendantsOf', () => {
  it('descendantsOf_ProcessesThreeLevelsDown_ListsParentsFirstWithoutTheRootOrOthers', () => {
    const pids = descendantsOf(10, PROCESSES).map((sample) => sample.pid);

    expect(pids).toEqual([20, 25, 30, 40]);
  });
});
