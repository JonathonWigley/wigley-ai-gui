import { definePlugin } from '../../shared/define-plugin';

// The agent strip above every Chat tab's composer box: the page draws one box per subagent and task of the session's
// roster, read from agents' `agents.rosters` slot, as a chat composer part whose stop takes the entry cursor, through the
// `layout` setting's agent-strip layout. It names `sessions` for `cutToTitleLimit`, which cuts each box's title, and
// `chat` for its composer part and its self-test's launch.
export const agentStripManifest = definePlugin({
  id: 'agent-strip',
  label: 'Agent strip',
  description:
    'Shows a box for each subagent and task above the Chat composer.',
  dependsOn: {
    main: ['chat', 'sessions'],
    page: ['chat', 'sessions'],
  },
  reads: { main: [], page: ['agents'] },
  commands: {
    prevBox: { label: 'previous box', group: 'agent strip', runsIn: 'page' },
    nextBox: { label: 'next box', group: 'agent strip', runsIn: 'page' },
    leave: {
      label: 'back to the entries',
      group: 'agent strip',
      runsIn: 'page',
    },
    focusBox: {
      label: 'type a message',
      group: 'agent strip',
      runsIn: 'page',
    },
    appendBox: {
      label: 'type after the message',
      group: 'agent strip',
      runsIn: 'page',
    },
    toggleBox: {
      label: 'open or close the box',
      group: 'agent strip',
      runsIn: 'page',
    },
    lineDown: {
      label: 'scroll the tool list a line down',
      group: 'agent strip',
      runsIn: 'page',
    },
    lineUp: {
      label: 'scroll the tool list a line up',
      group: 'agent strip',
      runsIn: 'page',
    },
    halfPageDown: {
      label: 'scroll the tool list half a page down',
      group: 'agent strip',
      runsIn: 'page',
    },
    halfPageUp: {
      label: 'scroll the tool list half a page up',
      group: 'agent strip',
      runsIn: 'page',
    },
    toggleBoxAt: {
      label: 'open or close the named box',
      group: 'agent strip',
      runsIn: 'page',
      arg: { sessionId: 'string', key: 'string' },
    },
  },
  scopes: { strip: 'In the agent strip' },
  settings: { layout: 'default' },
  settingControls: { layout: 'layout' },
  settingInfo: {
    layout: {
      label: 'Layout',
      description:
        "The agent-strip layout the boxes above the Chat composer draw in: a folder name in agent-strip's layouts folder, or default.",
    },
  },
  designDocs: ['docs/features/chat-bar/design.md'],
  themeTokens: {},
});
