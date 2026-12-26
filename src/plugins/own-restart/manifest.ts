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
  settings: { workers: false, managers: false },
  settingInfo: {
    workers: {
      label: 'Restart long worker sessions',
      description:
        'A long session that works for a manager goes on as a fresh conversation in the same row, with what it needs carried over. Needs the carry-over program.',
    },
    managers: {
      label: 'Restart long manager sessions',
      description:
        'A long manager session goes on as a fresh conversation in the same row, with what it needs carried over. Off, it is compacted. Needs the carry-over program.',
    },
  },
  designDocs: ['docs/features/own-restart/design.md'],
  themeTokens: {},
  demoSkip:
    'A demo session is never saved, so it never restarts; the chat preview shows the restart line.',
});
