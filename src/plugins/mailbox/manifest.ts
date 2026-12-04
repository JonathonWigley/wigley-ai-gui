import { definePlugin } from '../../shared/define-plugin';

// The mailbox: one addressed send for every message an agent or the app sends
// a session, kept in day files in its plugin data and delivered by kind. Main
// names `sessions` for the rows, titles and tools, and `chat` for the
// transport into each session's agent, and reads `managers` for the reporting
// lines (`managers.state`).
export const mailboxManifest = definePlugin({
  id: 'mailbox',
  label: 'Mailbox',
  description:
    'One addressed send for every message an agent or the app sends a session: kept on disk, labelled with its sender, delivered by kind.',
  dependsOn: { main: ['sessions', 'chat'], page: [] },
  reads: { main: ['managers'], page: [] },
  commands: {},
  scopes: {},
  settings: { bodyCap: 32000, sendsPerMinute: 10, keepDays: 30 },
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
  },
  themeTokens: {},
});
