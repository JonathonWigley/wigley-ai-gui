import type { MainPart, PluginManifest } from '../contracts/plugin';
import { agentCommandsManifest } from './agent-commands/manifest';
import { agentLinesManifest } from './agent-lines/manifest';
import { appUpdateManifest } from './app-update/manifest';
import { audioPickerManifest } from './audio-picker/manifest';
import { agentSkillsManifest } from './agent-skills/manifest';
import { contextSourcesManifest } from './context-sources/manifest';
import { contributionsManifest } from './contributions/manifest';
import { agentStripManifest } from './agent-strip/manifest';
import { agentsManifest } from './agents/manifest';
import { autoCompactManifest } from './auto-compact/manifest';
import { autoRetroManifest } from './auto-retro/manifest';
import { backlogManifest } from './backlog/manifest';
import { boardManifest } from './board/manifest';
import { buildsManifest } from './builds/manifest';
import { buildsLocalManifest } from './builds-local/manifest';
import { buildsTeamcityManifest } from './builds-teamcity/manifest';
import { chatManifest } from './chat/manifest';
import { checksManifest } from './checks/manifest';
import { claudeCodeManifest } from './claude-code/manifest';
import { demoManifest } from './demo/manifest';
import { docsManifest } from './docs/manifest';
import { docsSessionTabManifest } from './docs-session-tab/manifest';
import { explainManifest } from './explain/manifest';
import { factoryManifest } from './factory/manifest';
import { formsManifest } from './forms/manifest';
import { galleryManifest } from './gallery/manifest';
import { keysManifest } from './keys/manifest';
import { labelsManifest } from './labels/manifest';
import { liveViewManifest } from './live-view/manifest';
import { mailboxManifest } from './mailbox/manifest';
import { managersManifest } from './managers/manifest';
import { markdownBlocksManifest } from './markdown-blocks/manifest';
import { notesManifest } from './notes/manifest';
import { ownRestartManifest } from './own-restart/manifest';
import { pausesManifest } from './pauses/manifest';
import { permissionReviewManifest } from './permission-review/manifest';
import { practiceManifest } from './practice/manifest';
import { primerManifest } from './primer/manifest';
import { schedulingManifest } from './scheduling/manifest';
import { scopedAgentsManifest } from './scoped-agents/manifest';
import { sessionLogManifest } from './session-log/manifest';
import { sessionStashManifest } from './session-stash/manifest';
import { sessionsManifest } from './sessions/manifest';
import { settingsManifest } from './settings/manifest';
import { systemStatsManifest } from './system-stats/manifest';
import { terminalManifest } from './terminal/manifest';
import { unityPoolManifest } from './unity-pool/manifest';
import { usageManifest } from './usage/manifest';
import { usageTabLineManifest } from './usage-tab-line/manifest';
import { visualManifest } from './visual/manifest';
import { waitsManifest } from './waits/manifest';
import { windowManifest } from './window/manifest';
import { workManifest } from './work/manifest';
import { workBoardManifest } from './work-board/manifest';
import { workInboxManifest } from './work-inbox/manifest';
import { workflowManifest } from './workflow/manifest';

// The digits that pick forms' numbered choices, which the default keymap binds.
export { DIGITS } from './forms/manifest';
export { MAX_CANDIDATES } from './audio-picker/manifest';

// Every built-in plugin's manifest, each keeping its literal id, command ids
// and scopes in its type, which the default keymap is checked against.
export const builtInManifests = [
  sessionsManifest,
  // Before every feature that reads contributions, each listing it in
  // `dependsOn.main`.
  contributionsManifest,
  claudeCodeManifest,
  formsManifest,
  agentCommandsManifest,
  primerManifest,
  audioPickerManifest,
  chatManifest,
  autoCompactManifest,
  ownRestartManifest,
  sessionStashManifest,
  sessionLogManifest,
  autoRetroManifest,
  agentsManifest,
  agentLinesManifest,
  agentStripManifest,
  agentSkillsManifest,
  contextSourcesManifest,
  permissionReviewManifest,
  liveViewManifest,
  checksManifest,
  mailboxManifest,
  waitsManifest,
  pausesManifest,
  boardManifest,
  keysManifest,
  docsManifest,
  docsSessionTabManifest,
  galleryManifest,
  settingsManifest,
  scopedAgentsManifest,
  backlogManifest,
  factoryManifest,
  labelsManifest,
  workManifest,
  workInboxManifest,
  workBoardManifest,
  notesManifest,
  practiceManifest,
  usageManifest,
  usageTabLineManifest,
  workflowManifest,
  unityPoolManifest,
  managersManifest,
  buildsManifest,
  buildsTeamcityManifest,
  buildsLocalManifest,
  systemStatsManifest,
  visualManifest,
  markdownBlocksManifest,
  explainManifest,
  terminalManifest,
  // After every plugin that calls chat's `addInstructions`, so at quit it stops
  // first and never re-prepares its runs without their text.
  schedulingManifest,
  windowManifest,
  demoManifest,
  appUpdateManifest,
] as const;

// Every built-in plugin's manifest: main builds the served keymap, command
// labels and plugin settings from this list, and both processes' plugin hosts
// check each part's `dependsOn` against it, so a plugin's main and page parts
// each need their manifest here.
export const manifests: readonly PluginManifest[] = builtInManifests;

// The built-in plugins that run a real agent harness, which a run on the fake
// harness leaves out.
export const realHarnessPluginIds: readonly string[] = [claudeCodeManifest.id];

// `manifestList` and `mainParts` without the plugins in `realHarnessPluginIds`
// when `isFake`, each in its input order; both unchanged otherwise.
export function withoutRealHarnessPlugins(
  manifestList: readonly PluginManifest[],
  mainParts: readonly MainPart[],
  isFake: boolean,
): { manifests: readonly PluginManifest[]; mainParts: readonly MainPart[] } {
  if (!isFake) {
    return { manifests: manifestList, mainParts };
  }
  const isKept = (manifest: PluginManifest) =>
    !realHarnessPluginIds.includes(manifest.id);
  return {
    manifests: manifestList.filter(isKept),
    mainParts: mainParts.filter((part) => isKept(part.manifest)),
  };
}
