import { definePlugin } from '../../shared/define-plugin';

export const pausesManifest = definePlugin({
  id: 'pauses',
  label: 'Pauses',
  description:
    'Tells an agent when its work was held up, for how long and why.',
  demoSkip: 'It has no view of its own: a pause shows as a note to the agent.',
  dependsOn: {
    main: ['chat', 'sessions'],
    page: [],
  },
  reads: { main: [], page: [] },
  commands: {},
  scopes: {},
  settings: {},
  settingInfo: {},
  designDocs: ['docs/features/pauses/design.md'],
  themeTokens: {},
});
