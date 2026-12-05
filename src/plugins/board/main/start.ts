import { DEMO_HARNESS_ID } from '../../../contracts/demo';
import type {
  ChannelShape,
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import { errorText } from '../../../shared/error-text';
import { type ChatMainEvents, chatSessionSlot } from '../../chat/contract';
import {
  EMPTY_MANAGERS_STATE,
  managersStateSlot,
} from '../../managers/contract';
import {
  type AgentSession,
  editableTitle,
  type SessionsMainEvents,
  sessionsActivitySlot,
  sessionsMainKey,
  sessionsRowsSlot,
} from '../../sessions/contract';
import { unityPoolSnapshotSlot } from '../../unity-pool/contract';
import { workflowMainKey } from '../../workflow/contract';
import type { BoardMainExports } from '../contract';
import { boardManifest } from '../manifest';
import { createBoardFeed } from './board-feed';
import {
  createClaims,
  createFileClaimStore,
  createMemoryClaimStore,
} from './claims';

type BoardApi = MainApi<
  typeof boardManifest,
  ChannelShape,
  Record<never, never>,
  QualifiedEvents<'chat', ChatMainEvents> &
    QualifiedEvents<'sessions', SessionsMainEvents>
>;

// What a live session's connection told the board.
interface SessionSource {
  harness: string | null;
  hostSessionId: string | null;
  closed: boolean;
}

// Keeps a board row for every live session: each `sessions.rows` row at
// start and each `sessions.connected` session, closed at `sessions.closed`
// until `sessions.ended` drops it and ends its claims. Keeps the claims in
// `claims.json` in plugin data, or in memory while a demo runs, and exports
// the rows.
export const boardMainPart: MainPart<typeof boardManifest> = {
  manifest: boardManifest,
  start(api: BoardApi) {
    const { services } = api;
    const { log } = services;
    const sessions = api.dependency(sessionsMainKey);
    const workflow = api.dependency(workflowMainKey);
    const rowsSlot = api.state.read(sessionsRowsSlot);
    const chatSlot = api.state.read(chatSessionSlot);
    const activitySlot = api.state.read(sessionsActivitySlot);
    const poolSlot = api.state.read(unityPoolSnapshotSlot);
    const managersSlot = api.state.read(managersStateSlot);

    const fileStore = createFileClaimStore(api.data, log);
    const demoStore = createMemoryClaimStore();
    const claims = createClaims({
      store: () =>
        services.agentHarnesses.get(DEMO_HARNESS_ID) !== null
          ? demoStore
          : fileStore,
      clock: services.clock,
      randomHex: services.randomHex,
      claimMinutes: () => api.settings().claimMinutes,
    });

    const sources = new Map<string, SessionSource>();
    const endings = new Set<Promise<void>>();

    const titleOf = (rowId: string): string => {
      const titles = sessions.titles(rowId);
      const title = titles === null ? '' : editableTitle(titles);
      return title !== ''
        ? title
        : (sessions.label(rowId) ?? `session ${rowId}`);
    };

    const feed = createBoardFeed({
      git: services.git,
      paths: services.paths,
      clock: services.clock,
      timers: services.timers,
      log,
      title: titleOf,
      project: (rowId) => sessions.project(rowId),
      facts: (rowId) => {
        const source = sources.get(rowId);
        return {
          harness: source?.harness ?? null,
          hostSessionId: source?.hostSessionId ?? null,
          marked: rowsSlot.get(rowId)?.marked ?? false,
          closed: source?.closed ?? false,
        };
      },
      chat: () => chatSlot.all(),
      flows: () => workflow.flows(),
      stageFinishes: (flow) => workflow.stageFinishes(flow),
      activities: () => activitySlot.all(),
      pools: () => poolSlot.get() ?? null,
      workers: () => (managersSlot.get() ?? EMPTY_MANAGERS_STATE).workers,
      claims: () => claims.live(null),
      onAgentEvent: (listener) => api.events.on('chat.agentEvent', listener),
      onRowChanged(listener) {
        const turns = api.events.on('chat.turnFinished', ({ sessionId }) =>
          listener(sessionId),
        );
        const states = chatSlot.on((rowId) => listener(rowId));
        return {
          dispose() {
            turns.dispose();
            states.dispose();
          },
        };
      },
    });

    const connect = (
      rowId: string,
      folder: string | null,
      source: Omit<SessionSource, 'closed'>,
    ): void => {
      sources.set(rowId, {
        ...source,
        closed: sources.get(rowId)?.closed ?? false,
      });
      feed.track(rowId, folder);
    };
    const connectSession = (session: AgentSession): void =>
      connect(session.id, session.info.projectDir, {
        harness: session.info.harness,
        hostSessionId: session.info.sessionId,
      });

    const sessionEnded = (rowId: string): void => {
      sources.delete(rowId);
      feed.untrack(rowId);
      const ending = claims.endSession(rowId).catch((error: unknown) => {
        log(`claims of ${rowId} not ended: ${errorText(error)}`);
      });
      endings.add(ending);
      void ending.finally(() => endings.delete(ending));
    };

    api.events.on('sessions.connected', connectSession);
    api.events.on('sessions.hostSessionChanged', (session) => {
      const source = sources.get(session.id);
      if (source !== undefined) {
        source.hostSessionId = session.info.sessionId;
      }
    });
    api.events.on('sessions.closed', ({ sessionId }) => {
      const source = sources.get(sessionId);
      if (source !== undefined) {
        source.closed = true;
      }
    });
    api.events.on('sessions.ended', ({ sessionId }) => sessionEnded(sessionId));
    // A mark or an activation brings a closed row back.
    rowsSlot.on((rowId, row) => {
      const source = sources.get(rowId);
      if (row !== undefined && source !== undefined) {
        source.closed = false;
      }
    });

    for (const row of rowsSlot.all().values()) {
      connect(row.sessionId, row.projectDir, {
        harness: row.harness,
        hostSessionId: row.hostSessionId,
      });
    }

    return {
      commands: {},
      exports: (): BoardMainExports => ({
        rows: (project) => feed.rows(project),
      }),
      async dispose() {
        feed.stop();
        await Promise.all([feed.settled(), ...endings]);
        await fileStore.settled();
      },
    };
  },
};
