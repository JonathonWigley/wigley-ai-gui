import type {
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import { errorText } from '../../../shared/error-text';
import { createSerialQueue } from '../../../shared/serial-queue';
import { agentCommandsMainKey } from '../../agent-commands/contract';
import {
  type ChatMainEvents,
  chatControlsSlot,
  chatEntriesSlot,
  chatMainKey,
  chatSessionSlot,
} from '../../chat/contract';
import { formsHeldSlot } from '../../forms/contract';
import {
  editableTitle,
  type SessionRow,
  type SessionsMainEvents,
  sessionsMainKey,
  sessionsRowsSlot,
} from '../../sessions/contract';
import {
  workflowDeclaredSlot,
  workflowFlowsSlot,
} from '../../workflow/contract';
import {
  EMPTY_MANAGERS_STATE,
  type ManagersChannel,
  type ManagersMainEvents,
  type ManagersReleased,
  type ManagersState,
  managersStateSlot,
} from '../contract';
import layoutTypes from '../layouts/layout.d.ts?raw';
import { managersManifest } from '../manifest';
import { registerDemoSteps } from './demo-steps';
import { createManagerHooks } from './hooks';
import { makeExemption } from './make-exemption';
import { createManagerControls } from './manager-controls';
import {
  attach,
  keepRows,
  launched,
  type ManagersOutcome,
  type ManagersRefusal,
  mergedState,
  rowClosed,
  toggleAnswers,
  toggleManager,
} from './managers-state';
import { createManagersStore } from './managers-store';
import { managersSelfTestScript } from './selftest-script';
import { createStopReports } from './stop-reports';

type ManagersApi = MainApi<
  typeof managersManifest,
  ManagersChannel,
  ManagersMainEvents,
  QualifiedEvents<'chat', ChatMainEvents> &
    QualifiedEvents<'sessions', SessionsMainEvents>
>;

type ManagersMethod = keyof ManagersChannel['invoke'] & string;

type ChangedOutcome = Extract<ManagersOutcome, { kind: 'changed' }>;

function rowTitle(row: SessionRow): string {
  return editableTitle(row.titles) || row.label;
}

function isHeld(state: ManagersState, rowId: string): boolean {
  return (
    Object.hasOwn(state.managers, rowId) || Object.hasOwn(state.workers, rowId)
  );
}

// Keeps the managers and their workers' links in `managers.json` and publishes them to `managers.state`: the page's
// tag, attach and answers-switch calls, a launch whose starter is a manager, and the close of either row of a link
// each change them, one at a time after the file's load, so no change lands on the empty state and is lost to the
// load. Once chat's restore ends it drops the links of rows gone since the last run. Registers the presenter route
// that sends a worker's forms to its manager. Sends a running manager a report each time one of its workers stops, read
// from the real state at once. Adds the risky exemption that lets a manager's main agent run its own worker's stage
// `auto` action with no Allow, read from the real state. Sets a row's model and effort from the `model` and `effort`
// settings when the page's tag makes it a manager, and at no other change. A file it cannot read is never written in that run. Registers the
// layouts and hands the self-test its tag, attach, fold and answers script. The demo step's managers and links join the slot and the
// route over the real ones, never the file: a close, the prune or a stop report acts on the real state only, and a
// page call naming a demo row is refused.
export const managersMainPart: MainPart<typeof managersManifest> = {
  manifest: managersManifest,
  start(api: ManagersApi) {
    const { services } = api;
    const { log } = services;
    api.layouts.register({ layoutTypes });
    const chat = api.dependency(chatMainKey);
    const sessions = api.dependency(sessionsMainKey);
    const rows = api.state.read(sessionsRowsSlot);
    const chatSessions = api.state.read(chatSessionSlot);
    const chatControls = api.state.read(chatControlsSlot);
    const flows = api.state.read(workflowFlowsSlot);
    const stateSlot = api.state.publish(managersStateSlot);
    const store = createManagersStore(api.data);
    // Every change, in arrival order; the load is its first step.
    const changes = createSerialQueue();
    let real: ManagersState = EMPTY_MANAGERS_STATE;
    // The demo step's managers and links, published over the real ones and never saved.
    let demo: ManagersState | null = null;
    let published: ManagersState = EMPTY_MANAGERS_STATE;
    // Set by a load that failed: the file is the user's state, so this run writes none.
    let savesNothing = false;
    let isStopped = false;
    // Row id → the title its row last had, so a row that left `sessions.rows` keeps its name.
    const titles = new Map<string, string>();

    stateSlot.set(EMPTY_MANAGERS_STATE);

    // The Answers forms switch line reads the published state when a hand-off is written.
    const hooks = createManagerHooks({
      answersForms: (managerId) =>
        published.managers[managerId]?.answersForms ?? false,
    });
    const route = sessions.addPresenterRoute((ownerSessionId) => {
      if (!Object.hasOwn(published.workers, ownerSessionId)) {
        return null;
      }
      const managerId = published.workers[ownerSessionId];
      return { presentIn: managerId, reviews: true, hooks };
    });

    // The row's title now, else the last one read, else its id.
    const titleOf = (rowId: string): string => {
      const row = rows.get(rowId);
      if (row === undefined) {
        return titles.get(rowId) ?? rowId;
      }
      const title = rowTitle(row);
      titles.set(rowId, title);
      return title;
    };

    api.dependency(agentCommandsMainKey).addRiskyExemption(
      makeExemption({
        state: () => real,
        flows,
        declared: api.state.read(workflowDeclaredSlot),
        title: titleOf,
      }),
    );

    const managerControls = createManagerControls({
      settings: () => api.settings(),
      isManager: (rowId) => Object.hasOwn(real.managers, rowId),
      chat,
      chatSessions,
      controls: chatControls,
      title: titleOf,
      log,
    });

    // Reads the title of every row the published state holds and forgets the rest.
    const rememberTitles = (): void => {
      for (const rowId of [...titles.keys()]) {
        if (!isHeld(published, rowId)) {
          titles.delete(rowId);
        }
      }
      const heldIds = [
        ...Object.keys(published.managers),
        ...Object.keys(published.workers),
      ];
      for (const rowId of heldIds) {
        titleOf(rowId);
      }
    };

    const publish = (): void => {
      published = mergedState(real, demo);
      stateSlot.set(published);
      rememberTitles();
    };

    const commit = (state: ManagersState): void => {
      real = state;
      publish();
      route.changed();
      if (!savesNothing) {
        store.save(real).catch((error: unknown) => {
          log(`managers.json not written: ${errorText(error)}`);
        });
      }
    };

    // Commits a changed outcome and writes its lines; tells every reader of a manager that ended, by the title its
    // row had before the change.
    const applied = (outcome: ChangedOutcome, lines: readonly string[]): void => {
      const managerTitle =
        outcome.released === null ? '' : titleOf(outcome.released.managerId);
      commit(outcome.state);
      for (const line of lines) {
        log(line);
      }
      if (outcome.released === null) {
        return;
      }
      const released: ManagersReleased = {
        managerId: outcome.released.managerId,
        managerTitle,
        workers: outcome.released.workers,
      };
      api.events.emit('released', released);
      api.channel.send('released', released);
    };

    // Runs `change` on the chain once every earlier change settled; a change reaching it after the stop does nothing.
    const queued = (change: () => void): Promise<void> =>
      changes.run(async () => {
        if (!isStopped) {
          change();
        }
      });

    const refuse = (method: ManagersMethod, text: string): never => {
      log(`${method} refused: ${text}`);
      throw new Error(text);
    };

    const refusalText = (
      refusal: ManagersRefusal,
      rowId: string,
      managerId: string,
    ): string => {
      switch (refusal) {
        case 'self':
          return `${titleOf(rowId)} cannot be its own manager`;
        case 'is-a-manager':
          return `${titleOf(rowId)} is a manager, and a manager cannot be a worker`;
        case 'not-a-manager':
          return `${titleOf(managerId)} is not a manager`;
      }
    };

    // A row of the demo step's managers and links: the page's calls leave it alone.
    const isDemoRow = (rowId: string): boolean =>
      demo !== null && isHeld(demo, rowId);

    // Runs the page's call on the chain: refuses a demo row, then a row `sessions.rows` does not hold, then the
    // reducer's refusal, and applies a change with the lines `linesOf` gives for it, read before the change, then runs
    // `afterChange` on it. `managerId` is the row a `not-a-manager` refusal names.
    const invoked = (
      method: ManagersMethod,
      rowId: string,
      managerId: string,
      reduce: (state: ManagersState) => ManagersOutcome,
      linesOf: (outcome: ChangedOutcome) => string[],
      afterChange?: (outcome: ChangedOutcome) => void,
    ): Promise<void> =>
      queued(() => {
        const demoRowId = [rowId, managerId].find(isDemoRow);
        if (demoRowId !== undefined) {
          refuse(method, `${titleOf(demoRowId)} is a demo session`);
        }
        if (rows.get(rowId) === undefined) {
          refuse(method, `no session row ${rowId}`);
        }
        const outcome = reduce(real);
        if (outcome.kind === 'refused') {
          refuse(method, refusalText(outcome.refusal, rowId, managerId));
        }
        if (outcome.kind === 'changed') {
          applied(outcome, linesOf(outcome));
          afterChange?.(outcome);
        }
      });

    api.channel.handle('toggleManager', (rowId) =>
      invoked(
        'toggleManager',
        rowId,
        rowId,
        (state) => toggleManager(state, rowId),
        (outcome) => {
          const title = titleOf(rowId);
          if (outcome.released !== null) {
            return [
              `manager untagged: ${title}, released ${outcome.released.workers}`,
            ];
          }
          const wasWorker = Object.hasOwn(real.workers, rowId);
          const detachedLines = wasWorker ? [`worker detached: ${title}`] : [];
          return [...detachedLines, `manager tagged: ${title}`];
        },
        (outcome) => {
          if (Object.hasOwn(outcome.state.managers, rowId)) {
            managerControls.tagged(rowId);
          }
        },
      ),
    );

    api.channel.handle('attach', (rowId, managerId) =>
      invoked(
        'attach',
        rowId,
        managerId ?? rowId,
        (state) => attach(state, rowId, managerId),
        () => [
          managerId === null
            ? `worker detached: ${titleOf(rowId)}`
            : `worker attached: ${titleOf(rowId)} → ${titleOf(managerId)}`,
        ],
      ),
    );

    api.channel.handle('toggleAnswers', (rowId) =>
      invoked(
        'toggleAnswers',
        rowId,
        rowId,
        (state) => toggleAnswers(state, rowId),
        (outcome) => {
          const isOn = outcome.state.managers[rowId].answersForms;
          return [`answers forms ${isOn ? 'on' : 'off'}: ${titleOf(rowId)}`];
        },
      ),
    );

    api.events.on('chat.sessionOpened', (opened) => {
      const { sessionId, startedBy } = opened;
      if (startedBy === undefined || opened.ephemeral !== undefined) {
        return;
      }
      void queued(() => {
        const outcome = launched(real, sessionId, startedBy);
        if (outcome.kind === 'changed') {
          applied(outcome, [
            `worker linked at launch: ${titleOf(sessionId)} → ${titleOf(startedBy)}`,
          ]);
        }
      });
    });

    // A user close, a connected row's included, and chat's own closes; the second event of one close finds nothing.
    const closed = ({ sessionId }: { sessionId: string }): void => {
      void queued(() => {
        const outcome = rowClosed(real, sessionId);
        if (outcome.kind !== 'changed') {
          return;
        }
        const title = titleOf(sessionId);
        const line =
          outcome.released === null
            ? `worker closed: ${title}`
            : `manager closed: ${title}, released ${outcome.released.workers}`;
        applied(outcome, [line]);
      });
    };
    api.events.on('sessions.closed', closed);
    api.events.on('chat.sessionClosed', closed);

    const reports = createStopReports({
      state: () => real,
      chat,
      chatSessions,
      entries: api.state.read(chatEntriesSlot),
      held: api.state.read(formsHeldSlot),
      flows,
      sessions,
      title: titleOf,
      log,
    });
    api.events.on('chat.turnFinished', (event) => {
      reports.finished(event);
      managerControls.finished(event);
    });
    const controlsHeard = chatControls.on((rowId) =>
      managerControls.controlsChanged(rowId),
    );

    rows.on((rowId, row) => {
      if (row !== undefined && isHeld(published, rowId)) {
        titles.set(rowId, rowTitle(row));
      }
    });

    const loaded = changes.run(async () => {
      if (isStopped) {
        return;
      }
      let state: ManagersState;
      try {
        state = await store.load();
      } catch (error) {
        if (!isStopped) {
          savesNothing = true;
          log(
            `managers.json not read: ${errorText(error)}; this run saves no change`,
          );
        }
        return;
      }
      if (isStopped) {
        return;
      }
      real = state;
      publish();
      route.changed();
    });

    // Once the load and chat's restore both settle, drops what names a row `sessions.rows` no longer holds.
    void Promise.all([loaded, chat.restored()]).then(() =>
      queued(() => {
        const kept = keepRows(real, (rowId) => rows.get(rowId) !== undefined);
        if (kept.dropped === 0) {
          return;
        }
        commit(kept.state);
        log(`dropped ${kept.dropped} links of rows gone since the last run`);
      }),
    );

    registerDemoSteps(services, {
      setDemoState(state) {
        if (isStopped) {
          return;
        }
        demo = state;
        publish();
        route.changed();
      },
    });

    services.selfTest?.run(
      managersSelfTestScript({
        homeDir: services.homeDir,
        files: services.files,
        paths: services.paths,
        chat,
        sessions,
      }),
    );

    return {
      commands: {},
      async dispose() {
        isStopped = true;
        controlsHeard.dispose();
        await changes.settled();
        await store.settled();
      },
    };
  },
};
