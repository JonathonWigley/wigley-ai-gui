import { definePlugin } from '../../shared/define-plugin';

// A session's check runs and git facts: main reads the `checks` section of every installed plugin's `auri.json`
// through `contributions`, records each live Bash call of a session (its subagents' included) that matches a check
// command, with its kind, root and the root's content id, from chat's agent events and entries, and joins the roots a
// session may change: its own folder's clone from chat's `sessionOpened`, each written file's and each run's. It
// answers `factsOf` with each root's branch, base, diff, deleted and skipped tests and commits, and each required
// check kind's state, and forgets a session on `sessions.closed`, `sessions.ended`, `chat.sessionClosed` and
// `chat.sessionCleared`, after which a cleared session's folder joins again.
export const checksManifest = definePlugin({
  id: 'checks',
  label: 'Checks',
  description:
    "Reads which checks a session ran and what its work changed, for a manager's view of its workers.",
  demoSkip:
    'It has no view of its own: managers read its facts on each worker stop.',
  dependsOn: {
    main: ['sessions', 'chat', 'contributions'],
    page: [],
  },
  reads: { main: [], page: [] },
  commands: {},
  scopes: {},
  settings: {},
  settingInfo: {},
  themeTokens: {},
});
