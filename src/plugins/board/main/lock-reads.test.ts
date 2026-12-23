import { beforeEach, describe, expect, it } from 'vitest';
import type { ProcessResult } from '../../../contracts/processes';
import { FakeProcesses } from '../../../shared/fake-processes';
import {
  createLockReads,
  LOCK_READ_TIMEOUT_MS,
  type LockReads,
  type LockRecord,
} from './lock-reads';

const PROGRAM = { command: 'py', args: ['decision.py'] };
const ARGS = ['decision.py', 'lock-holder'];

let processes: FakeProcesses;
let logs: string[];
let reads: LockReads;

function result(fields: Partial<ProcessResult>): ProcessResult {
  return { code: 0, stdout: '', stderr: '', timedOut: false, ...fields };
}

function printed(record: unknown): ProcessResult {
  return result({ stdout: `${JSON.stringify(record)}\n` });
}

function script(outcome: ProcessResult | Error | Promise<ProcessResult>): void {
  processes.script(PROGRAM.command, ARGS, outcome);
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  processes = new FakeProcesses();
  processes.scriptProgram('decision', PROGRAM);
  logs = [];
  reads = createLockReads({ processes, log: (line) => logs.push(line) });
});

describe('createLockReads', () => {
  it.each<{
    name: string;
    outcome: ProcessResult | Error;
    record: LockRecord | null;
    isLogged: boolean;
  }>([
    {
      name: 'a full record',
      outcome: printed({
        owner: 'host-1',
        since: '2026-12-01T00:00:07Z',
        row: 'rA',
        pid: '4321',
        command: 'decision decide app',
      }),
      record: {
        owner: 'host-1',
        since: Date.UTC(2026, 11, 1, 0, 0, 7),
        row: 'rA',
        pid: 4321,
        command: 'decision decide app',
      },
      isLogged: false,
    },
    {
      name: 'an unknown owner and nothing else',
      outcome: printed({ owner: 'unknown' }),
      record: { owner: null, since: null, row: null, pid: null, command: null },
      isLogged: false,
    },
    {
      name: 'a since and a pid that do not parse',
      outcome: printed({ owner: 'host-1', since: 'soon', pid: '12x' }),
      record: {
        owner: 'host-1',
        since: null,
        row: null,
        pid: null,
        command: null,
      },
      isLogged: false,
    },
    {
      name: 'empty output',
      outcome: result({ stdout: '\n' }),
      record: null,
      isLogged: false,
    },
    {
      name: 'a program that cannot start',
      outcome: new Error('Could not run py: EACCES'),
      record: null,
      isLogged: true,
    },
    {
      name: 'a non-zero exit, whatever it printed',
      outcome: { ...printed({ owner: 'host-1' }), code: 2 },
      record: null,
      isLogged: true,
    },
    {
      name: 'a timeout',
      outcome: result({ code: -1, timedOut: true }),
      record: null,
      isLogged: true,
    },
    {
      name: 'output that is not JSON',
      outcome: result({ stdout: 'owner: host-1' }),
      record: null,
      isLogged: true,
    },
    {
      name: 'a JSON array',
      outcome: printed(['host-1']),
      record: null,
      isLogged: true,
    },
    {
      name: 'an object with no string owner',
      outcome: printed({ owner: 7, row: 'rA' }),
      record: null,
      isLogged: true,
    },
  ])('read_Outcome: $name', async ({ outcome, record, isLogged }) => {
    script(outcome);

    expect(await reads.read()).toEqual(record);
    expect(logs).toHaveLength(isLogged ? 1 : 0);
  });

  it('read_NoProgram_FindsNoLockAndLogsNothing', async () => {
    processes.scriptProgram('decision', null);

    expect(await reads.read()).toBeNull();
    expect(processes.runs).toEqual([]);
    expect(logs).toEqual([]);
  });

  it('read_LogsEachDistinctFailureOnce', async () => {
    script(result({ code: 2, stderr: 'no domains folder' }));
    await reads.read();
    await reads.read();
    script(result({ code: 1, stderr: 'disk full' }));
    await reads.read();

    expect(logs).toEqual([
      expect.stringContaining('no domains folder'),
      expect.stringContaining('disk full'),
    ]);
  });

  it('read_OverlappingCallsShareOneRun_ALaterCallRunsAgain', async () => {
    script(printed({ owner: 'host-1' }));

    const [first, second] = await Promise.all([reads.read(), reads.read()]);
    const overlappingRuns = [...processes.runs];
    script(result({}));
    const later = await reads.read();

    expect(overlappingRuns).toEqual([
      expect.objectContaining({
        command: PROGRAM.command,
        args: ARGS,
        timeoutMs: LOCK_READ_TIMEOUT_MS,
      }),
    ]);
    expect([first?.owner, second?.owner]).toEqual(['host-1', 'host-1']);
    expect(later).toBeNull();
  });

  it('stop_KillsARunningRead', async () => {
    script(new Promise<ProcessResult>(() => {}));
    const reading = reads.read();
    await flush();
    const runsBeforeStop = processes.runs.length;

    reads.stop();

    expect(await reading).toBeNull();
    expect(runsBeforeStop).toBe(1);
    expect(logs).toEqual([]);
  });
});
