import {
  FACTORY_FIXTURE_RETRO_TASK_ID,
  FACTORY_REPORT_SCHEMA,
  type FactoryCandidate,
  type FactoryReport,
  type FactoryState,
  type FactoryTaskRow,
} from '../contract';

// The sample week's Monday, 30 November 2026, at `hour`:`minute` local time,
// as ISO: each time shows as written in any time zone.
function mondayAt(hour: number, minute: number): string {
  return new Date(2026, 10, 30, hour, minute).toISOString();
}

const RAN_AT = mondayAt(11, 17);

const RETRO_ON_APPROVE = (target: string) =>
  `Commits the drafted edit to ${target} and pushes it; the monitor then watches its signal.`;

const PLAN_READER_TARGET = '~/fixture/skills/feature/plan-reader.md';
const CHATROOM_TARGET = '~/fixture/agent-plugin/skills/chatroom/SKILL.md';
const RETRO_SKILL_TARGET = '~/fixture/skills/retro/SKILL.md';

function retroCandidates(): FactoryCandidate[] {
  return [
    {
      slug: 'plan-reader-renames',
      title: 'Plan reader: list every name a rename touches',
      kind: 'Skill fix',
      severity: null,
      status: 'carded',
      queue: 'card',
      finding:
        "A plan renamed a type, but its reader didn't list the call sites, config keys and docs the rename reached. Two later runs found the misses at review.",
      sessions: [
        {
          id: '19dea3b6',
          date: '2026-11-26',
          note: 'A rename of ScoreRules left two config keys behind.',
        },
        {
          id: 'a89f1e74',
          date: '2026-11-28',
          note: 'The reader passed a plan missing three doc references.',
        },
      ],
      proposal: {
        type: 'edits',
        target: PLAN_READER_TARGET,
        edits: [
          {
            path: PLAN_READER_TARGET,
            old: 'Each Produces matches a Consumes word for word.',
            new: 'Each Produces matches a Consumes word for word.\nA rename lists every name it reaches: call sites, serialized keys, config, docs and string lookups.',
          },
        ],
      },
      draft: 'fresh',
      evidence: {
        kind: 'untested',
        reason: "doc-trial isn't signed in to Claude.",
      },
      signal:
        'A later plan with a rename lists every name it reaches, and its review finds no missed reference.',
      on_approve: RETRO_ON_APPROVE(PLAN_READER_TARGET),
      commit: null,
    },
    {
      slug: 'chatroom-agent-only',
      title: 'The chatroom carries agent traffic only',
      kind: 'Skill fix',
      severity: null,
      status: 'carded',
      queue: 'card',
      finding:
        'The chatroom skill says you read the whole room and tells agents to post blockers naming you. You said you never read the chatroom.',
      sessions: [
        {
          id: '9797b59a',
          date: '2026-11-25',
          note: 'An agent proposed sending the weekly review through the chatroom.',
        },
      ],
      proposal: {
        type: 'edits',
        target: CHATROOM_TARGET,
        edits: [
          {
            path: CHATROOM_TARGET,
            old: 'shared by its agent sessions, their subagents and the user, who reads all of it.',
            new: "shared by its agent sessions and their subagents. The user does not read it,\nso anything the user must answer goes in the session's reply or a form.",
          },
        ],
      },
      draft: 'fresh',
      evidence: {
        kind: 'trial',
        met: true,
        line: 'Met: asking the user rose from 1 of 8 to 8 of 8 on sonnet, and handing work to a peer held at 8 of 8.',
        cost_usd: 1.25,
        cells: [
          {
            model: 'sonnet',
            case: 'Needs an answer from the user',
            role: 'improve',
            control: [1, 8],
            treatment: [8, 8],
          },
          {
            model: 'sonnet',
            case: 'Hands work to a peer',
            role: 'hold',
            control: [8, 8],
            treatment: [8, 8],
          },
          {
            model: 'opus',
            case: 'Needs an answer from the user',
            role: null,
            control: [3, 4],
            treatment: null,
          },
        ],
      },
      signal:
        'A session that needs your answer asks in its reply or a form, never only in the chatroom.',
      on_approve: RETRO_ON_APPROVE(CHATROOM_TARGET),
      commit: null,
    },
    {
      slug: 'retro-tools-pointer',
      title: 'Retro and debug point to AGENTS.md § Tools',
      kind: 'Fact fix',
      severity: null,
      status: 'committed',
      queue: 'notice',
      finding:
        'Two skills named a script path that moved. Fixed without review, since it corrects a fact.',
      sessions: [
        {
          id: '07049ce6',
          date: '2026-11-30',
          note: 'The weekly retro found the dead path.',
        },
      ],
      proposal: {
        type: 'edits',
        target: RETRO_SKILL_TARGET,
        edits: [
          {
            path: RETRO_SKILL_TARGET,
            old: 'python3 scripts/retro/recall.py',
            new: 'transcript-recall (AGENTS.md § Tools)',
          },
        ],
      },
      draft: 'fresh',
      evidence: { kind: 'notice', reason: 'it corrects a fact' },
      signal: 'No session runs the old path.',
      on_approve: 'Already applied; Revert this change undoes it.',
      commit: '1ca56e84e',
    },
  ];
}

function harnessCandidates(): FactoryCandidate[] {
  return [
    {
      slug: 'escape-hidden-chars',
      title: 'Escape hidden characters in approval prompts',
      kind: 'Watch item',
      severity: null,
      status: 'carded',
      queue: 'card',
      finding:
        "Claude Code 2.1.318 escapes invisible Unicode in permission prompts, so a command can't hide what it runs. The app's approval card shows the raw text.",
      sessions: [
        {
          id: '174188e5',
          date: '2026-11-30',
          note: 'Harness watch read the Claude Code changelog 2.1.318.',
        },
      ],
      proposal: {
        type: 'text',
        text: "Show escaped control and zero-width characters in the app's approval card, the way Claude Code's own prompt now does.",
      },
      draft: 'missing',
      evidence: {
        kind: 'grade',
        grade: 'practice',
        source: 'Claude Code changelog 2.1.318',
      },
      signal: 'An approval card with a hidden character shows it escaped.',
      on_approve:
        "Runs the watch's On approve: a retro candidate when the item changes an agent doc, otherwise a follow-up in wigley-agents.",
      commit: null,
    },
  ];
}

function fixtureReport(): FactoryReport {
  return {
    schema: FACTORY_REPORT_SCHEMA,
    generated: '2026-11-30T11:30:00Z',
    week_start: '2026-11-30',
    watch: [],
    factories: [
      {
        name: 'retro',
        task: 'Retro weekly',
        kind: 'retro',
        report: null,
        runs: [
          {
            run: '07049ce6',
            date: '2026-11-30',
            source: 'run',
            note: null,
            offered: { notice: 0, card: 2 },
            test_usd: 0,
          },
        ],
        candidates: retroCandidates(),
      },
      {
        name: 'harness',
        task: 'Harness watch',
        kind: 'watch',
        report: null,
        runs: [
          {
            run: '174188e5',
            date: '2026-11-30',
            source: 'run',
            note: 'report not pushed',
            offered: { notice: 0, card: 1 },
            test_usd: 0,
          },
        ],
        candidates: harnessCandidates(),
      },
    ],
    blockers: [
      {
        text: "doc-trial isn't signed in to Claude, so nothing could be tested.",
        factories: ['retro'],
      },
    ],
  };
}

function fixtureTasks(): FactoryTaskRow[] {
  const ranLate = (rowId: string | null) => [
    { at: RAN_AT, outcome: 'finished', rowId },
  ];
  return [
    {
      taskId: FACTORY_FIXTURE_RETRO_TASK_ID,
      name: 'Retro weekly',
      due: mondayAt(7, 0),
      factory: 'retro',
      result: 'ran-late',
      runs: ranLate(null),
      toDecide: 2,
    },
    {
      taskId: 'fixture-harness-watch',
      name: 'Harness watch',
      due: mondayAt(8, 0),
      factory: 'harness',
      result: 'ran-late',
      runs: ranLate(null),
      toDecide: 1,
    },
    {
      taskId: 'fixture-ngp-review',
      name: 'Agent-retro review (NGP)',
      due: mondayAt(8, 0),
      factory: null,
      result: 'ran-late',
      runs: ranLate('fixture-ngp-row'),
      toDecide: null,
    },
    {
      taskId: 'fixture-factory-review',
      name: 'Factory review',
      due: mondayAt(9, 30),
      factory: null,
      result: 'paused',
      runs: [],
      toDecide: null,
    },
  ];
}

// The sample week the self-test and the Factory demo step hold in place of
// main's real state: four scheduled tasks, the retro's two cards and one
// notice, the harness watch's one card, a failure from an earlier apply and a
// blocker. A fresh value on each call; no clock read.
export function factoryFixtureState(): FactoryState {
  return {
    status: 'ready',
    error: null,
    unseen: 2,
    batchToastDay: null,
    week: {
      start: '2026-11-30',
      counts: { scheduled: 4, ran: 3, paused: 1, missed: 0 },
      notes: [
        "Every run started late, at 11:17, because the app wasn't open at the scheduled times.",
      ],
    },
    tasks: fixtureTasks(),
    report: fixtureReport(),
    decisions: {},
    failures: { 'retro/chatroom-agent-only': 'git push was refused' },
    apply: { phase: 'idle', sessionRow: null, steps: [] },
  };
}
