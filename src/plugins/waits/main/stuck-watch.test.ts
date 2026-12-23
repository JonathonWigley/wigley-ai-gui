import { describe, expect, it, vi } from 'vitest';
import {
  type AgentEvent,
  MAIN_AGENT_ID,
  type TaskProcesses,
} from '../../../contracts/agent';
import type { ProcessInspector } from '../../../contracts/process-inspector';
import type {
  ProcessSample,
  SystemSample,
} from '../../../contracts/system-stats';
import { fakeSystemSample } from '../../../shared/fake-system-stats';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { createStuckWatch, type StuckWatchDeps } from './stuck-watch';

const PASS_MS = 15_000;
const END_MS = 10_000;
const PASSES_TO_CANDIDATE = 4;
const LOOKUPS = 3;

const ROW = 'row-1';
const HOST = 'host-1';
const TASK = 'b1x2';
const SHELL = 10;
const CAT = 11;
const FOUND: TaskProcesses = { rootPid: SHELL, outputPath: '/tasks/b1x2' };

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

function processSample(
  pid: number,
  ppid: number,
  name: string,
  cpuTimeMs: number,
): ProcessSample {
  return {
    pid,
    ppid,
    name,
    path: `/bin/${name}`,
    cpuTimeMs,
    rssBytes: 1024,
    gpuTimeNs: null,
  };
}

function taskStarted(
  overrides: Partial<Extract<AgentEvent, { type: 'taskStarted' }>> = {},
): AgentEvent {
  return {
    type: 'taskStarted',
    at: 1,
    taskId: TASK,
    agentId: MAIN_AGENT_ID,
    description: 'List the folder',
    command: 'eza',
    background: true,
    ...overrides,
  };
}

function taskFinished(outcome: 'done' | 'failed', taskId = TASK): AgentEvent {
  return { type: 'taskFinished', at: 2, taskId, outcome };
}

function startWatch() {
  const clock = fakeTimers();
  const machine = { catCpuMs: 3, outputAt: 500, catCall: 'read' };
  const logs: string[] = [];
  const systemStats = {
    sample: vi.fn(async () => ({
      ...fakeSystemSample(0),
      processes: [
        processSample(SHELL, 1, 'zsh', 5),
        processSample(CAT, SHELL, 'cat', machine.catCpuMs),
      ],
    })),
  };
  const processInspector = {
    openFiles: vi.fn<ProcessInspector['openFiles']>(async (pids) =>
      pids.map((pid) => ({
        pid,
        fd: 0,
        kind: 'unixSocket',
        name: '->0xa787aca0dcc4df2b',
      })),
    ),
    mainThreadCall: vi.fn<ProcessInspector['mainThreadCall']>(
      async () => machine.catCall,
    ),
    pipeMetByGrep: vi.fn<ProcessInspector['pipeMetByGrep']>(async () => null),
  };
  const chat = {
    findTask: vi.fn<StuckWatchDeps['chat']['findTask']>(async () => FOUND),
    stopTask: vi.fn<StuckWatchDeps['chat']['stopTask']>(() => true),
  };
  const files = { modified: vi.fn(async () => machine.outputAt) };
  const tell = vi.fn<StuckWatchDeps['tell']>();
  const watch = createStuckWatch({
    chat,
    systemStats,
    processInspector,
    files,
    timers: clock.timers,
    log: (message) => logs.push(message),
    tell,
  });
  const emit = (event: AgentEvent, hostSessionId = HOST) =>
    watch.agentEvent({
      sessionId: ROW,
      profileDir: null,
      hostSessionId,
      event,
      replayed: false,
    });
  const runPasses = async (count: number) => {
    for (let pass = 0; pass < count; pass++) {
      clock.runAfter(PASS_MS);
      await settle();
    }
  };
  return {
    clock,
    machine,
    logs,
    systemStats,
    processInspector,
    chat,
    files,
    tell,
    watch,
    emit,
    runPasses,
  };
}

type WatchRun = ReturnType<typeof startWatch>;

const raceChanges: { change: string; make(run: WatchRun): void }[] = [
  { change: 'the task ends', make: (run) => run.emit(taskFinished('failed')) },
  {
    change: 'a new process of the row reuses the task id',
    make(run) {
      run.watch.forget(ROW);
      run.emit(taskStarted());
    },
  },
  {
    change: 'the task id starts again',
    make: (run) => run.emit(taskStarted()),
  },
  { change: 'the watch stops', make: (run) => run.watch.stop() },
];

describe('createStuckWatch', () => {
  it('stops a stuck background task on its fourth equal reading and tells once on its end', async () => {
    const run = startWatch();
    run.emit(taskStarted());

    await run.runPasses(PASSES_TO_CANDIDATE - 1);
    expect(run.chat.stopTask).not.toHaveBeenCalled();
    await run.runPasses(1);
    expect(run.chat.stopTask.mock.calls).toEqual([[ROW, TASK]]);
    expect(run.chat.findTask).toHaveBeenCalledTimes(1);
    expect(run.tell).not.toHaveBeenCalled();

    run.emit(taskFinished('failed'));
    run.emit(taskFinished('failed'));
    await settle();

    expect(run.tell).toHaveBeenCalledTimes(1);
    expect(run.tell).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: ROW,
        hostSessionId: HOST,
        taskId: TASK,
        agentId: MAIN_AGENT_ID,
        subagentName: null,
        description: 'List the folder',
        isBackground: true,
      }),
      { how: 'reading', program: 'cat' },
    );
    expect(run.clock.armed.size).toBe(0);
  });

  it.each([
    { spawn: 'a spawn named scout', name: 'scout', subagentName: 'scout' },
    { spawn: 'no spawn', name: null, subagentName: 'agent-7' },
  ])(
    'tells the background state a task has at its end and $subagentName after $spawn',
    async ({ name, subagentName }) => {
      const run = startWatch();
      if (name !== null) {
        run.emit({
          type: 'agentSpawned',
          at: 0,
          agentId: 'agent-7',
          parentAgentId: MAIN_AGENT_ID,
          agentType: 'explorer',
          description: 'Map the folder',
          name,
          model: null,
          effort: null,
        });
      }
      run.emit(taskStarted({ agentId: 'agent-7', background: false }));
      run.emit({
        type: 'taskBackgrounded',
        at: 1,
        taskId: TASK,
        agentId: 'agent-7',
      });
      await run.runPasses(PASSES_TO_CANDIDATE);
      run.emit(taskFinished('failed'));
      await settle();

      expect(run.tell).toHaveBeenCalledWith(
        expect.objectContaining({
          agentId: 'agent-7',
          subagentName,
          isBackground: true,
        }),
        expect.anything(),
      );
    },
  );

  it.each([
    ...raceChanges,
    {
      change: 'a process of the task uses CPU time',
      make: (run: WatchRun) => void (run.machine.catCpuMs += 10),
    },
    {
      change: 'the output file grows',
      make: (run: WatchRun) => void (run.machine.outputAt += 10),
    },
    {
      change: 'the next sample fails',
      make: (run: WatchRun) =>
        void run.systemStats.sample.mockRejectedValueOnce(new Error('no ps')),
    },
  ])('stops nothing when $change while the probe runs', async ({ make }) => {
    const run = startWatch();
    const call = deferred<string | null>();
    run.processInspector.mainThreadCall.mockReturnValueOnce(call.promise);
    run.emit(taskStarted());
    await run.runPasses(PASSES_TO_CANDIDATE);
    expect(run.processInspector.mainThreadCall).toHaveBeenCalledTimes(1);

    make(run);
    call.resolve('read');
    await settle();

    expect(run.chat.stopTask).not.toHaveBeenCalled();
    expect(run.tell).not.toHaveBeenCalled();
  });

  it.each(raceChanges)(
    'stops nothing when $change while the last output time is read',
    async ({ make }) => {
      const run = startWatch();
      run.emit(taskStarted());
      await run.runPasses(PASSES_TO_CANDIDATE - 1);
      const lastOutputAt = deferred<number>();
      run.files.modified
        .mockResolvedValueOnce(run.machine.outputAt)
        .mockReturnValueOnce(lastOutputAt.promise);
      await run.runPasses(1);
      expect(run.processInspector.mainThreadCall).toHaveBeenCalledTimes(1);

      make(run);
      lastOutputAt.resolve(run.machine.outputAt);
      await settle();

      expect(run.chat.stopTask).not.toHaveBeenCalled();
    },
  );

  it('starts the quiet spell over when the output file time cannot be read', async () => {
    const run = startWatch();
    run.emit(taskStarted());
    await run.runPasses(PASSES_TO_CANDIDATE - 1);
    run.files.modified.mockRejectedValueOnce(new Error('no such file'));
    await run.runPasses(1);

    await run.runPasses(PASSES_TO_CANDIDATE - 1);
    expect(run.chat.stopTask).not.toHaveBeenCalled();
    await run.runPasses(1);
    expect(run.chat.stopTask).toHaveBeenCalledTimes(1);
  });

  it('gives a restarted task id none of the readings its earlier task had', async () => {
    const run = startWatch();
    run.emit(taskStarted());
    await run.runPasses(PASSES_TO_CANDIDATE - 1);
    const lookup = deferred<TaskProcesses | null>();
    run.chat.findTask.mockReturnValueOnce(lookup.promise);
    run.emit(taskStarted());
    await run.runPasses(1);

    run.emit(taskStarted());
    lookup.resolve(FOUND);
    await settle();
    await run.runPasses(PASSES_TO_CANDIDATE - 1);
    expect(run.chat.stopTask).not.toHaveBeenCalled();

    await run.runPasses(1);
    expect(run.chat.stopTask).toHaveBeenCalledTimes(1);
  });

  it.each([
    { answer: 'null', find: async () => null },
    {
      answer: 'a rejection',
      find: () => Promise.reject(new Error('lsof timed out')),
    },
  ])(
    'looks a task up three times on $answer, then samples no more for it',
    async ({ find }) => {
      const run = startWatch();
      run.chat.findTask.mockImplementation(find);
      run.emit(taskStarted());

      await run.runPasses(LOOKUPS + PASSES_TO_CANDIDATE);

      expect(run.chat.findTask).toHaveBeenCalledTimes(LOOKUPS);
      expect(run.systemStats.sample).toHaveBeenCalledTimes(LOOKUPS);
      expect(run.clock.armed.size).toBe(0);
    },
  );

  it('probes a healthy candidate once per quiet spell', async () => {
    const run = startWatch();
    run.machine.catCall = 'kevent';
    run.emit(taskStarted());

    await run.runPasses(PASSES_TO_CANDIDATE + 3);
    expect(run.processInspector.openFiles).toHaveBeenCalledTimes(1);

    run.machine.catCpuMs += 10;
    await run.runPasses(PASSES_TO_CANDIDATE);
    expect(run.processInspector.openFiles).toHaveBeenCalledTimes(2);
    expect(run.chat.stopTask).not.toHaveBeenCalled();
  });

  it('probes a second candidate only once the first is judged', async () => {
    const run = startWatch();
    const call = deferred<string | null>();
    run.processInspector.mainThreadCall.mockReturnValueOnce(call.promise);
    run.emit(taskStarted());
    run.emit(taskStarted({ taskId: 'b2y3' }));

    await run.runPasses(PASSES_TO_CANDIDATE);
    expect(run.processInspector.openFiles).toHaveBeenCalledTimes(1);

    call.resolve('kevent');
    await settle();
    expect(run.processInspector.openFiles).toHaveBeenCalledTimes(2);
    expect(run.chat.stopTask.mock.calls).toEqual([[ROW, 'b2y3']]);
  });

  it('holds one timer while a task is held and none with no task', () => {
    const run = startWatch();
    expect(run.clock.armed.size).toBe(0);

    run.emit(taskStarted());
    run.emit(taskStarted({ taskId: 'b2y3' }));
    expect(run.clock.armed.size).toBe(1);

    run.emit(taskFinished('done'));
    expect(run.clock.armed.size).toBe(1);
    run.emit(taskFinished('done', 'b2y3'));
    expect(run.clock.armed.size).toBe(0);
  });

  it('sets the next timer only once the running pass ends', async () => {
    const run = startWatch();
    const sample = deferred<SystemSample>();
    run.systemStats.sample.mockReturnValueOnce(sample.promise);
    run.emit(taskStarted());
    await run.runPasses(1);

    run.emit(taskStarted({ taskId: 'b2y3' }));
    expect(run.clock.armed.size).toBe(0);

    sample.resolve(fakeSystemSample(0));
    await settle();
    expect(run.clock.armed.size).toBe(1);
  });

  it('starts every spell over on a rejected sample and logs the first of a run', async () => {
    const run = startWatch();
    run.emit(taskStarted());
    await run.runPasses(PASSES_TO_CANDIDATE - 1);
    run.systemStats.sample
      .mockRejectedValueOnce(new Error('no ps'))
      .mockRejectedValueOnce(new Error('no ps'));
    await run.runPasses(2);
    expect(run.logs.filter((line) => line.includes('no ps'))).toHaveLength(1);

    await run.runPasses(PASSES_TO_CANDIDATE - 1);
    expect(run.chat.stopTask).not.toHaveBeenCalled();
    await run.runPasses(1);
    expect(run.chat.stopTask).toHaveBeenCalledTimes(1);

    run.systemStats.sample.mockRejectedValueOnce(new Error('no ps'));
    await run.runPasses(1);
    expect(run.logs.filter((line) => line.includes('no ps'))).toHaveLength(2);
  });

  it.each<{ end: string; make(run: WatchRun): void }>([
    { end: 'done', make: (run) => run.emit(taskFinished('done')) },
    {
      end: 'no end in time',
      make(run) {
        run.clock.runAfter(END_MS);
        run.emit(taskFinished('failed'));
      },
    },
    { end: 'its row forgotten', make: (run) => run.watch.forget(ROW) },
  ])('tells nothing after a stop with $end', async ({ make }) => {
    const run = startWatch();
    run.emit(taskStarted());
    await run.runPasses(PASSES_TO_CANDIDATE);
    expect(run.chat.stopTask).toHaveBeenCalledTimes(1);

    make(run);
    await settle();

    expect(run.tell).not.toHaveBeenCalled();
  });

  it.each([
    { isAsked: true, told: 1 },
    { isAsked: false, told: 0 },
  ])(
    'tells $told times when the end arrives inside a stop call answering $isAsked',
    async ({ isAsked, told }) => {
      const run = startWatch();
      run.chat.stopTask.mockImplementation(() => {
        run.emit(taskFinished('failed'));
        return isAsked;
      });
      run.emit(taskStarted());
      await run.runPasses(PASSES_TO_CANDIDATE);

      expect(run.chat.stopTask).toHaveBeenCalledTimes(1);
      expect(run.tell).toHaveBeenCalledTimes(told);
    },
  );

  it.each([
    { host: HOST, timers: 0 },
    { host: 'host-before-clear', timers: 1 },
  ])(
    'holds $timers timers after the sessionEnded of $host',
    ({ host, timers }) => {
      const run = startWatch();
      run.emit(taskStarted());

      run.emit({ type: 'sessionEnded', at: 3 }, host);

      expect(run.clock.armed.size).toBe(timers);
    },
  );
});
