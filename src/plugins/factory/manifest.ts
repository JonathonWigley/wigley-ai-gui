import { definePlugin } from '../../shared/define-plugin';
import { strategyControlKind } from '../contributions/contract';

// Factory mode: the week's scheduled tasks, the findings of each factory the
// picked plugin's report names, the user's decision on each, and one apply
// session that carries them out. `strategy` names the factory strategy whose
// report Factory shows, `''` picking the only one installed; `layout` names
// the layout Factory draws with. Main reads scheduling's slot with no start
// order; the page runs sessions' `selectRow` to open a run's session. Every
// key-driven page command takes no argument: `review` walks the cursor task,
// and `reviewTask` the task its arg names, from a row's Review button.
// `selectTask` and `selectFinding` are the clicks on a task row and a
// mini-list item.
export const factoryManifest = definePlugin({
  id: 'factory',
  label: 'Factory',
  description:
    "Your scheduled factories' week: which ran, what they found, and the findings waiting on a decision.",
  dependsOn: {
    main: ['chat', 'sessions', 'contributions'],
    page: ['docs'],
  },
  reads: { main: ['scheduling'], page: ['sessions'] },
  commands: {
    refresh: {
      label: 'run the factory report again',
      group: 'report',
      runsIn: 'main',
    },
    decide: {
      label: 'save a decision on a finding',
      group: 'decisions',
      runsIn: 'main',
      arg: {
        factory: 'string',
        slug: 'string',
        decision: 'string',
        reason: 'string',
      },
    },
    undecide: {
      label: "clear a finding's decision",
      group: 'decisions',
      runsIn: 'main',
      arg: { factory: 'string', slug: 'string' },
    },
    apply: {
      label: 'apply every decision in one session',
      group: 'decisions',
      runsIn: 'main',
    },
    open: { label: 'factory', group: 'modes', runsIn: 'page' },
    openReport: {
      label: "open the factory's report in Docs",
      group: 'report',
      runsIn: 'page',
      arg: { factory: 'string' },
    },
    openSession: {
      label: "open the run's session",
      group: 'report',
      runsIn: 'page',
      arg: { rowId: 'string' },
    },
    down: { label: 'move down', group: 'list', runsIn: 'page' },
    up: { label: 'move up', group: 'list', runsIn: 'page' },
    top: { label: 'go to the top', group: 'list', runsIn: 'page' },
    bottom: { label: 'go to the bottom', group: 'list', runsIn: 'page' },
    lineDown: { label: 'scroll down a line', group: 'scroll', runsIn: 'page' },
    lineUp: { label: 'scroll up a line', group: 'scroll', runsIn: 'page' },
    halfPageDown: {
      label: 'scroll down half a page',
      group: 'scroll',
      runsIn: 'page',
    },
    halfPageUp: {
      label: 'scroll up half a page',
      group: 'scroll',
      runsIn: 'page',
    },
    review: {
      label: "review the task's findings",
      group: 'walk',
      runsIn: 'page',
    },
    reviewTask: {
      label: "review a task's findings",
      group: 'walk',
      runsIn: 'page',
      arg: { taskId: 'string' },
    },
    back: { label: 'back', group: 'walk', runsIn: 'page' },
    nextFinding: { label: 'next finding', group: 'walk', runsIn: 'page' },
    prevFinding: { label: 'previous finding', group: 'walk', runsIn: 'page' },
    nextTask: { label: 'next task', group: 'walk', runsIn: 'page' },
    focusList: {
      label: 'focus the findings list',
      group: 'walk',
      runsIn: 'page',
    },
    focusCard: { label: 'focus the card', group: 'walk', runsIn: 'page' },
    approve: {
      label: 'approve, or keep the rule',
      group: 'decisions',
      runsIn: 'page',
    },
    reject: {
      label: 'reject, or discard the rule',
      group: 'decisions',
      runsIn: 'page',
    },
    keep: {
      label: 'keep watching, or later',
      group: 'decisions',
      runsIn: 'page',
    },
    replace: { label: 'replace the rule', group: 'decisions', runsIn: 'page' },
    reason: { label: 'type a reason', group: 'decisions', runsIn: 'page' },
    confirmApply: {
      label: 'apply the decisions',
      group: 'decisions',
      runsIn: 'page',
    },
    rescan: { label: 'refresh', group: 'report', runsIn: 'page' },
    showReport: { label: 'report', group: 'report', runsIn: 'page' },
    showSession: { label: 'session', group: 'report', runsIn: 'page' },
    boxAccept: { label: 'save the reason', group: 'box', runsIn: 'page' },
    boxCancel: { label: 'cancel', group: 'box', runsIn: 'page' },
    selectTask: {
      label: 'select a task',
      group: 'list',
      runsIn: 'page',
      arg: 'string',
    },
    selectFinding: {
      label: 'select a finding',
      group: 'walk',
      runsIn: 'page',
      arg: 'string',
    },
  },
  scopes: {
    overview: 'In the factory overview',
    walk: "In a factory task's walk",
    summary: "In a factory task's summary",
    sheet: 'In the factory apply sheet',
    confirm: 'In the factory apply confirm sheet',
    box: 'In the factory reason box',
  },
  settings: {
    strategy: '',
    layout: 'default',
  },
  settingControls: {
    strategy: strategyControlKind('factory'),
    layout: 'layout',
  },
  settingInfo: {
    strategy: {
      label: 'Factory plugin',
      description:
        'The plugin whose factory report the Factory tab shows. Automatic picks the only one installed.',
    },
    layout: {
      label: 'Layout',
      description:
        "The Factory layout: a folder name in factory's layouts folder, or default.",
    },
  },
  designDocs: ['docs/features/factory/design.md'],
  themeTokens: {},
});
