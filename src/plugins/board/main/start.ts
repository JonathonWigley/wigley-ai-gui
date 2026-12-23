import { DEMO_HARNESS_ID } from '../../../contracts/demo';
import type {
  ChannelShape,
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import {
  argsObject,
  optionalNumber,
  optionalString,
  requiredString,
} from '../../../shared/drive-args';
import { errorText } from '../../../shared/error-text';
import {
  type ChatMainEvents,
  chatMainKey,
  chatSessionSlot,
} from '../../chat/contract';
import { mailboxMainKey } from '../../mailbox/contract';
import {
  EMPTY_MANAGERS_STATE,
  managersEveryRowSlot,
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
import {
  BOARD_HOOK_POST,
  BOARD_HOOK_PRE,
  type BoardMainExports,
} from '../contract';
import { boardManifest } from '../manifest';
import { createBoardFeed } from './board-feed';
import {
  CLAIM_TOOL,
  claimAsAgent,
  createBoardTools,
  READ_BOARD_TOOL,
  RELEASE_CLAIM_TOOL,
} from './board-tools';
import {
  createClaims,
  createFileClaimStore,
  createMemoryClaimStore,
} from './claims';
import { type ConflictSender, createConflictSender } from './conflicts';
import { createHookHandlers } from './hook-handlers';
import { createLockReads } from './lock-reads';

type BoardApi = MainApi<
  typeof boardManifest,
  ChannelShape,
  Record<never, never>,
  QualifiedEvents<'chat', ChatMainEvents> &
    QualifiedEvents<'sessions', SessionsMainEvents>
>;

// What a live session's connection told the board.
interface SessionSource {
  folder: string | null;
  harness: string | null;
  hostSessionId: string | null;
  closed: boolean;
}

const READ_DRIVE_DESCRIPTION =
  "Reads the board as read_board does: refreshes it, then returns project's rows (every project's when left out) in attention order, as BoardRow objects.";
const LOCKS_DRIVE_DESCRIPTION =
  'Refreshes the board, then returns every lock a live process holds, as BoardLock objects.';
const CLAIM_DRIVE_DESCRIPTION =
  "Claims as the main agent of session row row, as its claim tool does, and sends the same claim-conflict events. Throws with the refusal. Returns { id, overlaps }, overlaps being the overlapping claims' ids.";

// Claims stay in memory while a demo runs.
export const boardMainPart: MainPart<typeof boardManifest> = {
  manifest: boardManifest,
  start(api: BoardApi) {
    const { services } = api;
    const { log } = services;
    const sessions = api.dependency(sessionsMainKey);
    const workflow = api.dependency(workflowMainKey);
    const chat = api.dependency(chatMainKey);
    const mailbox = api.dependency(mailboxMainKey);
    const rowsSlot = api.state.read(sessionsRowsSlot);
    const chatSlot = api.state.read(chatSessionSlot);
    const activitySlot = api.state.read(sessionsActivitySlot);
    const poolSlot = api.state.read(unityPoolSnapshotSlot);
    const managersSlot = api.state.read(managersEveryRowSlot);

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
    const projectOf = (rowId: string): string | null => sessions.project(rowId);
    const workers = (): Readonly<Record<string, string>> =>
      (managersSlot.get() ?? EMPTY_MANAGERS_STATE).workers;

    const lockReads = createLockReads({ processes: services.processes, log });
    const feed = createBoardFeed({
      git: services.git,
      files: services.files,
      paths: services.paths,
      clock: services.clock,
      timers: services.timers,
      log,
      title: titleOf,
      project: projectOf,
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
      workers,
      claims: () => claims.live(null),
      lockRecord: () => lockReads.read(),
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

    // Every send in flight, so `dispose` waits for them.
    const sending = new Set<Promise<void>>();
    const sender = createConflictSender({
      send: (request) => mailbox.send(request),
      claims,
      feed,
      workers,
      title: titleOf,
      log,
    });
    const conflicts: ConflictSender = {
      overlap(rowIds, target, source) {
        const sent = sender.overlap(rowIds, target, source);
        sending.add(sent);
        void sent.finally(() => sending.delete(sent));
        return sent;
      },
    };

    const toolDeps = {
      claims,
      feed,
      conflicts,
      git: services.git,
      files: services.files,
      paths: services.paths,
      clock: services.clock,
      title: titleOf,
      project: projectOf,
      toolCaller: (sessionId: string, toolUseId: string) =>
        chat.toolCaller(sessionId, toolUseId),
    };
    const tools = createBoardTools(toolDeps);
    const contribution = sessions.contributeTools(
      [...tools.definitions],
      tools.startSession,
      {
        turnRoles: {
          [READ_BOARD_TOOL]: 'reports',
          [CLAIM_TOOL]: 'reports',
          [RELEASE_CLAIM_TOOL]: 'reports',
        },
      },
    );
    const hooks = createHookHandlers({
      claims,
      feed,
      conflicts,
      git: services.git,
      files: services.files,
      paths: services.paths,
      clock: services.clock,
      log,
      title: titleOf,
      project: projectOf,
    });
    const hookHandlers = [
      sessions.addHookHandler(BOARD_HOOK_PRE, hooks.pre),
      sessions.addHookHandler(BOARD_HOOK_POST, hooks.post),
    ];

    const driveActions =
      api.drive === null
        ? []
        : [
            api.drive.add('read', {
              description: READ_DRIVE_DESCRIPTION,
              args: '{ project?: string }',
              async run(rawArgs) {
                const project =
                  optionalString(argsObject(rawArgs), 'project') ?? null;
                await feed.refresh(project);
                return feed.rows(project);
              },
            }),
            api.drive.add('locks', {
              description: LOCKS_DRIVE_DESCRIPTION,
              args: '{}',
              async run() {
                await feed.refresh(null);
                return feed.locks();
              },
            }),
            api.drive.add('claim', {
              description: CLAIM_DRIVE_DESCRIPTION,
              args: '{ row: string; target: string; reason: string; minutes?: number }',
              async run(rawArgs) {
                const args = argsObject(rawArgs);
                const rowId = requiredString(args, 'row');
                const source = sources.get(rowId);
                if (source === undefined) {
                  throw new Error(`no live session row ${rowId}`);
                }
                const result = await claimAsAgent(toolDeps, {
                  rowId,
                  folder: source.folder,
                  agentId: null,
                  target: requiredString(args, 'target'),
                  reason: requiredString(args, 'reason'),
                  minutes: optionalNumber(args, 'minutes') ?? null,
                });
                if (!result.ok) {
                  throw new Error(result.refusal);
                }
                return {
                  id: result.claim.id,
                  overlaps: result.overlaps.map(({ id }) => id),
                };
              },
            }),
          ];

    const connect = (
      rowId: string,
      folder: string | null,
      source: Omit<SessionSource, 'closed' | 'folder'>,
    ): void => {
      sources.set(rowId, {
        ...source,
        folder,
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
        locks: () => feed.locks(),
      }),
      async dispose() {
        driveActions.forEach((action) => action.dispose());
        hookHandlers.forEach((handler) => handler.dispose());
        contribution.dispose();
        feed.stop();
        lockReads.stop();
        await Promise.all([feed.settled(), ...endings, ...sending]);
        await fileStore.settled();
      },
    };
  },
};
