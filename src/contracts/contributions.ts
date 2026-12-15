// The types of `auri.json`, the file an agent plugin carries at its root to
// bind the app's features (docs/features/feature-contributions/design.md).
// Each top-level key but `version` and `$schema` is a feature key.

// What `JSON.parse` can return.
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export type FeatureKey =
  | 'workflows'
  | 'planFormat'
  | 'retro'
  | 'backlog'
  | 'factory'
  | 'docs'
  | 'liveView'
  | 'labels'
  | 'checks';

// Every feature key, in the order problems and Settings list them.
export const FEATURE_KEYS: readonly FeatureKey[] = [
  'workflows',
  'planFormat',
  'retro',
  'backlog',
  'factory',
  'docs',
  'liveView',
  'labels',
  'checks',
];

// The tones a row's activity shows in, the members of the page kit's
// `DotStatus`.
export const ACTIVITY_TONES = [
  'idle',
  'running',
  'success',
  'warning',
  'attention',
  'error',
] as const;
export type ActivityTone = (typeof ACTIVITY_TONES)[number];

// How a row catches the eye: `raised` for a state the user may come to when
// ready, `urgent` for one blocked on the user.
export const ROW_EMPHASES = ['raised', 'urgent'] as const;
export type RowEmphasis = (typeof ROW_EMPHASES)[number];

export const STAGE_STATUSES = ['busy', 'finishing', 'ready', 'none'] as const;
export const NAMED_PREDICATES = [
  'idle',
  'busy',
  'planRead',
  'planHasTasks',
  'planOpen',
  'planStarted',
] as const;
export const ACTION_KINDS = [
  'send',
  'clearAndSend',
  'launch',
  'openPlan',
  'event',
] as const;
export const SIDE_PANE_KINDS = ['checklist', 'plan'] as const;

export interface AuriFile {
  $schema?: string;
  version: 1;
  workflows?: WorkflowDecl[];
  planFormat?: PlanFormat;
  retro?: RetroContribution;
  backlog?: BacklogContribution;
  factory?: FactoryContribution;
  docs?: DocsContribution;
  liveView?: LiveViewContribution;
  checks?: ChecksContribution;
  labels?: LabelsContribution;
}

export interface WorkflowDecl {
  id: string;
  label: string;
  badge: string;
  badgeColor?: string;
  order: number;
  claims: string[];
  flagsUnclaimedWork?: true;
  groups?: Record<string, string[]>;
  counters?: Record<string, CounterDecl>;
  fixCycles?: { counter: string } | { planCounter: string };
  sidePane: { kind: (typeof SIDE_PANE_KINDS)[number]; title: string };
  actions?: Record<string, ActionDecl>;
  stages: StageDecl[];
}

export interface StageDecl {
  id: string;
  label: string;
  step?: string;
  inStepper?: boolean;
  slot?: string;
  status: (typeof STAGE_STATUSES)[number];
  finishes?: boolean;
  reopens?: boolean;
  records?: string[];
  enter: TriggerDecl[];
  progress?: string;
  chipProgress?: string;
  detail?: string[];
  rowActivity?: ActivityDecl;
  unseenActivity?: ActivityDecl;
  actions?: string[];
  auto?: string;
  review?: ReviewDecl;
}

// A stage held for its session's reviewer while the session sits in it idle.
export interface ReviewDecl {
  // The row tag while held; its word is also the strip's.
  heldActivity: ActivityDecl;
  // The row tag and strip word while the reviewer has sent the session back.
  revisingWord: string;
  // A template of what is reviewed; `{plan.file}` and `{plan}` are allowed.
  subject?: string;
  // Action ids the reviewer may approve with, the default first.
  approve: string[];
  // How many times the reviewer may send one subject back.
  sendBacks: number;
}

export type TriggerDecl =
  | {
      skill: string;
      from?: string[];
      when?: PredicateDecl[];
      clearsPlan?: true;
      planFromArgs?: true;
    }
  | { step: string; from?: string[]; when?: PredicateDecl[] }
  | {
      event: string;
      from?: string[];
      when?: PredicateDecl[];
      clearsPlan?: true;
    }
  | { tool: string; from?: string[]; when?: PredicateDecl[] };

export type PredicateDecl =
  | (typeof NAMED_PREDICATES)[number]
  | { counterRose: string }
  | { not: PredicateDecl };

export interface CounterDecl {
  counts: string;
  resetOn: 'claim';
}

export interface ActivityDecl {
  word: string;
  tone: ActivityTone;
  emphasis?: RowEmphasis;
}

export interface ActionDecl {
  kind: (typeof ACTION_KINDS)[number];
  label: string;
  text?: string;
  event?: string;
  then?: string;
  keyOnly?: true;
  risky?: true;
  key?: string;
  available?: PredicateDecl[];
  enabled?: PredicateDecl[];
}

export interface PlanFormat {
  folder?: string;
  file?: string;
  tasksSection?: string;
  groupHeading?: { pattern: string; title: string };
  titleSuffix?: string;
  counters?: Record<
    string,
    { section?: string; heading: string; itemPrefix: string }
  >;
  taskDocs?: {
    link: 'bareMd';
    statusField: string;
    statusLines: number;
    statuses: string[];
    running: string;
  };
  verificationTask?: { lastTaskDocLacking: string };
}

// What queues a retro: a user close, a `/clear`, a manager session's compaction, or the `auto-retro.retroNow` command.
export const RETRO_TRIGGERS = [
  'close',
  'clear',
  'managerCompaction',
  'asked',
] as const;
export type RetroTrigger = (typeof RETRO_TRIGGERS)[number];

export interface RetroContribution {
  label?: string;
  command: string;
  folder: string;
  on: RetroTrigger[];
}

export interface BacklogContribution {
  label?: string;
  homes: string[];
  file: string;
  areaFolder?: string;
  assistant?: { instructions: string };
}

// `report`: the report script, relative to the plugin's root. `apply`: the
// apply session's first message, `{decisions}` once. `folder`: the apply
// session's working folder; `~` is the home folder.
export interface FactoryContribution {
  label?: string;
  report: string;
  apply: string;
  folder: string;
}

export interface DocsContribution {
  globalFolders?: {
    path: string;
    referenceFiles?: string[];
    subfolders?: string[];
    skip?: string[];
  }[];
  wikiMain?: string;
  linkPrefixes?: Record<string, string>;
}

export interface CommandPattern {
  program: string;
  words: string[];
  valueFlags?: string[];
  projectPathFlag?: string;
  projectPathVariable?: string;
}

export interface LiveViewContribution {
  open: CommandPattern[];
  close: CommandPattern[];
  probe?: { file: string; entry: string; runner: 'unityScript' };
}

// `paths` and `files` are repo-relative globs; `repo` is an origin repo name.
export interface CheckCommand extends CommandPattern {
  kind: string;
  repo?: string;
  paths?: string[];
  whole?: boolean;
}

export interface TestFiles {
  repo?: string;
  files: string[];
  skipMarkers: string[];
}

export interface ChecksContribution {
  commands: CheckCommand[];
  testFiles: TestFiles[];
}

// The `labels` section: the path, from `/` or `~`, of the doc-trial script
// Labels runs with Python.
export interface LabelsContribution {
  script: string;
}

// A declared workflow's id across plugins: `<plugin name>:<id>`.
export function qualifiedWorkflowId(pluginName: string, id: string): string {
  return `${pluginName}:${id}`;
}
