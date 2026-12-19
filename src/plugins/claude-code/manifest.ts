import type { HarnessProfile } from '../../contracts/agent';
import { definePlugin } from '../../shared/define-plugin';

// Each profile names a Claude config folder; a leading `~/` means the home
// folder.
export const DEFAULT_PROFILES: HarnessProfile[] = [
  { name: 'work', configDir: '~/.claude' },
  { name: 'personal', configDir: '~/.claude-personal' },
];

// Model strength tiers, weakest first. Each tier holds one auto-compact window.
export const MODEL_TIERS = ['weakest', 'weak', 'strong', 'strongest'] as const;
export type ModelTier = (typeof MODEL_TIERS)[number];

// Places every model whose name holds `match`, in any case, in `tier`.
export interface FamilyRule {
  match: string;
  tier: string;
}

// The `compactWindows` setting: the window of each tier, the window of a model
// no source places, and the family rules that place models.
export interface CompactWindowSettings {
  tiers: Readonly<Record<ModelTier, number>>;
  unplaced: number;
  families: readonly FamilyRule[];
}

// The auto-compact window of each model strength tier, and the family rules
// that place a model in one by its name.
export const DEFAULT_COMPACT_WINDOWS: CompactWindowSettings = {
  tiers: {
    weakest: 150_000,
    weak: 200_000,
    strong: 300_000,
    strongest: 300_000,
  },
  unplaced: 200_000,
  families: [
    { match: 'haiku', tier: 'weakest' },
    { match: 'sonnet', tier: 'weak' },
    { match: 'opus', tier: 'strong' },
    { match: 'fable', tier: 'strongest' },
  ],
};

// The Claude Code harness: the adapter that runs agent sessions on the `claude`
// CLI, registered in the core's harness registry. Main only: it has no surface,
// no commands and no layout, and reads only services. It depends on sessions,
// whose sessions it serves the `permission_prompt` tool. Its `command` setting
// names the `claude` program, empty to look it up; its `profiles` setting is
// the harness's profiles; its `askModel` setting is the model `ask` runs on,
// empty for the CLI's default; its `compactWindows` setting is the auto-compact
// window each session's main conversation gets by its model's tier.
export const claudeCodeManifest = definePlugin({
  id: 'claude-code',
  label: 'Claude Code',
  description: 'Runs agent sessions on the Claude Code CLI.',
  demoSkip: 'It runs every real session; the real-session step shows it.',
  dependsOn: { main: ['sessions'], page: [] },
  reads: { main: [], page: [] },
  commands: {},
  scopes: {},
  settings: {
    command: '',
    profiles: DEFAULT_PROFILES,
    askModel: 'sonnet',
    compactWindows: DEFAULT_COMPACT_WINDOWS,
  },
  settingInfo: {
    command: {
      label: 'Claude command',
      description:
        'The claude program sessions run: a program name or a path; ~ is the home folder. Empty, the app looks for claude on PATH, then in ~/.local/bin. Applies to the next session.',
    },
    profiles: {
      label: 'Profiles',
      description:
        'The Claude Code profiles a new session can start in: a name and its config folder each. A name another harness already has is left out.',
    },
    askModel: {
      label: 'Ask model',
      description:
        "The model one-shot asks run on, such as the permission review: a Claude model alias or full name. Empty, the ask runs on Claude Code's default model. Applies to the next ask.",
    },
    'compactWindows.tiers.weakest': {
      label: 'Compact window: weakest tier',
      description:
        'The auto-compact window, in tokens, of a session on a weakest-tier model (Haiku by default). At least 100000. Applies to sessions started after the change.',
    },
    'compactWindows.tiers.weak': {
      label: 'Compact window: weak tier',
      description:
        'The auto-compact window, in tokens, of a session on a weak-tier model (Sonnet by default). At least 100000. Applies to sessions started after the change.',
    },
    'compactWindows.tiers.strong': {
      label: 'Compact window: strong tier',
      description:
        'The auto-compact window, in tokens, of a session on a strong-tier model (Opus by default). At least 100000. Applies to sessions started after the change.',
    },
    'compactWindows.tiers.strongest': {
      label: 'Compact window: strongest tier',
      description:
        'The auto-compact window, in tokens, of a session on a strongest-tier model (Fable by default). At least 100000. Applies to sessions started after the change.',
    },
    'compactWindows.unplaced': {
      label: 'Compact window: unplaced model',
      description:
        'The auto-compact window, in tokens, of a session on a model no family rule places in a tier. Applies to sessions started after the change.',
    },
    'compactWindows.families': {
      label: 'Model family tiers',
      description:
        'Which tier a model is in: the first rule whose match the model name holds (any case) gives its tier, one of weakest, weak, strong or strongest. Applies to sessions started after the change.',
    },
  },
  themeTokens: {},
});
