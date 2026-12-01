import { definePlugin } from '../../shared/define-plugin';

// Explanations: the `explain-lens`, `explain-compare`, `explain-walk` and
// `explain-tour` fenced blocks an agent writes, drawn wherever markdown
// renders. Each body is JSON, read into a checked model and drawn as a decision
// lens, proposal compare, mechanism walkthrough or change tour; an open block
// draws a "drawing explanation…" card, and a body at fault draws as its source
// with each error above it, each through the `layout` setting's explain
// layout. Its page part contributes the four fences. Its main part registers
// that layout contract, hands chat the session note that tells agents about
// the blocks, and answers the change tour's git reads: the tour's status
// against its local branch and each stop's lines at the stamped commit.
export const explainManifest = definePlugin({
  id: 'explain',
  label: 'Explain',
  description:
    'Draws the decision lens, proposal compare, mechanism walkthrough and change tour blocks agents write.',
  dependsOn: { main: ['chat'], page: [] },
  reads: { main: [], page: [] },
  commands: {},
  scopes: {},
  settings: { layout: 'default' },
  settingControls: { layout: 'layout' },
  settingInfo: {
    layout: {
      label: 'Explain layout',
      description:
        'The layout that draws each explanation block, its drawing card and its error view: a folder in the layouts/explain folder, or default.',
    },
  },
  themeTokens: {},
});
