import {
  ACTION_KINDS,
  ACTIVITY_TONES,
  type JsonValue,
  NAMED_PREDICATES,
  RETRO_TRIGGERS,
  ROW_EMPHASES,
  SIDE_PANE_KINDS,
  STAGE_STATUSES,
} from '../contracts/contributions';
import { CONTRIBUTIONS_VERSION } from './agent-plugin';

const STRING = { type: 'string' };
const BOOLEAN = { type: 'boolean' };
const TRUE = { const: true };
const STRINGS = { type: 'array', items: STRING };
const STRING_MAP = { type: 'object', additionalProperties: STRING };

// An object whose `required` fields must be set and which holds no other.
function record(
  properties: { [key: string]: JsonValue },
  required: string[] = [],
): JsonValue {
  return {
    type: 'object',
    required,
    properties,
    additionalProperties: false,
  };
}

const ref = (name: string): JsonValue => ({ $ref: `#/$defs/${name}` });

const PREDICATE = {
  anyOf: [
    { enum: [...NAMED_PREDICATES] },
    record({ counterRose: STRING }, ['counterRose']),
    record({ not: ref('predicate') }, ['not']),
  ],
};

const PREDICATES = { type: 'array', items: ref('predicate') };

const GUARDS = { from: STRINGS, when: PREDICATES };

const TRIGGER = {
  anyOf: [
    record({ skill: STRING, ...GUARDS, clearsPlan: TRUE, planFromArgs: TRUE }, [
      'skill',
    ]),
    record({ step: STRING, ...GUARDS }, ['step']),
    record({ event: STRING, ...GUARDS, clearsPlan: TRUE }, ['event']),
  ],
};

const ACTIVITY = record(
  {
    word: STRING,
    tone: { enum: [...ACTIVITY_TONES] },
    emphasis: { enum: [...ROW_EMPHASES] },
  },
  ['word', 'tone'],
);

const ACTION = record(
  {
    kind: { enum: [...ACTION_KINDS] },
    label: STRING,
    text: STRING,
    event: STRING,
    // oxlint-disable-next-line unicorn/no-thenable -- `then` is a field of the `ActionDecl` contract, not a promise hook
    then: STRING,
    keyOnly: TRUE,
    risky: TRUE,
    key: STRING,
    available: PREDICATES,
    enabled: PREDICATES,
  },
  ['kind', 'label'],
);

const REVIEW = record(
  {
    heldActivity: ref('activity'),
    revisingWord: STRING,
    subject: STRING,
    approve: { ...STRINGS, minItems: 1 },
    sendBacks: { type: 'integer', minimum: 0 },
  },
  ['heldActivity', 'revisingWord', 'approve', 'sendBacks'],
);

const STAGE = record(
  {
    id: STRING,
    label: STRING,
    step: STRING,
    inStepper: BOOLEAN,
    slot: STRING,
    status: { enum: [...STAGE_STATUSES] },
    finishes: BOOLEAN,
    reopens: BOOLEAN,
    records: STRINGS,
    enter: { type: 'array', items: ref('trigger') },
    progress: STRING,
    chipProgress: STRING,
    detail: STRINGS,
    rowActivity: ref('activity'),
    unseenActivity: ref('activity'),
    actions: STRINGS,
    auto: STRING,
    review: REVIEW,
  },
  ['id', 'label', 'status', 'enter'],
);

const WORKFLOW = record(
  {
    id: STRING,
    label: STRING,
    badge: STRING,
    badgeColor: STRING,
    order: { type: 'number' },
    claims: STRINGS,
    flagsUnclaimedWork: TRUE,
    groups: { type: 'object', additionalProperties: STRINGS },
    counters: {
      type: 'object',
      additionalProperties: record(
        { counts: STRING, resetOn: { const: 'claim' } },
        ['counts', 'resetOn'],
      ),
    },
    fixCycles: {
      anyOf: [
        record({ counter: STRING }, ['counter']),
        record({ planCounter: STRING }, ['planCounter']),
      ],
    },
    sidePane: record({ kind: { enum: [...SIDE_PANE_KINDS] }, title: STRING }, [
      'kind',
      'title',
    ]),
    actions: { type: 'object', additionalProperties: ref('action') },
    stages: { type: 'array', items: ref('stage') },
  },
  ['id', 'label', 'badge', 'order', 'claims', 'sidePane', 'stages'],
);

const PLAN_FORMAT = record({
  folder: STRING,
  file: STRING,
  tasksSection: STRING,
  groupHeading: record({ pattern: STRING, title: STRING }, [
    'pattern',
    'title',
  ]),
  titleSuffix: STRING,
  counters: {
    type: 'object',
    additionalProperties: record(
      { section: STRING, heading: STRING, itemPrefix: STRING },
      ['heading', 'itemPrefix'],
    ),
  },
  taskDocs: record(
    {
      link: { const: 'bareMd' },
      statusField: STRING,
      statusLines: { type: 'number' },
      statuses: STRINGS,
      running: STRING,
    },
    ['link', 'statusField', 'statusLines', 'statuses', 'running'],
  ),
  verificationTask: record({ lastTaskDocLacking: STRING }, [
    'lastTaskDocLacking',
  ]),
});

const RETRO = record(
  {
    label: STRING,
    command: STRING,
    folder: STRING,
    on: { type: 'array', items: { enum: [...RETRO_TRIGGERS] } },
  },
  ['command', 'folder', 'on'],
);

const BACKLOG = record(
  {
    label: STRING,
    homes: STRINGS,
    file: STRING,
    areaFolder: STRING,
    assistant: record({ instructions: STRING }, ['instructions']),
  },
  ['homes', 'file'],
);

const FACTORY = record(
  { label: STRING, report: STRING, apply: STRING, folder: STRING },
  ['report', 'apply', 'folder'],
);

const DOCS = record({
  globalFolders: {
    type: 'array',
    items: record(
      {
        path: STRING,
        referenceFiles: STRINGS,
        subfolders: STRINGS,
        skip: STRINGS,
      },
      ['path'],
    ),
  },
  wikiMain: STRING,
  linkPrefixes: STRING_MAP,
});

const COMMAND_PATTERN = record(
  {
    program: STRING,
    words: STRINGS,
    valueFlags: STRINGS,
    projectPathFlag: STRING,
    projectPathVariable: STRING,
  },
  ['program', 'words'],
);

const LIVE_VIEW = record(
  {
    open: { type: 'array', items: ref('commandPattern') },
    close: { type: 'array', items: ref('commandPattern') },
    probe: record(
      { file: STRING, entry: STRING, runner: { const: 'unityScript' } },
      ['file', 'entry', 'runner'],
    ),
  },
  ['open', 'close'],
);

const CHECKS = record({
  commands: {
    type: 'array',
    items: record(
      {
        kind: STRING,
        repo: STRING,
        paths: STRINGS,
        whole: BOOLEAN,
        program: STRING,
        words: STRINGS,
        valueFlags: STRINGS,
      },
      ['kind', 'program', 'words'],
    ),
  },
  testFiles: {
    type: 'array',
    items: record({ repo: STRING, files: STRINGS, skipMarkers: STRINGS }, [
      'files',
      'skipMarkers',
    ]),
  },
});

const LABELS = record({ script: STRING }, ['script']);

// The JSON schema of `AuriFile` (`src/contracts/contributions.ts`), which the
// app writes to `plugins/_types/auri.schema.json` for a plugin author's
// editor. A top-level key it does not list is allowed, as the app ignores it.
export const auriFileSchema: JsonValue = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'auri.json',
  type: 'object',
  required: ['version'],
  properties: {
    $schema: STRING,
    version: { const: CONTRIBUTIONS_VERSION },
    workflows: { type: 'array', items: ref('workflow') },
    planFormat: PLAN_FORMAT,
    retro: RETRO,
    backlog: BACKLOG,
    factory: FACTORY,
    docs: DOCS,
    liveView: LIVE_VIEW,
    checks: CHECKS,
    labels: LABELS,
  },
  $defs: {
    predicate: PREDICATE,
    trigger: TRIGGER,
    activity: ACTIVITY,
    action: ACTION,
    stage: STAGE,
    workflow: WORKFLOW,
    commandPattern: COMMAND_PATTERN,
  },
};
