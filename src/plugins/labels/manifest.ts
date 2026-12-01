import { definePlugin } from '../../shared/define-plugin';
import { strategyControlKind } from '../contributions/contract';

// Labels mode: a plugin's doc-trial grader examples, labelled by key one
// criterion at a time, through the script the plugin's `labels` section names.
// `strategy` names the labels strategy whose script Labels runs, `''` picking
// the only one installed; `layout` names the layout Labels draws with.
// `refresh` reads the criteria again and writes nothing; the writes are channel
// calls only the page makes, so no session can write a label through a command.
export const labelsManifest = definePlugin({
  id: 'labels',
  label: 'Labels',
  description:
    'Adds Labels mode: label doc-trial grader examples by key, criterion by criterion.',
  dependsOn: { main: ['contributions'], page: [] },
  reads: { main: [], page: [] },
  commands: {
    refresh: { label: 'read the labels again', group: 'list', runsIn: 'main' },
  },
  scopes: {},
  settings: { strategy: '', layout: 'default' },
  settingControls: {
    strategy: strategyControlKind('labels'),
    layout: 'layout',
  },
  settingInfo: {
    strategy: {
      label: 'Labels plugin',
      description:
        'The plugin whose doc-trial script Labels runs. Automatic picks the only one installed.',
    },
    layout: {
      label: 'Layout',
      description:
        "The Labels layout: a folder name in labels' layouts folder, or default.",
    },
  },
  themeTokens: {},
});
