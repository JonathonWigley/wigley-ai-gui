import type {
  ChannelShape,
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import { type LatestUsage, withAgentEvent } from '../../../shared/latest-usage';
import { type ChatMainEvents, chatMainKey } from '../../chat/contract';
import { workflowFlowsSlot } from '../../workflow/contract';
import { autoCompactMinTokensSlot } from '../contract';
import { autoCompactManifest } from '../manifest';
import {
  type AgentWaits,
  agentWaitReason,
  withCompactStarted,
  withFlow,
  withoutWait,
  withWaitEvent,
} from './agent-wait';
import { registerDemoSteps } from './demo-steps';
import {
  compactionDeadlineMs,
  restartCompacts,
  sendGateVerdict,
} from './send-gate';

type AutoCompactApi = MainApi<
  typeof autoCompactManifest,
  ChannelShape,
  Record<never, never>,
  QualifiedEvents<'chat', ChatMainEvents>
>;

// Folds `chat.agentEvent` into each host session's last main usage, and gives
// chat a send gate over it, the threshold for the harness's own idle
// compaction, and a restart gate that compacts a restarted session above the
// same threshold. Each reads `minTokens` at each ask, so a settings change
// applies at the next send, process start or restart. It also compacts a
// session waiting on its subagents through chat's `compact`, asked at each
// `workflow.flows` change and each `chat.turnFinished`: the flow's turn end folds after chat's idle, and an
// idle can come after the flow's last change. A carried conversation drops the old
// host's usage and the row's wait. It registers the auto compact
// demo step's main half, which launches its cold sessions on the demo harness.
export const autoCompactMainPart: MainPart<typeof autoCompactManifest> = {
  manifest: autoCompactManifest,
  start(api: AutoCompactApi) {
    const chat = api.dependency(chatMainKey);
    const flows = api.state.read(workflowFlowsSlot);
    const minTokensSlot = api.state.publish(autoCompactMinTokensSlot);
    minTokensSlot.set(api.settings().minTokens);
    api.onSettingsChanged(({ minTokens }) => minTokensSlot.set(minTokens));
    let latest: LatestUsage = new Map();
    // Chat row id → the host session id its agent events carry now.
    const hostIds = new Map<string, string>();
    let waits: AgentWaits = new Map();

    const compactIfWaiting = (sessionId: string) => {
      const hostId = hostIds.get(sessionId);
      const reason = agentWaitReason({
        flow: flows.get(sessionId),
        usage: hostId === undefined ? null : (latest.get(hostId) ?? null),
        minTokens: api.settings().agentWaitMinTokens,
        phase: waits.get(sessionId),
      });
      if (reason !== null && chat.compact(sessionId, reason)) {
        waits = withCompactStarted(waits, sessionId);
      }
    };

    api.events.on('chat.agentEvent', ({ sessionId, hostSessionId, event }) => {
      latest = withAgentEvent(latest, hostSessionId, event);
      // A let-go process's end still arrives under its old host id.
      if (event.type !== 'sessionEnded') {
        hostIds.set(sessionId, hostSessionId);
      }
      waits = withWaitEvent(waits, sessionId, event);
    });
    api.events.on(
      'chat.conversationCarried',
      ({ sessionId, fromHostSessionId, toHostSessionId }) => {
        const kept = new Map(latest);
        kept.delete(fromHostSessionId);
        latest = kept;
        hostIds.set(sessionId, toHostSessionId);
        waits = withoutWait(waits, sessionId);
      },
    );
    api.events.on('chat.turnFinished', ({ sessionId, how }) => {
      if (how === 'idle') {
        compactIfWaiting(sessionId);
      }
    });
    flows.on((sessionId, flow) => {
      waits = withFlow(waits, sessionId, flow);
      if (flow === undefined) {
        hostIds.delete(sessionId);
        return;
      }
      compactIfWaiting(sessionId);
    });
    chat.addSendGate((input) =>
      sendGateVerdict(
        latest.get(input.hostSessionId) ?? null,
        api.settings().minTokens,
        input.text,
        input.now,
      ),
    );
    chat.addIdleCompactThreshold(() => {
      const { minTokens } = api.settings();
      return minTokens > 0 ? minTokens : null;
    });
    chat.addCompactionDeadline(() =>
      compactionDeadlineMs(api.settings().deadlineMinutes),
    );
    chat.addRestartCompactGate(({ hostSessionId }) =>
      restartCompacts(
        latest.get(hostSessionId) ?? null,
        api.settings().minTokens,
      ),
    );
    registerDemoSteps(api.services, {
      chat,
      onTurnFinished: (listener) =>
        api.events.on('chat.turnFinished', listener),
    });
    return { commands: {} };
  },
};
