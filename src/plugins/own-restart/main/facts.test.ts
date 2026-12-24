import { describe, expect, it } from 'vitest';
import type { RestartPlan, UsageAgentEvent } from '../../../contracts/agent';
import type { BoardRow, Claim } from '../../board/contract';
import type { RestartFacts } from '../../chat/contract';
import type { RowForm } from '../../forms/contract';
import type { Initiative, ManagersState } from '../../managers/contract';
import { initiativeOf as sampleInitiative } from '../../managers/contract.test-support';
import type {
  DeclaredWorkflow,
  SessionFlow,
  StageReview,
} from '../../workflow/contract';
import type { DecideFacts, LiveFacts } from './carry-over';
import {
  clearsNext,
  decideFacts,
  type DecideInput,
  liveFacts,
  type LiveInput,
} from './facts';

const FACTS: RestartFacts = {
  hostSessionId: 'host-b',
  harness: 'claude-code',
  profileDir: '/profile',
  projectDir: '/repo',
  role: 'manager-role',
  model: 'opus',
  isUnattended: true,
  hosts: ['host-a', 'host-b'],
  approvals: [
    { roundId: 'round-1', action: 'push main', text: 'Approved: push main' },
    { roundId: null, action: 'go on', text: 'The user wrote: go on' },
  ],
  busy: { turn: true, subagents: 2, background: 3, pendingPrompt: false },
};

const PLAN: RestartPlan = {
  tier: 'strong',
  sizes: {
    weakest: 100000,
    weak: 150000,
    strong: 200000,
    strongest: 210000,
    unplaced: 160000,
  },
};

const USAGE: UsageAgentEvent = {
  type: 'usage',
  agentId: 'main',
  at: 4000,
  contextTokens: 202000,
  contextWindow: 1000000,
  autocompact: { configured: null, reported: null },
  cacheExpiresAt: 9000,
  cacheLifetimeSeconds: 3600,
  spendUsd: 1.5,
};

const NO_MANAGERS: ManagersState = { managers: {}, workers: {}, ended: {} };

const MANAGERS: ManagersState = {
  managers: {
    boss: { answersForms: true },
    'other-boss': { answersForms: false },
  },
  workers: { 'row-1': 'boss', 'row-2': 'boss', 'row-3': 'other-boss' },
  ended: {},
};

const FORMS: readonly RowForm[] = [
  { roundId: 'f1', heading: 'Scope', state: 'open', questions: ['Which?'] },
  { roundId: 'f2', heading: 'Look', state: 'held', questions: ['A', 'B'] },
  { roundId: 'f3', heading: 'Name', state: 'finished', questions: [] },
];

function flowOf(
  sessionId: string,
  changes: Partial<SessionFlow> = {},
): SessionFlow {
  return {
    sessionId,
    projectDir: '/repo',
    workflow: 'wigley:feature',
    movedUpFrom: null,
    stage: 'plan',
    checklist: null,
    taskLedger: null,
    runStart: null,
    checklistReported: false,
    claimedSkills: [],
    reloadsDue: [],
    plan: null,
    counters: {},
    enteredFrom: null,
    countdownEndsAt: null,
    unclaimedWork: false,
    turnRunning: false,
    turnStartedAt: null,
    runningSubagents: [],
    turnCut: false,
    base: null,
    review: null,
    reviewSendBacks: {},
    stepReportedInTurn: false,
    turnFacts: [],
    ...changes,
  };
}

const PLAN_STATE: SessionFlow['plan'] = {
  dir: '/repo/plan-x',
  reported: true,
  unreportedDir: null,
  progress: null,
  snapshots: {},
};

const MANAGER_BASE: SessionFlow['base'] = {
  workflow: 'manager',
  stage: 'waiting',
  needYou: 1,
};

function reviewOf(state: StageReview['state']): StageReview {
  return {
    stage: 'plan',
    state,
    reviewer: 'boss',
    subject: 'the plan',
    heldAt: 3000,
    handOff: null,
  };
}

function boardRowOf(rowId: string, changes: Partial<BoardRow> = {}): BoardRow {
  return {
    rowId,
    title: `Title of ${rowId}`,
    project: 'repo',
    harness: 'claude-code',
    state: 'working',
    step: null,
    folder: '/repo',
    branch: 'main',
    clone: null,
    uncommitted: [],
    uncommittedMore: 0,
    unpushedPaths: null,
    unpushedMore: 0,
    claims: [],
    manager: null,
    ...changes,
  };
}

function claimOf(target: Claim['target'], reason: string): Claim {
  return {
    id: 'c1',
    project: 'repo',
    holder: { rowId: 'row-1', agentId: null },
    target,
    reason,
    expiresAt: 99000,
  };
}

function initiativeOf(
  id: string,
  changes: Partial<Initiative> = {},
): Initiative {
  return sampleInitiative({
    id,
    text: `Text of ${id}`,
    state: 'in progress',
    ...changes,
  });
}

function throughJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

const DECIDE_INPUT: DecideInput = {
  event: 'send',
  text: 'plain',
  now: 5000,
  row: 'row-1',
  facts: FACTS,
  plan: PLAN,
  usage: USAGE,
  startTokens: 24000,
  coldSendTokens: 140000,
  flow: flowOf('row-1'),
  forms: FORMS,
  managers: MANAGERS,
  note: {
    hostSessionId: 'host-b',
    isReady: true,
    reason: 'auto',
    failures: 2,
  },
};

const LIVE_INPUT: LiveInput = {
  row: 'row-1',
  facts: FACTS,
  forms: FORMS,
  managers: MANAGERS,
  transcripts: new Map([
    ['host-b', '/logs/host-b.jsonl'],
    ['host-a', '/logs/host-a.jsonl'],
  ]),
  configDir: '/config',
  flows: new Map([['row-1', flowOf('row-1', { plan: PLAN_STATE })]]),
  initiatives: new Map([
    [
      'boss',
      [
        initiativeOf('factory/I1', { rows: ['row-1', 'row-2'] }),
        initiativeOf('factory/I2', { rows: ['row-2'] }),
      ],
    ],
  ]),
  domains: ['factory'],
  board: [
    boardRowOf('row-1', {
      claims: [
        claimOf({ path: 'src/**' }, 'the client'),
        claimOf({ branch: 'main' }, 'a merge'),
      ],
    }),
    boardRowOf('boss'),
  ],
};

const MANAGER_INPUT: LiveInput = {
  ...LIVE_INPUT,
  row: 'boss',
  flows: new Map([
    ['boss', flowOf('boss', { base: MANAGER_BASE, plan: PLAN_STATE })],
    [
      'row-1',
      flowOf('row-1', {
        stage: 'make',
        checklist: [
          { text: 'one', done: true },
          { text: 'two', done: false },
          { text: 'three', done: true },
        ],
      }),
    ],
  ]),
};

const WORKFLOW: DeclaredWorkflow = {
  id: 'wigley:feature',
  pluginName: 'wigley',
  planFormat: null,
  decl: {
    id: 'feature',
    label: 'Feature',
    badge: 'F',
    order: 1,
    claims: [],
    sidePane: { kind: 'plan', title: 'Plan' },
    actions: {
      make: { kind: 'clearAndSend', label: 'Make' },
      ask: { kind: 'send', label: 'Ask' },
    },
    stages: [
      {
        id: 'plan',
        label: 'Plan',
        status: 'ready',
        enter: [],
        actions: ['make'],
        auto: 'make',
      },
      {
        id: 'spec',
        label: 'Spec',
        status: 'ready',
        enter: [],
        actions: ['ask'],
        auto: 'ask',
      },
      {
        id: 'review',
        label: 'Review',
        status: 'ready',
        enter: [],
        actions: ['make'],
      },
    ],
  },
};

describe('clearsNext', () => {
  it.each<{
    given: string;
    flow: SessionFlow | null;
    workflow?: null;
    expected: boolean;
  }>([
    {
      given: 'an auto action that clears',
      flow: flowOf('row-1'),
      expected: true,
    },
    {
      given: 'an auto action of another kind',
      flow: flowOf('row-1', { stage: 'spec' }),
      expected: false,
    },
    {
      given: 'no auto action',
      flow: flowOf('row-1', { stage: 'review' }),
      expected: false,
    },
    {
      given: 'an unknown workflow',
      flow: flowOf('row-1'),
      workflow: null,
      expected: false,
    },
    { given: 'no flow', flow: null, expected: false },
    {
      given: 'a flow with a base',
      flow: flowOf('row-1', { base: MANAGER_BASE }),
      expected: false,
    },
  ])('clearsNext_$given', ({ flow, workflow = WORKFLOW, expected }) => {
    expect(clearsNext(flow, workflow)).toBe(expected);
  });
});

describe('decideFacts', () => {
  it('decideFacts_Full_MatchesTheContract', () => {
    expect(throughJson(decideFacts(DECIDE_INPUT))).toEqual({
      version: 1,
      event: 'send',
      now: 5000,
      row: 'row-1',
      role: 'worker',
      tier: 'strong',
      contextTokens: 202000,
      startTokens: 24000,
      cacheExpiresAt: 9000,
      cacheLifetimeSeconds: 3600,
      sizes: {
        weakest: 100000,
        weak: 150000,
        strong: 200000,
        strongest: 210000,
        unplaced: 160000,
      },
      coldSendTokens: 140000,
      busy: { turn: true, subagents: 2, background: 3, pendingPrompt: false },
      workflow: { flow: 'wigley:feature', step: 'plan' },
      openForms: 2,
      scheduledRun: true,
      noteReady: true,
      noteFailures: 2,
      text: 'plain',
    });
  });

  it.each<{
    given: string;
    changes: Partial<DecideInput>;
    expected: Partial<DecideFacts>;
  }>([
    {
      given: 'no usage',
      changes: { usage: null },
      expected: {
        contextTokens: null,
        cacheExpiresAt: null,
        cacheLifetimeSeconds: null,
      },
    },
    {
      given: 'a usage with no lifetime',
      changes: { usage: { ...USAGE, cacheLifetimeSeconds: undefined } },
      expected: { contextTokens: 202000, cacheLifetimeSeconds: null },
    },
    {
      given: 'no flow',
      changes: { flow: null },
      expected: { workflow: null },
    },
    {
      given: 'a base flow',
      changes: { flow: flowOf('row-1', { base: MANAGER_BASE }) },
      expected: { workflow: { flow: 'manager', step: 'waiting' } },
    },
    {
      given: 'an open form',
      changes: { forms: [FORMS[0]] },
      expected: { openForms: 1 },
    },
    {
      given: 'a held form',
      changes: { forms: [FORMS[1]] },
      expected: { openForms: 1 },
    },
    {
      given: 'a finished form',
      changes: { forms: [FORMS[2]] },
      expected: { openForms: 0 },
    },
    {
      given: 'a manager',
      changes: { row: 'boss' },
      expected: { role: 'manager' },
    },
    {
      given: 'a row with no manager',
      changes: { managers: NO_MANAGERS },
      expected: { role: 'none' },
    },
    {
      given: 'no note',
      changes: { note: null },
      expected: { noteReady: false, noteFailures: 0 },
    },
  ])('decideFacts_$given', ({ changes, expected }) => {
    expect(
      throughJson(decideFacts({ ...DECIDE_INPUT, ...changes })),
    ).toMatchObject(expected);
  });
});

describe('liveFacts', () => {
  it('liveFacts_Full_MatchesTheContract', () => {
    expect(throughJson(liveFacts(LIVE_INPUT))).toEqual({
      version: 1,
      row: 'row-1',
      role: 'worker',
      ledgers: [],
      workflow: {
        flow: 'wigley:feature',
        step: 'plan',
        planFolder: '/repo/plan-x',
        heldFor: null,
      },
      forms: [
        {
          roundId: 'f1',
          heading: 'Scope',
          state: 'open',
          questions: ['Which?'],
        },
        {
          roundId: 'f2',
          heading: 'Look',
          state: 'held',
          questions: ['A', 'B'],
        },
        { roundId: 'f3', heading: 'Name', state: 'finished', questions: [] },
      ],
      approvals: [
        { roundId: 'round-1', action: 'push main' },
        { roundId: null, action: 'go on' },
      ],
      claims: ['src/** — the client', 'branch:main — a merge'],
      workers: [],
      needsUser: [],
      hosts: [
        { id: 'host-a', transcript: '/logs/host-a.jsonl' },
        { id: 'host-b', transcript: '/logs/host-b.jsonl' },
      ],
      configDir: '/config',
      cwd: '/repo',
    });
  });

  it.each<{
    given: string;
    input: LiveInput;
    expected: Partial<LiveFacts>;
  }>([
    {
      given: 'no manager and no flow',
      input: { ...LIVE_INPUT, managers: NO_MANAGERS, flows: new Map() },
      expected: { role: 'none', ledgers: [], workflow: null },
    },
    {
      given: 'a manager with a base flow over its run',
      input: MANAGER_INPUT,
      expected: {
        role: 'manager',
        workflow: {
          flow: 'manager',
          step: 'waiting',
          planFolder: '/repo/plan-x',
          heldFor: null,
        },
      },
    },
    {
      given: 'a manager with ledgers and needs of its own',
      input: {
        ...MANAGER_INPUT,
        initiatives: new Map([
          [
            'boss',
            [
              initiativeOf('factory/I1', {
                title: 'Pick a name',
                waits: [{ kind: 'answer', text: null }],
              }),
              initiativeOf('factory/I2', {
                waits: [{ kind: 'review', text: null }],
              }),
              initiativeOf('factory/I3'),
              initiativeOf('factory/I4', {
                open: false,
                waits: [{ kind: 'answer', text: null }],
              }),
            ],
          ],
          [
            'other-boss',
            [
              initiativeOf('other/I9', {
                waits: [{ kind: 'answer', text: null }],
              }),
            ],
          ],
        ]),
      },
      expected: {
        ledgers: ['factory'],
        needsUser: [
          'factory/I1: Pick a name',
          'factory/I2: Text of factory/I2',
        ],
      },
    },
    {
      given: 'a worker with no board row and no flow',
      input: MANAGER_INPUT,
      expected: {
        workers: [
          {
            title: 'Title of row-1',
            step: 'make',
            tasksDone: 2,
            tasksTotal: 3,
            state: 'working',
          },
          {
            title: 'row-2',
            step: null,
            tasksDone: 0,
            tasksTotal: 0,
            state: 'gone',
          },
        ],
      },
    },
    {
      given: 'a held review',
      input: {
        ...LIVE_INPUT,
        flows: new Map([
          ['row-1', flowOf('row-1', { review: reviewOf('held') })],
        ]),
      },
      expected: {
        workflow: {
          flow: 'wigley:feature',
          step: 'plan',
          planFolder: null,
          heldFor: 'Title of boss',
        },
      },
    },
    {
      given: 'a review sent back',
      input: {
        ...LIVE_INPUT,
        flows: new Map([
          ['row-1', flowOf('row-1', { review: reviewOf('revising') })],
        ]),
      },
      expected: {
        workflow: {
          flow: 'wigley:feature',
          step: 'plan',
          planFolder: null,
          heldFor: null,
        },
      },
    },
    {
      given: 'no transcript for the oldest conversation',
      input: {
        ...LIVE_INPUT,
        transcripts: new Map([['host-b', '/logs/host-b.jsonl']]),
      },
      expected: {
        hosts: [
          { id: 'host-a', transcript: '' },
          { id: 'host-b', transcript: '/logs/host-b.jsonl' },
        ],
      },
    },
    {
      given: 'a null transcript for the newest conversation',
      input: {
        ...LIVE_INPUT,
        transcripts: new Map([
          ['host-a', '/logs/host-a.jsonl'],
          ['host-b', null],
        ]),
      },
      expected: {
        hosts: [
          { id: 'host-a', transcript: '/logs/host-a.jsonl' },
          { id: 'host-b', transcript: '' },
        ],
      },
    },
    {
      given: 'a claim with a blank reason',
      input: {
        ...LIVE_INPUT,
        board: [
          boardRowOf('row-1', {
            claims: [claimOf({ resource: 'selftest' }, ' ')],
          }),
        ],
      },
      expected: {
        claims: ['resource:selftest'],
      },
    },
  ])('liveFacts_$given', ({ input, expected }) => {
    expect(throughJson(liveFacts(input))).toMatchObject(expected);
  });
});
