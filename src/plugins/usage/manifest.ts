import { definePlugin } from '../../shared/define-plugin';

export interface SpendLineSetting {
  label: string;
  command: string;
  args: string[];
  enabled?: boolean;
  minIntervalMinutes?: number;
}

// Plan usage and session usage, always on screen: main polls every profile's
// plan windows through each registered harness and folds in the live rows
// and usage events chat forwards; the page draws the status-bar plan line, each
// session's context line above its Chat box (a chat composer part), its spend in
// its Chat status line (a chat status part) and the right-bar details through
// the `layout` setting's usage layout, and exports the whole session line as a
// part for a tab bar (usage-tab-line).
// `pollIntervalSeconds` is how often each profile is polled, at least 60; each
// `spendLines` entry names a command whose spend report the details show.
export const usageManifest = definePlugin({
  id: 'usage',
  label: 'Usage',
  description:
    "Shows plan usage in the status bar, and each session's context and spend.",
  dependsOn: { main: ['chat', 'sessions'], page: ['chat', 'sessions'] },
  reads: { main: [], page: [] },
  commands: {
    toggleDetails: {
      label: 'hide or show usage details',
      group: 'view',
      runsIn: 'page',
    },
    refreshSpendLines: {
      label: 'read the extra spend lines that are due',
      group: 'view',
      runsIn: 'main',
    },
  },
  scopes: {},
  settings: {
    pollIntervalSeconds: 300,
    spendLines: [] as SpendLineSetting[],
    layout: 'default',
  },
  settingControls: { layout: 'layout' },
  settingInfo: {
    pollIntervalSeconds: {
      label: 'Plan usage poll',
      description:
        "How often each profile's plan usage is read, in seconds; at least 60. A change moves the next read.",
    },
    spendLines: {
      label: 'Extra spend lines',
      description:
        'Spend shown after the profiles in the usage details, one card per entry: { label, command, args, enabled, minIntervalMinutes }. The command prints a spend report as JSON and runs at most once per minIntervalMinutes (default 15); enabled: false hides the card.',
    },
    layout: {
      label: 'Usage layout',
      description:
        "The layout that draws the status-bar plan line, each session's usage line and the usage details: a folder in the layouts/usage folder, or default.",
    },
  },
  designDocs: ['docs/features/usage/design.md'],
  themeTokens: {},
});
