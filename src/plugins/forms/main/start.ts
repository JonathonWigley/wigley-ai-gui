import type {
  AgentFormHolds,
  AgentFormOpenQuery,
  AgentFormPayloadContext,
  AgentFormPresenter,
} from '../../../contracts/agent-forms';
import type { Disposable } from '../../../contracts/disposable';
import type { KeyedSlotWriter } from '../../../contracts/state';
import type {
  DriveHost,
  MainApi,
  MainPart,
  MainStart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import {
  type AgentFormChannelPresenter,
  createAgentFormChannelPresenter,
} from '../../../shared/agent-forms/channel-presenter';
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
import {
  createFolderFormStore,
  type SavedAgentForm,
  savedFormJson,
} from '../../../shared/agent-forms/form-store';
import { createFormPages } from '../../../shared/agent-forms/form-pages';
import { createMemoryFormStore } from '../../../shared/agent-forms/memory-form-store';
import { presenterRouting } from '../../../shared/agent-forms/presenter-routing';
import { createRestartGate } from '../../../shared/agent-forms/restart-gate';
import { errorText } from '../../../shared/error-text';
import {
  type ChatMainEvents,
  chatMainKey,
  type ChatMainExports,
  chatEntriesSlot,
  chatSessionSlot,
} from '../../chat/contract';
import {
  type MailboxMainExports,
  mailboxMainKey,
} from '../../mailbox/contract';
import {
  DRIVE_SESSION_DEFAULTS,
  type SessionsMainEvents,
  type SessionsMainExports,
  sessionsMainKey,
} from '../../sessions/contract';
import type { AgentFormType } from '../../../contracts/agent-forms';
import {
  type AnswersPayload,
  type FormBody,
  formsCardsSlot,
  type FormsChannel,
  formsConfirmsSlot,
  type FormsMainEvents,
  type FormsMainExports,
  FORM_SEND_BACKS_FILE,
  formsHeldSlot,
  type FormsService,
  type HeldRound,
  LOOK_VERDICTS_FILE,
  type MainItemKind,
  type PageWidths,
  type Round,
  type RoundCards,
  roundErrorOf,
  type RowForm,
  SAVED_ROUNDS_FOLDER,
} from '../contract';
import { FINDING_ORIGIN_SPECS, findingOrigins } from '../finding-origins';
import layoutTypes from '../layouts/layout.d.ts?raw';
import { formsManifest } from '../manifest';
import { sampleFormOwner } from '../../../shared/agent-forms/demo-form';
import {
  approvalWithoutApproves,
  type AskRoundRule,
  determinedFixFinding,
  rawHtmlPage,
  recordIdInText,
  withAskRoundRules,
} from './ask-round-rules';
import {
  askConfirm,
  type ConfirmTracker,
  createConfirmTracker,
} from './confirm';
import { registerDemoSteps } from './demo-steps';
import { createFormSendBacks, type FormSendBacks } from './form-send-backs';
import { BUILT_IN_KINDS } from './kinds/formats';
import { createKindRegistry } from './kinds/registry';
import { createLookPages } from './look-pages';
import { createLookVerdicts, type LookVerdicts } from './look-verdicts';
import {
  ROUND_ANSWER_TOOL,
  ROUND_COLLECT_TOOL,
  ROUND_OPEN_TOOL,
  ROUND_PASS_TOOL,
  ROUND_RELEASE_TOOL,
  ROUND_RETURN_TOOL,
  ROUND_SEND_BACK_TOOL,
} from './mcp-wording';
import {
  createLayoutPreview,
  previewRoundType,
} from './preview/layout-preview';
import { PREVIEW_ROUND_ARGS } from './preview/preview-round';
import { researchRequired } from './research-required';
import { createReviewHold, ownerTitle } from './review';
import { createReviewTools } from './review-tools';
import {
  approvedActionsOfRecord,
  itemsOf,
  itemTitleOf,
  parseRound,
  recommendedBody,
} from './round';
import { withRoundCards } from './round-cards';
import {
  autoAnsweredPayload,
  createRoundType,
  withKnownLayouts,
  withProbes,
} from './round-type';
import {
  FORMS_LAYOUTS_FOLDER,
  formsSelfTestScript,
  SELFTEST_LAYOUTS,
} from './selftest-script';
import { contributeFormsTools } from './tool-contribution';
import {
  ASK_ROUND_OFFLINE,
  formsTools,
  REVIEW_OFFLINE,
  reviewToolDefinitions,
} from './tool-definitions';

type FormsApi = MainApi<
  typeof formsManifest,
  FormsChannel,
  FormsMainEvents,
  QualifiedEvents<'sessions', SessionsMainEvents> &
    QualifiedEvents<'chat', ChatMainEvents>
>;

// How many saved rounds the preview cycles through.
const PREVIEW_SAVED_ROUNDS = 20;

const ASK_ROUND_RULES: readonly AskRoundRule[] = [
  approvalWithoutApproves,
  determinedFixFinding,
  rawHtmlPage,
  recordIdInText,
];

// The widths a form draws a live page at until a page first reports the user's.
const DEFAULT_PAGE_WIDTHS: PageWidths = {
  reading: 596,
  readingBesideWide: 670,
  wide: 1160,
};

// The agents' FormsService over the saved-round folder, its calls waiting for
// the folder's first read, and the layout preview over a FormsService of its
// own whose store is in memory, with the presenter they share, which owns the
// channel's `finish` and `draft` handlers; the preview's rounds go through its
// quiet view. The agents' service wakes the round's chat session when a round
// finishes with no call waiting, and answers a headless chat session's rounds
// with their recommendations; the preview's wakes nothing and answers none.
// Both services and the preview read `kinds` for the registered item kinds
// and `layoutNames` for the layouts a round may name; both services share
// `roundType`, which the agents' service draws probes over (withProbes, which
// reads a repeat question's past round from the folder store); a preview or
// sample round never draws, and the preview's service shows the built-in
// sample with its fixed probes (previewRoundType), so the sample shows every
// probe card. `samples` is the preview's service with the layout check, which
// the demo step and `confirmSample` ask through too. `confirmForms` is the
// service `confirm` asks on: the plain `roundType` over a memory store of its
// own, so its rounds draw no probe and are never saved; it wakes nothing,
// shows each round first in the popup of the owner's presenter route, never
// held, and answers a headless session's rounds as the agents' service does.
// Only the agents' and the confirm services show their rounds through
// `tracker`, so a sample confirm publishes nothing. `flushed` settles once
// every saved-round write queued before it has. `shown` settles once the
// agents' or the confirm service shows a round of the session, by its app id,
// after the call, until `signal` aborts. Only the agents' service routes its
// rounds through `hold`, the review hold over sessions' presenter routes,
// which writes the rounds and the answers it holds into `held` and publishes
// forms' `notesSubmitted` for each submit holding a note; it shows
// through `withRoundCards`, which writes each shown round's cards into
// `cards`; `forms` is
// that service behind the load wait, the layout check, the ask_round rules
// (ASK_ROUND_RULES) and the research rule for an owner whose rounds `hold`
// holds for review; `agents` is the service
// before they wrap it, for the review tools and `hasOpenForm`. Only the
// agents' service wakes a session chat owns, so only its rounds return at
// once there. `lookVerdicts` is the look critic's
// verdict store under the home, for the review tools; `hold` reads its
// send-back counts for a look round's hand-off. `formSendBacks` is the form
// send-back store under the home, for the review tools.
// `approvedActions` and `formsOf` read the folder store once its first read
// and chat's restore settle: the actions the user's submit approved in the
// form `roundId` the live row `rowId` owns, null for no such form, and the
// agents' rounds that row owns and no reply has carried.
function createForms(
  api: FormsApi,
  sessions: SessionsMainExports,
  chat: ChatMainExports,
  mailbox: MailboxMainExports,
  roundType: AgentFormType<Round, FormBody, AnswersPayload>,
  kinds: () => readonly MainItemKind[],
  layoutNames: () => readonly string[],
  tracker: ConfirmTracker,
  held: KeyedSlotWriter<readonly HeldRound[]>,
  cards: KeyedSlotWriter<readonly RoundCards[]>,
): {
  forms: FormsService;
  agents: AgentFormHolds<Round, FormBody> & AgentFormOpenQuery;
  hold: Disposable;
  samples: FormsService;
  confirmForms: FormsService;
  preview: { open(): void } & Disposable;
  presenter: AgentFormChannelPresenter<Round, FormBody>;
  flushed(): Promise<void>;
  shown(sessionId: string, signal: AbortSignal): Promise<void>;
  lookVerdicts: LookVerdicts;
  formSendBacks: FormSendBacks;
  approvedActions: FormsMainExports['approvedActions'];
  formsOf: FormsMainExports['formsOf'];
} {
  const { services } = api;
  const store = createFolderFormStore({
    files: services.files,
    dir: services.paths.join(services.homeDir, SAVED_ROUNDS_FOLDER),
    clock: services.clock,
    randomHex: services.randomHex,
    paths: services.paths,
    log: services.log,
  });
  const lookVerdicts = createLookVerdicts({
    files: services.files,
    path: services.paths.join(services.homeDir, LOOK_VERDICTS_FILE),
  });
  const formSendBacks = createFormSendBacks({
    files: services.files,
    path: services.paths.join(services.homeDir, FORM_SEND_BACKS_FILE),
  });
  const roundsDir = services.paths.join(services.homeDir, SAVED_ROUNDS_FOLDER);
  let pageWidths = DEFAULT_PAGE_WIDTHS;
  api.channel.handle('pageWidths', (widths) => {
    pageWidths = widths;
  });
  const loaded = store.load();
  const presenter = createAgentFormChannelPresenter({
    channel: api.channel,
    alerts: services.alerts,
    source: 'forms',
    alertNoun: { singular: 'open agent form', plural: 'open agent forms' },
    noun: roundType.noun,
    markText: (label) => `Form from ${label}`,
    markAction: 'answer',
    log: services.log,
    sessions,
  });
  const defaultDeadlineSeconds = () => api.settings().deadlineSeconds;
  const hold = createReviewHold({
    sessions,
    chat,
    mailbox,
    chatSessions: api.state.read(chatSessionSlot),
    held,
    holds: () => agentsService,
    kinds,
    savedPath: (roundId) =>
      services.paths.join(
        services.homeDir,
        SAVED_ROUNDS_FOLDER,
        `${roundId}.json`,
      ),
    homeDir: services.homeDir,
    sendBacksOf: (row, look) => lookVerdicts.sendBacksOf(row, look),
    onTurnStarted: (listener) =>
      api.events.on('chat.turnStarted', ({ sessionId, turn }) =>
        listener(sessionId, turn),
      ),
    emit: (event, data) => api.events.emit(event, data),
    timers: services.timers,
    clock: services.clock,
    log: services.log,
  });
  const agentsShows = withShownWaits(tracker.presenter(presenter));
  const autoAnswer = {
    isOn: (sessionId: string) => chat.isHeadless(sessionId),
    body: (round: Round) => recommendedBody(kinds(), round),
    payload: (round: Round, body: FormBody, context: AgentFormPayloadContext) =>
      autoAnsweredPayload(kinds(), round, body, context),
  };
  const agentsService = createAgentFormService({
    type: withProbes(roundType, {
      settings: () => api.settings(),
      random: Math.random,
      clock: services.clock,
      isHeadless: (sessionId) => chat.isHeadless(sessionId),
      savedById: (id) => {
        const record = store.all().find((saved) => saved.id === id);
        return record === undefined ? null : savedFormJson(record);
      },
    }),
    presenter: hold.presenter(withRoundCards(agentsShows.presenter, cards)),
    routing: hold.routing,
    store,
    wake: createChatFormWake(chat, services.log),
    keepPages: createFormPages({
      files: services.files,
      paths: services.paths,
      homeDir: services.homeDir,
      dir: roundsDir,
    }),
    takePictures: createLookPages({
      files: services.files,
      paths: services.paths,
      homeDir: services.homeDir,
      dir: roundsDir,
      pictures: services.visualPictures,
      widths: () => pageWidths,
      kinds,
    }),
    defaultDeadlineSeconds,
    timers: services.timers,
    clock: services.clock,
    log: services.log,
    autoAnswer,
  });
  const confirmForms = createAgentFormService({
    type: roundType,
    presenter: leading(agentsShows.presenter),
    routing: presenterRouting<Round, FormBody>({
      routes: sessions,
      label: (owner) => `Form from ${ownerTitle(sessions, owner)}`,
    }),
    store: createMemoryFormStore(
      services.clock,
      services.randomHex,
      services.paths,
    ),
    wake: NO_FORM_WAKE,
    defaultDeadlineSeconds,
    timers: services.timers,
    clock: services.clock,
    log: services.log,
    autoAnswer,
  });
  const previewService = createAgentFormService({
    type: previewRoundType(roundType),
    presenter: presenter.quiet,
    store: createMemoryFormStore(
      services.clock,
      services.randomHex,
      services.paths,
    ),
    wake: NO_FORM_WAKE,
    defaultDeadlineSeconds,
    timers: services.timers,
    clock: services.clock,
    log: services.log,
  });
  const samples = withKnownLayouts(previewService, kinds, layoutNames);
  const preview = createLayoutPreview({
    sessions,
    forms: samples,
    savedArgs: () => store.recentArgs(PREVIEW_SAVED_ROUNDS),
    kinds,
    layoutNames,
    log: services.log,
  });
  // The wake's `canWake` reads chat's rows, so no call runs before chat's
  // restore reopens them: a restored session's round would wait otherwise.
  // Saved rounds reopen then too, so it also waits for the presenter routes: a
  // round held for a reviewer would show to the user before its route answers,
  // or before chat knows its reviewer runs.
  const gate = createRestartGate({ loaded, chat, sessions });
  return {
    forms: withAskRoundRules(
      withKnownLayouts(afterLoad(gate, agentsService), kinds, layoutNames),
      kinds,
      (owner) => [
        researchRequired(kinds, () => hold.reviewsFormsOf(owner)),
        ...ASK_ROUND_RULES,
      ],
    ),
    agents: agentsService,
    hold,
    samples,
    confirmForms,
    preview,
    presenter,
    flushed: () => store.flushed(),
    shown: agentsShows.shown,
    lookVerdicts,
    formSendBacks,
    approvedActions: async (rowId, roundId) => {
      await gate.ready;
      const owned = agentsService.ownedForms(rowId) ?? [];
      const isOwned = owned.some(({ formId }) => formId === roundId);
      const record = store.all().find((saved) => saved.id === roundId);
      return record === undefined || !isOwned
        ? null
        : approvedActionsOfRecord(kinds(), record);
    },
    formsOf: async (rowId) => {
      await gate.ready;
      const owned = agentsService.ownedForms(rowId) ?? [];
      const isHeldById = new Map(
        owned.map(({ formId, isHeld }) => [formId, isHeld]),
      );
      return store
        .all()
        .filter(
          (saved) =>
            isHeldById.has(saved.id) && !saved.returned && !saved.auto_answered,
        )
        .toSorted((a, b) => a.created - b.created)
        .map((saved) => ({
          roundId: saved.id,
          heading: roundType.savedHeading(saved.args) ?? '',
          state: rowFormState(saved, isHeldById.get(saved.id) === true),
          questions: savedItemTitles(kinds(), saved.args),
        }));
    },
  };
}

function rowFormState(
  saved: SavedAgentForm,
  isHeld: boolean,
): RowForm['state'] {
  if (isHeld) {
    return 'held';
  }
  return saved.outcome === 'open' ? 'open' : 'finished';
}

function savedItemTitles(
  kinds: readonly MainItemKind[],
  args: unknown,
): string[] {
  let round: Round;
  try {
    round = parseRound(kinds, args);
  } catch (error) {
    if (roundErrorOf(error) === null) {
      throw error;
    }
    return [];
  }
  return kinds.flatMap((kind) =>
    itemsOf(round, kind).map((item, i) => itemTitleOf(kind, item, i + 1)),
  );
}

// One registration of `addOpenFormSource`.
interface OpenFormSource {
  hasOpenForm(sessionId: string): boolean;
}

// Whether `agents` or any of `sources` has a form of the session open; a
// source that throws is logged and counts as false.
function hasOpenFormIn(
  agents: AgentFormOpenQuery,
  sources: Iterable<OpenFormSource>,
  sessionId: string,
  log: (message: string) => void,
): boolean {
  if (agents.hasOpenForm(sessionId)) {
    return true;
  }
  for (const source of sources) {
    try {
      if (source.hasOpenForm(sessionId)) {
        return true;
      }
    } catch (error) {
      log(`open form source failed: ${errorText(error)}`);
    }
  }
  return false;
}

// `presenter` with each form it shows marked to lead its popup.
function leading<Form, Body>(
  presenter: AgentFormPresenter<Form, Body>,
): AgentFormPresenter<Form, Body> {
  return {
    show: (form, listener) =>
      presenter.show({ ...form, leads: true }, listener),
    close: (formId) => presenter.close(formId),
  };
}

// `presenter` with `shown`, which settles once `presenter` shows a form of the
// session, by its app id, after the call. Aborting `signal` drops the wait: it
// never settles and leaves nothing held.
export function withShownWaits<Form, Body>(
  presenter: AgentFormPresenter<Form, Body>,
): {
  presenter: AgentFormPresenter<Form, Body>;
  shown(sessionId: string, signal: AbortSignal): Promise<void>;
} {
  const waiters = new Map<string, (() => void)[]>();
  return {
    presenter: {
      show: (form, listener) => {
        presenter.show(form, listener);
        for (const resolve of waiters.get(form.sessionId) ?? []) {
          resolve();
        }
        waiters.delete(form.sessionId);
      },
      close: (formId) => presenter.close(formId),
    },
    shown: (sessionId, signal) =>
      new Promise((resolve) => {
        waiters.set(sessionId, [...(waiters.get(sessionId) ?? []), resolve]);
        signal.addEventListener(
          'abort',
          () => {
            const rest = (waiters.get(sessionId) ?? []).filter(
              (waiter) => waiter !== resolve,
            );
            if (rest.length === 0) {
              waiters.delete(sessionId);
            } else {
              waiters.set(sessionId, rest);
            }
          },
          { once: true },
        );
      }),
  };
}

// Registers the layouts through `register` once `written` settles, and
// logs a write or register that throws. Disposing before then registers
// nothing; `dispose` settles once a registration made is disposed.
export function registerLayoutsAfter(
  written: Promise<void>,
  register: () => Disposable,
  log: (message: string) => void,
): { dispose(): Promise<void> } {
  let isDisposed = false;
  const registration = written.then(() => (isDisposed ? null : register()));
  registration.catch((error: unknown) =>
    log(`layouts not registered: ${errorText(error)}`),
  );
  return {
    dispose() {
      isDisposed = true;
      return registration.then(
        (registered) => registered?.dispose(),
        () => undefined,
      );
    },
  };
}

// Writes the self-test layouts into forms' layouts folder under the home.
async function writeSelfTestLayouts(api: FormsApi): Promise<void> {
  const { files, paths, homeDir } = api.services;
  await Promise.all(
    SELFTEST_LAYOUTS.map((layout) =>
      files.write(
        paths.join(homeDir, FORMS_LAYOUTS_FOLDER, layout.path),
        layout.text,
      ),
    ),
  );
}

// Opens rounds in a drive run's sessions and reads their answers:
// `forms.openRound` and `forms.answers`, as `addAgentFormDriveActions` runs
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
      pluginId: 'forms',
      openAction: 'openRound',
      formArg: 'round',
      defaultForm: PREVIEW_ROUND_ARGS,
      openTool: ROUND_OPEN_TOOL,
      openDescription:
        'Asks a form in the session sessionId names without waiting for its answers: the live one forms opened before under that id, else the owned session holding it (one sessions.open opened), else a new one; the default form shows every card kind.',
      answersDescription:
        "The latest form's tool result once submit or cancel resolved it, else { pending: true }.",
    },
  });
}

// Registers the built-in finding origins and item kinds and serves its round
// and review tools, their schema following the registered origins and kinds
// and each with its offline answer but collect_last_round, to every agent
// session; shows each session's rounds on the page, returns a chat session's
// rounds at once and wakes the session when its round finishes with no call
// waiting, while any other session's calls wait, registers its layouts and
// opens the layout preview on the page's ask, registers the `forms.round`
// demo step over the preview's sample service, and refuses a switch-off while
// an agent's round is open; in the self-test it writes the fixture layouts and
// hands the driver its script, and in a drive run it adds the drive actions.
// Its exports register a dependent's item kinds and finding origins, and hand
// each dependent `confirm`, an Allow or Deny round on the confirm service, in
// a form session of its own that ends with the session's forms tool session,
// shown first in the session's route popup and never held, that
// `forms.confirms` holds while it is open when it has a subject,
// `confirmSample`, the same round as a demo sample, `approvedActions`, the
// actions the user's submit of a saved form approved, `formsOf`, the agents'
// rounds a session owns and no reply has carried, `hasOpenForm`, whether
// an agents' round or a registered source's form of the session is open, and
// `addOpenFormSource`, which registers such a source.
export const formsMainPart: MainPart<typeof formsManifest> = {
  manifest: formsManifest,
  start(api: FormsApi) {
    const sessions = api.dependency(sessionsMainKey);
    const chat = api.dependency(chatMainKey);
    const mailbox = api.dependency(mailboxMainKey);
    const layoutNames = () => api.layouts.names();
    // The origins registry is a module's, which the host does not undo, so a
    // start that throws partway takes its holds on it back out.
    const originsHolds: Disposable[] = [];
    try {
      for (const spec of FINDING_ORIGIN_SPECS) {
        originsHolds.push(findingOrigins.register(spec));
      }
      return startOverOrigins(
        api,
        sessions,
        chat,
        mailbox,
        layoutNames,
        originsHolds,
      );
    } catch (error) {
      for (const hold of originsHolds.toReversed()) {
        hold.dispose();
      }
      throw error;
    }
  },
};

// The rest of forms' main start, once `originsHolds` holds the built-in
// origins' registrations; it pushes its own origins listener onto it.
function startOverOrigins(
  api: FormsApi,
  sessions: SessionsMainExports,
  chat: ChatMainExports,
  mailbox: MailboxMainExports,
  layoutNames: () => readonly string[],
  originsHolds: Disposable[],
): MainStart<typeof formsManifest> {
  const builtInOrigins = [...originsHolds];
  const registry = createKindRegistry();
  for (const kind of BUILT_IN_KINDS) {
    registry.register(kind);
  }
  const kinds = () => registry.kinds();
  const roundType = createRoundType(kinds);
  const confirms = api.state.publish(formsConfirmsSlot);
  // A confirm of an earlier start settles through that start's writer, which
  // no longer writes.
  for (const roundId of confirms.all().keys()) {
    confirms.delete(roundId);
  }
  const tracker = createConfirmTracker(confirms);
  const held = api.state.publish(formsHeldSlot);
  // An earlier start's holds ended with its service.
  for (const ownerId of held.all().keys()) {
    held.delete(ownerId);
  }
  const cards = api.state.publish(formsCardsSlot);
  // An earlier start's shown rounds closed with its service.
  for (const ownerId of cards.all().keys()) {
    cards.delete(ownerId);
  }
  // One entry per registration, so a source registered twice is two.
  const openFormSources = new Set<OpenFormSource>();
  const {
    forms,
    agents,
    hold,
    samples,
    confirmForms,
    preview,
    presenter,
    flushed,
    shown,
    lookVerdicts,
    formSendBacks,
    approvedActions,
    formsOf,
  } = createForms(
    api,
    sessions,
    chat,
    mailbox,
    roundType,
    kinds,
    layoutNames,
    tracker,
    held,
    cards,
  );
  const chatEntries = api.state.read(chatEntriesSlot);
  const reviewTools = createReviewTools({
    service: agents,
    sessions,
    kinds,
    verdicts: lookVerdicts,
    formSendBacks,
    homeDir: api.services.homeDir,
    clock: api.services.clock,
    callsSince: (hostSessionId, sinceSeconds) =>
      chatEntries
        .get(hostSessionId)
        .filter(
          (entry) => entry.kind === 'tool' && entry.at / 1000 >= sinceSeconds,
        )
        .map((entry) => (entry.kind === 'tool' ? entry.name : '')),
  });
  api.channel.handle('openPreview', () => preview.open());
  registerDemoSteps(api.services, {
    samples,
    activate: (sessionId) => sessions.activate(sessionId),
    log: api.services.log,
  });
  const tools = contributeFormsTools({
    sessions,
    tools: () => formsTools(kinds()),
    options: {
      offline: { [ROUND_OPEN_TOOL]: ASK_ROUND_OFFLINE },
      turnRoles: {
        [ROUND_OPEN_TOOL]: 'waitsOnUser',
        [ROUND_COLLECT_TOOL]: 'waitsOnUser',
      },
      reachesUser: [ROUND_OPEN_TOOL],
    },
    startSession: (session) => forms.startSession(session),
    type: roundType,
    log: api.services.log,
  });
  const reviewContribution = sessions.contributeTools(
    reviewToolDefinitions(),
    (session) => reviewTools.start(session),
    {
      mainAgentOnly: true,
      offline: {
        [ROUND_PASS_TOOL]: REVIEW_OFFLINE,
        [ROUND_ANSWER_TOOL]: REVIEW_OFFLINE,
        [ROUND_RELEASE_TOOL]: REVIEW_OFFLINE,
        [ROUND_RETURN_TOOL]: REVIEW_OFFLINE,
        [ROUND_SEND_BACK_TOOL]: REVIEW_OFFLINE,
      },
      turnRoles: {
        [ROUND_PASS_TOOL]: 'waitsOnUser',
        [ROUND_RETURN_TOOL]: 'waitsOnUser',
        [ROUND_ANSWER_TOOL]: 'reports',
        [ROUND_RELEASE_TOOL]: 'reports',
        [ROUND_SEND_BACK_TOOL]: 'reports',
      },
      reachesUser: [ROUND_PASS_TOOL],
    },
  );
  const kindsChanged = registry.onChanged(() => tools.refresh());
  const originsChanged = findingOrigins.onChanged(() => tools.refresh());
  originsHolds.push(originsChanged);
  const { selfTest } = api.services;
  // Written before forms registers, so its first set lists every self-test
  // layout.
  const fixtureWritten =
    api.services.runMode === 'selfTest'
      ? writeSelfTestLayouts(api)
      : Promise.resolve();
  const layouts = registerLayoutsAfter(
    fixtureWritten,
    () => api.layouts.register({ layoutTypes }),
    api.services.log,
  );
  selfTest?.run(
    formsSelfTestScript(
      sessions,
      api.services.userConfig,
      api.services.platform.os,
      shown,
    ),
  );
  if (api.drive !== null) {
    addDriveActions(api.drive, sessions, (listener) =>
      api.events.on('sessions.ended', ({ sessionId }) => listener(sessionId)),
    );
  }
  return {
    commands: {
      cancelForm: ({ arg, callerSessionId }) =>
        cancelOpenForm(
          agents,
          arg,
          'form',
          callerSessionId === undefined
            ? null
            : ownerTitle(sessions, callerSessionId),
        ),
    },
    mayStop: () => presenter.mayStop(),
    exports: (consumer): FormsMainExports => ({
      registerKind: (kind) => consumer.track(registry.register(kind)),
      registerFindingOrigin: (spec) =>
        consumer.track(findingOrigins.register(spec)),
      confirm: (sessionId, request, signal, toolUseId) => {
        const owner = tools.owner(sessionId);
        if (owner === undefined) {
          return Promise.reject(new Error(`no forms session for ${sessionId}`));
        }
        const nonce = api.services.randomHex();
        return tracker.track(sessionId, request.subject, nonce, async () => {
          const formSession = confirmForms.startSession(owner);
          const ownerEnded = tools.onEnd(sessionId, () => formSession.end());
          try {
            return await askConfirm(
              formSession,
              request,
              nonce,
              signal,
              toolUseId,
            );
          } finally {
            ownerEnded.dispose();
            formSession.end();
          }
        });
      },
      confirmSample: async (sessionId, request, signal) => {
        const formSession = samples.startSession(sampleFormOwner(sessionId));
        try {
          return await askConfirm(
            formSession,
            request,
            api.services.randomHex(),
            signal,
            null,
          );
        } finally {
          formSession.end();
        }
      },
      approvedActions,
      formsOf,
      hasOpenForm: (sessionId) =>
        hasOpenFormIn(agents, openFormSources, sessionId, api.services.log),
      addOpenFormSource: (hasOpenForm) => {
        const entry = { hasOpenForm };
        openFormSources.add(entry);
        return consumer.track({
          dispose: () => {
            openFormSources.delete(entry);
          },
        });
      },
    }),
    // The origins listener goes first, so removing the built-in origins
    // republishes no tool.
    dispose: (stop) => {
      if (stop === 'quit') {
        forms.detach();
      }
      originsChanged.dispose();
      for (const registration of builtInOrigins) {
        registration.dispose();
      }
      kindsChanged.dispose();
      tools.dispose();
      reviewContribution.dispose();
      hold.dispose();
      preview.dispose();
      return Promise.all([layouts.dispose(), flushed()]).then(() => undefined);
    },
  };
}
