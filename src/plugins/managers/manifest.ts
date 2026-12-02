import { definePlugin } from '../../shared/define-plugin';

// Manager sessions: a row tagged as a manager holds worker rows, linked when the manager starts them with
// `start_session` or attached by hand, and a worker's forms go to its manager first through sessions' presenter
// route. Its main part keeps the roles and links in `managers.json` and the `managers.state` slot, and ends a link
// at the close of either row. It names `sessions` for the rows, their close and the presenter route, and `chat` for
// the launch and close events and the end of chat's restore.
export const managersManifest = definePlugin({
  id: 'managers',
  label: 'Managers',
  description:
    "Manager sessions: each holds worker sessions, and a worker's forms go to its manager first.",
  dependsOn: { main: ['sessions', 'chat'], page: [] },
  reads: { main: [], page: [] },
  commands: {},
  scopes: {},
  settings: {},
  settingInfo: {},
  themeTokens: {},
});
