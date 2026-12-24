import type {
  DriveHost,
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import { createAgentFormChannelPresenter } from '../../../shared/agent-forms/channel-presenter';
import {
  createChatFormWake,
  NO_FORM_WAKE,
} from '../../../shared/agent-forms/chat-wake';
import { addAgentFormDriveActions } from '../../../shared/agent-forms/drive-actions';
import {
  afterLoad,
  cancelOpenForm,
  createAgentFormService,
} from '../../../shared/agent-forms/form-service';
import { createFormPages } from '../../../shared/agent-forms/form-pages';
import { createFolderFormStore } from '../../../shared/agent-forms/form-store';
import { createMemoryFormStore } from '../../../shared/agent-forms/memory-form-store';
import { presenterRouting } from '../../../shared/agent-forms/presenter-routing';
import { createRestartGate } from '../../../shared/agent-forms/restart-gate';
import { createAgentFormToolSession } from '../../../shared/agent-forms/tool-session';
import { callEach } from '../../../shared/call-each';
import { chatMainKey } from '../../chat/contract';
import { formsMainKey } from '../../forms/contract';
import {
  DRIVE_SESSION_DEFAULTS,
  editableTitle,
  type SessionsMainEvents,
  type SessionsMainExports,
  sessionsMainKey,
} from '../../sessions/contract';
import { type PrimerChannel, SAVED_PRIMERS_FOLDER } from '../contract';
import layoutTypes from '../layouts/layout.d.ts?raw';
import { primerManifest } from '../manifest';
import { registerDemoSteps } from './demo-steps';
import { SAMPLE_PRIMER_ARGS } from './fixtures';
import { createPrimerPreview } from './preview/primer-preview';
import { primerType } from './primer-type';
import { primerSelfTestScript } from './selftest-script';
import { PRIMER_TOOLS } from './tool-definitions';

type PrimerApi = MainApi<
  typeof primerManifest,
  PrimerChannel,
  Record<never, never>,
  QualifiedEvents<'sessions', SessionsMainEvents>
>;

// The owning session's title in a routed primer's label: its editable title,
// else its row label, else its id.
function ownerTitle(
  sessions: Pick<SessionsMainExports, 'titles' | 'label'>,
  sessionId: string,
): string {
  const titles = sessions.titles(sessionId);
  const title = titles === null ? '' : editableTitle(titles);
  return title || sessions.label(sessionId) || sessionId;
}

// Opens primers in a drive run's sessions and reads their answers:
// `primer.openPrimer` and `primer.answers`, as `addAgentFormDriveActions` runs
// them.
export function addDriveActions(
  host: DriveHost,
  sessions: Pick<SessionsMainExports, 'connect'>,
  onSessionEnded: (listener: (rowId: string) => void) => void,
): void {
  addAgentFormDriveActions({
    host,
    sessions,
    sessionDefaults: DRIVE_SESSION_DEFAULTS,
    onSessionEnded,
    words: {
      pluginId: 'primer',
      openAction: 'openPrimer',
      formArg: 'primer',
      defaultForm: SAMPLE_PRIMER_ARGS,
      openTool: primerType.openTool,
      openDescription:
        'Opens a primer in the session sessionId names without waiting for its answers: the live one primer opened before under that id, else the owned session holding it (one sessions.open opened), else a new one; the default primer is the four-entry sample.',
      answersDescription:
        "The latest primer's tool result once submit or cancel resolved it, else { pending: true }.",
    },
  });
}

// Serves open_primer and collect_last_primer to every agent session once the
// primer folder's first read and chat's restore settle, saves each primer in
// the primer folder and shows it on the page, returns a chat session's calls at
// once and wakes the session when its primer finishes with no call waiting,
// while any other session's calls wait, registers the primer layouts, and opens
// the layout preview on the page's ask over a service of its own whose store is
// in memory and whose primers go through the presenter's quiet view, which the
// `primer.primer` demo step asks through too; registers with forms whether a
// session has an agent's primer open; refuses a switch-off while an agent's
// primer is open; in the self-test it hands the driver its script, and in a
// drive run it adds the drive actions.
export const primerMainPart: MainPart<typeof primerManifest> = {
  manifest: primerManifest,
  start(api: PrimerApi) {
    const { services } = api;
    const sessions = api.dependency(sessionsMainKey);
    const chat = api.dependency(chatMainKey);
    const forms = api.dependency(formsMainKey);
    const store = createFolderFormStore({
      files: services.files,
      dir: services.paths.join(services.homeDir, SAVED_PRIMERS_FOLDER),
      clock: services.clock,
      randomHex: services.randomHex,
      paths: services.paths,
      log: services.log,
    });
    const loaded = store.load();
    const presenter = createAgentFormChannelPresenter({
      channel: api.channel,
      alerts: services.alerts,
      source: 'primer',
      alertNoun: {
        singular: 'open feature primer',
        plural: 'open feature primers',
      },
      noun: primerType.noun,
      markText: (label) => `Primer from ${label}`,
      markAction: 'answer',
      log: services.log,
      sessions,
    });
    const defaultDeadlineSeconds = () => api.settings().deadlineSeconds;
    const primerForms = createAgentFormService({
      type: primerType,
      presenter,
      // Shown at once in the presenting session: a primer is never held.
      routing: presenterRouting({
        routes: sessions,
        label: (owner) => `Primer from ${ownerTitle(sessions, owner)}`,
      }),
      store,
      wake: createChatFormWake(chat, services.log),
      keepPages: createFormPages({
        files: services.files,
        paths: services.paths,
        homeDir: services.homeDir,
        dir: services.paths.join(services.homeDir, SAVED_PRIMERS_FOLDER),
      }),
      defaultDeadlineSeconds,
      timers: services.timers,
      log: services.log,
    });
    const primer = afterLoad(
      createRestartGate({ loaded, chat, sessions }),
      primerForms,
    );
    forms.addOpenFormSource((sessionId) => primerForms.hasOpenForm(sessionId));
    const previewService = createAgentFormService({
      type: primerType,
      presenter: presenter.quiet,
      store: createMemoryFormStore(
        services.clock,
        services.randomHex,
        services.paths,
      ),
      wake: NO_FORM_WAKE,
      defaultDeadlineSeconds,
      timers: services.timers,
    });
    const preview = createPrimerPreview({
      sessions,
      primer: previewService,
      log: services.log,
    });
    api.channel.handle('openPreview', () => preview.open());
    registerDemoSteps(services, {
      samples: previewService,
      activate: (sessionId) => sessions.activate(sessionId),
      log: services.log,
    });
    api.layouts.register({ layoutTypes });
    sessions.contributeTools(
      PRIMER_TOOLS,
      (session) =>
        createAgentFormToolSession(primer.startSession(session), primerType),
      {
        turnRoles: {
          [primerType.openTool]: 'waitsOnUser',
          [primerType.collectTool]: 'waitsOnUser',
        },
        reachesUser: [primerType.openTool],
      },
    );
    services.selfTest?.run(primerSelfTestScript(sessions));
    if (api.drive !== null) {
      addDriveActions(api.drive, sessions, (listener) =>
        api.events.on('sessions.ended', ({ sessionId }) => listener(sessionId)),
      );
    }
    return {
      commands: {
        cancelForm: ({ arg, callerSessionId }) =>
          cancelOpenForm(
            primerForms,
            arg,
            'primer',
            callerSessionId === undefined
              ? null
              : ownerTitle(sessions, callerSessionId),
          ),
      },
      mayStop: () => presenter.mayStop(),
      dispose: (stop) => {
        try {
          callEach<() => void>(
            [
              ...(stop === 'quit' ? [() => primer.detach()] : []),
              () => preview.dispose(),
            ],
            (step) => step(),
          );
        } catch (error) {
          return store.flushed().then(() => {
            throw error;
          });
        }
        return store.flushed();
      },
    };
  },
};
