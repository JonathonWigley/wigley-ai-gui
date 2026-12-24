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
import { errorText } from '../../../shared/error-text';
import { chatMainKey } from '../../chat/contract';
import { formsMainKey } from '../../forms/contract';
import {
  DRIVE_SESSION_DEFAULTS,
  editableTitle,
  type SessionsMainEvents,
  type SessionsMainExports,
  sessionsMainKey,
} from '../../sessions/contract';
import {
  type AudioPickerChannel,
  COLLECT_AUDIO_PICKER_TOOL,
  MAX_AUDIO_BYTES,
  OPEN_AUDIO_PICKER_TOOL,
  SAVED_PICKERS_FOLDER,
} from '../contract';
import layoutTypes from '../layouts/layout.d.ts?raw';
import { audioPickerManifest } from '../manifest';
import { createAudioReads, withAudioFileCheck } from './audio-reads';
import { registerDemoSteps } from './demo-steps';
import {
  samplePickerArgs,
  type SamplePickerArgs,
  sampleSoundsDir,
  writeSampleSounds,
} from './fixtures';
import { audioPickerAutoAnswer, createAudioPickerType } from './picker-type';
import { createAudioPickerPreview } from './preview/audio-picker-preview';
import { previewPickerArgs } from './preview/preview-picker';
import { audioPickerSelfTestScript } from './selftest-script';
import {
  AUDIO_PICKER_TOOLS,
  OPEN_AUDIO_PICKER_OFFLINE,
} from './tool-definitions';

type AudioPickerApi = MainApi<
  typeof audioPickerManifest,
  AudioPickerChannel,
  Record<never, never>,
  QualifiedEvents<'sessions', SessionsMainEvents>
>;

// The owning session's title in a routed picker's label: its editable title,
// else its row label, else its id.
function ownerTitle(
  sessions: Pick<SessionsMainExports, 'titles' | 'label'>,
  sessionId: string,
): string {
  const titles = sessions.titles(sessionId);
  const title = titles === null ? '' : editableTitle(titles);
  return title || sessions.label(sessionId) || sessionId;
}

// Opens pickers in a drive run's sessions and reads their answers:
// `audio-picker.openPicker` and `audio-picker.answers`, as
// `addAgentFormDriveActions` runs them. `defaultForm` is the picker opened
// when the caller names none; its files must already exist.
export function addDriveActions(
  host: DriveHost,
  sessions: Pick<SessionsMainExports, 'connect'>,
  onSessionEnded: (listener: (rowId: string) => void) => void,
  defaultForm: SamplePickerArgs,
): void {
  addAgentFormDriveActions({
    host,
    sessions,
    sessionDefaults: DRIVE_SESSION_DEFAULTS,
    onSessionEnded,
    words: {
      pluginId: 'audio-picker',
      openAction: 'openPicker',
      formArg: 'picker',
      defaultForm,
      openTool: OPEN_AUDIO_PICKER_TOOL,
      openDescription:
        'Opens an audio picker in the session sessionId names without waiting for its answers: the live one audio-picker opened before under that id, else the owned session holding it (one sessions.open opened), else a new one; the default picker is the two-moment sample over the sample sounds in the plugin data folder.',
      answersDescription:
        "The latest audio picker's tool result once send or cancel resolved it, else { pending: true }.",
    },
  });
}

// Serves open_audio_picker and collect_last_audio_picker to every agent session
// once the picker folder's first read and chat's restore settle, checking each
// listed file exists before a picker opens; saves each picker in the picker
// folder and shows it on the page; serves the page the bytes of the files an
// open picker lists; returns a chat session's calls at once and wakes the
// session when its picker finishes with no call waiting, while any other
// session's calls wait; answers a headless chat session's pickers with their
// recommendations; registers the picker layouts; opens the layout preview on
// the page's ask over a service of its own whose store is in memory and whose
// pickers go through the presenter's quiet view, which the
// `audio-picker.picker` demo step asks through too; registers with forms
// whether a session has an agent's picker open; refuses a switch-off while an
// agent's picker is open. Outside a live run it writes the sample sounds into
// the plugin's data folder first; once written, the self-test gets its picker
// and a drive run gets its drive actions.
export const audioPickerMainPart: MainPart<typeof audioPickerManifest> = {
  manifest: audioPickerManifest,
  start(api: AudioPickerApi) {
    const { services } = api;
    const sessions = api.dependency(sessionsMainKey);
    const chat = api.dependency(chatMainKey);
    const forms = api.dependency(formsMainKey);
    const store = createFolderFormStore({
      files: services.files,
      dir: services.paths.join(services.homeDir, SAVED_PICKERS_FOLDER),
      clock: services.clock,
      randomHex: services.randomHex,
      paths: services.paths,
      log: services.log,
    });
    const loaded = store.load();
    const type = createAudioPickerType(services.paths);
    const presenter = createAgentFormChannelPresenter({
      channel: api.channel,
      alerts: services.alerts,
      source: 'audio-picker',
      alertNoun: {
        singular: 'open audio picker',
        plural: 'open audio pickers',
      },
      noun: type.noun,
      markText: (label) => `Audio picker from ${label}`,
      markAction: 'answer',
      log: services.log,
      sessions,
    });
    const reads = createAudioReads({
      files: services.files,
      maxBytes: MAX_AUDIO_BYTES,
    });
    const defaultDeadlineSeconds = () => api.settings().deadlineSeconds;
    const pickerForms = createAgentFormService({
      type,
      presenter: reads.watch(presenter),
      // Shown at once in the presenting session: a picker is never held.
      routing: presenterRouting({
        routes: sessions,
        label: (owner) => `Audio picker from ${ownerTitle(sessions, owner)}`,
      }),
      store,
      wake: createChatFormWake(chat, services.log),
      keepPages: createFormPages({
        files: services.files,
        paths: services.paths,
        homeDir: services.homeDir,
        dir: services.paths.join(services.homeDir, SAVED_PICKERS_FOLDER),
      }),
      defaultDeadlineSeconds,
      timers: services.timers,
      autoAnswer: audioPickerAutoAnswer((id) => chat.isHeadless(id)),
      log: services.log,
    });
    const service = afterLoad(
      createRestartGate({ loaded, chat, sessions }),
      pickerForms,
    );
    forms.addOpenFormSource((sessionId) => pickerForms.hasOpenForm(sessionId));
    const soundsDir = sampleSoundsDir(api.dataFolder, services.paths);
    const writeSounds = () => writeSampleSounds(api.data);
    const previewService = createAgentFormService({
      type,
      presenter: reads.watch(presenter.quiet),
      store: createMemoryFormStore(
        services.clock,
        services.randomHex,
        services.paths,
      ),
      wake: NO_FORM_WAKE,
      defaultDeadlineSeconds,
      timers: services.timers,
    });
    const preview = createAudioPickerPreview({
      sessions,
      picker: previewService,
      writeSounds,
      args: previewPickerArgs(soundsDir, services.paths),
      log: services.log,
    });
    api.channel.handle('readAudio', reads.readAudio);
    api.channel.handle('openPreview', () => preview.open());
    registerDemoSteps(services, {
      samples: previewService,
      files: services.files,
      paths: services.paths,
      activate: (sessionId) => sessions.activate(sessionId),
      log: services.log,
    });
    api.layouts.register({ layoutTypes });
    sessions.contributeTools(
      AUDIO_PICKER_TOOLS,
      (session) =>
        withAudioFileCheck(
          createAgentFormToolSession(service.startSession(session), type),
          type.parse,
          services.files,
        ),
      {
        offline: { [OPEN_AUDIO_PICKER_TOOL]: OPEN_AUDIO_PICKER_OFFLINE },
        turnRoles: {
          [OPEN_AUDIO_PICKER_TOOL]: 'waitsOnUser',
          [COLLECT_AUDIO_PICKER_TOOL]: 'waitsOnUser',
        },
        reachesUser: [OPEN_AUDIO_PICKER_TOOL],
      },
    );
    // Always resolves: a failed write is logged, and the open that needs the
    // files then fails on them.
    const ready: Promise<void> =
      services.runMode === 'live'
        ? Promise.resolve()
        : writeSounds().catch((error: unknown) =>
            services.log(`sample sounds not written: ${errorText(error)}`),
          );
    const sampleArgs = samplePickerArgs(soundsDir, services.paths);
    services.selfTest?.run(
      audioPickerSelfTestScript(sessions, ready, sampleArgs),
    );
    // A stop before the write settles adds no drive actions.
    let isDisposed = false;
    ready
      .then(() => {
        if (!isDisposed && api.drive !== null) {
          addDriveActions(
            api.drive,
            sessions,
            (listener) =>
              api.events.on('sessions.ended', ({ sessionId }) =>
                listener(sessionId),
              ),
            sampleArgs,
          );
        }
      })
      .catch((error: unknown) =>
        services.log(`drive actions not added: ${errorText(error)}`),
      );
    return {
      commands: {
        cancelForm: ({ arg, callerSessionId }) =>
          cancelOpenForm(
            pickerForms,
            arg,
            'audio picker',
            callerSessionId === undefined
              ? null
              : ownerTitle(sessions, callerSessionId),
          ),
      },
      mayStop: () => presenter.mayStop(),
      dispose: (stop) => {
        isDisposed = true;
        try {
          callEach<() => void>(
            [
              ...(stop === 'quit' ? [() => service.detach()] : []),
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
