import {
  type AgentEvent,
  MAIN_AGENT_ID,
  type TaskProcesses,
} from '../../../contracts/agent';
import type { Timers } from '../../../contracts/ambient';
import type { Files } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type {
  ProcessSample,
  SystemStats,
} from '../../../contracts/system-stats';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { errorText } from '../../../shared/error-text';
import { TIMED_OUT, withinDeadline } from '../../../shared/within-deadline';
import type { ChatMainExports } from '../../chat/contract';

const READ_WAIT_MS = 5_000;

const MS_PER_MINUTE = 60_000;

const SUBAGENT_QUIET_MS = 10 * MS_PER_MINUTE;

const DESCRIPTION_MAX = 80;

const ITEM_LINES_MAX = 10;

export type WorkState = 'running' | 'ended' | 'unknown';

export interface WaitedItem {
  id: string;
  kind: 'subagent' | 'task';
  label: string;
  state: WorkState;
  lastAt: number | null;
  tool: string | null;
}

export interface WaitedWork {
  agentEvent(sessionId: string, event: AgentEvent): void;
  forget(sessionId: string): void;
  holds(sessionId: string, id: string): boolean;
  look(sessionId: string): Promise<void>;
  read(sessionId: string): Promise<readonly WaitedItem[]>;
}

export interface WaitedWorkDeps {
  findTask: ChatMainExports['findTask'];
  systemStats: SystemStats;
  files: Pick<Files, 'modified'>;
  now(): number;
  timers: Timers;
  log: PluginLog;
}

interface Subagent {
  parentAgentId: string;
  isLaunched: boolean;
  description: string;
  lastAt: number;
  openTools: Map<string, string>;
}

interface Task {
  agentId: string;
  description: string;
  command: string | null;
  isBackground: boolean;
  processes: TaskProcesses | null;
}

interface Row {
  subagents: Map<string, Subagent>;
  tasks: Map<string, Task>;
}

interface TaskReading {
  state: WorkState;
  lastAt: number | null;
}

const UNREAD: TaskReading = { state: 'unknown', lastAt: null };

export function createWaitedWork(deps: WaitedWorkDeps): WaitedWork {
  const { log } = deps;
  const rows = new Map<string, Row>();

  function rowOf(sessionId: string): Row {
    const row = rows.get(sessionId) ?? {
      subagents: new Map<string, Subagent>(),
      tasks: new Map<string, Task>(),
    };
    rows.set(sessionId, row);
    return row;
  }

  function noteActivity(sessionId: string, event: AgentEvent): void {
    if (!('agentId' in event)) {
      return;
    }
    const subagent = rows.get(sessionId)?.subagents.get(event.agentId);
    if (subagent === undefined) {
      return;
    }
    subagent.lastAt = event.at;
    if (event.type === 'toolStarted') {
      subagent.openTools.set(event.toolUseId, event.tool);
    }
    if (event.type === 'toolFinished') {
      subagent.openTools.delete(event.toolUseId);
    }
  }

  async function sampled(): Promise<ProcessSample[] | null> {
    try {
      const processes = await deps.systemStats.processes();
      return processes.map((process) => ({ ...process, gpuTimeNs: null }));
    } catch (error) {
      log(`waited work: processes not sampled: ${errorText(error)}`);
      return null;
    }
  }

  async function lookUp(
    sessionId: string,
    taskId: string,
    task: Task,
    processes: readonly ProcessSample[],
  ): Promise<TaskProcesses | null | undefined> {
    try {
      const found = await deps.findTask(sessionId, taskId, processes);
      if (found !== null) {
        task.processes = found;
      }
      return found;
    } catch (error) {
      log(
        `waited work: task ${taskId} of ${sessionId} not looked up: ${errorText(error)}`,
      );
      return undefined;
    }
  }

  async function stateOf(
    sessionId: string,
    taskId: string,
    task: Task,
    processes: readonly ProcessSample[],
  ): Promise<WorkState> {
    const known = task.processes;
    const found = await lookUp(sessionId, taskId, task, processes);
    if (found === undefined) {
      return 'unknown';
    }
    if (found !== null) {
      return 'running';
    }
    const isGone =
      known !== null && !processes.some(({ pid }) => pid === known.rootPid);
    return isGone ? 'ended' : 'unknown';
  }

  async function outputTime(task: Task): Promise<number | null> {
    if (task.processes === null) {
      return null;
    }
    try {
      return await deps.files.modified(task.processes.outputPath);
    } catch {
      return null;
    }
  }

  async function readTasks(
    sessionId: string,
    tasks: readonly [string, Task][],
  ): Promise<ReadonlyMap<Task, TaskReading>> {
    if (tasks.length === 0) {
      return new Map();
    }
    const processes = await sampled();
    const readings = await Promise.all(
      tasks.map(async ([taskId, task]): Promise<[Task, TaskReading]> => {
        const state =
          processes === null
            ? 'unknown'
            : await stateOf(sessionId, taskId, task, processes);
        return [task, { state, lastAt: await outputTime(task) }];
      }),
    );
    return new Map(readings);
  }

  async function readWithinDeadline(
    sessionId: string,
    tasks: readonly [string, Task][],
  ): Promise<ReadonlyMap<Task, TaskReading>> {
    const notRead = (reason: string): ReadonlyMap<Task, TaskReading> => {
      log(`waited work: tasks of ${sessionId} not read: ${reason}`);
      return new Map();
    };
    try {
      const readings = await withinDeadline(
        readTasks(sessionId, tasks),
        deps.timers,
        READ_WAIT_MS,
      );
      return readings === TIMED_OUT ? notRead('timed out') : readings;
    } catch (error) {
      return notRead(errorText(error));
    }
  }

  return {
    agentEvent(sessionId, event) {
      switch (event.type) {
        case 'agentSpawned':
          if (event.agentId !== MAIN_AGENT_ID) {
            rowOf(sessionId).subagents.set(event.agentId, {
              parentAgentId: event.parentAgentId,
              isLaunched: false,
              description: event.description,
              lastAt: event.at,
              openTools: new Map(),
            });
          }
          return;
        case 'agentLaunched': {
          const subagent = rows.get(sessionId)?.subagents.get(event.agentId);
          if (subagent !== undefined) {
            subagent.isLaunched = true;
          }
          noteActivity(sessionId, event);
          return;
        }
        case 'agentFinished':
          rows.get(sessionId)?.subagents.delete(event.agentId);
          return;
        case 'taskStarted':
          rowOf(sessionId).tasks.set(event.taskId, {
            agentId: event.agentId,
            description: event.description,
            command: event.command,
            isBackground: event.background,
            processes: null,
          });
          noteActivity(sessionId, event);
          return;
        case 'taskBackgrounded': {
          const task = rows.get(sessionId)?.tasks.get(event.taskId);
          if (task !== undefined) {
            task.isBackground = true;
          }
          noteActivity(sessionId, event);
          return;
        }
        case 'taskFinished':
          rows.get(sessionId)?.tasks.delete(event.taskId);
          return;
        case 'sessionEnded':
          rows.delete(sessionId);
          return;
        default:
          noteActivity(sessionId, event);
      }
    },
    forget(sessionId) {
      rows.delete(sessionId);
    },
    holds(sessionId, id) {
      const row = rows.get(sessionId);
      return row !== undefined && (row.tasks.has(id) || row.subagents.has(id));
    },
    async look(sessionId) {
      const unfound = [...(rows.get(sessionId)?.tasks ?? [])].filter(
        ([, task]) => task.processes === null,
      );
      if (unfound.length === 0) {
        return;
      }
      const processes = await sampled();
      if (processes === null) {
        return;
      }
      await Promise.all(
        unfound.map(([taskId, task]) =>
          lookUp(sessionId, taskId, task, processes),
        ),
      );
    },
    async read(sessionId) {
      const readings = await readWithinDeadline(sessionId, [
        ...(rows.get(sessionId)?.tasks ?? []),
      ]);
      const row = rows.get(sessionId);
      return row === undefined ? [] : itemsOf(row, readings, deps.now());
    },
  };
}

function itemsOf(
  row: Row,
  readings: ReadonlyMap<Task, TaskReading>,
  now: number,
): WaitedItem[] {
  const tasks = [...row.tasks].map(([id, task]) => ({
    id,
    agentId: task.agentId,
    item: {
      id,
      kind: 'task' as const,
      label: taskLabel(task, row.subagents.get(task.agentId)),
      ...(readings.get(task) ?? UNREAD),
      tool: null,
    },
  }));
  const isActive = (id: string, subagent: Subagent): boolean =>
    now - subagent.lastAt <= SUBAGENT_QUIET_MS ||
    tasks.some(
      ({ agentId, item }) => agentId === id && item.state === 'running',
    );
  const isAlive = (
    id: string,
    subagent: Subagent,
    seen: Set<string>,
  ): boolean => {
    if (seen.has(id)) {
      return false;
    }
    seen.add(id);
    return (
      isActive(id, subagent) ||
      [...row.subagents].some(
        ([childId, child]) =>
          child.parentAgentId === id &&
          !child.isLaunched &&
          isAlive(childId, child, seen),
      )
    );
  };
  const subagents = [...row.subagents].map(([id, subagent]): WaitedItem => {
    return {
      id,
      kind: 'subagent',
      label: `Subagent "${descriptionOf(subagent.description)}"`,
      state: isAlive(id, subagent, new Set()) ? 'running' : 'unknown',
      lastAt: subagent.lastAt,
      tool: [...subagent.openTools.values()].at(-1) ?? null,
    };
  });
  return [...subagents, ...tasks.map(({ item }) => item)];
}

function taskLabel(task: Task, owner: Subagent | undefined): string {
  const kind = task.isBackground ? 'Background task' : 'Command';
  const ofOwner =
    owner === undefined
      ? ''
      : ` of subagent "${descriptionOf(owner.description)}"`;
  return `${kind} "${descriptionOf(task.description, task.command)}"${ofOwner}`;
}

function descriptionOf(
  description: string,
  command: string | null = null,
): string {
  const text = [description, command ?? '']
    .map((each) => each.replace(/\s+/g, ' ').trim())
    .find((each) => each !== '');
  return cutToCodePoints(text ?? 'no description', DESCRIPTION_MAX);
}

const STATE_ORDER: Record<WorkState, number> = {
  ended: 0,
  unknown: 1,
  running: 2,
};

const STATE_WORDS: Record<WorkState, string> = {
  ended: 'no longer running',
  unknown: 'unknown if it still runs',
  running: 'running',
};

function ageText(ms: number): string {
  const minutes = Math.floor(ms / MS_PER_MINUTE);
  if (minutes < 1) {
    return 'less than a minute ago';
  }
  return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
}

function lastText(item: WaitedItem, now: number): string {
  const ofSubagent = item.kind === 'subagent';
  if (item.lastAt === null) {
    return ofSubagent ? 'last activity unknown' : 'last output unknown';
  }
  const age = ageText(now - item.lastAt);
  if (!ofSubagent) {
    return `last output ${age}`;
  }
  const inTool = item.tool === null ? '' : ` in ${item.tool}`;
  return `last active ${age}${inTool}`;
}

export function waitedLines(
  items: readonly WaitedItem[],
  count: number,
  now: number,
): string[] {
  const sorted = items.toSorted(
    (a, b) =>
      STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
      (a.lastAt ?? 0) - (b.lastAt ?? 0),
  );
  const lines = sorted
    .slice(0, ITEM_LINES_MAX)
    .map(
      (item) =>
        `- ${item.label}: ${STATE_WORDS[item.state]}, ${lastText(item, now)}.`,
    );
  if (sorted.length > ITEM_LINES_MAX) {
    lines.push(`- ${sorted.length - ITEM_LINES_MAX} more not listed.`);
  }
  if (count > items.length) {
    lines.push(
      `- ${count - items.length} more the app has no record of: unknown if running.`,
    );
  }
  return lines;
}
