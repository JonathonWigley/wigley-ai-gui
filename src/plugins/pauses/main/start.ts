import {
  type AgentEvent,
  MAIN_AGENT_ID,
  type TurnBlock,
} from '../../../contracts/agent';
import type {
  ChannelShape,
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import { appNoteBlock } from '../../../shared/app-note';
import {
  type ChatMainEvents,
  chatMainKey,
  type ChatSessionInfo,
  chatSessionSlot,
} from '../../chat/contract';
import { sessionsMainKey } from '../../sessions/contract';
import {
  PAUSES_HOOK_TOOL_ENDED,
  type PausesMainEvents,
  type PausesMainExports,
  type PauseStart,
} from '../contract';
import { pausesManifest } from '../manifest';
import {
  type BookedPause,
  createPauseBook,
  type TakenPauses,
} from './pause-book';
import {
  blockWhy,
  pauseLine,
  ranLine,
  REQUEST_WHYS,
  sleepWhy,
  STOPPED_WHY,
} from './pause-text';
import { createRunningAgents, type ToolCall } from './running-agents';
import { createSleepWatch } from './sleep-watch';

type PausesApi = MainApi<
  typeof pausesManifest,
  ChannelShape,
  PausesMainEvents,
  QualifiedEvents<'chat', ChatMainEvents>
>;

// The built-in pauses open in one session.
interface SessionPauses {
  block: BookedPause | null;
  // When the turn was refused, until chat says the row is blocked for it.
  refusedAt: number | null;
  stopped: BookedPause | null;
  requests: BookedPause | null;
  // The start of a turn not yet known to be the agent at work: a slash command
  // the harness runs by itself starts one too.
  resumed: { at: number; isPast: boolean } | null;
  wasUserStopped: boolean;
  wasRunning: boolean;
}

// The hook gives up 3 s after it began to ask, and a pause taken after that is
// told to no one.
const LATEST_TAKE_MS = 2_500;
// How far the harness's run time may lie from the time since the call began
// before the call must have waited, on a permission card or another call.
const WAITED_MS = 5_000;

interface ToolEnded {
  toolUseId: string;
  tool: string;
  // The harness's own run time of the call; null when it gives none.
  durationMs: number | null;
}

function toolEndedOf(request: unknown): ToolEnded | null {
  const fields = (request ?? {}) as Record<string, unknown>;
  const { toolUseId, tool, durationMs } = fields;
  return typeof toolUseId === 'string' && typeof tool === 'string'
    ? {
        toolUseId,
        tool,
        durationMs: typeof durationMs === 'number' ? durationMs : null,
      }
    : null;
}

// How long a call the machine slept through really ran; null when that is not
// known, a call that waited before it ran included. The harness's run time may
// hold the sleep or not, by the clock it reads.
function ranMsOf(
  call: ToolCall,
  endedAt: number,
  durationMs: number | null,
): number | null {
  if (call.startedAt === null || call.sleptMs === 0) {
    return null;
  }
  const awakeMs = Math.max(0, endedAt - call.startedAt - call.sleptMs);
  if (durationMs === null) {
    return awakeMs;
  }
  const isNearAwake = (ms: number) => Math.abs(ms - awakeMs) <= WAITED_MS;
  const ranMs = [durationMs - call.sleptMs, durationMs].find(isNearAwake);
  return ranMs === undefined ? null : Math.max(0, ranMs);
}

function blockStart(
  sessionId: string,
  block: TurnBlock,
  at: number,
): PauseStart {
  return {
    sessionId,
    reason: block.reason,
    why: blockWhy(block),
    at,
    holdsUp: 'main',
    ...(block.resetsAt === null ? {} : { resetsAt: block.resetsAt }),
  };
}

export const pausesMainPart: MainPart<typeof pausesManifest> = {
  manifest: pausesManifest,
  start(api: PausesApi) {
    const { clock, platform, systemStats, timers, log } = api.services;
    const chat = api.dependency(chatMainKey);
    const chatSessions = api.state.read(chatSessionSlot);
    const bySession = new Map<string, SessionPauses>();
    const running = createRunningAgents((sessionId, agentId) =>
      book.subagentEnded(sessionId, agentId),
    );
    const watch = createSleepWatch({
      clock,
      timers,
      log,
      asleepMs: () => systemStats.asleepMs(),
      isAnyAgentRunning: () => running.sessions().length > 0,
      heldUpNow() {
        const why = sleepWhy(platform.os);
        const calls = running.openCalls();
        const sleepers = running
          .sessions()
          .map((sessionId) =>
            book.sleepers(sessionId, running.agentsOf(sessionId), why),
          );
        return (slept) => {
          for (const call of calls) {
            call.sleptMs += slept.ms;
          }
          for (const give of sleepers) {
            give(slept);
          }
        };
      },
    });
    const book = createPauseBook({
      agentsOf: running.agentsOf,
      isSubagentRunning: running.isSubagentRunning,
      afterReadings: watch.afterReadings,
      ended: (pause) => api.events.emit('ended', pause),
    });

    function pausesOf(sessionId: string): SessionPauses {
      let pauses = bySession.get(sessionId);
      if (pauses === undefined) {
        pauses = {
          block: null,
          refusedAt: null,
          stopped: null,
          requests: null,
          resumed: null,
          wasUserStopped: false,
          wasRunning: false,
        };
        bySession.set(sessionId, pauses);
      }
      return pauses;
    }

    // `isPast` for an end read from a replay: the pause was over before the
    // app attached, so it is told to no one. A replay also holds events from
    // before the pause, which end nothing.
    function end(
      pauses: SessionPauses,
      which: 'block' | 'stopped' | 'requests',
      at: number,
      isPast = false,
    ) {
      const pause = pauses[which];
      if (pause === null || (isPast && at < pause.startedAt)) {
        return;
      }
      pauses[which] = null;
      if (isPast) {
        pause.discard();
      } else {
        pause.end(at);
      }
    }

    function mainResumes(pauses: SessionPauses, at: number, isPast = false) {
      pauses.resumed = null;
      end(pauses, 'block', at, isPast);
      end(pauses, 'stopped', at, isPast);
      end(pauses, 'requests', at, isPast);
    }

    // The main agent did something only a turn of its own does.
    function mainWorked(pauses: SessionPauses) {
      if (pauses.resumed !== null) {
        mainResumes(pauses, pauses.resumed.at, pauses.resumed.isPast);
      }
    }

    function userStopped(sessionId: string) {
      const pauses = pausesOf(sessionId);
      pauses.resumed = null;
      if (pauses.stopped !== null) {
        return;
      }
      const at = clock.now();
      end(pauses, 'requests', at);
      pauses.stopped = book.begin({
        sessionId,
        reason: 'stopped',
        why: STOPPED_WHY,
        at,
        holdsUp: 'main',
      });
    }

    function blockedChanged(
      { sessionId, blocked, replaying }: ChatSessionInfo,
      pauses: SessionPauses,
    ) {
      if (blocked === null) {
        end(pauses, 'block', clock.now(), replaying);
      } else if (pauses.refusedAt !== null) {
        const at = pauses.refusedAt;
        pauses.refusedAt = null;
        end(pauses, 'block', at, replaying);
        end(pauses, 'requests', at, replaying);
        pauses.block = book.begin(blockStart(sessionId, blocked, at));
      }
    }

    function applyEvent(
      sessionId: string,
      event: AgentEvent,
      isReplayed: boolean,
    ) {
      // It can come after the row closed, whose record is gone.
      if (event.type === 'sessionEnded') {
        return;
      }
      const pauses = pausesOf(sessionId);
      switch (event.type) {
        case 'turnStarted':
          pauses.resumed = { at: event.at, isPast: isReplayed };
          end(pauses, 'requests', event.at, isReplayed);
          return;
        case 'toolStarted':
          if (event.agentId === MAIN_AGENT_ID) {
            mainWorked(pauses);
          }
          return;
        case 'replyEnded':
          mainWorked(pauses);
          return;
        case 'turnEnded':
          pauses.resumed = null;
          return;
        case 'turnBlocked':
          pauses.refusedAt = event.at;
          return;
        case 'requestsFailing':
          end(pauses, 'requests', event.at, isReplayed);
          pauses.requests = book.begin({
            sessionId,
            reason: event.cause,
            why: REQUEST_WHYS[event.cause],
            at: event.at,
            holdsUp: 'running',
          });
          return;
        case 'requestsRecovered':
          end(pauses, 'requests', event.at, isReplayed);
          return;
      }
    }

    function linesOf({ pauses }: TakenPauses): string {
      const now = clock.now();
      return pauses.map((pause) => pauseLine(pause, now)).join('\n');
    }

    function forget(sessionId: string) {
      bySession.delete(sessionId);
      book.forget(sessionId);
    }

    function processGone({ sessionId }: { sessionId: string }) {
      watch.look();
      running.processEnded(sessionId);
      watch.runningChanged();
    }

    for (const [sessionId, info] of chatSessions.all()) {
      const pauses = pausesOf(sessionId);
      pauses.wasUserStopped = info.userStopped;
      pauses.wasRunning = info.running;
    }
    chatSessions.on((sessionId, info) => {
      if (info === undefined) {
        forget(sessionId);
        return;
      }
      watch.look();
      const pauses = pausesOf(sessionId);
      blockedChanged(info, pauses);
      if (info.userStopped && !pauses.wasUserStopped) {
        userStopped(sessionId);
      }
      pauses.wasUserStopped = info.userStopped;
      // A row can rest with no `processEnded`, its harness gone.
      if (pauses.wasRunning && !info.running) {
        processGone({ sessionId });
      }
      pauses.wasRunning = info.running;
    });
    api.events.on('chat.agentEvent', ({ sessionId, event, replayed }) => {
      watch.look();
      applyEvent(sessionId, event, replayed);
      running.agentEvent(sessionId, event, replayed);
      watch.runningChanged();
    });
    api.events.on('chat.turnInterrupted', ({ sessionId }) => {
      watch.look();
      userStopped(sessionId);
    });
    api.events.on('chat.processStarted', processGone);
    api.events.on('chat.processEnded', processGone);
    api.events.on('chat.sessionClosed', (closed) => {
      processGone(closed);
      forget(closed.sessionId);
    });
    api.events.on('chat.sessionCleared', ({ sessionId }) => forget(sessionId));

    chat.addSendPrefix(({ rowId }) => {
      watch.look();
      mainResumes(pausesOf(rowId), clock.now());
      const taken = book.take(rowId, MAIN_AGENT_ID);
      return taken === null
        ? null
        : {
            text: appNoteBlock('pauses', linesOf(taken)),
            delivered() {},
            returned: () => taken.giveBack(),
          };
    });

    api
      .dependency(sessionsMainKey)
      .addHookHandler(PAUSES_HOOK_TOOL_ENDED, async (session, request) => {
        const ended = toolEndedOf(request);
        if (ended === null) {
          return {};
        }
        const endedAt = clock.now();
        const call = running.call(session.id, ended.toolUseId);
        watch.look();
        await new Promise<void>((resolve) => watch.afterReadings(resolve));
        // Chat waits up to 2 s for a call it does not know.
        if (!book.owesAny(session.id)) {
          return {};
        }
        const agentId =
          call?.agentId ?? (await chat.toolCaller(session.id, ended.toolUseId));
        const isTooLate = clock.now() - endedAt > LATEST_TAKE_MS;
        const taken =
          agentId === null || isTooLate ? null : book.take(session.id, agentId);
        if (taken === null) {
          return {};
        }
        const lines = linesOf(taken);
        const ranMs =
          call === undefined ? null : ranMsOf(call, endedAt, ended.durationMs);
        return {
          text:
            ranMs === null ? lines : `${lines} ${ranLine(ended.tool, ranMs)}`,
        };
      });

    return {
      commands: {},
      exports: (consumer): PausesMainExports => ({
        begin(pause) {
          watch.look();
          const booked = book.begin(pause);
          const held = consumer.track({
            dispose: () => booked.end(clock.now()),
          });
          return {
            end(at) {
              watch.look();
              booked.end(at);
              held.dispose();
            },
          };
        },
      }),
      dispose() {
        watch.stop();
      },
    };
  },
};
