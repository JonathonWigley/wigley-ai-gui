import { definePlugin } from '../../shared/define-plugin';

export const waitsManifest = definePlugin({
  id: 'waits',
  label: 'Background waits',
  description:
    'Stops a command that can never finish and tells its session why.',
  demoSkip: 'It has no view of its own: a stop shows as a message in the chat.',
  dependsOn: {
    main: ['chat', 'mailbox'],
    page: [],
  },
  reads: { main: [], page: [] },
  commands: {},
  scopes: {},
  settings: {},
  settingInfo: {},
  designDocs: ['docs/features/background-waits/design.md'],
  themeTokens: {},
});
