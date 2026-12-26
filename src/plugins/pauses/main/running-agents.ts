import { type AgentEvent, MAIN_AGENT_ID } from '../../../contracts/agent';

// `startedAt` is null for a call from before the app attached to its session,
// whose sleep until then no one measured.
export interface ToolCall {
  agentId: string;
  startedAt: number | null;
  sleptMs: number;
}

interface RunningSession {
  isTurnRunning: boolean;
  subagents: Set<string>;
  backgroundTasks: Set<string>;
  calls: Map<string, ToolCall>;
}

// The agents running in each session, and their open tool calls, from the
// harness's events. The main agent counts as running through its turn and
// while any subagent or background task of its session runs.
export interface RunningAgents {
  agentEvent(sessionId: string, event: AgentEvent, isReplayed: boolean): void;
  // Ends every agent of the session, its process gone.
  processEnded(sessionId: string): void;
  // The ids of the session's running agents, the main agent first.
  agentsOf(sessionId: string): string[];
  isSubagentRunning(sessionId: string, agentId: string): boolean;
  // Every session with a running agent.
  sessions(): string[];
  call(sessionId: string, toolUseId: string): ToolCall | undefined;
  openCalls(): ToolCall[];
}

function isRunning(session: RunningSession): boolean {
  return (
    session.isTurnRunning ||
    session.subagents.size > 0 ||
    session.backgroundTasks.size > 0
  );
}

function dropCallsOf(session: RunningSession, agentId: string) {
  for (const [toolUseId, call] of session.calls) {
    if (call.agentId === agentId) {
      session.calls.delete(toolUseId);
    }
  }
}

export function createRunningAgents(
  subagentEnded: (sessionId: string, agentId: string) => void,
): RunningAgents {
  const bySession = new Map<string, RunningSession>();

  function sessionOf(sessionId: string): RunningSession {
    let session = bySession.get(sessionId);
    if (session === undefined) {
      session = {
        isTurnRunning: false,
        subagents: new Set(),
        backgroundTasks: new Set(),
        calls: new Map(),
      };
      bySession.set(sessionId, session);
    }
    return session;
  }

  function processEnded(sessionId: string) {
    const session = bySession.get(sessionId);
    bySession.delete(sessionId);
    for (const agentId of session?.subagents ?? []) {
      subagentEnded(sessionId, agentId);
    }
  }

  return {
    agentEvent(sessionId, event, isReplayed) {
      switch (event.type) {
        case 'turnStarted':
          sessionOf(sessionId).isTurnRunning = true;
          return;
        case 'turnEnded': {
          const session = sessionOf(sessionId);
          session.isTurnRunning = false;
          dropCallsOf(session, MAIN_AGENT_ID);
          return;
        }
        case 'agentSpawned':
          sessionOf(sessionId).subagents.add(event.agentId);
          return;
        case 'agentFinished': {
          const session = sessionOf(sessionId);
          session.subagents.delete(event.agentId);
          dropCallsOf(session, event.agentId);
          subagentEnded(sessionId, event.agentId);
          return;
        }
        case 'taskStarted':
          if (event.background) {
            sessionOf(sessionId).backgroundTasks.add(event.taskId);
          }
          return;
        case 'taskBackgrounded':
          sessionOf(sessionId).backgroundTasks.add(event.taskId);
          return;
        case 'taskFinished':
          sessionOf(sessionId).backgroundTasks.delete(event.taskId);
          return;
        case 'toolStarted':
          sessionOf(sessionId).calls.set(event.toolUseId, {
            agentId: event.agentId,
            startedAt: isReplayed ? null : event.at,
            sleptMs: 0,
          });
          return;
        case 'toolFinished':
          sessionOf(sessionId).calls.delete(event.toolUseId);
          return;
        case 'sessionEnded':
          processEnded(sessionId);
          return;
      }
    },
    processEnded,
    agentsOf(sessionId) {
      const session = bySession.get(sessionId);
      return session !== undefined && isRunning(session)
        ? [MAIN_AGENT_ID, ...session.subagents]
        : [];
    },
    isSubagentRunning: (sessionId, agentId) =>
      bySession.get(sessionId)?.subagents.has(agentId) ?? false,
    sessions: () =>
      [...bySession]
        .filter(([, session]) => isRunning(session))
        .map(([sessionId]) => sessionId),
    call: (sessionId, toolUseId) =>
      bySession.get(sessionId)?.calls.get(toolUseId),
    openCalls: () =>
      [...bySession.values()].flatMap(({ calls }) => [...calls.values()]),
  };
}
