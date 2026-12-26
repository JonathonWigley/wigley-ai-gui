import { definePlugin } from '../../shared/define-plugin';

// The mailbox: one addressed send for every message an agent or the app sends
// a session, kept in day files in its plugin data and delivered by kind. Main
// names `sessions` for the rows, titles and tools, and `chat` for the
// transport into each session's agent, and reads `managers` for the reporting
// lines (`managers.everyRow`) and `checks` for the worker facts a stop event
// carries. The page draws each session's Messages section
// through chat's side parts and the `layout` setting's mailbox layout, and
// names `sessions` for the titles and the row a sender click opens; main's
// views carry the reporting lines. `toggleMessage` and `showAllMessages` act
// on their run's target, else the focused pane's session.
export const mailboxManifest = definePlugin({
  id: 'mailbox',
  label: 'Mailbox',
  description:
    'One addressed send for every message an agent or the app sends a session: kept on disk, labelled with its sender, delivered by kind.',
  dependsOn: { main: ['sessions', 'chat'], page: ['chat', 'sessions'] },
  reads: { main: ['managers', 'checks'], page: [] },
  commands: {
    toggleMessage: {
      label: 'open or close a message',
      group: 'messages',
      runsIn: 'page',
      arg: 'number',
      targets: true,
    },
    showAllMessages: {
      label: 'show every held message',
      group: 'messages',
      runsIn: 'page',
      targets: true,
    },
  },
  scopes: {},
  settings: {
    bodyCap: 32000,
    sendsPerMinute: 10,
    keepDays: 30,
    layout: 'default',
  },
  settingControls: { layout: 'layout' },
  settingInfo: {
    bodyCap: {
      label: 'Message length cap',
      description:
        'The most characters one message may hold; a longer one is refused and the agent puts the content in a file.',
    },
    sendsPerMinute: {
      label: 'Messages per minute',
      description:
        'The most messages one agent may send in a minute; more are refused.',
    },
    keepDays: {
      label: 'Days kept',
      description:
        'How many days of messages and receipts stay on disk; a day that still holds a message owed to an open session is kept.',
    },
    layout: {
      label: 'Layout',
      description:
        "The mailbox layout the session hub's Messages section draws in: a folder name in mailbox's layouts folder, or default.",
    },
  },
  designDocs: ['docs/features/mailbox/design.md'],
  themeTokens: {},
});
