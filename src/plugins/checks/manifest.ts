import { definePlugin } from '../../shared/define-plugin';

// A session's check runs and git facts: main reads the `checks` section of every installed plugin's `auri.json`
// through `contributions`, records each live Bash call of a session (its subagents' included) that matches a check
// command, with its kind, root and the root's content id, from chat's agent events and entries, the folder the call
// started in from the `checks.bashCall` hook, and joins the roots a session may change: its own folder's clone from
// chat's `sessionOpened`, each written file's and each run's. It
// also records the commits each session's own Bash calls make, calls made while the app was closed included, kept 30
// days in its data folder. It answers `factsOf`
// with each root's branch, base, diff, deleted and skipped tests and commits, and each required check kind's state,
// and `commitsOf` with the session's commits and any named to it, each pushed, unpushed, lost or unknown, and why any
// of them could not be known. It forgets a session's
// runs and roots, never its commits, on `sessions.closed`, `sessions.ended`, `chat.sessionClosed` and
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
  designDocs: ['docs/features/worker-stop-gates/design.md'],
  themeTokens: {},
});
