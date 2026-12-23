import type { MainPart } from '../../../contracts/plugin';
import { agentPluginDir } from '../../../shared/agent-plugin';
import { sessionsMainKey } from '../../sessions/contract';
import { claudeCodeManifest } from '../manifest';
import { createClaudeCodeHarness } from './claude-code-harness';
import {
  compactWindowOf,
  familyTierSource,
  restartPlanOf,
} from './compact-window';
import {
  createPermissionRoute,
  PERMISSION_OFFLINE,
  PERMISSION_TOOL_NAME,
  PERMISSION_TOOLS,
} from './permission-route';

// Registers the Claude Code adapter, run as `services.agentHomeDir`: its
// command, read at each launch, is the `command` setting with `~` expanded
// against that home, or `claude` looked up on PATH, then in `~/.local/bin`,
// when the setting is empty; its profile folders expand `~` against that home
// too. A `.cmd` or `.bat` command set on Windows reaches the session host's
// spawn unwrapped, so it starts the one-shots, the ask included, but no
// session. A settings change refreshes the registration, so the registry
// re-reads the `profiles` setting. Each launch reads the `compactWindows`
// setting into its `--settings`. Each `restartPlan` call reads the
// `restartSizes` and `compactWindows` settings, logging each refused tier, size
// and window once. An ask reads the `askModel` setting at each
// ask and runs in a folder of its own inside the first of
// `services.tempFolders`. Contributes `permission_prompt` to every session,
// routed by the row id to the row's process, denying while the app is closed
// (`PERMISSION_OFFLINE`); the contribution lives and dies
// with the part, and its dispose ends every tool session, cancelling each
// waiting call while the hosted processes run on.
export const claudeCodeMainPart: MainPart<typeof claudeCodeManifest> = {
  manifest: claudeCodeManifest,
  start(api) {
    const { services } = api;
    const permissions = createPermissionRoute();
    const loggedRefusals = new Set<string>();
    const harness = createClaudeCodeHarness({
      command: async () => {
        const setting = api.settings().command;
        return setting === ''
          ? services.processes.resolveProgram('claude')
          : {
              command: services.paths.expandTilde(
                setting,
                services.agentHomeDir,
              ),
              args: [],
            };
      },
      permissions,
      env: services.agentEnvironment,
      log: (_source, message) => services.log(message),
      host: services.sessionHost,
      processes: services.processes,
      processInspector: services.processInspector,
      files: services.files,
      homeDir: services.agentHomeDir,
      paths: services.paths,
      agentPluginDir: agentPluginDir(services.appDir, services.paths),
      clock: services.clock,
      randomUuid: services.randomUuid,
      profiles: () => api.settings().profiles,
      askModel: () => api.settings().askModel,
      compactWindow: (model) => {
        const windows = api.settings().compactWindows;
        return compactWindowOf(
          model,
          familyTierSource(windows.families),
          windows,
        );
      },
      unplacedCompactWindow: () => api.settings().compactWindows.unplaced,
      restartPlan: (model) => {
        const { restartSizes, compactWindows } = api.settings();
        const answer = restartPlanOf(
          model,
          familyTierSource(compactWindows.families),
          restartSizes,
          compactWindows,
        );
        if ('sizes' in answer) {
          return answer;
        }
        const { tier, size, window } = answer;
        const refusal = `restart size ${size} of tier ${tier} refused: it must be above 0 and under the tier's compact window ${window}`;
        if (!loggedRefusals.has(refusal)) {
          loggedRefusals.add(refusal);
          services.log(refusal);
        }
        return null;
      },
      tempFolders: services.tempFolders,
    });
    const registration = services.agentHarnesses.register(harness);
    api
      .dependency(sessionsMainKey)
      .contributeTools(
        PERMISSION_TOOLS,
        (session) => permissions.toolSession(session),
        { offline: { [PERMISSION_TOOL_NAME]: PERMISSION_OFFLINE } },
      );
    api.onSettingsChanged(() => registration.refresh());
    // The part's own dispose runs before its registrations, which dispose in
    // reverse track order, so the harness leaves the registry (chat detaches
    // its processes) before the permission contribution cancels the waiting
    // calls; tracked alone, the contribution would go first.
    return { commands: {}, dispose: () => registration.dispose() };
  },
};
