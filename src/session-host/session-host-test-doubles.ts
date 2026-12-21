import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { Clock, Timers } from '../contracts/ambient';
import type { Pty, PtyExit } from '../contracts/pty';
import type {
  HostedExit,
  HostedSpawn,
  IdleRule,
  PipeLine,
} from '../contracts/session-host';
import type { TerminalSpawn } from '../contracts/terminals';
import type { ProcessSubscriber } from './process-table';

export const IDLE_RULE: IdleRule = {
  key: 'type',
  value: 'result',
  busyStdoutValues: ['assistant', 'stream_event'],
  busyStdinValues: ['user'],
  sideKey: null,
  messageIdKey: null,
  messageEnd: null,
  turnEndIdsKey: null,
  background: null,
};

export function spawnRequest(id: string): HostedSpawn {
  return {
    id,
    command: '/bin/agent',
    args: [],
    cwd: '/work',
    env: {},
    inheritEnv: false,
    unsetEnv: [],
    stdin: [],
    idleRule: IDLE_RULE,
    droppedOutKeys: [],
  };
}

export function terminalRequest(id: string): TerminalSpawn {
  return {
    id,
    command: '/bin/zsh',
    args: ['-l'],
    cwd: '/work',
    cols: 80,
    rows: 24,
  };
}

// A settable clock with timers that fire when the test moves it.
export function manualTime(start = 0) {
  let now = start;
  let nextHandle = 1;
  const pending = new Map<number, { at: number; run: () => void }>();
  const clock: Clock = { now: () => now };
  const timers: Timers = {
    set(run, ms) {
      const handle = nextHandle;
      nextHandle += 1;
      pending.set(handle, { at: now + ms, run });
      return handle;
    },
    clear: (handle) => {
      pending.delete(handle);
    },
  };
  return {
    clock,
    timers,
    // Fires every timer due by `time`, in order, each with the clock at its own time.
    advanceTo(time: number) {
      for (;;) {
        const due = [...pending.entries()]
          .filter(([, timer]) => timer.at <= time)
          .toSorted(([, a], [, b]) => a.at - b.at)[0];
        if (due === undefined) {
          break;
        }
        pending.delete(due[0]);
        now = due[1].at;
        due[1].run();
      }
      now = time;
    },
  };
}

// A child with `PassThrough` stdio; `ran` false is a child that never ran, which has no pid.
export function fakeChild(ran = true) {
  const emitter = new EventEmitter();
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const signals: string[] = [];
  const child = Object.assign(emitter, {
    stdin,
    stdout,
    stderr,
    pid: ran ? 4321 : undefined,
    kill(signal: string) {
      signals.push(signal);
      return true;
    },
  }) as unknown as ChildProcessWithoutNullStreams;
  return {
    child,
    stdin,
    stdout,
    stderr,
    signals,
    exit(code: number | null = 0, signal: string | null = null) {
      emitter.emit('exit', code, signal);
    },
    close(code: number | null = 0, signal: string | null = null) {
      emitter.emit('close', code, signal);
    },
    emitError(error: Error) {
      emitter.emit('error', error);
    },
  };
}

export type FakeChild = ReturnType<typeof fakeChild>;

// A shell's pty. `kill()` only counts: the test calls `exit` to end the shell, which fires once, as node-pty's does.
export function fakePty(pid = 5151) {
  const dataListeners: ((chunk: string) => void)[] = [];
  const exitListeners: ((exit: PtyExit) => void)[] = [];
  const written: string[] = [];
  const resizes: { cols: number; rows: number }[] = [];
  let killCount = 0;
  let hasExited = false;
  const pty: Pty = {
    pid,
    onData: (listener) => {
      dataListeners.push(listener);
    },
    onExit: (listener) => {
      exitListeners.push(listener);
    },
    write: (data) => {
      written.push(data);
    },
    resize: (cols, rows) => {
      resizes.push({ cols, rows });
    },
    kill: () => {
      killCount += 1;
    },
  };
  return {
    pty,
    // Each write's data, in order.
    written,
    resizes,
    // How many times `kill` ran.
    kills: () => killCount,
    emitData(chunk: string) {
      for (const listener of dataListeners) {
        listener(chunk);
      }
    },
    exit(exit: PtyExit = { exitCode: 0, signal: null }) {
      if (hasExited) {
        return;
      }
      hasExited = true;
      for (const listener of exitListeners) {
        listener(exit);
      }
    },
  };
}

export type FakePty = ReturnType<typeof fakePty>;

export function recordingSubscriber() {
  const lines: PipeLine[] = [];
  const closed: { id: string; exit: HostedExit }[] = [];
  const spawned: { id: string; pid: number }[] = [];
  const subscriber: ProcessSubscriber = {
    line: (_id, line) => lines.push(line),
    closed: (id, exit) => closed.push({ id, exit }),
    spawned: (id, pid) => spawned.push({ id, pid }),
  };
  return { subscriber, lines, closed, spawned };
}

// Lets `PassThrough` data, written before now, reach its listeners.
export function streamsDelivered(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
