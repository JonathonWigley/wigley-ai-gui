import { definePlugin } from '../../shared/define-plugin';
import { LIST_PICKER_COMMANDS } from '../../shared/list-picker-commands';

// Key hints over the merged keymap: which-key while a sequence is pending,
// the help overlay listing every key, the leader search over every leader
// action in force, and the title bar's Keys button, each
// surface drawn through the `layout` setting's keys layout, and the placement
// check over the anchors the core holds. Its main part only registers that layout
// contract, and it names no other plugin.
// `whichKeyDelayMs` is how long a pending sequence waits before the panel
// opens; `whichKeyTimeoutMs`, when set, ends a sequence the panel has shown
// that long, and `null` lets it wait for the next key or Esc. `showHints`
// off asks the core to hide every anchored hint, and with this plugin stopped
// or disabled hints show.
export const keysManifest = definePlugin({
  id: 'keys',
  label: 'Keys',
  description:
    'Shows key hints: which-key while a key sequence waits, the help overlay of every key, and a search over every leader action.',
  dependsOn: { main: [], page: [] },
  reads: { main: [], page: [] },
  commands: {
    toggleHelp: { label: 'help', group: 'help', runsIn: 'page' },
    closeHelp: { label: 'close help', group: 'help', runsIn: 'page' },
    lineDown: { label: 'scroll a line down', group: 'help', runsIn: 'page' },
    lineUp: { label: 'scroll a line up', group: 'help', runsIn: 'page' },
    halfPageDown: {
      label: 'scroll half a page down',
      group: 'help',
      runsIn: 'page',
    },
    halfPageUp: {
      label: 'scroll half a page up',
      group: 'help',
      runsIn: 'page',
    },
    scrollTop: { label: 'scroll to the top', group: 'help', runsIn: 'page' },
    scrollEnd: { label: 'scroll to the end', group: 'help', runsIn: 'page' },
    searchLeader: {
      label: 'search leader actions',
      group: 'help',
      runsIn: 'page',
    },
    ...LIST_PICKER_COMMANDS,
  },
  scopes: { help: 'In help', picker: 'In the leader search' },
  settings: {
    whichKeyDelayMs: 200,
    whichKeyTimeoutMs: null as number | null,
    showHints: true,
    layout: 'default',
  },
  optionalSettings: { whichKeyTimeoutMs: 'number' },
  settingControls: { layout: 'layout' },
  settingInfo: {
    whichKeyDelayMs: {
      label: 'Which-key delay',
      description:
        'How long a pending key sequence waits before the which-key panel opens, in milliseconds.',
    },
    whichKeyTimeoutMs: {
      label: 'Which-key timeout',
      description:
        'How long the which-key panel waits before ending the sequence, in milliseconds; empty waits for a key.',
    },
    showHints: {
      label: 'Key hints',
      description:
        'Show each key beside the control or row it acts on. Which-key and the Keys dialog list every key either way.',
    },
    layout: {
      label: 'Keys layout',
      description:
        'The layout that draws help, which-key and the Keys button: a folder in the layouts/keys folder, or default.',
    },
  },
  designDocs: [
    'docs/features/key-hints/design.md',
    'docs/features/leader-keys/design.md',
  ],
  themeTokens: {
    'which-key-command': { kind: 'color', default: 'var(--wg-fg-secondary)' },
    'which-key-prefix': { kind: 'color', default: 'var(--wg-accent)' },
  },
});
