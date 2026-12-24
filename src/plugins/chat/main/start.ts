import path from 'node:path';
import type {
  AgentHarnessInfo,
  PermissionDecision,
  UserMessage,
} from '../../../contracts/agent';
import { coreAgentHarnessesSlot } from '../../../contracts/core-state';
import type { Disposable, Registrations } from '../../../contracts/disposable';
import { type Files, readIfPresent } from '../../../contracts/files';
import type {
  DriveHost,
  MainApi,
  MainServices,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import type {
  HostedExit,
  HostedProcessInfo,
} from '../../../contracts/session-host';
import type { KeyedSlotReader } from '../../../contracts/state';
import { callEach } from '../../../shared/call-each';
import { carriedTextBody } from '../../../shared/carried-text';
import {
  argsObject,
  optionalString,
  requiredString,
} from '../../../shared/drive-args';
import { errorText } from '../../../shared/error-text';
import {
  createFakeAgentHarness,
  isFakeAgentHarness,
} from '../../../shared/fake-agent-harness';
import {
  listedHarnesses,
  registeredProfiles,
} from '../../../shared/harness-profiles';
import { isSameJson } from '../../../shared/json';
import {
  editableTitle,
  type SessionsMainEvents,
  type SessionsMainExports,
  sessionsMainKey,
  sessionsSelectionSlot,
} from '../../sessions/contract';
import {
  type ChatChannel,
  chatCommandsSlot,
  chatControlsSlot,
  chatEntriesSlot,
  type ChatProject,
  type ChatMainEvents,
  type ChatMainExports,
  chatQueuedSlot,
  chatReturnedSlot,
  chatSessionSlot,
  type OutgoingMessage,
} from '../contract';
import layoutTypes from '../layouts/layout.d.ts?raw';
import { chatManifest } from '../manifest';
import { createAccounts } from './accounts';
import { createArchivedSessions } from './archived-sessions';
import { createCarriedConversations } from './carried-conversations';
import { type ChatSessions, createChatSessions } from './chat-sessions';
import { createChatSlots } from './chat-slots';
import { SWAP_TERM_AFTER_MS } from './conversation-swap';
import { askFixturePermission } from './fixtures';
import { createFolderChoices } from './folder-choices';
import {
  type ChatHarnesses,
  chatHarnessesOf,
  harnessOfProfile,
  requireHarnessOfProfile,
} from './lookups';
import { createOpenSessions } from './open-sessions';
import { registerDemoSteps } from './demo-steps';
import { createChatPreview } from './preview/chat-preview';
import { PREVIEW_CARRIED_TEXT } from './preview/preview-session';
import {
  createPoolProviders,
  extraFolderOwner,
  projectOf,
  readProjects,
} from './projects';
import { createRecentFolders } from './recent-folders';
import { createRoleCatalog } from './roles';
import { chatSelfTestScript, RETURN_FIXTURE_IDENTITY } from './selftest-script';
import { escapedSenderName, senderDisplayName } from './sender-name';
import {
  SET_HEADLESS_OFFLINE,
  SET_HEADLESS_TOOL,
  setHeadlessToolSession,
} from './set-headless-tool';
import { launchTitleGuard } from './launch-title-guard';
import { attachGuard, callerGuard, createToolCallers } from './tool-callers';
import {
  createLaunchChecks,
  START_SESSION_TOOL,
  startSessionToolSession,
} from './start-session-tool';

type ChatApi = MainApi<
  typeof chatManifest,
  ChatChannel,
  ChatMainEvents,
  QualifiedEvents<'sessions', SessionsMainEvents>
>;

// The folder `chat.start` opens when the agent names none, under the run's
// home.
const DRIVE_PROJECT_FOLDER = path.join('dev', 'drive-project');

// Every session chat starts carries it, so the agent names the session's row,
// except a row its launch titled.
const SESSION_TITLE_INSTRUCTION =
  "Your first act, before any other work: call set_session_title with a heading of 2 to 4 words, at most 30 characters, that names the topic of the user's prompt. Call it again only when the work's focus clearly changes.";

// Under the relay's hold on connects, so a relay hello never opens an unowned
// row while chat waits on the host.
const SESSION_HOST_LIST_WAIT_MS = 3_000;

const HOSTED_KILL_AFTER_MS = 3_000;

type HostServices = Pick<MainServices, 'sessionHost' | 'timers' | 'log'>;

async function endHostedProcess(
  services: HostServices,
  processId: string,
): Promise<void> {
  const { sessionHost, timers, log } = services;
  const closed = Promise.withResolvers<HostedExit>();
  const attached = await sessionHost.attach(processId, {
    line() {},
    spawned() {},
    closed: closed.resolve,
  });
  if (attached === null) {
    return;
  }
  const { process } = attached;
  let signalTimer = timers.set(() => {
    log(
      `hosted process ${processId} not ended ${SWAP_TERM_AFTER_MS} ms after its input closed: SIGTERM`,
    );
    process.kill('SIGTERM');
    signalTimer = timers.set(() => {
      log(
        `hosted process ${processId} not ended ${HOSTED_KILL_AFTER_MS} ms after SIGTERM: SIGKILL`,
      );
      process.kill('SIGKILL');
    }, HOSTED_KILL_AFTER_MS);
  }, SWAP_TERM_AFTER_MS);
  process.endInput();
  const { error } = await closed.promise;
  timers.clear(signalTimer);
  if (error !== null) {
    throw new Error(`hosted process ${processId} may still run: ${error}`);
  }
}

// The host's processes, or null after logging when the list rejects or outlasts
// its wait.
function listHostedProcesses(
  services: HostServices,
): Promise<HostedProcessInfo[] | null> {
  return new Promise((resolve) => {
    const timer = services.timers.set(() => {
      services.log(
        `session host not listed: timed out after ${SESSION_HOST_LIST_WAIT_MS} ms`,
      );
      resolve(null);
    }, SESSION_HOST_LIST_WAIT_MS);
    services.sessionHost.list().then(
      (hosted) => {
        services.timers.clear(timer);
        resolve(hosted);
      },
      (error: unknown) => {
        services.timers.clear(timer);
        services.log(`session host not listed: ${errorText(error)}`);
        resolve(null);
      },
    );
  });
}

// A page send as the user's own words, marked typed when their own key or
// click started it.
function outgoingOf(
  message: UserMessage,
  startedByUser: boolean,
): OutgoingMessage {
  return startedByUser
    ? { ...message, byUser: true, typed: true }
    : { ...message, byUser: true };
}

// The settings the roles catalog reads.
function rolesSettingsOf(settings: {
  rolesFolder: string;
  defaultRole: string;
}): { rolesFolder: string; defaultRole: string } {
  return {
    rolesFolder: settings.rolesFolder,
    defaultRole: settings.defaultRole,
  };
}

const DEFAULT_PERMISSION_TOOL = 'Bash';
const DEFAULT_PERMISSION_INPUT = { command: 'ls' };

// Where a permission `chat.askPermission` raised stands.
type DrivePermission =
  | { state: 'pending' }
  | { state: 'answered'; decision: PermissionDecision }
  | { state: 'failed'; error: unknown };

interface ChatDriveDeps {
  services: Pick<MainServices, 'homeDir' | 'randomUuid' | 'log'> & {
    files: Pick<Files, 'makeFolder'>;
  };
  // The profile `chat.start` takes when the agent names none, read at each
  // call: the first profile of chat's `defaultHarness`, null when it has none.
  defaultProfile: () => string | null;
  chat: Pick<
    ChatSessions,
    'start' | 'hostSessionIdSettled' | 'closed' | 'sessions'
  >;
  sessions: Pick<SessionsMainExports, 'activate'>;
  harnesses: ChatHarnesses;
}

// Offers a drive run chat's fixtures: `chat.start` opens a chat session and
// selects its row, `chat.askPermission` raises a permission card in one whose
// fake process runs, `chat.permissionAnswer` reads that card's decision, and
// `chat.holdCompactions` and `chat.releaseCompactions` hold a fake harness's
// compactions open and end them.
export function addDriveActions(drive: DriveHost, deps: ChatDriveDeps): void {
  const { services, defaultProfile, chat, sessions, harnesses } = deps;
  const permissions = new Map<string, DrivePermission>();
  const fakeHarness = () => {
    const fake = harnesses.list().find(isFakeAgentHarness);
    if (fake === undefined) {
      throw new Error('chat runs on no fake harness');
    }
    return fake;
  };
  drive.add('start', {
    description:
      'Starts a chat session in projectDir (default <home>/dev/drive-project, made if missing) under profile (default the first profile of chat\'s defaultHarness), on the harness that declares that profile, and selects its row. Under the fake harness a message of "fake: tool" runs a tool turn, "fake: tell" (anywhere in the message) a turn that calls the auri tell_user tool with "Done", "fake: hold" a turn that waits for an interrupt, "fake: steps" six tools and a thought in a turn that waits for an interrupt, "fake: agents" two subagents that run until an interrupt, the next message or the session\'s end, "fake: end" one that ends the session, "fake: limit" one refused at a usage limit that resets in three hours, which holds mail to the row, "fake: workflow feature" a turn that starts the sample Build workflow\'s build skill and writes a three-task plan, "fake: workflow step" the next make step of that plan, after the sample\'s build command on its folder, "fake: visual" a reply holding a UI mockup and a flowchart whose second html block stays open for 1.5 s, "fake: blocks" a reply of three paragraphs, a two-item list and a ts code block, "fake: cold" an echo whose usage reads 200k of context with the cache already cold, so with auto-compact on the next message is held for a compaction, "fake: compact" a turn that runs an autocompact, and anything else an echo. Returns { sessionId, hostSessionId }: hostSessionId is the id forms.openRound and primer.openPrimer take to open a form in this session.',
    args: '{ projectDir?: string; profile?: string }',
    async run(rawArgs) {
      const args = argsObject(rawArgs);
      const projectDir =
        optionalString(args, 'projectDir') ??
        path.join(services.homeDir, DRIVE_PROJECT_FOLDER);
      const profile = optionalString(args, 'profile') ?? defaultProfile();
      if (profile === null) {
        throw new Error('chat has no profiles');
      }
      const harness = requireHarnessOfProfile(harnesses, profile).id;
      await services.files.makeFolder(projectDir);
      const sessionId = await chat.start({
        projectDir,
        harness,
        profile,
        role: null,
      });
      try {
        sessions.activate(sessionId);
      } catch (error) {
        chat.closed(sessionId, 'start-failed');
        throw error;
      }
      const hostSessionId = await chat.hostSessionIdSettled(sessionId);
      return { sessionId, hostSessionId };
    },
  });
  drive.add('askPermission', {
    description: `Under the fake harness, raises a permission card in the chat session sessionId for a call of toolName (default ${DEFAULT_PERMISSION_TOOL}) with input (default ${JSON.stringify(DEFAULT_PERMISSION_INPUT)}), through the session's fake process. Returns the call's toolUseId at once, which chat.permissionAnswer reads the decision by; the main output logs the decision once the user answers. Fails when chat holds no session sessionId, when that session has no running process, or when chat runs on no fake harness.`,
    args: '{ sessionId: string; toolName?: string; input?: unknown }',
    async run(rawArgs) {
      const args = argsObject(rawArgs);
      const sessionId = requiredString(args, 'sessionId');
      const state = chat
        .sessions()
        .find((held) => held.sessionId === sessionId);
      if (!state) {
        throw new Error(`chat holds no session ${sessionId}`);
      }
      if (!state.running) {
        throw new Error(`session ${sessionId} has no running process`);
      }
      const fake = fakeHarness();
      const toolUseId = services.randomUuid();
      permissions.set(toolUseId, { state: 'pending' });
      askFixturePermission(fake, sessionId, {
        toolName: optionalString(args, 'toolName') ?? DEFAULT_PERMISSION_TOOL,
        input: args.input === undefined ? DEFAULT_PERMISSION_INPUT : args.input,
        toolUseId,
      }).then(
        (decision) => {
          permissions.set(toolUseId, { state: 'answered', decision });
          services.log(
            `drive permission ${toolUseId} answered: ${JSON.stringify(decision)}`,
          );
        },
        (error: unknown) => {
          permissions.set(toolUseId, { state: 'failed', error });
          services.log(
            `drive permission ${toolUseId} failed: ${errorText(error)}`,
          );
        },
      );
      return { toolUseId };
    },
  });
  drive.add('permissionAnswer', {
    description:
      'The decision { allowed, reason } on the card chat.askPermission raised under toolUseId once the user answered it, else { pending: true }.',
    args: '{ toolUseId: string }',
    async run(rawArgs) {
      const toolUseId = requiredString(argsObject(rawArgs), 'toolUseId');
      const permission = permissions.get(toolUseId);
      if (permission === undefined) {
        throw new Error(`no permission ${toolUseId} from chat.askPermission`);
      }
      if (permission.state === 'failed') {
        throw permission.error;
      }
      return permission.state === 'answered'
        ? permission.decision
        : { pending: true };
    },
  });
  drive.add('holdCompactions', {
    description:
      "Under the fake harness, holds every compaction that starts from now on until chat.releaseCompactions or an interrupt, so a held send's pending row and the dock's Compacting state stay up.",
    args: '{}',
    async run() {
      fakeHarness().holdCompactions();
      return {};
    },
  });
  drive.add('releaseCompactions', {
    description:
      'Ends the compactions chat.holdCompactions held, and holds no later one.',
    args: '{}',
    async run() {
      fakeHarness().releaseCompactions();
      return {};
    },
  });
}

// Chat's view of `core.agentHarnesses`: the ids present when it was made and
// the last label read for each id. `follow` tells `chat` of each later change:
// a present id's key deleted is a leave, a key set for an id not present (a
// first registration included) a return, and a present id's key set again a
// refresh, which may carry new profiles. `labelOf` is the last label read for
// an id, else the id.
export interface HarnessFollower {
  labelOf(harnessId: string): string;
  follow(
    chat: Pick<
      ChatSessions,
      'harnessLeft' | 'harnessReturned' | 'harnessRefreshed'
    >,
  ): Disposable;
}

export function createHarnessFollower(
  slot: KeyedSlotReader<AgentHarnessInfo>,
  log: (line: string) => void,
): HarnessFollower {
  const present = new Set(slot.all().keys());
  const labels = new Map(
    [...slot.all()].map(([harnessId, info]) => [harnessId, info.label]),
  );
  return {
    labelOf: (harnessId) => labels.get(harnessId) ?? harnessId,
    follow: (chat) =>
      slot.on((harnessId, info) => {
        if (info === undefined) {
          if (present.delete(harnessId)) {
            chat.harnessLeft(harnessId);
          }
          return;
        }
        labels.set(harnessId, info.label);
        if (present.has(harnessId)) {
          chat.harnessRefreshed(harnessId);
          return;
        }
        present.add(harnessId);
        chat.harnessReturned(harnessId).catch((error: unknown) => {
          log(`harness ${harnessId} not re-attached: ${errorText(error)}`);
        });
      }),
  };
}

// Starts, resumes and runs the agent sessions the page asks for, each on its
// harness (a new one on the `defaultHarness` setting's, or its profile's),
// reading profiles as the registry publishes them in `core.agentHarnesses`;
// keeps the open ones saved with their titles and queued messages, and on start
// restores them, re-attaching each to its process the session host still runs,
// holding relay connects until the rows are open, and on a restart keeps their
// rows for the restarted part's restore to adopt; lets a harness's sessions
// wait, detached, while it is gone from `core.agentHarnesses` (ending a process
// with no settled host id, which it cannot find again) and re-attaches them
// when it is back; stops every process on request, leaves them running on quit,
// tells the host how long to keep idle ones, asks every session it starts to
// name its row, lists and archives the saved ones, shows their processes'
// permission requests and hands the user's answers back, starts a session for
// any agent that calls the `start_session` tool, sets a session's headless flag
// for its main agent's `set_headless` call, keeps the recent project folders
// and serves them merged with the harness's, signs profiles in and out
// (cancelling a running sign-in when the page loads again or the part is
// disposed), registers its chat layouts, opens the layout preview's sample
// session (held apart from chat's sessions, with no process), offers a drive
// run its fixtures, and exports to other plugins a background launch, a send,
// clear, active time, headless, unattended and sender-name reads on the
// sessions it holds, the agent that made a tool call in one of them, a close of
// every session in a folder or of one session, a registration of instructions
// every later session start carries, a registration of send gates, one of the
// launch checks `start_session` asks before it launches, one of the idle
// compaction threshold a start passes, one of the resume sections the start
// prompt lists, and one of the pool provider a pool project's clones come from.
// It names each held row's role's `preloadTools` to sessions for its tool list,
// names each row's project from the `projects` setting for the side bar, and
// lists the projects and a project's saved sessions for the start prompt.
export const chatMainPart: MainPart<typeof chatManifest> = {
  manifest: chatManifest,
  start(api: ChatApi) {
    const { services } = api;
    const sessions = api.dependency(sessionsMainKey);
    const selection = api.state.read(sessionsSelectionSlot);
    const recent = createRecentFolders({
      data: api.data,
      clock: services.clock,
      paths: services.paths,
      log: services.log,
    });
    const harnessSlot = api.state.read(coreAgentHarnessesSlot);
    const harnesses = chatHarnessesOf(services.agentHarnesses, harnessSlot);
    // Every listed harness's profile name the registry publishes, in registration order.
    const profileNames = () =>
      registeredProfiles(listedHarnesses(harnessSlot.all())).map(
        (profile) => profile.name,
      );
    // The first profile published for chat's `defaultHarness`; null when it is
    // not registered or has no profiles.
    const defaultHarnessProfile = () =>
      harnesses.profilesOf(api.settings().defaultHarness).at(0)?.name ?? null;
    const folderChoices = createFolderChoices({
      recent,
      harnesses,
      files: services.files,
      paths: services.paths,
      tempFolders: services.tempFolders,
      log: services.log,
    });
    const poolProviders = createPoolProviders();
    const poolProvider = () => poolProviders.current();
    // Checked once per settings change, so a bad entry logs once.
    let projectSettings = api.settings().projects;
    let projects = readProjects(projectSettings, services.log);
    // The page's list and the `projects` export's, read at each call.
    const projectList = () => [...projects];
    // Read again at chat start, at each change of `rolesFolder` or
    // `defaultRole`, at each `roles` call, and by chat-sessions before each
    // process start.
    const roles = createRoleCatalog({
      files: services.files,
      paths: services.paths,
      homeDir: services.homeDir,
      settings: () => api.settings(),
      log: services.log,
    });
    const firstRolesRead = roles.refresh();
    let roleSettings = rolesSettingsOf(api.settings());
    const accounts = createAccounts({
      harnesses,
      send: (message, data) => api.channel.send(message, data),
      signedIn: (profile) => chat.signedIn(profile),
      log: services.log,
    });
    const saved = createOpenSessions(api.data, services.log);
    const carried = createCarriedConversations(api.data, services.log);
    const entries = api.state.publish(chatEntriesSlot);
    const slots = createChatSlots({
      session: api.state.publish(chatSessionSlot),
      entries,
      controls: api.state.publish(chatControlsSlot),
      commands: api.state.publish(chatCommandsSlot),
      queued: api.state.publish(chatQueuedSlot),
      returned: api.state.publish(chatReturnedSlot),
    });
    const toolCallers = createToolCallers(services.timers);
    const harnessFollower = createHarnessFollower(harnessSlot, services.log);
    const chat = createChatSessions({
      harnesses,
      harnessLabelOf: (harnessId) => harnessFollower.labelOf(harnessId),
      sessions,
      selectedSessionId: () => selection.get() ?? null,
      recent,
      archived: createArchivedSessions(api.data),
      saved,
      carried,
      slots,
      send: (message, data) => api.channel.send(message, data),
      emit: (event, data) => api.events.emit(event, data),
      window: services.window,
      git: services.git,
      files: services.files,
      toolCallers,
      log: services.log,
      clock: services.clock,
      timers: services.timers,
      randomUuid: services.randomUuid,
      sessionHost: services.sessionHost,
      endHosted: (processId) => endHostedProcess(services, processId),
      projects: () => projects,
      poolProvider,
      homeDir: services.homeDir,
      paths: services.paths,
      roles,
    });
    harnessFollower.follow(chat);
    registerDemoSteps(services, { chat });
    const namer = sessions.addProjectNamer(
      (projectDir) =>
        projectOf(
          projectDir,
          projects,
          (pool) => poolProvider()?.folders(pool) ?? [],
          services.homeDir,
          services.paths,
        )?.name ?? null,
    );
    namer.changed();
    // True for a row whose stream chat reads, which names its calls' agents.
    const readsStreamOf = (sessionId: string) =>
      chat.activeTimeOf(sessionId) !== null;
    sessions.addToolCallGuard(
      attachGuard({ callWaits: (sessionId) => chat.callWaits(sessionId) }),
    );
    sessions.addToolCallGuard(
      callerGuard({ callers: toolCallers, owns: readsStreamOf }),
    );
    sessions.addToolCallGuard(
      launchTitleGuard({
        isTitledAtLaunch: (sessionId) => chat.isTitledAtLaunch(sessionId),
        titles: (sessionId) => sessions.titles(sessionId),
      }),
    );
    sessions.addStopPass((rowId) => chat.isInNoteTurn(rowId));
    const preview = createChatPreview({
      sessions,
      slots,
      emit: (event, data) => api.events.emit(event, data),
      log: services.log,
      clock: services.clock,
    });
    // The preview holds no process or history: a call there does nothing and
    // raises no error, so the page shows no toast.
    const ignoredInPreview = (method: string, sessionId: string) => {
      const inPreview = preview.holds(sessionId);
      if (inPreview) {
        services.log(`${method} in the chat preview ignored`);
      }
      return inPreview;
    };
    // The page announces each load: a sign-in running then was started by a
    // page that is gone, and would refuse every later one.
    api.channel.handle('loaded', () => accounts.cancelRunning());
    api.channel.handle('start', (request) => chat.start(request));
    api.channel.handle('projects', projectList);
    api.channel.handle('roles', async () => {
      await roles.refresh();
      return roles.list();
    });
    api.channel.handle('projectPastSessions', (project, profile) =>
      chat.projectPastSessions(project, profile),
    );
    api.channel.handle('pastSessions', (projectDir, profile) =>
      chat.pastSessions(projectDir, profile),
    );
    api.channel.handle('resumeSections', () => chat.resumeSections());
    api.channel.handle('setArchived', (hostSessionId, archived) =>
      chat.setArchived(hostSessionId, archived),
    );
    api.channel.handle('resume', (request) => chat.resume(request));
    // The page sends the row's box as the user's own words; a send the user's
    // own key or click started is kept in `userTyped` once chat took it.
    api.channel.handle('send', async (sessionId, message, startedByUser) => {
      if (!ignoredInPreview('send', sessionId)) {
        await chat.send(sessionId, outgoingOf(message, startedByUser));
        if (startedByUser) {
          chat.recordTyped(sessionId, message.text);
        }
      }
    });
    api.channel.handle('loadHistory', async (sessionId) => {
      if (!ignoredInPreview('loadHistory', sessionId)) {
        await chat.loadHistory(sessionId);
      }
    });
    api.channel.handle('restartText', async (sessionId, entryId) => {
      const entry = entries.get(sessionId).find((held) => held.id === entryId);
      if (entry?.kind !== 'restart') {
        return null;
      }
      const text = preview.holds(sessionId)
        ? PREVIEW_CARRIED_TEXT
        : await readIfPresent(services.files, entry.path);
      return text === null ? null : carriedTextBody(text);
    });
    api.channel.handle('notice', (sessionId, text, tone) =>
      preview.holds(sessionId)
        ? preview.notice(text, tone)
        : chat.notice(sessionId, text, tone),
    );
    api.channel.handle('accountStatus', (profile) => accounts.status(profile));
    api.channel.handle('logIn', (id, profile) => accounts.logIn(id, profile));
    api.channel.handle('logInCode', (id, code) => accounts.sendCode(id, code));
    api.channel.handle('cancelLogIn', (id) => accounts.cancel(id));
    api.channel.handle('logOut', (profile) => accounts.logOut(profile));
    const interruptSession = (sessionId: string) => {
      if (!ignoredInPreview('interrupt', sessionId)) {
        chat.interrupt(sessionId);
      }
    };
    api.channel.handle('interrupt', interruptSession);
    api.channel.handle('clear', async (sessionId) => {
      if (!ignoredInPreview('clear', sessionId)) {
        await chat.clear(sessionId);
      }
    });
    api.channel.handle('restart', async (sessionId) => {
      if (!ignoredInPreview('restart', sessionId)) {
        await chat.restart(sessionId);
      }
    });
    api.channel.handle('setHeadless', (sessionId, headless) => {
      if (!ignoredInPreview('setHeadless', sessionId)) {
        chat.setHeadless(sessionId, headless);
      }
    });
    api.channel.handle('pullBack', (sessionId, queuedId) => {
      if (!ignoredInPreview('pullBack', sessionId)) {
        chat.pullBack(sessionId, queuedId);
      }
    });
    api.channel.handle('returnedPlaced', (sessionId, returnedIds) => {
      if (!ignoredInPreview('returnedPlaced', sessionId)) {
        chat.returnedPlaced(sessionId, returnedIds);
      }
    });
    api.channel.handle('sendNow', (sessionId, queuedId) => {
      if (!ignoredInPreview('sendNow', sessionId)) {
        chat.sendNow(sessionId, queuedId);
      }
    });
    api.channel.handle(
      'sendAllNow',
      async (sessionId, message, startedByUser) => {
        if (!ignoredInPreview('sendAllNow', sessionId)) {
          await chat.sendAllNow(
            sessionId,
            message === null ? null : outgoingOf(message, startedByUser),
          );
          if (message !== null && startedByUser) {
            chat.recordTyped(sessionId, message.text);
          }
        }
      },
    );
    api.channel.handle('setControl', (sessionId, controlId, value) => {
      if (!ignoredInPreview('setControl', sessionId)) {
        chat.setControl(sessionId, controlId, value);
      }
    });
    api.channel.handle('answerPermission', (sessionId, entryId, answer) => {
      if (!ignoredInPreview('answerPermission', sessionId)) {
        chat.answerPermission(sessionId, entryId, answer);
      }
    });
    api.channel.handle('stopAll', () => chat.stopAll());
    api.channel.handle('openPreview', () => preview.open());
    api.channel.handle('recentFolders', () => folderChoices.list());
    api.events.on('sessions.closed', ({ sessionId }) => {
      chat.closed(sessionId, 'user');
      preview.closed(sessionId);
    });
    api.events.on('sessions.connected', (session) =>
      chat.recordOpenHostId(session),
    );
    api.events.on('sessions.hostSessionChanged', (session) =>
      chat.recordOpenHostId(session),
    );
    // closeSessionsIn's and close's waits, by session id: each resolves when its
    // session ends or chat stops; once stopped, both calls are refused.
    const endWaits = new Map<string, () => void>();
    let isDisposed = false;
    api.events.on('sessions.ended', ({ sessionId }) => {
      chat.sessionEnded(sessionId);
      toolCallers.forget(sessionId);
      endWaits.get(sessionId)?.();
      endWaits.delete(sessionId);
    });
    selection.on((sessionId) => chat.selected(sessionId ?? null));
    api.events.on('sessions.titleChanged', ({ sessionId }) =>
      chat.titleChanged(sessionId),
    );
    // The registration lives and dies with the part.
    chat.addInstructions(SESSION_TITLE_INSTRUCTION, {
      omittedWhenTitled: true,
    });
    const holds = (sessionId: string) =>
      chat.sessions().some((held) => held.sessionId === sessionId);
    // A held row's role's tools to load up front, from the catalog's last
    // read; a row saved without a role takes the default role's.
    sessions.addToolPreload((session) => {
      if (!holds(session.id)) {
        return [];
      }
      const roleName = chat.roleOf(session.id) ?? roles.defaultRole();
      return (
        roles.list().find((role) => role.name === roleName)?.preloadTools ?? []
      );
    });
    const profileOf = (sessionId: string) =>
      chat.sessions().find((held) => held.sessionId === sessionId)?.profile ??
      null;
    const defaultProfile = (sessionId: string | null) =>
      (sessionId === null ? null : profileOf(sessionId)) ??
      defaultHarnessProfile();
    const launchChecks = createLaunchChecks(services.log);
    const extraFoldersByProjectProfile = async (
      project: ChatProject,
      root: string,
    ): Promise<readonly string[]> => {
      const profile = project.profile ?? defaultHarnessProfile();
      const harness =
        profile === null ? null : harnessOfProfile(harnesses, profile);
      return harness === null ? [] : harness.extraFolders(root);
    };
    const sessionName = (sessionId: string) => {
      const titles = sessions.titles(sessionId);
      return senderDisplayName(
        titles === null ? null : editableTitle(titles),
        sessions.label(sessionId),
        sessionId,
      );
    };
    sessions.contributeTools(
      [START_SESSION_TOOL],
      startSessionToolSession({
        launch: (request) => chat.launch(request),
        roles: async () => {
          await roles.refresh();
          return roles.list();
        },
        isHeadless: (sessionId) => chat.isHeadless(sessionId),
        callerTitle: sessionName,
        startControls: (profile) =>
          harnessOfProfile(harnesses, profile)?.startControls() ?? [],
        defaultProfile,
        profileNames,
        projects: () => projects,
        titleProblem: (title) => sessions.titleProblem(title),
        isAbsolute: (folder) => services.paths.isAbsolute(folder),
        stat: (folder) => services.files.stat(folder),
        extraFolderOwner: (folder) =>
          extraFolderOwner(
            folder,
            projects,
            (pool) => poolProvider()?.folders(pool) ?? [],
            services.homeDir,
            services.paths,
            extraFoldersByProjectProfile,
          ),
        launchRefusal: (input) => launchChecks.refusal(input),
        log: services.log,
      }),
    );
    sessions.contributeTools(
      [SET_HEADLESS_TOOL],
      setHeadlessToolSession({
        owns: holds,
        setHeadless: (sessionId, headless) =>
          chat.setHeadless(sessionId, headless),
        log: services.log,
      }),
      {
        mainAgentOnly: true,
        offline: { [SET_HEADLESS_TOOL.name]: SET_HEADLESS_OFFLINE },
        turnRoles: { [SET_HEADLESS_TOOL.name]: 'reports' },
      },
    );
    const restored = Promise.all([
      saved.load().catch((error: unknown) => {
        services.log(`open sessions not read: ${errorText(error)}`);
        // Lets saving start; the store refuses every write to the unread file.
        return { sessions: [], selectedHostSessionId: null };
      }),
      listHostedProcesses(services),
      firstRolesRead,
      carried.load(),
    ])
      .then(([snapshot, hosted]) => chat.restore(snapshot, hosted))
      .catch((error: unknown) => {
        services.log(`open sessions not restored: ${errorText(error)}`);
      });
    sessions.holdConnects(restored);
    // A page part's restore window waits for the rows chat reopens.
    api.channel.handle('restored', () => restored);
    const passKeepIdle = (keepIdleMinutes: number) =>
      services.sessionHost.setKeepIdleMinutes(Math.max(0, keepIdleMinutes));
    passKeepIdle(api.settings().keepIdleMinutes);
    api.onSettingsChanged((settings) => {
      passKeepIdle(settings.keepIdleMinutes);
      const nextRoleSettings = rolesSettingsOf(settings);
      if (!isSameJson(nextRoleSettings, roleSettings)) {
        roleSettings = nextRoleSettings;
        void roles.refresh().then(() => chat.roleSettingsChanged());
      }
      if (isSameJson(settings.projects, projectSettings)) {
        return;
      }
      projectSettings = settings.projects;
      projects = readProjects(projectSettings, services.log);
      namer.changed();
    });
    if (services.selfTest !== null) {
      services.selfTest.run(
        chatSelfTestScript({
          homeDir: services.homeDir,
          files: services.files,
          chat,
          sessions,
          harnesses: services.agentHarnesses,
          defaultHarness: () => api.settings().defaultHarness,
          returnFixture: createFakeAgentHarness(
            services.clock,
            services.files,
            services.timers,
            RETURN_FIXTURE_IDENTITY,
          ),
        }),
      );
    }
    if (api.drive !== null) {
      addDriveActions(api.drive, {
        services,
        defaultProfile: defaultHarnessProfile,
        chat,
        sessions,
        harnesses,
      });
    }
    api.layouts.register({ layoutTypes });
    const requireHeld = (sessionId: string) => {
      if (!holds(sessionId)) {
        throw new Error(`chat holds no session ${sessionId}`);
      }
    };
    const requireRunning = (call: string) => {
      if (isDisposed) {
        throw new Error(`chat is stopped; ${call} refused`);
      }
    };
    const senderName = (sessionId: string) =>
      escapedSenderName(sessionName(sessionId));
    const exports = (consumer: Registrations): ChatMainExports => ({
      launch: (request) => chat.launch(request),
      prepareLaunch: (request, env) => chat.prepareLaunch(request, env),
      loginWorked: (profileDir, at) => chat.loginWorked(profileDir, at),
      isSignedOut: (profileDir) => chat.isSignedOut(profileDir),
      projects: projectList,
      // After chat's own restore, so a restored row of the same host session
      // is found and saving has started; the hold makes the run's relay hello
      // join the adopted row.
      adopt: (run) => {
        const adopting = restored.then(() => chat.adopt(run));
        sessions.holdConnects(adopting);
        return adopting;
      },
      resume: (request) => chat.resume(request),
      profileOf,
      activeTime: (sessionId) => chat.activeTimeOf(sessionId),
      toolCaller: (sessionId, toolUseId) =>
        readsStreamOf(sessionId)
          ? toolCallers.agentOf(sessionId, toolUseId)
          : Promise.resolve(null),
      isHeadless: (sessionId) => chat.isHeadless(sessionId),
      isUnattended: (sessionId) => chat.isUnattended(sessionId),
      isMailOnlyTurn: (sessionId) => chat.isMailOnlyTurn(sessionId),
      senderName,
      launchedHeadless: (sessionId) => chat.launchedHeadless(sessionId),
      workFolders: (sessionId) => chat.workFoldersOf(sessionId),
      defaultProfile,
      restored: () => restored,
      loadHistory: (sessionId) =>
        restored.then(() => chat.loadHistoryWhenReadable(sessionId)),
      settled: (sessionId) => restored.then(() => chat.settled(sessionId)),
      send: async (sessionId, message) => {
        requireHeld(sessionId);
        return chat.send(sessionId, message);
      },
      sendIntoTurn: async (sessionId, message) => {
        requireHeld(sessionId);
        return chat.sendIntoTurn(sessionId, message);
      },
      sendForReview: async (sessionId, message) => {
        requireHeld(sessionId);
        return chat.sendForReview(sessionId, message);
      },
      userTyped: (sessionId) => chat.userTyped(sessionId),
      pickControl: (sessionId, controlId, value) =>
        chat.pickControl(sessionId, controlId, value),
      clear: async (sessionId) => {
        requireHeld(sessionId);
        await chat.clear(sessionId);
        await chat.hostSessionIdSettled(sessionId);
      },
      restart: (sessionId) => chat.restart(sessionId),
      notice: (sessionId, text, tone) => chat.notice(sessionId, text, tone),
      stopTask: (sessionId, taskId) => chat.stopTask(sessionId, taskId),
      findTask: (sessionId, taskId, processes) =>
        chat.findTask(sessionId, taskId, processes),
      closeSessionsIn: async (projectDir) => {
        requireRunning('closeSessionsIn');
        const closing = chat
          .sessions()
          .filter((held) =>
            services.paths.samePath(held.projectDir, projectDir),
          )
          .map((held) => held.sessionId);
        const ended = closing.map(
          (sessionId) =>
            new Promise<void>((resolve) => endWaits.set(sessionId, resolve)),
        );
        for (const sessionId of closing) {
          chat.closed(sessionId, 'project-closed');
        }
        await Promise.all(ended);
      },
      close: async (sessionId, reason) => {
        requireRunning('close');
        requireHeld(sessionId);
        const ended = new Promise<void>((resolve) =>
          endWaits.set(sessionId, resolve),
        );
        chat.closed(sessionId, reason);
        await ended;
      },
      addInstructions: (text) => consumer.track(chat.addInstructions(text)),
      addRowInstructions: (read) =>
        consumer.track(chat.addRowInstructions(read)),
      pinsMoved: (sessionId) => chat.pinsMoved(sessionId),
      onInstructionsChanged: (listener) =>
        consumer.track(chat.onInstructionsChanged(listener)),
      setRole: (rowId, role) => chat.setRole(rowId, role),
      roleOf: (rowId) => chat.roleOf(rowId),
      defaultRole: () => chat.defaultRole(),
      onRoleChanged: (listener) => consumer.track(chat.onRoleChanged(listener)),
      addSendGate: (gate, options) =>
        consumer.track(chat.addSendGate(gate, options)),
      addLaunchCheck: (check) => consumer.track(launchChecks.add(check)),
      addSendPrefix: (read) => consumer.track(chat.addSendPrefix(read)),
      addChatOnly: (read) => consumer.track(chat.addChatOnly(read)),
      addIdleCompactThreshold: (read) =>
        consumer.track(chat.addIdleCompactThreshold(read)),
      addCompactionDeadline: (read) =>
        consumer.track(chat.addCompactionDeadline(read)),
      addRestartCompactGate: (gate) =>
        consumer.track(chat.addRestartCompactGate(gate)),
      addRestartGate: (gate) => consumer.track(chat.addRestartGate(gate)),
      restartFacts: (rowId) => chat.restartFacts(rowId),
      writeNote: (rowId, note) => chat.writeNote(rowId, note),
      swapConversation: (rowId, swap) => chat.swapConversation(rowId, swap),
      compact: (sessionId, reason) => chat.compact(sessionId, reason),
      addResumeSection: (section) =>
        consumer.track(chat.addResumeSection(section)),
      // Rows in a pool's clones regroup when a provider registers, says its
      // folders changed, or goes.
      addPoolProvider: (provider) => {
        const registration = poolProviders.add(provider);
        let isRegistered = true;
        namer.changed();
        return consumer.track({
          changed() {
            if (isRegistered) {
              namer.changed();
            }
          },
          dispose() {
            isRegistered = false;
            callEach<() => void>(
              [() => registration.dispose(), () => namer.changed()],
              (step) => step(),
            );
          },
        });
      },
    });
    return {
      commands: {
        // Runs in main so an agent can stop a session while no page answers.
        interrupt: ({ targetSessionId }) => {
          if (targetSessionId === undefined) {
            throw new Error(
              'chat.interrupt: name the session to interrupt as its target',
            );
          }
          interruptSession(targetSessionId);
        },
      },
      exports,
      // A step that throws skips none of the rest; the end waits resolve
      // whatever throws, and the quit awaits the final save before a step's
      // error rejects it.
      dispose: (stop) => {
        isDisposed = true;
        let lastSave: Promise<void> = Promise.resolve();
        try {
          callEach<() => void>(
            [
              () => {
                if (stop === 'restart') {
                  chat.keepRows();
                }
              },
              () => {
                lastSave = chat.detachAll({ isQuit: stop === 'quit' });
              },
              () => toolCallers.stop(),
              () => accounts.cancelRunning(),
            ],
            (step) => step(),
          );
        } catch (error) {
          return lastSave.then(() => {
            throw error;
          });
        } finally {
          for (const resolveWait of endWaits.values()) {
            resolveWait();
          }
          endWaits.clear();
        }
        return lastSave;
      },
    };
  },
};
