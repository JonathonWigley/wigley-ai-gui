import { definePlugin } from '../../shared/define-plugin';
import { strategyControlKind } from '../contributions/contract';

// Factory mode: the week's scheduled tasks, the findings of each factory the
// picked plugin's report names, the user's decision on each, and one apply
// session that carries them out. `strategy` names the factory strategy whose
// report Factory shows, `''` picking the only one installed; `layout` names
// the layout Factory draws with. Main reads scheduling's slot with no start
// order; the page runs sessions' `selectRow` to open a run's session.
export const factoryManifest = definePlugin({
  id: 'factory',
  label: 'Factory',
  description:
    "Your scheduled factories' week: which ran, what they found, and the findings waiting on you.",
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
  },
  scopes: {},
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
  themeTokens: {},
});
