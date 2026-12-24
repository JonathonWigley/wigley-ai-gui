import type { AgentHarness, RestartPlan } from '../../../contracts/agent';
import type {
  ChannelShape,
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import { FAKE_HARNESS_ID } from '../../../shared/fake-agent-harness';
import {
  type LatestUsage,
  withAgentEvent,
  withoutHost,
} from '../../../shared/latest-usage';
import { autoCompactMinTokensSlot } from '../../auto-compact/contract';
import { boardMainKey } from '../../board/contract';
import {
  type ChatMainEvents,
  chatMainKey,
  chatQueuedSlot,
  chatSessionSlot,
  type RestartFacts,
} from '../../chat/contract';
import { formsMainKey } from '../../forms/contract';
import {
  EMPTY_MANAGERS_STATE,
  managersDomainsSlot,
  managersEveryRowSlot,
  managersInitiativesSlot,
} from '../../managers/contract';
import { sessionsMainKey } from '../../sessions/contract';
import {
  workflowDeclaredSlot,
  workflowFlowsSlot,
} from '../../workflow/contract';
import { ownRestartManifest } from '../manifest';
import { createCarryOver } from './carry-over';
import { addDriveActions } from './drive-actions';
import {
  carryRoleOf,
  clearsNext,
  type DecideInput,
  type LiveInput,
  rowsWithNewRole,
} from './facts';
import { loadNoteStates } from './note-state';
import { createRowRuns, type DecideAsk } from './row-runs';
import { ownRestartSelfTestScript } from './selftest-script';
import { withStandInCarryOver, writeStandIn } from './stand-in';
import { createStartWatch, loadStartTokens } from './start-tokens';

type OwnRestartApi = MainApi<
  typeof ownRestartManifest,
  ChannelShape,
  Record<never, never>,
  QualifiedEvents<'chat', ChatMainEvents>
>;

export const ownRestartMainPart: MainPart<typeof ownRestartManifest> = {
  manifest: ownRestartManifest,
  start(api: OwnRestartApi) {
    const { services } = api;
    const { agentHarnesses, clock, log, processes, timers } = services;
    const chat = api.dependency(chatMainKey);
    const forms = api.dependency(formsMainKey);
    const board = api.dependency(boardMainKey);
    const queued = api.state.read(chatQueuedSlot);
    const sessions = api.state.read(chatSessionSlot);
    const flows = api.state.read(workflowFlowsSlot);
    const declaredWorkflows = api.state.read(workflowDeclaredSlot);
    const managers = api.state.read(managersEveryRowSlot);
    const initiatives = api.state.read(managersInitiativesSlot);
    const domains = api.state.read(managersDomainsSlot);
    const minTokens = api.state.read(autoCompactMinTokensSlot);
    const notes = loadNoteStates(api.data, log);
    const startTokens = loadStartTokens(api.data, log);
    const starts = createStartWatch(startTokens);
    let latest: LatestUsage = new Map();

    const carryOver = createCarryOver({
      processes:
        services.selfTest === null && api.drive === null
          ? processes
          : withStandInCarryOver(
              processes,
              writeStandIn(services, services.homeDir),
              () =>
                services.selfTest === null &&
                agentHarnesses.get(FAKE_HARNESS_ID) === null,
            ),
      files: services.files,
      tempFolders: services.tempFolders,
      dataFolder: api.dataFolder,
      paths: services.paths,
      randomUuid: services.randomUuid,
      log,
    });

    const planOf = ({ harness, model }: RestartFacts): RestartPlan | null =>
      agentHarnesses.get(harness)?.restartPlan?.(model) ?? null;

    const managersNow = () => managers.get() ?? EMPTY_MANAGERS_STATE;

    const isSwitchedOn = (rowId: string): boolean => {
      const settings = api.settings();
      switch (carryRoleOf(rowId, managersNow())) {
        case 'worker':
          return settings.workers;
        case 'manager':
          return settings.managers;
        case 'none':
          return false;
      }
    };

    const isCovered = (rowId: string): boolean => {
      if (!isSwitchedOn(rowId) || carryOver.isMissing()) {
        return false;
      }
      const facts = chat.restartFacts(rowId);
      return facts !== null && planOf(facts) !== null;
    };

    const requireFacts = (rowId: string): RestartFacts => {
      const facts = chat.restartFacts(rowId);
      if (facts === null) {
        throw new Error('chat has no restart facts of the row');
      }
      return facts;
    };

    const decideInput = async (
      rowId: string,
      ask: DecideAsk,
    ): Promise<DecideInput> => {
      const [rowForms, noteStates, savedStarts] = await Promise.all([
        forms.formsOf(rowId),
        notes,
        startTokens,
      ]);
      const facts = requireFacts(rowId);
      const plan = planOf(facts);
      if (plan === null) {
        throw new Error(`${facts.harness} gives no restart plan`);
      }
      const { hostSessionId } = facts;
      return {
        ...ask,
        now: clock.now(),
        row: rowId,
        facts,
        plan,
        usage: latest.get(hostSessionId) ?? null,
        startTokens: savedStarts.of(rowId, hostSessionId),
        coldSendTokens: minTokens.get() || Number.MAX_SAFE_INTEGER,
        flow: flows.get(rowId) ?? null,
        forms: rowForms,
        managers: managersNow(),
        note: noteStates.of(rowId, hostSessionId),
      };
    };

    const liveInput = async (rowId: string): Promise<LiveInput> => {
      const facts = requireFacts(rowId);
      const harness = agentHarnesses.get(facts.harness);
      if (harness === null) {
        throw new Error(`no harness ${facts.harness}`);
      }
      const [rowForms, transcripts] = await Promise.all([
        forms.formsOf(rowId),
        transcriptsOf(harness, facts),
      ]);
      return {
        row: rowId,
        facts,
        forms: rowForms,
        managers: managersNow(),
        transcripts,
        configDir: harness.configRoots(facts.profileDir).configDir,
        flows: flows.all(),
        initiatives: initiatives.all(),
        domains: domains.get(rowId) ?? [],
        board: board.rows(null),
      };
    };

    const runs = createRowRuns({
      carryOver,
      chat,
      notes,
      clock,
      timers,
      log,
      isCovered,
      hasQueued: (rowId) => (queued.get(rowId) ?? []).length > 0,
      clearsNext: (rowId) => {
        const flow = flows.get(rowId) ?? null;
        const workflow =
          flow === null ? null : declaredWorkflows.get(flow.workflow);
        return clearsNext(flow, workflow ?? null);
      },
      hostOf: (rowId) => chat.restartFacts(rowId)?.hostSessionId ?? null,
      contextTokensOf: (hostSessionId) =>
        latest.get(hostSessionId)?.contextTokens ?? null,
      decideInput,
      liveInput,
    });

    chat.addSendGate((input) => runs.sendGate(input), { first: true });
    chat.addRestartGate((row) => runs.restartGate(row));
    api.events.on(
      'chat.agentEvent',
      ({ sessionId, hostSessionId, event, replayed }) => {
        latest = withAgentEvent(latest, hostSessionId, event);
        starts.agentEvent(sessionId, hostSessionId, event);
        if (event.type === 'compactionStarted' && !replayed) {
          runs.compactionStarted(sessionId);
        }
        if (event.type !== 'compactionEnded') {
          return;
        }
        const isDone = event.outcome === 'done';
        if (isDone && replayed) {
          runs.compactedWhileClosed(sessionId, event.at);
        } else if (isDone) {
          runs.compacted(sessionId);
        } else if (!replayed) {
          runs.compactionFailed(sessionId);
        }
      },
    );
    api.events.on('chat.contextReset', ({ sessionId, isNewConversation }) => {
      if (isNewConversation) {
        starts.conversationReset(sessionId);
      }
    });
    api.events.on('chat.sessionCleared', ({ sessionId, newHostSessionId }) => {
      starts.conversationStarted(sessionId, newHostSessionId);
      runs.gone(sessionId);
    });
    api.events.on(
      'chat.conversationCarried',
      ({ sessionId, fromHostSessionId, toHostSessionId }) => {
        latest = withoutHost(latest, fromHostSessionId);
        starts.conversationStarted(sessionId, toHostSessionId);
        runs.carried(sessionId, toHostSessionId);
      },
    );
    api.events.on('chat.sessionClosed', ({ sessionId }) => {
      starts.closed(sessionId);
      runs.gone(sessionId);
    });
    api.events.on('chat.turnStarted', ({ sessionId }) =>
      runs.turnStarted(sessionId),
    );
    api.events.on('chat.messageSent', ({ sessionId }) =>
      runs.messageSent(sessionId),
    );
    api.events.on('chat.turnLost', ({ sessionId }) => runs.turnLost(sessionId));
    api.events.on('chat.processEnded', ({ sessionId }) =>
      runs.processEnded(sessionId),
    );
    api.events.on('chat.turnFinished', ({ sessionId, how }) => {
      if (how === 'idle') {
        timers.set(() => runs.rest(sessionId), 0);
      }
    });
    const restIfIdle = ({ sessionId }: { sessionId: string }) => {
      timers.set(() => {
        const info = sessions.get(sessionId);
        const isIdle =
          info !== undefined &&
          info.running &&
          info.activity === 'idle' &&
          info.compaction === null;
        if (isIdle) {
          runs.rest(sessionId);
        }
      }, 0);
    };
    api.events.on('chat.processStarted', restIfIdle);
    api.events.on('chat.processAttached', restIfIdle);
    api.events.on('chat.sessionRestarted', restIfIdle);
    let knownManagers = managersNow();
    managers.on(() => {
      const before = knownManagers;
      knownManagers = managersNow();
      for (const sessionId of rowsWithNewRole(before, knownManagers)) {
        restIfIdle({ sessionId });
      }
    });

    services.selfTest?.run(
      ownRestartSelfTestScript({
        homeDir: services.homeDir,
        files: services.files,
        paths: services.paths,
        timers,
        userConfig: services.userConfig,
        harnesses: agentHarnesses,
        chat,
        sessions: api.dependency(sessionsMainKey),
        onTurnFinished: (listener) =>
          api.events.on('chat.turnFinished', listener),
        isCovered,
      }),
    );
    if (api.drive !== null) {
      addDriveActions(api.drive, agentHarnesses);
    }

    return { commands: {}, dispose: () => runs.stop() };
  },
};

async function transcriptsOf(
  harness: AgentHarness,
  { hosts, projectDir, profileDir }: RestartFacts,
): Promise<ReadonlyMap<string, string | null>> {
  const paths = await Promise.all(
    hosts.map(async (host) => {
      const path = await harness.transcriptPath?.(host, projectDir, profileDir);
      return [host, path ?? null] as const;
    }),
  );
  return new Map(paths);
}
