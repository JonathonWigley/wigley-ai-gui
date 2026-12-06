import type { PagePart } from '../contracts/plugin';
import { agentCommandsPagePart } from './agent-commands/page/start';
import { agentLinesPagePart } from './agent-lines/page/start';
import { appUpdatePagePart } from './app-update/page/start';
import { audioPickerPagePart } from './audio-picker/page/start';
import { agentSkillsPagePart } from './agent-skills/page/start';
import { contextSourcesPagePart } from './context-sources/page/start';
import { contributionsPagePart } from './contributions/page/start';
import { liveViewPagePart } from './live-view/page/start';
import { permissionReviewPagePart } from './permission-review/page/start';
import { agentStripPagePart } from './agent-strip/page/start';
import { agentsPagePart } from './agents/page/start';
import { autoCompactPagePart } from './auto-compact/page/start';
import { autoRetroPagePart } from './auto-retro/page/start';
import { backlogPagePart } from './backlog/page/start';
import { buildsPagePart } from './builds/page/start';
import { chatPagePart } from './chat/page/start';
import { chatroomPagePart } from './chatroom/page/start';
import { demoPagePart } from './demo/page/start';
import { docsPagePart } from './docs/page/start';
import { docsSessionTabPagePart } from './docs-session-tab/page/start';
import { explainPagePart } from './explain/page/start';
import { factoryPagePart } from './factory/page/start';
import { formsPagePart } from './forms/page/start';
import { galleryPagePart } from './gallery/page/start';
import { keysPagePart } from './keys/page/start';
import { labelsPagePart } from './labels/page/start';
import { markdownBlocksPagePart } from './markdown-blocks/page/start';
import { notesPagePart } from './notes/page/start';
import { practicePagePart } from './practice/page/start';
import { primerPagePart } from './primer/page/start';
import { schedulingPagePart } from './scheduling/page/start';
import { scopedAgentsPagePart } from './scoped-agents/page/start';
import { sessionLogPagePart } from './session-log/page/start';
import { sessionStashPagePart } from './session-stash/page/start';
import { sessionsPagePart } from './sessions/page/start';
import { settingsPagePart } from './settings/page/start';
import { systemStatsPagePart } from './system-stats/page/start';
import { unityPoolPagePart } from './unity-pool/page/start';
import { managersPagePart } from './managers/page/start';
import { mailboxPagePart } from './mailbox/page/start';
import { usagePagePart } from './usage/page/start';
import { usageTabLinePagePart } from './usage-tab-line/page/start';
import { terminalPagePart } from './terminal/page/start';
import { visualPagePart } from './visual/page/start';
import { workPagePart } from './work/page/start';
import { workBoardPagePart } from './work-board/page/start';
import { workInboxPagePart } from './work-inbox/page/start';
import { workflowPagePart } from './workflow/page/start';

// Every built-in plugin's page part, looked up by id. The page does not start
// them in this order: it starts them in `dependencyOrder` over the served
// manifests (`pagePartIds`), which follow `builtInManifests`.
export const pageParts: readonly PagePart[] = [
  keysPagePart,
  markdownBlocksPagePart,
  explainPagePart,
  sessionsPagePart,
  contributionsPagePart,
  sessionStashPagePart,
  sessionLogPagePart,
  chatPagePart,
  formsPagePart,
  primerPagePart,
  audioPickerPagePart,
  agentCommandsPagePart,
  agentsPagePart,
  autoCompactPagePart,
  agentLinesPagePart,
  workflowPagePart,
  unityPoolPagePart,
  managersPagePart,
  mailboxPagePart,
  buildsPagePart,
  systemStatsPagePart,
  autoRetroPagePart,
  agentStripPagePart,
  agentSkillsPagePart,
  contextSourcesPagePart,
  permissionReviewPagePart,
  liveViewPagePart,
  docsPagePart,
  docsSessionTabPagePart,
  galleryPagePart,
  settingsPagePart,
  scopedAgentsPagePart,
  backlogPagePart,
  factoryPagePart,
  labelsPagePart,
  workPagePart,
  workInboxPagePart,
  workBoardPagePart,
  practicePagePart,
  schedulingPagePart,
  chatroomPagePart,
  notesPagePart,
  usagePagePart,
  usageTabLinePagePart,
  visualPagePart,
  terminalPagePart,
  demoPagePart,
  appUpdatePagePart,
];
