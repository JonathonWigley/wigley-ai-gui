import { definePlugin } from '../../shared/define-plugin';

// The board: every live session's state, folder, branch, clone, uncommitted
// and unpushed files with the session that wrote each, claims and manager,
// and advisory claims kept in plugin data. Main names `sessions` for the rows,
// titles and projects, `chat` for each session's state and file writes,
// `workflow` for the flows and finishing stages, and `mailbox` for the
// `claim-conflict` send, and reads `unity-pool` for the clones and `managers`
// for each session's manager. It runs `decision lock-holder` to read who holds
// the ledger writer lock.
export const boardManifest = definePlugin({
  id: 'board',
  label: 'Session board',
  description:
    "Every session's live state, and advisory claims on paths, branches and named resources.",
  demoSkip:
    'It has no view of its own: agents read it with read_board, and the side bar shows the sessions.',
  dependsOn: {
    main: ['sessions', 'chat', 'workflow', 'mailbox'],
    page: [],
  },
  reads: { main: ['unity-pool', 'managers'], page: [] },
  commands: {},
  scopes: {},
  settings: { claimMinutes: 30 },
  settingInfo: {
    claimMinutes: {
      label: 'Claim length',
      description:
        'How many minutes a claim holds when the agent names no length.',
    },
  },
  designDocs: ['docs/features/board/design.md'],
  themeTokens: {},
});
