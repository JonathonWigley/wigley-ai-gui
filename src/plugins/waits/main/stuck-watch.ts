import { MAIN_AGENT_ID, type TaskProcesses } from '../../../contracts/agent';
import type { Timers } from '../../../contracts/ambient';
import type { Files } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type { ProcessInspector } from '../../../contracts/process-inspector';
import type {
  ProcessSample,
  SystemStats,
} from '../../../contracts/system-stats';
import { errorText } from '../../../shared/error-text';
import { createPendingTick } from '../../../shared/pending-tick';
import { TIMED_OUT, withinDeadline } from '../../../shared/within-deadline';
import type { ChatAgentEvent, ChatMainExports } from '../../chat/contract';
import { isCandidate, type QuietSpell, readingOf, withReading } from './quiet';
import { type StuckCause, stuckCauseOf, treeOf } from './stuck-test';

const SAMPLE_INTERVAL_MS = 15_000;
const STOPPED_END_TIMEOUT_MS = 10_000;
const MAX_LOOKUPS = 3;

type TaskEnd = 'done' | 'failed' | 'dropped';

export interface WatchedTask {
  sessionId: string;
  hostSessionId: string;
  taskId: string;
  agentId: string;
  subagentName: string | null;
  description: string;
  isBackground: boolean;
}

interface HeldTask extends WatchedTask {
  processes: TaskProcesses | null;
  lookups: number;
  spell: QuietSpell | null;
  ended: Promise<TaskEnd>;
  end(how: TaskEnd): void;
}

interface HeldRow {
  hostSessionId: string;
  tasks: Map<string, HeldTask>;
  subagentNames: Map<string, string>;
}

export interface StuckWatchDeps {
  chat: Pick<ChatMainExports, 'findTask' | 'stopTask'>;
  systemStats: SystemStats;
  processInspector: ProcessInspector;
  files: Pick<Files, 'modified'>;
  timers: Timers;
  log: PluginLog;
  tell(task: WatchedTask, cause: StuckCause): void;
}

export interface StuckWatch {
  agentEvent(event: ChatAgentEvent): void;
  forget(sessionId: string): void;
  stop(): void;
}

export function createStuckWatch(deps: StuckWatchDeps): StuckWatch {
  const { chat, log } = deps;
  const rows = new Map<string, HeldRow>();
  const nextPass = createPendingTick(deps.timers, SAMPLE_INTERVAL_MS, () => {
    void runPass();
  });
  let isPassRunning = false;
  let isSampleFailing = false;
  let isStopped = false;

  function heldTasks(): HeldTask[] {
    return [...rows.values()].flatMap((row) => [...row.tasks.values()]);
  }

  function isHeld(task: HeldTask): boolean {
    return rows.get(task.sessionId)?.tasks.get(task.taskId) === task;
  }

  function scheduleNextPass() {
    const isPassNeeded = heldTasks().some(canBeFound);
    nextPass.setNeeded(isPassNeeded && !isPassRunning && !isStopped);
  }

  function rowOf(sessionId: string, hostSessionId: string): HeldRow {
    const row = rows.get(sessionId) ?? {
      hostSessionId,
      tasks: new Map<string, HeldTask>(),
      subagentNames: new Map<string, string>(),
    };
    row.hostSessionId = hostSessionId;
    rows.set(sessionId, row);
    return row;
  }

  function endTask(row: HeldRow, taskId: string, how: TaskEnd) {
    const task = row.tasks.get(taskId);
    row.tasks.delete(taskId);
    task?.end(how);
  }

  function forget(sessionId: string) {
    const row = rows.get(sessionId);
    if (row === undefined) {
      return;
    }
    rows.delete(sessionId);
    for (const taskId of row.tasks.keys()) {
      endTask(row, taskId, 'dropped');
    }
    scheduleNextPass();
  }

  async function runPass() {
    isPassRunning = true;
    try {
      await readAndTest(heldTasks().filter(canBeFound));
    } finally {
      isPassRunning = false;
      scheduleNextPass();
    }
  }

  async function readAndTest(tasks: readonly HeldTask[]) {
    const processes = await sampledProcesses();
    if (processes === null) {
      return;
    }
    for (const task of tasks) {
      await read(task, processes);
    }
    for (const task of tasks) {
      await testCandidate(task, processes);
    }
  }

  async function sampledProcesses(): Promise<ProcessSample[] | null> {
    try {
      const { processes } = await deps.systemStats.sample();
      isSampleFailing = false;
      return processes;
    } catch (error) {
      if (!isSampleFailing) {
        log(`processes not sampled: ${errorText(error)}`);
      }
      isSampleFailing = true;
      for (const task of heldTasks()) {
        task.spell = null;
      }
      return null;
    }
  }

  async function read(task: HeldTask, processes: readonly ProcessSample[]) {
    if (!isHeld(task)) {
      return;
    }
    const found = task.processes ?? (await lookUp(task, processes));
    if (found === null) {
      return;
    }
    const reading = await currentReading(found, processes);
    task.spell = reading === null ? null : withReading(task.spell, reading);
  }

  async function lookUp(
    task: HeldTask,
    processes: readonly ProcessSample[],
  ): Promise<TaskProcesses | null> {
    task.lookups += 1;
    try {
      task.processes = await chat.findTask(
        task.sessionId,
        task.taskId,
        processes,
      );
    } catch (error) {
      log(`${labelOf(task)}: not looked up: ${errorText(error)}`);
    }
    return task.processes;
  }

  async function currentReading(
    { rootPid, outputPath }: TaskProcesses,
    processes: readonly ProcessSample[],
  ): Promise<string | null> {
    const tree = treeOf(rootPid, processes);
    return tree.length === 0
      ? null
      : readingOf(tree, await modifiedOrNull(deps.files, outputPath));
  }

  async function testCandidate(
    task: HeldTask,
    processes: readonly ProcessSample[],
  ) {
    const { processes: found, spell } = task;
    if (!isHeld(task) || found === null || spell === null) {
      return;
    }
    if (!isCandidate(spell)) {
      return;
    }
    task.spell = { ...spell, isTested: true };
    const cause = await stuckCauseOf(
      found.rootPid,
      treeOf(found.rootPid, processes),
      deps.processInspector,
    );
    if (!isHeld(task)) {
      return;
    }
    if (cause === null) {
      log(`${labelOf(task)}: quiet but not stuck, left running`);
      return;
    }
    const latestProcesses = await sampledProcesses();
    if (latestProcesses === null) {
      return;
    }
    const latestReading = await currentReading(found, latestProcesses);
    if (!isHeld(task)) {
      return;
    }
    if (latestReading !== spell.reading) {
      log(`${labelOf(task)}: moved again after its test, left running`);
      return;
    }
    stopStuckTask(task, cause);
  }

  function stopStuckTask(task: HeldTask, cause: StuckCause) {
    if (!chat.stopTask(task.sessionId, task.taskId)) {
      return;
    }
    log(`${labelOf(task)}: stopped, ${cause.program} stuck ${cause.how}`);
    void tellOnceEnded(task, cause);
  }

  async function tellOnceEnded(task: HeldTask, cause: StuckCause) {
    const end = await withinDeadline(
      task.ended,
      deps.timers,
      STOPPED_END_TIMEOUT_MS,
    );
    if (end === TIMED_OUT) {
      log(`${labelOf(task)}: no end after its stop, session not told`);
    } else if (end === 'failed') {
      deps.tell(task, cause);
    }
  }

  return {
    agentEvent({ sessionId, hostSessionId, event }) {
      switch (event.type) {
        case 'agentSpawned':
          rowOf(sessionId, hostSessionId).subagentNames.set(
            event.agentId,
            event.name,
          );
          return;
        case 'taskStarted': {
          const { taskId, agentId, description, background } = event;
          const row = rowOf(sessionId, hostSessionId);
          const { promise, resolve } = Promise.withResolvers<TaskEnd>();
          endTask(row, taskId, 'dropped');
          row.tasks.set(taskId, {
            sessionId,
            hostSessionId,
            taskId,
            agentId,
            subagentName: subagentNameOf(row, agentId),
            description,
            isBackground: background,
            processes: null,
            lookups: 0,
            spell: null,
            ended: promise,
            end: resolve,
          });
          scheduleNextPass();
          return;
        }
        case 'taskBackgrounded': {
          const task = rows.get(sessionId)?.tasks.get(event.taskId);
          if (task !== undefined) {
            task.isBackground = true;
          }
          return;
        }
        case 'taskFinished': {
          const row = rows.get(sessionId);
          if (row !== undefined) {
            endTask(row, event.taskId, event.outcome);
            scheduleNextPass();
          }
          return;
        }
        case 'sessionEnded':
          if (rows.get(sessionId)?.hostSessionId === hostSessionId) {
            forget(sessionId);
          }
      }
    },
    forget,
    stop() {
      isStopped = true;
      for (const sessionId of rows.keys()) {
        forget(sessionId);
      }
    },
  };
}

function canBeFound(task: HeldTask): boolean {
  return task.processes !== null || task.lookups < MAX_LOOKUPS;
}

function subagentNameOf(row: HeldRow, agentId: string): string | null {
  return agentId === MAIN_AGENT_ID
    ? null
    : (row.subagentNames.get(agentId) ?? agentId);
}

function labelOf({ sessionId, taskId }: WatchedTask): string {
  return `task ${taskId} of ${sessionId}`;
}

async function modifiedOrNull(
  files: Pick<Files, 'modified'>,
  path: string,
): Promise<number | null> {
  try {
    return await files.modified(path);
  } catch {
    return null;
  }
}
