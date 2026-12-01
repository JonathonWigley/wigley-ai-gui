import { definePlugin } from '../../shared/define-plugin';
import { strategyControlKind } from '../contributions/contract';

// Labels mode: a plugin's doc-trial grader examples, labelled by key one
// criterion at a time, through the script the plugin's `labels` section names.
// `strategy` names the labels strategy whose script Labels runs, `''` picking
// the only one installed.
export const labelsManifest = definePlugin({
  id: 'labels',
  label: 'Labels',
  description:
    'Adds Labels mode: label doc-trial grader examples by key, criterion by criterion.',
  dependsOn: { main: ['contributions'], page: [] },
  reads: { main: [], page: [] },
  commands: {},
  scopes: {},
  settings: { strategy: '' },
  settingControls: { strategy: strategyControlKind('labels') },
  settingInfo: {
    strategy: {
      label: 'Labels plugin',
      description:
        'The plugin whose doc-trial script Labels runs. Automatic picks the only one installed.',
    },
  },
  themeTokens: {},
});
