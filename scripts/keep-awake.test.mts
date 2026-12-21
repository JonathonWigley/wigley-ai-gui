import type { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { keepAwake } from './keep-awake.mts';

describe('keepAwake', () => {
  it.each([
    {
      name: "holds the Mac awake until the run's process exits",
      platform: 'darwin' as const,
      calls: [['/usr/bin/caffeinate', ['-i', '-s', '-w', '1234']]],
    },
    {
      name: 'spawns nothing on Windows, which has no caffeinate',
      platform: 'win32' as const,
      calls: [],
    },
    {
      name: 'spawns nothing on Linux, which has no caffeinate',
      platform: 'linux' as const,
      calls: [],
    },
  ])('$name', ({ platform, calls }) => {
    const spawned: unknown[][] = [];
    const fakeSpawn = ((command: string, args: string[]) => {
      spawned.push([command, args]);
      return { once: () => {}, unref: () => {} };
    }) as unknown as typeof spawn;

    keepAwake(1234, { platform, spawn: fakeSpawn });

    expect(spawned).toEqual(calls);
  });
});
