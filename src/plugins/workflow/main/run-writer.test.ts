import { describe, expect, it } from 'vitest';
import type {
  ChecklistItem,
  RunStart,
  SessionFlow,
  WorkflowSignal,
} from '../contract';
import { newFlow } from '../flow';
import { createRunWriter } from './run-writer';
import type { TaskLedgerRead } from './task-ledger-watch';

const settled = () => new Promise((settle) => setImmediate(settle));

const T1: ChecklistItem = { id: 'T1', text: 'a', done: false, running: false };

const READ: TaskLedgerRead = { items: [T1], lastUpdated: 1_000_000 };

function runStart(seq: number, label: string): RunStart {
  return { seq, label, kind: 'workflow', carrySince: 1_000, written: false };
}

// A promise the test settles by hand.
function held<T>() {
  let release: (value: T) => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    release = resolve;
    fail = reject;
  });
  return { promise, release, fail };
}

// The writer over a fake s1 flow, `intake` and ledger read. `written` marks
// the flow's switch written when its seq matches, as the fold does.
function startWriter() {
  let flow: SessionFlow = newFlow('s1', '/r');
  let stopped = false;
  const runs: { label: string; carrySince: number }[] = [];
  const runResults: Promise<void>[] = [];
  let read: Promise<TaskLedgerRead | null> = Promise.resolve(READ);
  let reads = 0;
  const written: {
    seq: number;
    items: readonly ChecklistItem[] | null;
    listChanged: boolean;
  }[] = [];
  const logged: string[] = [];
  const writer = createRunWriter({
    flowOf: (sessionId) => (sessionId === 's1' ? flow : null),
    startRun: (_sessionId, label, carrySince) => {
      runs.push({ label, carrySince });
      return runResults.shift() ?? Promise.resolve();
    },
    read: () => {
      reads += 1;
      return read;
    },
    written: (_sessionId, seq, items, listChanged) => {
      written.push({ seq, items, listChanged });
      if (flow.runStart?.seq === seq) {
        flow = { ...flow, runStart: { ...flow.runStart, written: true } };
      }
    },
    log: (line) => logged.push(line),
    isStopped: () => stopped,
  });
  // Folds a signal that moves the flow to `next`.
  const fold = (next: Partial<SessionFlow>, signal: WorkflowSignal) => {
    const before = flow;
    flow = { ...flow, ...next };
    writer.folded('s1', before, flow, signal);
  };
  return {
    writer,
    runs,
    written,
    logged,
    fold,
    flow: () => flow,
    reads: () => reads,
    nextRun: (result: Promise<void>) => runResults.push(result),
    setRead: (next: Promise<TaskLedgerRead | null>) => {
      read = next;
    },
    stop: () => {
      stopped = true;
    },
  };
}

const CLAIMED: WorkflowSignal = {
  type: 'skillStarted',
  at: 1_000,
  skill: 'x:small',
  args: '',
  argsPath: null,
};

const FILE_WRITTEN: WorkflowSignal = {
  type: 'fileWritten',
  path: '/r/a.ts',
  agentId: 'main',
  inWorkFolder: true,
};

describe('createRunWriter', () => {
  // Breaks: a failed write never retried, retried on every agent event, or
  // retried at only one of the turn's edges.
  it.each<{ edge: WorkflowSignal['type']; signal: WorkflowSignal }>([
    { edge: 'turnStarted', signal: { type: 'turnStarted', at: 5_000 } },
    { edge: 'turnEnded', signal: { type: 'turnEnded' } },
  ])('WriteFails_LogsAndRetriesAtATurnEdge ($edge)', async ({ signal }) => {
    const fake = startWriter();
    fake.nextRun(Promise.reject(new Error('intake: bad')));

    fake.fold({ runStart: runStart(1, 'Small') }, CLAIMED);
    await settled();
    expect(fake.logged).toEqual(['task run not written for s1: intake: bad']);
    expect(fake.written).toEqual([]);

    fake.fold({}, FILE_WRITTEN);
    await settled();
    expect(fake.runs).toHaveLength(1);

    fake.fold({}, signal);
    await settled();
    expect(fake.runs).toHaveLength(2);
    expect(fake.flow().runStart?.written).toBe(true);
  });

  // Breaks: a switch decided during a write left unwritten, two writes of one
  // session at once, or `settled` resolving before the newer write lands.
  it('NewerSwitchDuringAWrite_WritesItAfter', async () => {
    const fake = startWriter();
    const first = held<void>();
    fake.nextRun(first.promise);
    fake.fold({ runStart: runStart(1, 'Small') }, CLAIMED);
    fake.fold({ runStart: runStart(2, 'Medium') }, CLAIMED);
    const writingInTheWindow = fake.writer.writing('s1');

    first.release();
    await fake.writer.settled('s1');

    expect(writingInTheWindow).toBe(true);
    expect(fake.runs.map(({ label }) => label)).toEqual(['Small', 'Medium']);
    expect(fake.written.map(({ seq }) => seq)).toEqual([1, 2]);
    expect(fake.flow().runStart).toMatchObject({ seq: 2, written: true });
    expect(fake.writer.writing('s1')).toBe(false);
  });

  // Breaks: a write that folds and saves into a part already disposed.
  it.each([
    { name: 'during the run write', stopDuring: 'run' },
    { name: 'during the re-read', stopDuring: 'read' },
  ])('Stopped_HandsNothingBack ($name)', async ({ stopDuring }) => {
    const fake = startWriter();
    const run = held<void>();
    const read = held<TaskLedgerRead | null>();
    fake.nextRun(run.promise);
    fake.setRead(read.promise);
    fake.fold({ runStart: runStart(1, 'Small') }, CLAIMED);

    if (stopDuring === 'run') {
      fake.stop();
      run.release();
    } else {
      run.release();
      await settled();
      fake.stop();
    }
    read.release(READ);
    await settled();

    expect(fake.reads()).toBe(stopDuring === 'run' ? 0 : 1);
    expect(fake.written).toEqual([]);
  });

  // Breaks: the app's own write counted as the agent keeping its list, or an
  // agent change the write's window kept from folding live never counted.
  it.each<{
    name: string;
    turnStartedAt: number | null;
    read: TaskLedgerRead | null;
    listChanged: boolean;
  }>([
    {
      name: 'a task updated in the turn start second',
      turnStartedAt: 1_001_500,
      read: { items: [T1], lastUpdated: 1_001_000 },
      listChanged: true,
    },
    {
      name: 'carried tasks last updated before the turn',
      turnStartedAt: 1_001_500,
      read: { items: [T1], lastUpdated: 1_000_000 },
      listChanged: false,
    },
    {
      name: 'no turn',
      turnStartedAt: null,
      read: { items: [T1], lastUpdated: 1_001_000 },
      listChanged: false,
    },
    {
      name: 'no task',
      turnStartedAt: 1_001_500,
      read: { items: [], lastUpdated: null },
      listChanged: false,
    },
    {
      name: 'a failed re-read',
      turnStartedAt: 1_001_500,
      read: null,
      listChanged: false,
    },
  ])(
    'Written_ListChangedOnlyForATaskUpdatedSinceTheTurnStarted ($name)',
    async ({ turnStartedAt, read, listChanged }) => {
      const fake = startWriter();
      fake.setRead(Promise.resolve(read));

      fake.fold({ runStart: runStart(1, 'Small'), turnStartedAt }, CLAIMED);
      await fake.writer.settled('s1');

      expect(fake.written).toEqual([
        { seq: 1, items: read?.items ?? null, listChanged },
      ]);
    },
  );
});
