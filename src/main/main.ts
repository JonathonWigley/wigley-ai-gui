// Composition root for the main process: the one module that picks adapters
// and config, and wires them to each other.
import {
  app,
  type BrowserWindow,
  type BrowserWindowConstructorOptions,
  dialog,
  type Event,
  globalShortcut,
  ipcMain,
  nativeTheme,
  session,
  shell,
  type WebContents,
} from 'electron';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { clearTimeout, setTimeout } from 'node:timers';
import { coreCommands, coreScopes } from '../config/keymap';
import {
  coreDefaultSettings,
  optionalSettings,
  settingChoices,
  settingControls,
  settingInfo,
} from '../config/settings';
import { coreThemeTokens } from '../config/theme-tokens';
import { builtInThemes } from '../config/themes';
import type { AgentHarness } from '../contracts/agent';
import type { Alerts } from '../contracts/alerts';
import type {
  Clock,
  RandomHex,
  RandomUuid,
  Timers,
} from '../contracts/ambient';
import { BRIDGE_CHANNELS } from '../contracts/bridge';
import { CORE_RELOAD_PLUGIN } from '../contracts/commands';
import {
  coreAgentHarnessesSlot,
  corePluginsSlot,
  coreRuntimeMainSlot,
  coreRuntimePageSlot,
} from '../contracts/core-state';
import type { DemoMainStep } from '../contracts/demo';
import type { Disposable } from '../contracts/disposable';
import type { Log } from '../contracts/log';
import { LOGIN_START_FLAG, type LoginStart } from '../contracts/login-start';
import type { Paths } from '../contracts/paths';
import type { OsName, Platform } from '../contracts/platform';
import type { ProcessRunner } from '../contracts/processes';
import type { ScreenCapture } from '../contracts/screen-capture';
import type { VisualTheme } from '../contracts/visual-frames';
import type { VisualPictures } from '../contracts/visual-pictures';
import type { SessionHost } from '../contracts/session-host';
import type { AppConfig, ConfigProblem, Settings } from '../contracts/settings';
import type { SlotChange } from '../contracts/state';
import type { ProcessInspector } from '../contracts/process-inspector';
import type { SystemStats } from '../contracts/system-stats';
import type { TerminalHost } from '../contracts/terminals';
import type { UserConfig } from '../contracts/user-config';
import type {
  CommandHandler,
  MainCommandContext,
  MainPart,
  MainServices,
  MainStart,
  PluginManifest,
} from '../contracts/plugin';
import type { PluginCatalog } from '../contracts/plugin-catalog';
import { defaultKeymap } from '../plugins/keymap';
import { mainParts } from '../plugins/main';
import { manifests, withoutRealHarnessPlugins } from '../plugins/manifests';
import { appEndpointDir } from '../shared/app-endpoint-dir';
import { commandHopOf } from '../shared/command-args';
import { CommandRegistry } from '../shared/command-registry';
import { createDemoStepRegistry } from '../shared/demo-step-registry';
import { errorText } from '../shared/error-text';
import { createEventBus } from '../shared/event-bus';
import { gateExternalLinks } from '../shared/external-links';
import { createFakeAgentHarness } from '../shared/fake-agent-harness';
import { createFakeScreenCapture } from '../shared/fake-screen-capture';
import { createFakeSystemStats } from '../shared/fake-system-stats';
import { createFakeTerminalHost } from '../shared/fake-terminal-host';
import { isSameJson } from '../shared/json';
import { createListeners } from '../shared/listeners';
import { osPlatform } from '../shared/os-platform';
import { platformFor } from '../shared/platform';
import { type PluginHost, startPlugins } from '../shared/plugin-host';
import {
  appliedRemaps,
  commandLabel,
  qualify,
  withAppliedList,
} from '../shared/plugin-manifests';
import { posixPaths } from '../shared/paths/posix-paths';
import { windowsPaths } from '../shared/paths/windows-paths';
import {
  createRuntimeCommands,
  EMPTY_RUNTIME_CATALOG,
  type RuntimeCommands,
} from '../shared/runtime-commands';
import { scopedFiles } from '../shared/scoped-files';
import type { SlotStore } from '../shared/state/slot-store';
import kitTypes from '../shared/page/layout-host/kit.d.ts?raw';
import shellLayoutTypes from '../renderer/shell/layouts/layout.d.ts?raw';
import { agentEnvironmentOf } from './agent-environment';
import { createAgentHarnessRegistry } from './agent-harness-registry';
import { createMacAlerts } from './alerts/mac-alerts';
import { silentAlerts } from './alerts/silent-alerts';
import { createWindowsAlerts } from './alerts/windows-alerts';
import { appBuildOf, appInstanceOf } from './app-instance';
import {
  type ConfigStore,
  type ConfigStoreDeps,
  loadConfigStore,
} from './config/config-store';
import { createUserConfig } from './config/user-config';
import {
  registerAppSchemes,
  serveDataScheme,
  serveLayoutScheme,
  servePluginScheme,
  serveVisualScheme,
} from './data-protocol/data-protocol';
import { type DriveRun, startDriveRun } from './drive/drive-run';
import type { DrivenWindow } from './drive/driven-window';
import { electronDrivenWindow } from './electron-driven-window';
import { createNodeFiles } from './files/node-files';
import { trackPendingFiles } from './files/pending-files';
import { createProcessGit } from './git/process-git';
import {
  installWindowKeybindings,
  registerGlobalShortcuts,
} from './keybindings';
import { readLoginShellEnv, shouldReadLoginShellEnv } from './login-shell-env';
import {
  createLayoutService,
  type LayoutService,
} from './layouts/layout-service';
import { createAgentServiceLoginStart } from './login-start/agent-service-login-start';
import { createNoLoginStart } from './login-start/no-login-start';
import { resolveCloneDir } from './resolve-clone-dir';
import { wireRuntime } from './runtime-wiring';
import { createSlotHolder, type SlotHolder } from './state/slot-holder';
import { createSlotPushes } from './state/slot-pushes';
import { startWindowFocusSlot } from './state/window-focus-slot';
import {
  createSessionHostClient,
  sessionHostLaunch,
} from './session-host/session-host-client';
import { sessionHostChannel } from './session-host/session-host-channel';
import { createMainApi, type MainApiServices } from './plugins/main-api';
import { createBuiltInSource } from './plugin-catalog/built-in-source';
import { importModuleFrom } from './plugin-catalog/import-module';
import { startPluginCatalog } from './plugin-catalog/plugin-catalog';
import {
  appFolder,
  emittedTypesFolder,
  writePluginTypes,
} from './plugin-catalog/plugin-types';
import { createUserFolderSource } from './plugin-catalog/user-folder-source';
import { createPageCommands } from './page-commands';
import { createPageLog } from './page-log';
import { createPageParts } from './page-parts';
import { createPastedFiles } from './pasted-files';
import { logSlowQuit, quitStep } from './quit-wait';
import {
  type AppliedPlugins,
  createAppliedPlugins,
} from './plugins/applied-plugins';
import {
  createPluginChannels,
  type PluginChannels,
} from './plugins/plugin-channel';
import {
  createPluginSwitch,
  heldAtStart,
  type PluginSwitch,
} from './plugins/plugin-switch';
import { addPluginSwitchActions } from './plugins/plugin-switch-drive';
import { nativeImageEncoder } from './images/native-image-encoder';
import { limitRuns } from './processes/limited-processes';
import { createNodeProcesses } from './processes/node-processes';
import { createGhPullRequests } from './pull-requests/gh-pull-requests';
import { failSelfTest, type SelfTestDriver, startSelfTest } from './selftest';
import { createSelfTestTeardown } from './selftest-teardown';
import {
  electronCaptureSources,
  macScreenAccess,
  openMacScreenSettings,
} from './screen-capture/electron-capture';
import { createMacWindowList } from './screen-capture/mac-window-list';
import { createScreenCapture } from './screen-capture/screen-capture';
import { createUnavailableScreenCapture } from './screen-capture/unavailable-screen-capture';
import { electronVisualPictures } from './visual-pictures/electron-visual-pictures';
import { createWindowsWindowList } from './screen-capture/windows-window-list';
import { createMacProcessInspector } from './process-inspector/mac-process-inspector';
import { createMacSystemStats } from './system-stats/mac-system-stats';
import { createUnavailableSystemStats } from './system-stats/unavailable-system-stats';
import { createWindowsSystemStats } from './system-stats/windows-system-stats';
import {
  applySelfTestConfig,
  fakeRunPluginSettings,
  isFakeHarnessRun,
  selfTestFilterOf,
} from './selftest-config';
import {
  SELFTEST_USER_ID,
  seedSelfTestUserPlugin,
  userPluginSelfTestScript,
} from './selftest-user-plugin';
import { tempFolders } from './temp-folders';
import {
  type DriveHarnessName,
  type DriveSystemStatsName,
  type DriveTerminalsName,
  type RunEnvironment,
  runEnvironmentOf,
} from './run-mode';
import { resolveTheme } from './themes/theme-loader';
import {
  titleBarOverlayOf,
  titleBarOverlayProblem,
  windowBackgroundOf,
} from './title-bar-overlay';
import { loadUiStateFile, type UiStateFile } from './ui-state/ui-state-file';
import {
  createMainWindow,
  loadAppPage,
  offscreenWindowService,
  windowService,
} from './window';

// The run the environment selects, read before the app makes anything. A bad
// value exits 1 with its reason on stderr, which the drive CLI keeps in the
// run's `app.log`, and no native dialog.
function readRunEnvironment(): RunEnvironment {
  try {
    return runEnvironmentOf(process.env);
  } catch (error) {
    process.stderr.write(
      `wigley-ai-gui could not start: ${errorText(error)}\n`,
    );
    process.exit(1);
  }
}

// The self-test and a drive run render offscreen as an accessory app on a
// home of their own, so neither takes the user's foreground or touches their
// files.
const runEnvironment = readRunEnvironment();
const runMode = runEnvironment.mode;
// The installed stable app, or the dev app run from the repo.
const appInstance = appInstanceOf(app.isPackaged);
// A drive run's folder; null outside a drive run.
const driveRunDir =
  runEnvironment.mode === 'drive' ? runEnvironment.runDir : null;

// A login start's run, which starts the session host and exits (`startSessionHostAtLogin`).
const isLoginStart = process.argv.includes(LOGIN_START_FLAG);

registerAppSchemes();

// Read while the app gets ready, and applied before any plugin starts. A
// terminal start, the self-test and a drive run keep the environment of the
// shell that ran them and stay clear of the user's shell profile; a login
// start spawns no agent, so it reads none.
const loginShellEnv =
  !isLoginStart &&
  shouldReadLoginShellEnv({
    isLive: runMode === 'live',
    parentPid: process.ppid,
  })
    ? readLoginShellEnv(process.env.SHELL)
    : Promise.resolve({ path: null, sshAuthSock: null });

// The services that differ by run mode. `trashItem` backs the files service,
// which loads the config before the window exists; `forWindow` builds the
// rest once the window is created, `harnesses` being the adapters the
// composition root registers in `services.agentHarnesses`.
interface ModeServices {
  trashItem(file: string): Promise<void>;
  forWindow(
    context: ModeServicesContext,
  ): Pick<
    MainServices,
    | 'alerts'
    | 'window'
    | 'openExternal'
    | 'downloadsDir'
    | 'revealPath'
    | 'systemStats'
    | 'processInspector'
    | 'screenCapture'
    | 'agentHomeDir'
    | 'terminals'
  > &
    RunAgents;
}

interface ModeServicesContext {
  window: BrowserWindow;
  homeDir: string;
  log: Log;
  liveTerminals: TerminalHost;
}

// The harnesses the composition root registers in a run, and the home folder
// an agent harness runs as (`services.agentHomeDir`).
interface RunAgents {
  harnesses: readonly AgentHarness[];
  agentHomeDir: string;
}

// The icon badge of the OS `osName`. Linux has none.
function alertsFor(osName: OsName, window: BrowserWindow): Alerts {
  if (osName === 'macos') {
    return createMacAlerts();
  }
  return osName === 'windows' ? createWindowsAlerts(window) : silentAlerts;
}

// The readings of the OS `osName`, its commands run through `runner`. Linux has
// no adapter, so its samples reject.
function systemStatsFor(osName: OsName, runner: ProcessRunner): SystemStats {
  switch (osName) {
    case 'macos':
      return createMacSystemStats(runner, os.cpus);
    case 'windows':
      return createWindowsSystemStats(runner, os.cpus);
    default:
      return createUnavailableSystemStats(osName);
  }
}

function processInspectorFor(
  osName: OsName,
  runner: ProcessRunner,
): ProcessInspector | null {
  return osName === 'macos' ? createMacProcessInspector(runner) : null;
}

// The windows the OS `osName` can stream, its commands run through `runner`.
// Linux has no window lister, so its calls reject.
function screenCaptureFor(
  osName: OsName,
  runner: ProcessRunner,
): ScreenCapture {
  switch (osName) {
    case 'macos':
      return createScreenCapture({
        windows: createMacWindowList(runner),
        sources: electronCaptureSources,
        access: macScreenAccess,
        blockedWhenNoSources: true,
        openSettings: openMacScreenSettings,
      });
    case 'windows':
      return createScreenCapture({
        windows: createWindowsWindowList(runner),
        sources: electronCaptureSources,
        access: () => 'granted',
        blockedWhenNoSources: false,
        openSettings: () =>
          Promise.reject(new Error('Windows has no Screen Recording setting')),
      });
    default:
      return createUnavailableScreenCapture(osName);
  }
}

// The user's app: the OS Trash, the icon badge, native dialogs, the agent
// harnesses its plugins register, run as the user, links opened in the user's
// browser, the machine's own readings, the OS's own windows to stream, and real
// shells in the session host.
function liveServices(): ModeServices {
  return {
    trashItem: (file) => shell.trashItem(file),
    forWindow: ({ window, homeDir, liveTerminals }) => ({
      alerts: alertsFor(platform.os, window),
      harnesses: [],
      agentHomeDir: homeDir,
      window: windowService(window),
      openExternal: gateExternalLinks((url) => shell.openExternal(url)),
      downloadsDir: app.getPath('downloads'),
      revealPath: (file) => shell.showItemInFolder(file),
      systemStats: systemStatsFor(platform.os, processes),
      processInspector: processInspectorFor(platform.os, processes),
      screenCapture: screenCaptureFor(platform.os, processes),
      terminals: liveTerminals,
    }),
  };
}

// A run beside the user's app, the self-test or a drive run: every file sits
// in the run's own home, so trash deletes for good and the user's Trash
// collects nothing; alerts are silent, the window stays offscreen and shows no
// dialog, and no link or reveal takes the user's foreground. `runName` names the run in
// the line a window not shown, a link not opened or a path not revealed logs; sessions run over the
// harnesses `agents` builds for the run's home, as the home it names, and
// plugins read the machine `systemStats` builds, inspect processes through what
// `processInspector` builds and list the windows `screenCapture` builds, and
// shells run on the host `terminals` picks.
function offscreenRunServices(
  runName: string,
  agents: (homeDir: string) => RunAgents,
  systemStats: () => SystemStats,
  processInspector: () => ProcessInspector | null,
  screenCapture: () => ScreenCapture,
  terminals: (live: TerminalHost) => TerminalHost,
): ModeServices {
  return {
    trashItem: (file) => rm(file, { recursive: true }),
    forWindow: (context) => ({
      alerts: silentAlerts,
      ...agents(context.homeDir),
      window: offscreenWindowService(context.window, runName, context.log),
      openExternal: gateExternalLinks(async (url) =>
        context.log('main', `external link not opened in ${runName}: ${url}`),
      ),
      downloadsDir: path.join(context.homeDir, 'Downloads'),
      revealPath: (file) =>
        context.log('main', `path not revealed in ${runName}: ${file}`),
      systemStats: systemStats(),
      processInspector: processInspector(),
      screenCapture: screenCapture(),
      terminals: terminals(context.liveTerminals),
    }),
  };
}

// The fake harness, registered by the composition root, run in `homeDir`. Its
// run tag keeps the ids it mints apart from those of rows an earlier app
// process left.
function fakeAgents(homeDir: string): RunAgents {
  return {
    harnesses: [
      createFakeAgentHarness(clock, files, timers, undefined, randomHex()),
    ],
    agentHomeDir: homeDir,
  };
}

// A drive run's agents, as `WIGLEY_DRIVE_HARNESS` named them: the fake harness
// in the run's home `homeDir`, or none, the built-in harness plugins
// registering theirs to run as the user, logged in in their real home; their
// relays still find this run's endpoint through `services.agentEnvironment`.
function driveAgents(name: DriveHarnessName, homeDir: string): RunAgents {
  return name === 'fake'
    ? fakeAgents(homeDir)
    : { harnesses: [], agentHomeDir: os.homedir() };
}

// A drive run's system stats, as `WIGLEY_DRIVE_SYSTEM_STATS` named them: the
// fake's fixed machine, or this machine's readings.
function driveSystemStats(name: DriveSystemStatsName): SystemStats {
  return name === 'fake'
    ? createFakeSystemStats(clock)
    : systemStatsFor(platform.os, processes);
}

function driveProcessInspector(
  name: DriveSystemStatsName,
): ProcessInspector | null {
  return name === 'fake' ? null : processInspectorFor(platform.os, processes);
}

// A drive run's shells, as WIGLEY_DRIVE_TERMINALS named them: the fake shell, or real shells in the session host.
function driveTerminals(
  name: DriveTerminalsName,
  live: TerminalHost,
): TerminalHost {
  return name === 'fake' ? createFakeTerminalHost(clock) : live;
}

function modeServicesOf(environment: RunEnvironment): ModeServices {
  switch (environment.mode) {
    case 'live':
      return liveServices();
    case 'selfTest':
      return offscreenRunServices(
        'the self-test',
        fakeAgents,
        () => createFakeSystemStats(clock),
        () => null,
        () => createFakeScreenCapture(),
        () => createFakeTerminalHost(clock),
      );
    case 'drive':
      return offscreenRunServices(
        'a drive run',
        (homeDir) => driveAgents(environment.harness, homeDir),
        () => driveSystemStats(environment.systemStats),
        () => driveProcessInspector(environment.systemStats),
        () => createFakeScreenCapture(),
        (live) => driveTerminals(environment.terminals, live),
      );
  }
}
const clock: Clock = { now: () => Date.now() };
const timers: Timers = {
  // Node's Timeout converts to its numeric id, and `clearTimeout` takes the id.
  set: (run, ms) => setTimeout(run, ms)[Symbol.toPrimitive](),
  clear: (handle) => clearTimeout(handle),
};
const modeServices = modeServicesOf(runEnvironment);
// The platform record main runs on, as the served config and every plugin's services hold it.
const platform: Platform = platformFor(osPlatform(process.platform), {
  username: os.userInfo().username,
  pid: process.pid,
  env: process.env,
  execPath: process.execPath,
  cwd: process.cwd(),
  isDev: appInstance.isDev,
});
const pendingFiles = trackPendingFiles(
  createNodeFiles({
    trashItem: modeServices.trashItem,
    os: platform.os,
    isQuitting: () => hasQuitStarted,
  }),
);
const files = pendingFiles.files;
const randomHex: RandomHex = () => randomBytes(4).toString('hex');
const randomUuid: RandomUuid = () => randomUUID();
const paths: Paths = platform.os === 'windows' ? windowsPaths : posixPaths;
// The core settings as the config store holds them now; null until the store
// loads, so a program lookup before then reads no core setting.
let currentSettings: (() => Settings) | null = null;
// Programs install under the user's real home, never a self-test's or drive
// run's temp home.
const processes = createNodeProcesses({
  files,
  paths,
  os: platform.os,
  homeDir: os.homedir(),
  programs: platform.programs,
  programSetting: (name) =>
    name === 'python' ? (currentSettings?.().programs.python ?? '') : '',
});
// Git runs at most this many at once, so a burst of reads cannot pile up
// exited children faster than main's event loop reaps them.
const MAX_GIT_RUNS = 4;
// gh has a limit of its own, so a slow gh run never holds one of git's slots.
const MAX_GH_RUNS = 4;
const git = createProcessGit({
  processes: limitRuns(processes, MAX_GIT_RUNS),
  files,
  paths,
});
const pullRequests = createGhPullRequests({
  processes: limitRuns(processes, MAX_GH_RUNS),
});

let mainWindow: BrowserWindow | null = null;
let isQuitting = false;
// The window's layouts service, which the `wigley-layout:` scheme asks for
// each owner's default folder; null until the window makes it.
let layoutService: LayoutService | null = null;
// Told each time the layouts service's layout names change; the user config,
// made before the service, hears it.
const layoutNamesChanged = createListeners<void>();

// The work the app does as it quits, started in the order it was added.
const quitTasks: (() => unknown)[] = [];
let quitWork: Promise<unknown> | null = null;
let hasQuitStarted = false;
// The ids whose stop is in flight in the main host, which a slow quit logs;
// at quit the page has gone, so only the main host is still stopping parts.
let stoppingParts: () => readonly string[] = () => [];
// Settles once the session host has every message sent to it; its client sets it.
let hostMessagesSent: () => Promise<void> = () => Promise.resolve();
// At will-quit every window has closed, so the quit's lines go to stderr in
// every run mode.
const quitLog: Log = (source, message) => {
  process.stderr.write(`wigley-ai-gui ${source}: ${message}\n`);
};

function onQuit(task: () => unknown) {
  quitTasks.push(task);
}

// Starts every quit task, on the first call only, and settles once every task
// has. Outside the user's app, a task's rejection goes to stderr, which the
// drive CLI keeps in the run's `app.log`.
function startQuitWork() {
  hasQuitStarted = true;
  quitWork ??= Promise.allSettled(
    quitTasks.map(async (task) => {
      try {
        await task();
      } catch (error) {
        if (runMode !== 'live') {
          process.stderr.write(
            `wigley-ai-gui quit task failed: ${errorText(error)}\n`,
          );
        }
      }
    }),
  );
  return quitWork;
}

// Starts the quit work on the first will-quit and holds the quit until every
// task settles and every file change has reached the disk, with no cap, so each
// part's stop keeps its save, a drive `restart` finds the ui-state it left and
// a recording finishes encoding. It waits a short, capped time for messages on
// their way to the session host. A second will-quit during the hold exits a drive run at once (another quit, or
// the SIGTERM Electron turns into a quit); the live app keeps holding. A quit
// still running after QUIT_WAIT_LOG_MS logs the parts still stopping and the
// file changes still being written to stderr.
function runQuitTasks(event: Event) {
  const step = quitStep(runMode, quitWork !== null);
  if (step === 'exit') {
    endQuit();
    return;
  }
  event.preventDefault();
  if (step === 'hold') {
    return;
  }
  // A save its plugin does not wait for is still being written once the stops
  // settle, and a large message may still be on its way to the session host.
  const saved = startQuitWork().then(() =>
    Promise.all([pendingFiles.settled(), hostMessagesSent()]),
  );
  logSlowQuit(
    saved,
    () => [...stoppingParts(), ...pendingFiles.changes()],
    timers,
    quitLog,
  );
  void saved.then(endQuit);
}

// Ends the process, once the quit's work has settled or on a drive run's second
// quit. On macOS it exits directly:
// `app.exit`, which Electron's `process.exit` calls too, first closes every file
// watch still open, about 100 ms each, and `files` left them open for the OS to
// close. `reallyExit` runs no `exit` listener, so they run here: they release
// the channel locks. It skips Chromium's shutdown, so the page must keep nothing
// in Chromium's own storage that a quit has to save. The View menu's zoom is
// kept there, so a zoom step made just before a quit may be lost.
function endQuit() {
  if (platform.os !== 'macos') {
    app.exit(0);
    return;
  }
  app.releaseSingleInstanceLock();
  try {
    process.emit('exit', 0);
  } finally {
    // Node's own exit call, which its types leave out.
    (process as unknown as { reallyExit(code: number): never }).reallyExit(0);
  }
}

// The self-test gives plugins a fresh temp folder as the home folder. Its
// exit skips will-quit and the quit tasks: it runs its own teardown, which
// closes whatever registered through onSelfTestExit, waiting at most a capped
// time, then deletes the home. Node retries the removal on `EBUSY`,
// `ENOTEMPTY` and `EPERM`, which Windows returns for a handle it releases a
// moment after it closes.
let tempHome: string | null = null;
const selfTestTeardown = createSelfTestTeardown(async () => {
  if (tempHome !== null) {
    await rm(tempHome, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 200,
    });
  }
});
const cleanUpSelfTest = () => selfTestTeardown.run();

// In the self-test, adds `teardown` to what its exit closes before it deletes
// the temp home; `name` names it in the line a teardown that hangs reports.
function onSelfTestExit(name: string, teardown: () => unknown) {
  if (runMode === 'selfTest') {
    selfTestTeardown.add(name, teardown);
  }
}

// Every line main logs to the page, from before the window exists on. A line
// waits while the page loads; with the window or its page destroyed, a line is
// dropped.
const pageLog = createPageLog((source, message) => {
  if (mainWindow !== null) {
    livePage(mainWindow)?.send(BRIDGE_CHANNELS.log, source, message);
  }
});

// What the window and the plugins start from besides the config and the
// plugin catalog, read once the app is ready so that a bad run folder fails
// the start through failStart.
interface StartInputs {
  homeDir: string;
  dataRoot: string;
  // The folder of each user plugin's per-revision code copies.
  pluginCode: string;
  // The user plugin folders, `<config folder>/plugins`.
  pluginsFolder: string;
  uiStatePath: string;
  pastedFolder: string;
  tempFolders: readonly string[];
  // The drive run's folder; null outside a drive run.
  driveRunDir: string | null;
  // The repo clone each owner's live `default` layout is read from:
  // `WIGLEY_CLONE_DIR` when that is a folder, else null.
  repoDir: string | null;
}

// Whether the page paints the theme's `reduced` values, as the page decides it
// from the `transparency` setting and the OS preference.
function isTransparencyReduced(config: AppConfig): boolean {
  const setting = config.settings.transparency;
  return (
    setting === 'reduced' ||
    (setting === 'system' && nativeTheme.prefersReducedTransparency)
  );
}

// macOS keeps its window buttons inset in the page's title bar; Windows and
// Linux draw theirs as an overlay coloured from the theme. The ConfigStore
// serves only a theme the overlay takes, so `log` hears a failure only from a
// bug, and the overlay falls back to the OS colours.
function titleBarOptions(
  config: AppConfig,
  log: Log,
): Pick<BrowserWindowConstructorOptions, 'titleBarStyle' | 'titleBarOverlay'> {
  if (platform.os === 'macos') {
    return { titleBarStyle: 'hiddenInset' };
  }
  try {
    return {
      titleBarStyle: 'hidden',
      titleBarOverlay: titleBarOverlayOf(
        config.theme,
        isTransparencyReduced(config),
      ),
    };
  } catch (error) {
    log('main', `title bar not coloured: ${errorText(error)}`);
    return { titleBarStyle: 'hidden', titleBarOverlay: true };
  }
}

// The user's home in a live run; the self-test's fresh temp folder; a drive
// run's `<run>/home`, made if missing and kept, so a restart finds the same
// ui-state, plugin data and config.
function homeFolder(): string {
  if (runMode === 'live') {
    return os.homedir();
  }
  if (driveRunDir !== null) {
    const runHome = path.join(driveRunDir, 'home');
    mkdirSync(runHome, { recursive: true });
    return runHome;
  }
  tempHome = mkdtempSync(path.join(os.tmpdir(), 'wigley-forms-selftest-'));
  return tempHome;
}

// The folder that holds every plugin's data folder; outside a live run it sits
// inside the run's own home folder.
function dataFolder(homeDir: string): string {
  return runMode === 'live'
    ? path.join(app.getPath('userData'), 'plugins')
    : path.join(homeDir, 'plugin-data');
}

// The folder of each user plugin's per-revision code copies, which main
// imports from and the `wigley-plugin:` scheme serves; outside a live run it
// sits inside the run's own home folder beside the plugin data.
function pluginCodeFolder(homeDir: string): string {
  return runMode === 'live'
    ? path.join(app.getPath('userData'), 'plugin-code')
    : path.join(homeDir, 'plugin-code');
}

// The session host's folder inside `parent`.
function sessionHostFolderIn(parent: string): string {
  return path.join(parent, 'session-host');
}

// The session host's folder: the app instance's, or a drive run's, own user data;
// in the self-test, whose user data every self-test shares, its temp home.
function sessionHostFolder(homeDir: string): string {
  return sessionHostFolderIn(
    runMode === 'selfTest' ? homeDir : app.getPath('userData'),
  );
}

// The live app instance's user data folder, which the stable session host's folder sits in.
function liveUserDataFolder(): string {
  return path.join(app.getPath('appData'), appInstance.id);
}

// Where the session host lives and what starts it: shared by the client and the login start, so
// both name the one stable host.
function sessionHostLocation(folder: string, homeDir: string) {
  return {
    folder,
    channel: sessionHostChannel(
      platform.os,
      homeDir,
      platform.relay.username,
      appInstance.id,
    ),
    hostScript: path.join(__dirname, 'session-host.js'),
    execPath: process.execPath,
  };
}

// The login item the bundle ships, for the live stable app on macOS; no login start for the dev app, which never
// fires, the self-test and drive runs, which must not register one on the user's Mac, and the other platforms.
function loginStartOf(): LoginStart {
  const startsHostAtLogin =
    runMode === 'live' && !appInstance.isDev && platform.os === 'macos';
  return startsHostAtLogin
    ? createAgentServiceLoginStart(app)
    : createNoLoginStart();
}

// The app's ui-state file; outside a live run it sits inside the run's own
// home folder beside the plugin data.
function uiStateFilePath(homeDir: string): string {
  return runMode === 'live'
    ? path.join(app.getPath('userData'), 'ui-state.json')
    : path.join(homeDir, 'ui-state.json');
}

// The folder pasted files are saved in, whose files the app never deletes;
// outside a live run it sits inside the run's own home folder beside the
// plugin data.
function pastedFolder(homeDir: string): string {
  return runMode === 'live'
    ? path.join(app.getPath('userData'), 'pasted')
    : path.join(homeDir, 'pasted');
}

// The OS's temp folders as real paths; none in the self-test, whose home is
// itself a temp folder its chat steps open folders in. A temp folder whose
// real path cannot be read is logged and listed as given, since the list only
// filters the folder picker.
async function runTempFolders(): Promise<string[]> {
  if (runMode === 'selfTest') {
    return [];
  }
  const tempDir = os.tmpdir();
  try {
    return tempFolders(await files.realPath(tempDir), platform.os);
  } catch (error) {
    pageLog.log(
      'main',
      `temp folder ${tempDir} not resolved: ${errorText(error)}`,
    );
    return tempFolders(tempDir, platform.os);
  }
}

async function readStartInputs(): Promise<StartInputs> {
  const homeDir = homeFolder();
  return {
    homeDir,
    dataRoot: dataFolder(homeDir),
    pluginCode: pluginCodeFolder(homeDir),
    pluginsFolder: userPluginsFolder(homeDir),
    uiStatePath: uiStateFilePath(homeDir),
    pastedFolder: pastedFolder(homeDir),
    tempFolders: await runTempFolders(),
    driveRunDir,
    repoDir: await resolveCloneDir(
      WIGLEY_CLONE_DIR,
      async (folder) => (await files.stat(folder))?.isFolder ?? false,
    ),
  };
}

// The user config folder in `homeDir`, shared by the stable and dev apps.
function configFolder(homeDir: string): string {
  return path.join(homeDir, '.config', 'wigley-ai-gui');
}

// The user plugin folders in the user config folder in `homeDir`.
function userPluginsFolder(homeDir: string): string {
  return path.join(configFolder(homeDir), 'plugins');
}

// The plugin catalog over the built-in plugins and the user plugin folders
// `inputs` names. Only a built-in bug rejects it: a user plugin that fails to
// load is the catalog's problem, not the start's.
function startCatalog(
  inputs: StartInputs,
): Promise<PluginCatalog & Disposable> {
  return startPluginCatalog({
    builtIn: createBuiltInSource(
      withoutRealHarnessPlugins(
        manifests,
        mainParts,
        isFakeHarnessRun(runEnvironment),
      ),
    ),
    user: createUserFolderSource({
      pluginsFolder: scopedFiles(files, inputs.pluginsFolder, paths),
      userRoot: inputs.pluginsFolder,
      codeFolder: scopedFiles(files, inputs.pluginCode, paths),
      codeRoot: inputs.pluginCode,
      paths,
      importModule: importModuleFrom,
      removeFolder: (folder) => rm(folder, { recursive: true, force: true }),
      log: pageLog.log,
    }),
    log: pageLog.log,
  });
}

// The layouts folder in the user config folder in `homeDir`.
function layoutsFolder(homeDir: string): string {
  return path.join(configFolder(homeDir), 'layouts');
}

// The core settings' defaults. Under the self-test, which starts every plugin,
// the default `plugins.disabled` is empty, so the store's list and the applied
// list agree and the plugin switch stops nothing at the first config change.
function defaultSettings() {
  const defaults = coreDefaultSettings();
  return runMode === 'selfTest'
    ? { ...defaults, plugins: { disabled: [] } }
    : defaults;
}

// What the ConfigStore over the user config folder in `homeDir` and the
// plugins `catalog` holds reads, logging to the page and serving the real path
// of `homeDir`, since index entries and session folders are real paths.
async function configStoreDeps(
  homeDir: string,
  catalog: PluginCatalog,
): Promise<ConfigStoreDeps> {
  return {
    files,
    folder: configFolder(homeDir),
    defaults: defaultSettings(),
    optionalSettings,
    settingChoices,
    defaultKeymap,
    coreCommands,
    coreScopes,
    plugins: catalog.entries(),
    coreThemeTokens,
    builtInThemes,
    resolveTheme,
    checkTokens: titleBarOverlayProblem,
    platform,
    homeDir: await files.realPath(homeDir),
    appInstance,
    runMode,
    log: pageLog.log,
  };
}

// The ConfigStore over the user config folder in `homeDir` and the plugins
// `catalog` holds, the `userConfig` service writing that folder through the
// store's checks, and the applied list it starts on: the store's
// `plugins.disabled` ids the store admitted, then the plugins the switch
// starts after launch (`heldAtStart`), each once.
async function loadConfig(
  homeDir: string,
  catalog: PluginCatalog,
): Promise<{
  store: ConfigStore;
  userConfig: UserConfig;
  applied: AppliedPlugins;
}> {
  const deps = await configStoreDeps(homeDir, catalog);
  const store = await loadConfigStore(deps);
  const admitted = store.plugins();
  const switchedOff = store
    .current()
    .settings.plugins.disabled.filter((id) =>
      admitted.some((entry) => entry.manifest.id === id),
    );
  const applied = createAppliedPlugins([
    ...new Set([...switchedOff, ...heldAtStart(admitted)]),
  ]);
  return {
    store,
    userConfig: createUserConfig({
      files: deps.files,
      folder: deps.folder,
      store,
      settingInfo,
      settingControls,
      applied,
      layoutNames: () => layoutService?.namesByOwner() ?? {},
      onLayoutNamesChanged: (listener) =>
        layoutNamesChanged.add(() => listener()),
    }),
    applied,
  };
}

// The window's page, or null once the window or its page is destroyed, as on
// quit, when a part's dispose may still send to it.
function livePage(window: BrowserWindow): WebContents | null {
  const isGone = window.isDestroyed() || window.webContents.isDestroyed();
  return isGone ? null : window.webContents;
}

// The driven window `createWindow` made for `run`, a run that reads the page
// through one.
function requireDrivenWindow(
  window: DrivenWindow | null,
  run: string,
): DrivenWindow {
  if (window === null) {
    throw new Error(`driven window missing in ${run}`);
  }
  return window;
}

// The app's window, or null before it is made and once it is destroyed, as on
// quit, when another start or an activate may still ask for it.
function liveMainWindow(): BrowserWindow | null {
  return mainWindow?.isDestroyed() === false ? mainWindow : null;
}

// Serves the ui-state file at `filePath` to the page. It loads on the page's
// first read, when the page already hears the log, and is kept, so a reload
// reads main's copy, the newest. On quit a pending change is written as a
// quit task, which the quit waits for. The
// self-test's exit closes the file as a teardown, loading it first if the page
// never read it: the close writes the pending change, and a page write after
// it is dropped, so nothing writes into the temp home while it is removed.
function serveUiState(filePath: string, log: Log) {
  let loading: Promise<UiStateFile> | null = null;
  let loaded: UiStateFile | null = null;
  const load = () => {
    loading ??= loadUiStateFile({ files, path: filePath, log }).then((file) => {
      loaded = file;
      return file;
    });
    return loading;
  };
  ipcMain.handle(BRIDGE_CHANNELS.uiStateRead, async () =>
    (await load()).snapshot(),
  );
  ipcMain.on(
    BRIDGE_CHANNELS.uiStateWrite,
    (_event, key: string, value: unknown) =>
      void load().then((file) => file.set(key, value)),
  );
  onQuit(() => loaded?.flush());
  onSelfTestExit('the ui-state file', async () => (await load()).close());
}

// The slots of the app run, held in main and served to the window's page. With no
// page to send to, `seq` still moves and the next snapshot holds the change.
// Every send to the page but the log takes it from `page`, which first sends the
// held slot changes, so the page hears them ahead of what main sends after them.
function serveSlots(
  window: BrowserWindow,
  log: Log,
): { holder: SlotHolder; page(): WebContents | null } {
  const pushes = createSlotPushes((seq, change) => {
    const page = hasQuitStarted ? null : livePage(window);
    try {
      page?.send(BRIDGE_CHANNELS.stateChanged, seq, change);
    } catch (error) {
      log('state', `${change.id} not sent to the page: ${errorText(error)}`);
    }
  });
  const holder = createSlotHolder(log, pushes.push);
  ipcMain.handle(BRIDGE_CHANNELS.stateSnapshot, () => holder.snapshot());
  ipcMain.on(BRIDGE_CHANNELS.stateWrite, (_event, change: SlotChange) =>
    holder.applyPageWrite(change),
  );
  return {
    holder,
    page() {
      pushes.flush();
      return livePage(window);
    },
  };
}

// The core layouts service over the layouts folder in `homeDir`, each
// owner's default folder in `repoDir` and each user plugin's own folder in
// `catalog`, sending each owner's set to the window's page and answering the
// page's reads; held in `layoutService` for the `wigley-layout:` scheme. With
// no `repoDir` it logs once under source `layouts`.
function serveLayouts(
  window: BrowserWindow,
  homeDir: string,
  repoDir: string | null,
  catalog: PluginCatalog,
  log: Log,
  page: () => WebContents | null,
): LayoutService {
  if (repoDir === null) {
    log(
      'layouts',
      `clone folder ${WIGLEY_CLONE_DIR} is missing; each default draws its bundled copy`,
    );
  }
  const service = createLayoutService({
    files,
    paths,
    folder: layoutsFolder(homeDir),
    repoDir,
    userPluginFolder: (owner) => catalog.entry(owner)?.folder ?? null,
    kitTypes,
    send: (owner, set) =>
      page()?.send(BRIDGE_CHANNELS.layoutsChanged, owner, set),
    namesChanged: () => layoutNamesChanged.tell(),
    log,
  });
  ipcMain.handle(BRIDGE_CHANNELS.layoutsRead, (_event, owner: string) =>
    service.read(owner),
  );
  layoutService = service;
  return service;
}

// Starts the main part of every plugin `store` admitted that `disabled` does
// not name, each with its own API over `channels`, the settings
// `store` serves with no self-test layer, one event bus, the shared
// `services`, its own host from `selfTest` (null outside the self-test, and
// for a part started once `isLaunchStartDone` is true, since the handover has
// closed), its own host from `driveRun` (null outside a drive run), its data
// folder under `dataRoot`, and its layouts in `layouts`. Each part's commands
// join `commands` as it starts, tracked in its registrations, so stopping the
// part unregisters them, and each part's API reaches `commands` under its id.
// Outside the user's app, the host's lines also go to stderr, which the drive
// CLI keeps in the run's `app.log`, as the page has gone by the time a quit
// stops the parts.
function startMainParts(
  channels: PluginChannels,
  store: ConfigStore,
  dataRoot: string,
  layouts: LayoutService,
  services: MainApiServices,
  selfTest: SelfTestDriver | null,
  isLaunchStartDone: () => boolean,
  driveRun: DriveRun | null,
  disabled: readonly string[],
  commands: RuntimeCommands<MainCommandContext<any>>,
  state: SlotStore,
): PluginHost<MainStart<PluginManifest>, MainPart> {
  const bus = createEventBus();
  return startPlugins(
    store
      .plugins()
      .flatMap((entry) => (entry.main === null ? [] : [entry.main])),
    'main',
    (part, context) => {
      const started = part.start(
        createMainApi(part.manifest, {
          channels,
          pluginSettings: () =>
            fakeRunPluginSettings(
              store.current().pluginSettings,
              runEnvironment,
            ),
          onPluginSettingsChanged: (listener) =>
            store.onChanged((config) =>
              listener(
                fakeRunPluginSettings(config.pluginSettings, runEnvironment),
              ),
            ),
          services,
          selfTestFor: (pluginId) =>
            isLaunchStartDone() ? null : (selfTest?.hostFor(pluginId) ?? null),
          driveFor: (pluginId) => driveRun?.driveFor(pluginId) ?? null,
          dependency: context.dependency,
          registrations: context.registrations,
          bus,
          dataRoot,
          layouts,
          state,
          commands,
        }),
      );
      for (const [short, handler] of Object.entries<
        CommandHandler<MainCommandContext<any>>
      >(started.commands)) {
        context.registrations.track(
          commands.registry.register(
            qualify(part.manifest.id, short),
            handler,
            part.manifest.id,
          ),
        );
      }
      return started;
    },
    () => store.plugins().map((entry) => entry.manifest),
    disabled,
    (source, message) => {
      if (runMode !== 'live') {
        process.stderr.write(`wigley-ai-gui ${source}: ${message}\n`);
      }
      services.log(source, message);
    },
  );
}

// The window's size is read once: the one window hides rather than closes,
// so a new size applies at the next start. Its background and title bar
// overlay follow the theme and the effective transparency.
function createWindow(
  inputs: StartInputs,
  catalog: PluginCatalog,
  store: ConfigStore,
  userConfig: UserConfig,
  applied: AppliedPlugins,
  sessionHost: SessionHost,
  terminalHost: TerminalHost,
  visualPictures: VisualPictures & Disposable,
) {
  const startConfig = store.current();
  const window = createMainWindow(
    startConfig.settings.window,
    appInstance.displayName,
    windowBackgroundOf(startConfig.theme, isTransparencyReduced(startConfig)),
    runMode !== 'live',
    titleBarOptions(startConfig, pageLog.log),
    pageLog.log,
  );
  mainWindow = window;
  const log = pageLog.log;
  // Registered before the self-test's own did-finish-load listener, so the
  // lines held during the load reach the page before its first step.
  // did-stop-loading also ends a load that failed, which no did-finish-load
  // follows.
  window.webContents.on('did-start-loading', pageLog.pageLoading);
  window.webContents.on('did-finish-load', pageLog.pageLoaded);
  window.webContents.on('did-stop-loading', pageLog.pageLoaded);
  // Only a self-test or drive run reads the page through a driven window.
  const drivenWindow =
    runMode === 'selfTest' || inputs.driveRunDir !== null
      ? electronDrivenWindow(window)
      : null;
  const recolour = () => {
    if (window.isDestroyed()) {
      return;
    }
    const config = store.current();
    const isReduced = isTransparencyReduced(config);
    window.setBackgroundColor(windowBackgroundOf(config.theme, isReduced));
    if (platform.os === 'macos') {
      return;
    }
    try {
      window.setTitleBarOverlay(titleBarOverlayOf(config.theme, isReduced));
    } catch (error) {
      log('main', `title bar not recoloured: ${errorText(error)}`);
    }
  };
  store.onChanged(recolour);
  nativeTheme.on('updated', recolour);

  const selfTest =
    runMode === 'selfTest'
      ? startSelfTest(
          window,
          requireDrivenWindow(drivenWindow, 'self-test run'),
          scopedFiles(files, inputs.homeDir, paths),
          cleanUpSelfTest,
          path.join(app.getAppPath(), '.selftest', 'screenshots'),
          selfTestFilterOf(process.env),
        )
      : null;
  // Quit and the self-test exit stop the started main parts through the host, in
  // reverse start order, each awaited before the next; a start that throws leaves
  // no host, so the parts started before it are not stopped. A live quit leaves
  // every hosted process running; a drive run stops them after the parts, so chat
  // has detached and sees no `closed`, unless its `quit` command kept them for a
  // `restart`.
  let mainHost: PluginHost<MainStart<PluginManifest>, MainPart> | null = null;
  stoppingParts = () => mainHost?.stopping() ?? [];
  let stopsSessionsOnQuit = runMode === 'drive';
  // Added ahead of the parts: as on a quit, the page has gone before they stop,
  // so no stop reaches a page that would invoke a part already stopped.
  onSelfTestExit('the page', () => window.destroy());
  onSelfTestExit('the plugin parts', () => mainHost?.stopAll());
  onSelfTestExit('the session host', () => sessionHost.stopAll());
  const driveRun =
    inputs.driveRunDir === null
      ? null
      : startDriveRun({
          window: requireDrivenWindow(drivenWindow, 'drive run'),
          runDir: inputs.driveRunDir,
          files,
          homeDir: inputs.homeDir,
          paths,
          processes,
          randomHex,
          configChanged: (listener) => store.onChanged(listener),
          quit: (keepSessions) => {
            stopsSessionsOnQuit = !keepSessions;
            app.quit();
          },
          log,
        });
  if (driveRun !== null) {
    onQuit(() => driveRun.dispose());
    driveRun.listening.catch(failStart);
  }
  // The page loads only once every driven window over it exists, so its
  // navigation count numbers the first load 1.
  loadAppPage(window);
  const { holder, page } = serveSlots(window, log);
  const layouts = serveLayouts(
    window,
    inputs.homeDir,
    inputs.repoDir,
    catalog,
    log,
    page,
  );
  const slots = holder.store;
  startWindowFocusSlot(slots, {
    isFocused: () => window.isFocused(),
    onFocusChange(listener) {
      window.on('focus', () => listener(true));
      window.on('blur', () => listener(false));
    },
  });
  // The service's dispose on quit ends the registration.
  layouts.register(
    'shell',
    shellLayoutTypes,
    'src/renderer/shell/layouts/default',
  );
  const pageCatalog = slots.read(coreRuntimePageSlot, 'core');
  const pageCommands = createPageCommands({
    page: () => (hasQuitStarted ? null : page()),
    isStarted: () => pageCatalog.get()?.started === true,
    ipc: ipcMain,
    log,
  });
  const mainCatalog = slots.publish(coreRuntimeMainSlot);
  mainCatalog.set(EMPTY_RUNTIME_CATALOG);
  const commands = createRuntimeCommands<MainCommandContext<any>>({
    process: 'main',
    registry: new CommandRegistry(log),
    writer: mainCatalog,
    other: pageCatalog,
    served: () => store.current().commands,
    leader: () => store.current().keymap.editor.leader,
    remote: pageCommands.run,
  });
  // The hop comes from the page, so only its typed fields are read.
  ipcMain.handle(
    BRIDGE_CHANNELS.commandRun,
    (_event, id: string, arg: unknown, hop: unknown) => {
      const { reportErrors, ...sessions } = commandHopOf(hop);
      return commands.router.run(id, arg, sessions, { reportErrors });
    },
  );
  const { harnesses, ...windowServices } = modeServices.forWindow({
    window,
    homeDir: inputs.homeDir,
    log,
    liveTerminals: terminalHost,
  });
  // Registered before the main parts start, so every part and page finds them;
  // the registrations live as long as the window, as the shell layout's does.
  const agentHarnesses = createAgentHarnessRegistry(
    slots.publish(coreAgentHarnessesSlot),
    (message) => log('agent-harnesses', message),
  );
  for (const harness of harnesses) {
    agentHarnesses.register(harness);
  }
  // Lives as long as the window, as the harness registry does.
  const demoSteps = createDemoStepRegistry<DemoMainStep>();
  // Main parts reach the switch through this forwarder, made before they start.
  let pluginSwitch: PluginSwitch | null = null;
  // Each main part's `services.configProblems` entry, served in catalog order.
  const serviceProblems = new Map<string, readonly ConfigProblem[]>();
  const serveServiceProblems = () =>
    store.setServiceProblems(
      store
        .plugins()
        .flatMap((entry) => serviceProblems.get(entry.manifest.id) ?? []),
    );
  let isLaunchStartDone = false;
  // The stops a quit runs end the rows the next start restores, and a page told
  // of it would save them as gone: panes, recency.
  const channels = createPluginChannels(ipcMain, () =>
    hasQuitStarted ? null : page(),
  );
  const host = startMainParts(
    channels,
    store,
    inputs.dataRoot,
    layouts,
    {
      files,
      processes,
      git,
      pullRequests,
      log,
      clock,
      timers,
      randomHex,
      randomUuid,
      homeDir: inputs.homeDir,
      tempFolders: inputs.tempFolders,
      userConfig,
      paths,
      platform,
      images: nativeImageEncoder,
      visualPictures,
      runMode,
      appInstance,
      appVersion: app.getVersion(),
      appBuild: appBuildOf(
        WIGLEY_BUILD_COMMIT,
        inputs.repoDir,
        runMode === 'live',
      ),
      cloneDir: inputs.repoDir,
      appDir: appFolder({
        isPackaged: app.isPackaged,
        appPath: app.getAppPath(),
        resourcesPath: process.resourcesPath,
      }),
      sessionHost,
      loginStart: loginStartOf(),
      agentHarnesses,
      demoSteps,
      agentEnvironment: agentEnvironmentOf(
        process.env,
        appEndpointDir(paths, inputs.homeDir, appInstance.id),
      ),
      pluginSwitch: {
        mayDisable: (id) =>
          pluginSwitch === null
            ? Promise.reject(new Error('The plugin switch is not ready'))
            : pluginSwitch.mayDisable(id),
        runDisabledForNow: () =>
          pluginSwitch === null
            ? Promise.reject(new Error('The plugin switch is not ready'))
            : pluginSwitch.runDisabledForNow(),
      },
      configProblems: {
        set(pluginId, problems) {
          serviceProblems.set(pluginId, [...problems]);
          serveServiceProblems();
        },
        delete(pluginId) {
          if (serviceProblems.delete(pluginId)) {
            serveServiceProblems();
          }
        },
      },
      ...windowServices,
    },
    selfTest,
    () => isLaunchStartDone,
    driveRun,
    applied.disabled(),
    commands,
    slots,
  );
  isLaunchStartDone = true;
  mainHost = host;
  mainCatalog.set({
    ...(mainCatalog.get() ?? EMPTY_RUNTIME_CATALOG),
    started: true,
  });
  host.ready();
  // The layouts service closes after every part's registrations, even when a
  // part's stop rejects.
  onQuit(async () => {
    try {
      await mainHost?.stopAll();
    } finally {
      layouts.dispose();
      if (stopsSessionsOnQuit) {
        await sessionHost.stopAll();
      }
    }
  });
  onSelfTestExit('the layouts service', () => layouts.dispose());
  // Handed over last, so it runs after every plugin's script and its
  // replacement of a built-in is undone before the run ends. Its `open` runs
  // once the switch below exists.
  selfTest?.hostFor(SELFTEST_USER_ID).run(
    userPluginSelfTestScript({
      homeFiles: scopedFiles(files, inputs.homeDir, paths),
      catalog,
      settled: () => pluginSwitch?.settled() ?? Promise.resolve(),
      log: pageLog.log,
    }),
  );
  // The config needs the page binds and settings of the scripts the plugins
  // handed the self-test.
  const selfTestConfig = selfTest?.closeHandover() ?? {
    pageBinds: [],
    settings: {},
  };

  // Read at each request, so a page reload after a config edit starts on the
  // current config. Its remaps are layered again without the disabled
  // plugins' (`appliedRemaps`); a paused plugin keeps its remaps, as they have
  // no handler.
  const served = () => {
    const disabled = applied.disabled();
    const config = withAppliedList(
      applySelfTestConfig(
        {
          ...store.current(),
          pluginSettings: fakeRunPluginSettings(
            store.current().pluginSettings,
            runEnvironment,
          ),
        },
        selfTestConfig,
      ),
      disabled,
      applied.paused(),
    );
    const { deps } = store.checks();
    const remaps = appliedRemaps(
      deps.defaultKeymap,
      deps.manifests,
      disabled,
      store.userRemaps(),
      config.keymap.editor.leader,
    );
    return {
      ...config,
      keymap: {
        ...config.keymap,
        editor: { ...config.keymap.editor, remaps },
      },
    };
  };
  const startServed = served();
  ipcMain.handle(BRIDGE_CHANNELS.config, () => served());
  serveUiState(inputs.uiStatePath, log);
  const pasted = createPastedFiles({
    files,
    clock,
    paths,
    folder: inputs.pastedFolder,
  });
  ipcMain.handle(
    BRIDGE_CHANNELS.savePasted,
    (_event, bytes: Uint8Array, mediaType: string) =>
      pasted.save(bytes, mediaType),
  );
  ipcMain.handle(BRIDGE_CHANNELS.chooseFolder, () =>
    windowServices.window.chooseFolder(),
  );
  ipcMain.handle(BRIDGE_CHANNELS.openExternal, (_event, url: string) =>
    windowServices.openExternal(url),
  );
  // The push to the page runs ahead of the keymap step `wireRuntime` adds.
  store.onChanged(() => {
    page()?.send(BRIDGE_CHANNELS.configChanged, served());
  });
  let hasPageLoaded = false;
  const runtime = wireRuntime({
    slots,
    applyPageWrite: holder.applyPageWrite,
    config: store,
    served,
    pageCommands,
    has: (id) => commands.registry.has(id),
    applyKeys(keymap) {
      keybindings.setKeymap(keymap);
      if (runMode === 'live' && !appInstance.isDev && hasPageLoaded) {
        registerGlobalShortcuts(keymap.global, commands.keyCommands, log);
      }
    },
    log,
  });
  window.webContents.on('render-process-gone', () => runtime.pageProcessGone());
  const pageParts = createPageParts({
    page: () => (hasQuitStarted ? null : page()),
    catalog: pageCatalog,
    ipc: ipcMain,
    log,
  });
  const liveSwitch = createPluginSwitch({
    main: host,
    page: pageParts.request,
    dropParked: channels.dropParked,
    applied,
    slots: holder,
    status: slots.publish(corePluginsSlot),
    catalog,
    config: store,
    configDisabled: () => store.current().settings.plugins.disabled,
    offByDefault: coreDefaultSettings().plugins.disabled,
    problem: (message) => store.setPluginsProblem(message),
    servedChanged() {
      page()?.send(BRIDGE_CHANNELS.configChanged, served());
      runtime.servedChanged();
    },
    timers,
    log,
  });
  pluginSwitch = liveSwitch;
  // Lives as long as the window. A built-in or unknown id rejects, and the
  // router reports it as any failed command.
  commands.registry.register(
    CORE_RELOAD_PLUGIN.id,
    async (context: MainCommandContext<string>) => {
      await catalog.reload(context.arg);
      await liveSwitch.settled();
    },
    'core',
  );
  // At quit, or with the window or its page destroyed, the page never comes
  // back, so a request it holds resolves empty rather than holding the
  // switch's queue. A crashed page that reloads is not gone: its requests wait.
  onQuit(() => pageParts.pageGone());
  window.webContents.once('destroyed', () => pageParts.pageGone());
  onQuit(() => liveSwitch.dispose());
  // A change that leaves the list as it was, such as the switch's own problem
  // write, applies nothing.
  let handedList = store.current().settings.plugins.disabled;
  store.onChanged((config) => {
    const { disabled } = config.settings.plugins;
    if (isSameJson(disabled, handedList)) {
      return;
    }
    handedList = disabled;
    liveSwitch
      .apply(disabled)
      .catch((error: unknown) =>
        log('plugin-switch', `failed: ${errorText(error)}`),
      );
  });
  if (driveRun !== null) {
    // The actions live as long as the drive run.
    addPluginSwitchActions(driveRun.driveFor('core'), {
      pluginSwitch: liveSwitch,
      userConfig,
      ids: () => store.plugins().map((entry) => entry.manifest.id),
      reload: (id) => catalog.reload(id),
      disabled: () => store.current().settings.plugins.disabled,
    });
  }
  const keybindings = installWindowKeybindings(
    window,
    runtime.handledKeymap(startServed.keymap),
    commands.keyCommands,
    (id) => commandLabel(served().commands, id),
    log,
  );
  window.on('closed', () => {
    globalShortcut.unregisterAll();
    pageParts.pageGone();
    visualPictures.dispose();
  });

  if (runMode !== 'live') {
    return;
  }
  // Only the stable app registers global shortcuts, so the dev app running
  // beside it never takes them.
  window.webContents.once('did-finish-load', () => {
    hasPageLoaded = true;
    if (!appInstance.isDev) {
      registerGlobalShortcuts(
        runtime.handledKeymap(served().keymap).global,
        commands.keyCommands,
        log,
      );
    }
  });
  // The window holds every open round, so on macOS closing it hides it
  // until the app quits.
  window.on('close', (event) => {
    if (platform.lifecycle.closeHidesWindow && !isQuitting) {
      event.preventDefault();
      window.hide();
    }
  });
}

// Shows why the app could not start, and exits non-zero. A drive run's window
// is offscreen, so it writes the reason to stderr, which the drive CLI keeps
// in the run's `app.log`.
function failStart(error: unknown) {
  if (runMode === 'selfTest') {
    failSelfTest('the app starts', error, cleanUpSelfTest);
    return;
  }
  if (runMode === 'drive') {
    process.stderr.write(
      `wigley-ai-gui could not start: ${errorText(error)}\n`,
    );
    app.exit(1);
    return;
  }
  dialog.showErrorBox('wigley-ai-gui could not start', errorText(error));
  app.exit(1);
}

function startApp() {
  // The Mac app menu's About, Hide and Quit items show the app name. Every run
  // mode sets its user data folder itself, so the name moves no data.
  app.setName(appInstance.displayName);
  if (platform.lifecycle.toastsNeedAppUserModelId) {
    app.setAppUserModelId(process.execPath);
  }
  if (runMode !== 'live' && platform.lifecycle.hidesFromDockBesideApp) {
    app.setActivationPolicy('accessory');
  }
  if (runMode !== 'live') {
    // Chromium's profile and caches, apart from both apps; set before the app
    // is ready. Each drive run has its own; every self-test reuses one.
    try {
      app.setPath(
        'userData',
        driveRunDir === null
          ? path.join(app.getPath('appData'), 'wigley-ai-gui-selftest')
          : path.join(driveRunDir, 'user-data'),
      );
    } catch (error) {
      failStart(error);
      return;
    }
    // The page loads hundreds of modules from the dev server, and Chromium
    // wrote each one into the profile's HTTP and code caches on every start:
    // about 2,300 files a run, 1.5 GB kept, and Spotlight indexing the churn.
    // A run reuses none of it: a dev start's server port and module URLs
    // change between starts, and a packaged drive run's profile is new. The code cache goes off once the app is ready
    // (`disableCodeCache`).
    app.commandLine.appendSwitch('disable-http-cache');
    // Chromium's fake audio output: a timer, not the machine's device, runs
    // the Web Audio clock. A device that renders nothing (a closed MacBook's
    // speakers) freezes the clock and no sound ever ends, and an offscreen
    // run plays nothing on the user's speakers.
    app.commandLine.appendSwitch('disable-audio-output');
  }
  // A second start (a relay starting the app) shows the window without
  // taking the user's focus.
  app.on('second-instance', () => liveMainWindow()?.showInactive());
  app.on('before-quit', () => {
    isQuitting = true;
  });
  app
    .whenReady()
    .then(async () => {
      // A variable the login shell did not set keeps the inherited one.
      const shellEnv = await loginShellEnv;
      if (shellEnv.path !== null) {
        process.env.PATH = shellEnv.path;
      }
      if (shellEnv.sshAuthSock !== null) {
        process.env.SSH_AUTH_SOCK = shellEnv.sshAuthSock;
      }
      if (runMode !== 'live') {
        disableCodeCache();
      }
      const inputs = await readStartInputs();
      // The temp home is new each run, so the seed overwrites no user file.
      if (runMode === 'selfTest') {
        await seedSelfTestUserPlugin({
          files,
          paths,
          pluginsFolder: inputs.pluginsFolder,
        });
      }
      const catalog = await startCatalog(inputs);
      onQuit(() => catalog.dispose());
      onSelfTestExit('the plugin catalog', () => catalog.dispose());
      const { store, userConfig, applied } = await loadConfig(
        inputs.homeDir,
        catalog,
      );
      currentSettings = () => store.current().settings;
      onSelfTestExit('the config store', () => store.dispose());
      // Logs its own failure and never rejects, so the start goes on.
      await writePluginTypes({
        files,
        typesFolder: path.join(inputs.pluginsFolder, '_types'),
        emittedFolder: emittedTypesFolder(
          {
            isPackaged: app.isPackaged,
            appPath: app.getAppPath(),
            resourcesPath: process.resourcesPath,
          },
          paths,
        ),
        paths,
        log: pageLog.log,
      });
      serveDataScheme(inputs.dataRoot, paths);
      servePluginScheme(inputs.pluginCode, paths);
      serveLayoutScheme(
        layoutsFolder(inputs.homeDir),
        paths,
        (owner) => layoutService?.defaultFolderPath(owner) ?? null,
      );
      const serveVisual = serveVisualScheme();
      let visualTheme: VisualTheme | null = null;
      ipcMain.on(
        BRIDGE_CHANNELS.visualThemeApplied,
        (_event, theme: VisualTheme) => {
          visualTheme = theme;
        },
      );
      ipcMain.handle(BRIDGE_CHANNELS.serveVisual, (_event, source: string) =>
        serveVisual(source),
      );
      const sessionHost = createSessionHostClient({
        ...sessionHostLocation(
          sessionHostFolder(inputs.homeDir),
          inputs.homeDir,
        ),
        processes,
        clock,
        timers,
        log: pageLog.log,
      });
      hostMessagesSent = () => sessionHost.messagesSent();
      createWindow(
        inputs,
        catalog,
        store,
        userConfig,
        applied,
        sessionHost,
        sessionHost.terminals,
        electronVisualPictures({
          serve: serveVisual,
          theme: () => visualTheme,
        }),
      );
      // Starts with createWindow's quit tasks, ahead of every part but the first
      // to stop; `current` still answers after it, for the parts still stopping.
      onQuit(() => store.dispose());
      app.on('activate', () => liveMainWindow()?.show());
    })
    .catch(failStart);
  app.on('will-quit', runQuitTasks);
  onQuit(() => globalShortcut.unregisterAll());
  // Quit when the window closes, except on macOS, where closing hides it, and in
  // the self-test, whose exit closes the window and finishes its own teardown.
  app.on('window-all-closed', () => {
    const quitsWithTheWindow =
      !platform.lifecycle.closeHidesWindow && runMode !== 'selfTest';
    if (quitsWithTheWindow) {
      app.quit();
    }
  });
}

// Turns the V8 code cache off for the default session: Electron uses no code
// cache when it cannot create the folder it is given, and no folder can be
// made under the null device.
function disableCodeCache() {
  session.defaultSession.setCodeCachePath(path.join(os.devNull, 'code-cache'));
}

// The user's app, in the app instance's own user data folder. The
// single-instance lock is keyed on that folder, so the stable and the dev app
// each take their own lock and run side by side.
function startLiveApp() {
  try {
    app.setPath('userData', liveUserDataFolder());
  } catch (error) {
    failStart(error);
    return;
  }
  if (app.requestSingleInstanceLock()) {
    startApp();
  } else {
    app.quit();
  }
}

// A login start's run: starts the stable app's session host detached, as the
// session host client starts it, and exits, with no Dock icon, window, lock or
// plugin. It takes no lock, since a running app's `second-instance` handler
// would show its window. A host that finds its channel owned exits by itself.
function startSessionHostAtLogin() {
  if (platform.lifecycle.hidesFromDockBesideApp) {
    app.setActivationPolicy('accessory');
  }
  // The live run's `sessionHostFolder`, whose user data is `liveUserDataFolder()`.
  const launch = sessionHostLaunch(
    sessionHostLocation(
      sessionHostFolderIn(liveUserDataFolder()),
      os.homedir(),
    ),
  );
  processes
    .startDetached(launch.command, launch.args, { setEnv: launch.env })
    .then(
      () => app.exit(0),
      (error: unknown) => {
        process.stderr.write(
          `wigley-ai-gui could not start the session host: ${errorText(error)}\n`,
        );
        app.exit(1);
      },
    );
}

// The self-test and a drive run run beside the user's own app, so they take
// no lock.
if (isLoginStart) {
  startSessionHostAtLogin();
} else if (runMode === 'live') {
  startLiveApp();
} else {
  startApp();
}
