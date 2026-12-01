import { definePlugin } from '../../shared/define-plugin';

// The `explain-lens`, `explain-compare`, `explain-walk` and `explain-tour`
// fenced blocks: each body is JSON an agent writes, read into a checked model
// and drawn as a decision lens, proposal compare, mechanism walkthrough or
// change tour.
export const explainManifest = definePlugin({
  id: 'explain',
  label: 'Explain',
  description:
    'Draws the decision lens, proposal compare, mechanism walkthrough and change tour blocks agents write.',
  dependsOn: { main: [], page: [] },
  reads: { main: [], page: [] },
  commands: {},
  scopes: {},
  settings: {},
  settingInfo: {},
  themeTokens: {},
});
