import { spawn } from 'node:child_process';

interface KeepAwakeDeps {
  platform: NodeJS.Platform;
  spawn: typeof spawn;
}

// Holds the machine awake until process `pid` exits (`-w`), since a sleeping
// Mac stalls a run: `-s` keeps a lid-closed Mac on power awake, `-i` stops
// idle sleep. Other OSes hold nothing yet.
export function keepAwake(
  pid: number,
  deps: KeepAwakeDeps = { platform: process.platform, spawn },
): void {
  if (deps.platform !== 'darwin') {
    return;
  }
  const child = deps.spawn(
    '/usr/bin/caffeinate',
    ['-i', '-s', '-w', String(pid)],
    {
      stdio: 'ignore',
      detached: true,
    },
  );
  // A missing `caffeinate` must not crash the caller.
  child.once('error', () => {});
  child.unref();
}
