import type { HarnessProfile, ModelTierName } from '../../contracts/agent';
import { definePlugin } from '../../shared/define-plugin';

// Each profile names a Claude config folder; a leading `~/` means the home
// folder.
export const DEFAULT_PROFILES: HarnessProfile[] = [
  { name: 'work', configDir: '~/.claude' },
  { name: 'personal', configDir: '~/.claude-personal' },
];

// Model strength tiers, weakest first. Each tier holds one auto-compact window
// and one restart size.
export const MODEL_TIERS = [
  'weakest',
  'weak',
  'strong',
  'strongest',
] as const satisfies readonly ModelTierName[];
export type ModelTier = ModelTierName;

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

export interface RestartSizeSettings {
  tiers: Readonly<Record<ModelTier, number>>;
  unplaced: number;
}

export const DEFAULT_RESTART_SIZES: RestartSizeSettings = {
  tiers: {
    weakest: 100_000,
    weak: 150_000,
    strong: 200_000,
    strongest: 200_000,
  },
  unplaced: 150_000,
};

// The Claude Code harness: the adapter that runs agent sessions on the `claude`
// CLI, registered in the core's harness registry. Main only: it has no surface,
// no commands and no layout, and reads only services. It depends on sessions,
// whose sessions it serves the `permission_prompt` tool. Its `command` setting
// names the `claude` program, empty to look it up; its `profiles` setting is
// the harness's profiles; its `askModel` setting is the model `ask` runs on,
// empty for the CLI's default; its `compactWindows` setting is the auto-compact
// window each session's main conversation gets by its model's tier; its
// `restartSizes` setting is the context at which a session restarts as a fresh
// conversation, by the same tiers.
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
    restartSizes: DEFAULT_RESTART_SIZES,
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
        'The auto-compact window, in tokens, of a session on a weakest-tier model (Haiku by default). Applies to sessions started after the change.',
    },
    'compactWindows.tiers.weak': {
      label: 'Compact window: weak tier',
      description:
        'The auto-compact window, in tokens, of a session on a weak-tier model (Sonnet by default). Applies to sessions started after the change.',
    },
    'compactWindows.tiers.strong': {
      label: 'Compact window: strong tier',
      description:
        'The auto-compact window, in tokens, of a session on a strong-tier model (Opus by default). Applies to sessions started after the change.',
    },
    'compactWindows.tiers.strongest': {
      label: 'Compact window: strongest tier',
      description:
        'The auto-compact window, in tokens, of a session on a strongest-tier model (Fable by default). Applies to sessions started after the change.',
    },
    'compactWindows.unplaced': {
      label: 'Compact window: unplaced model',
      description:
        'The auto-compact window, in tokens, of a session on a model no family rule places in a tier. Applies to sessions started after the change.',
    },
    'compactWindows.families': {
      label: 'Model family tiers',
      description:
        'Which tier a model is in: the first rule whose match the model name holds (any case) gives its tier, one of weakest, weak, strong or strongest. A compact window takes a change at the next session start, a restart size at the next check.',
    },
    'restartSizes.tiers.weakest': {
      label: 'Restart size: weakest tier',
      description:
        "The context, in tokens, at which a session on a weakest-tier model (Haiku by default) restarts as a fresh conversation. Read at each check. It must be under the same tier's compact window. Acts only on the sessions own-restart.workers and own-restart.managers cover.",
    },
    'restartSizes.tiers.weak': {
      label: 'Restart size: weak tier',
      description:
        "The context, in tokens, at which a session on a weak-tier model (Sonnet by default) restarts as a fresh conversation. Read at each check. It must be under the same tier's compact window. Acts only on the sessions own-restart.workers and own-restart.managers cover.",
    },
    'restartSizes.tiers.strong': {
      label: 'Restart size: strong tier',
      description:
        "The context, in tokens, at which a session on a strong-tier model (Opus by default) restarts as a fresh conversation. Read at each check. It must be under the same tier's compact window. Acts only on the sessions own-restart.workers and own-restart.managers cover.",
    },
    'restartSizes.tiers.strongest': {
      label: 'Restart size: strongest tier',
      description:
        "The context, in tokens, at which a session on a strongest-tier model (Fable by default) restarts as a fresh conversation. Read at each check. It must be under the same tier's compact window. Acts only on the sessions own-restart.workers and own-restart.managers cover.",
    },
    'restartSizes.unplaced': {
      label: 'Restart size: unplaced model',
      description:
        'The context, in tokens, at which a session on a model no family rule places in a tier restarts as a fresh conversation. Read at each check. It must be under the compact window of an unplaced model. Acts only on the sessions own-restart.workers and own-restart.managers cover.',
    },
  },
  designDocs: [
    'docs/features/agent-harnesses/design.md',
    'docs/features/agent-chat/design.md',
  ],
  themeTokens: {},
});
