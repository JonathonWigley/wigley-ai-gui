import { definePlugin } from '../../shared/define-plugin';

export const ownRestartManifest = definePlugin({
  id: 'own-restart',
  label: 'Own restart',
  description:
    'Restarts a long session as a fresh conversation in the same row, with what it needs carried over.',
  dependsOn: {
    main: ['chat', 'sessions', 'forms', 'workflow', 'board'],
    page: [],
  },
  reads: { main: ['auto-compact', 'managers'], page: [] },
  commands: {},
  scopes: {},
  settings: { on: false },
  settingInfo: {
    on: {
      label: 'Restart long sessions',
      description:
        'A long session goes on as a fresh conversation in the same row, with what it needs carried over. Needs the carry-over program.',
    },
  },
  themeTokens: {},
  demoSkip:
    'A demo session is never saved, so it never restarts; the chat preview shows the restart line.',
});
