import type { MainPart } from '../contracts/plugin';
import { agentCommandsMainPart } from './agent-commands/main/start';
import { agentLinesMainPart } from './agent-lines/main/start';
import { appUpdateMainPart } from './app-update/main/start';
import { audioPickerMainPart } from './audio-picker/main/start';
import { agentSkillsMainPart } from './agent-skills/main/start';
import { contextSourcesMainPart } from './context-sources/main/start';
import { contributionsMainPart } from './contributions/main/start';
import { agentStripMainPart } from './agent-strip/main/start';
import { agentsMainPart } from './agents/main/start';
import { autoCompactMainPart } from './auto-compact/main/start';
import { autoRetroMainPart } from './auto-retro/main/start';
import { backlogMainPart } from './backlog/main/start';
import { boardMainPart } from './board/main/start';
import { buildsMainPart } from './builds/main/start';
import { buildsLocalMainPart } from './builds-local/main/start';
import { buildsTeamcityMainPart } from './builds-teamcity/main/start';
import { chatMainPart } from './chat/main/start';
import { checksMainPart } from './checks/main/start';
import { claudeCodeMainPart } from './claude-code/main/start';
import { demoMainPart } from './demo/main/start';
import { docsMainPart } from './docs/main/start';
import { explainMainPart } from './explain/main/start';
import { factoryMainPart } from './factory/main/start';
import { formsMainPart } from './forms/main/start';
import { galleryMainPart } from './gallery/main/start';
import { keysMainPart } from './keys/main/start';
import { labelsMainPart } from './labels/main/start';
import { liveViewMainPart } from './live-view/main/start';
import { mailboxMainPart } from './mailbox/main/start';
import { managersMainPart } from './managers/main/start';
import { notesMainPart } from './notes/main/start';
import { ownRestartMainPart } from './own-restart/main/start';
import { pausesMainPart } from './pauses/main/start';
import { permissionReviewMainPart } from './permission-review/main/start';
import { practiceMainPart } from './practice/main/start';
import { primerMainPart } from './primer/main/start';
import { schedulingMainPart } from './scheduling/main/start';
import { scopedAgentsMainPart } from './scoped-agents/main/start';
import { sessionLogMainPart } from './session-log/main/start';
import { sessionStashMainPart } from './session-stash/main/start';
import { sessionsMainPart } from './sessions/main/start';
import { settingsMainPart } from './settings/main/start';
import { systemStatsMainPart } from './system-stats/main/start';
import { terminalMainPart } from './terminal/main/start';
import { unityPoolMainPart } from './unity-pool/main/start';
import { usageMainPart } from './usage/main/start';
import { usageTabLineMainPart } from './usage-tab-line/main/start';
import { visualMainPart } from './visual/main/start';
import { waitsMainPart } from './waits/main/start';
import { windowMainPart } from './window/main/start';
import { workMainPart } from './work/main/start';
import { workBoardMainPart } from './work-board/main/start';
import { workInboxMainPart } from './work-inbox/main/start';
import { workflowMainPart } from './workflow/main/start';

// Every built-in plugin's main part. `builtInManifests`' order, not this
// list's, sets the start order where no dependency says otherwise.
export const mainParts: readonly MainPart[] = [
  keysMainPart,
  sessionsMainPart,
  contributionsMainPart,
  // Before chat and usage, so Claude's harness is registered when they start.
  claudeCodeMainPart,
  formsMainPart,
  agentCommandsMainPart,
  primerMainPart,
  audioPickerMainPart,
  chatMainPart,
  autoCompactMainPart,
  ownRestartMainPart,
  // Before session-log, so chat lists Stashed above Recently closed.
  sessionStashMainPart,
  sessionLogMainPart,
  autoRetroMainPart,
  agentsMainPart,
  agentLinesMainPart,
  agentStripMainPart,
  agentSkillsMainPart,
  contextSourcesMainPart,
  permissionReviewMainPart,
  liveViewMainPart,
  checksMainPart,
  mailboxMainPart,
  waitsMainPart,
  pausesMainPart,
  boardMainPart,
  docsMainPart,
  settingsMainPart,
  scopedAgentsMainPart,
  backlogMainPart,
  factoryMainPart,
  labelsMainPart,
  workMainPart,
  workInboxMainPart,
  workBoardMainPart,
  notesMainPart,
  practiceMainPart,
  usageMainPart,
  usageTabLineMainPart,
  workflowMainPart,
  unityPoolMainPart,
  managersMainPart,
  buildsMainPart,
  buildsTeamcityMainPart,
  buildsLocalMainPart,
  systemStatsMainPart,
  visualMainPart,
  explainMainPart,
  terminalMainPart,
  schedulingMainPart,
  galleryMainPart,
  windowMainPart,
  demoMainPart,
  // Last, so its self-test script's title bar button shows in no other script.
  appUpdateMainPart,
];
