import {
  FACTORY_FIXTURE_RETRO_TASK_ID,
  FACTORY_REPORT_SCHEMA,
  type FactoryCandidate,
  type FactoryCard,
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

const PLAN_READER_TARGET = '~/fixture/skills/feature/plan-reader.md';
const CHATROOM_TARGET = '~/fixture/agent-plugin/skills/chatroom/SKILL.md';
const RETRO_SKILL_TARGET = '~/fixture/skills/retro/SKILL.md';

// The report's changes for a card with no authored `## Card`: each edited
// path today, and `<path>: edited` after.
function fallbackChanges(paths: string[]): FactoryCard['changes'] {
  return {
    today: paths,
    after: paths.map((path) => ({ text: `${path}: edited`, new: false })),
  };
}

function retroCandidates(): FactoryCandidate[] {
  const planReaderFinding =
    "A plan renamed a type, but its reader didn't list the call sites, config keys and docs the rename reached. Two later runs found the misses at review.";
  const planReaderSessions = [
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
  ];
  const chatroomFinding =
    'The chatroom skill says you read the whole room and tells agents to post blockers naming you. You said you never read the chatroom.';
  const chatroomSession = {
    id: '9797b59a',
    date: '2026-11-25',
    note: 'An agent proposed sending the weekly review through the chatroom.',
  };
  const pointerFinding =
    'Two skills named a script path that moved. Fixed without review, since it corrects a fact.';
  const pointerSession = {
    id: '07049ce6',
    date: '2026-11-30',
    note: 'The weekly retro found the dead path.',
  };
  return [
    {
      slug: 'plan-reader-renames',
      title: 'Plan reader: list every name a rename touches',
      kind: 'Skill fix',
      severity: null,
      status: 'carded',
      queue: 'card',
      sessions: planReaderSessions,
      draft: 'stale',
      commit: null,
      notice_reason: null,
      card: {
        headline: planReaderFinding,
        changes: fallbackChanges([PLAN_READER_TARGET]),
        why: { problem: planReaderFinding, seen: '2 sessions, 1 (new)' },
        performance: {
          kind: 'untested',
          stale: true,
          line: "untested · doc-trial isn't signed in to Claude.",
          would_show:
            'A later plan with a rename lists every name it reaches, and its review finds no missed reference.',
        },
        confidence: null,
        risk: null,
        sources: {
          decision: null,
          edits: [
            {
              path: PLAN_READER_TARGET,
              old: 'Each Produces matches a Consumes word for word.',
              new: 'Each Produces matches a Consumes word for word.\nA rename lists every name it reaches: call sites, serialized keys, config, docs and string lookups.',
            },
          ],
          draft_text: null,
          occurrences: planReaderSessions.map((session) => ({
            date: session.date,
            note: session.note,
            new: session.date === '2026-11-28',
          })),
          not_checked: [],
          disprove: null,
          counts: [],
        },
      },
    },
    {
      slug: 'chatroom-agent-only',
      title: 'The chatroom carries agent traffic only',
      kind: 'Skill fix',
      severity: null,
      status: 'carded',
      queue: 'card',
      sessions: [chatroomSession],
      draft: 'fresh',
      commit: null,
      notice_reason: null,
      card: {
        headline: chatroomFinding,
        changes: {
          today: ['chatroom/SKILL.md: posts go to every session'],
          after: [
            {
              text: 'chatroom/SKILL.md: a question for the user goes to the user only',
              new: false,
            },
          ],
        },
        why: { problem: chatroomFinding, seen: '1 session' },
        performance: {
          kind: 'trial',
          stale: false,
          would_show: null,
          rows: [
            {
              case: 'Needs an answer from the user',
              model: 'sonnet',
              role: 'improve',
              before: [1, 8],
              after: [8, 8],
            },
            {
              case: 'Hands work to a peer',
              model: 'sonnet',
              role: 'hold',
              before: [8, 8],
              after: [8, 8],
            },
            {
              case: 'Needs an answer from the user',
              model: 'opus',
              role: 'improve',
              before: [3, 4],
              after: null,
            },
          ],
        },
        confidence: {
          level: 'medium',
          why: 'One model met it 8 of 8; the second model has no result yet.',
        },
        risk: 'Low; revert the one edit to undo it.',
        sources: {
          decision:
            'Met: asking the user rose from 1 of 8 to 8 of 8 on sonnet, and handing work to a peer held at 8 of 8.',
          edits: [
            {
              path: CHATROOM_TARGET,
              old: 'shared by its agent sessions, their subagents and the user, who reads all of it.',
              new: "shared by its agent sessions and their subagents. The user does not read it,\nso anything the user must answer goes in the session's reply or a form.",
            },
          ],
          draft_text: null,
          occurrences: [
            {
              date: chatroomSession.date,
              note: chatroomSession.note,
              new: true,
            },
          ],
          not_checked: ['The opus arm has no proposed-text result.'],
          disprove: null,
          counts: ['1 session'],
        },
      },
    },
    {
      slug: 'retro-tools-pointer',
      title: 'Retro and debug point to AGENTS.md § Tools',
      kind: 'Fact fix',
      severity: null,
      status: 'committed',
      queue: 'notice',
      sessions: [pointerSession],
      draft: 'fresh',
      commit: '1ca56e84e',
      notice_reason: 'a docs change, which this factory makes without review',
      card: {
        headline: pointerFinding,
        changes: fallbackChanges([RETRO_SKILL_TARGET]),
        why: { problem: pointerFinding, seen: '1 session' },
        performance: {
          kind: 'untested',
          stale: false,
          line: 'untested · it corrects a fact',
          would_show: 'No session runs the old path.',
        },
        confidence: {
          level: 'high',
          why: 'It fixes a path that no longer exists.',
        },
        risk: 'None; the commit reverts cleanly.',
        sources: {
          decision: null,
          edits: [
            {
              path: RETRO_SKILL_TARGET,
              old: 'python3 scripts/retro/recall.py',
              new: 'transcript-recall (AGENTS.md § Tools)',
            },
          ],
          draft_text: null,
          occurrences: [
            {
              date: pointerSession.date,
              note: pointerSession.note,
              new: false,
            },
          ],
          not_checked: [],
          disprove: null,
          counts: [],
        },
      },
    },
  ];
}

function harnessCandidates(): FactoryCandidate[] {
  const finding =
    "Claude Code 2.1.318 escapes invisible Unicode in permission prompts, so a command can't hide what it runs. The app's approval card shows the raw text.";
  const session = {
    id: '174188e5',
    date: '2026-11-30',
    note: 'Harness watch read the Claude Code changelog 2.1.318.',
  };
  const line = 'pairwise · 2 cases, 12 runs each';
  return [
    {
      slug: 'escape-hidden-chars',
      title: 'Escape hidden characters in approval prompts',
      kind: 'Watch item',
      severity: null,
      status: 'carded',
      queue: 'card',
      sessions: [session],
      draft: 'missing',
      commit: null,
      notice_reason: null,
      card: {
        headline: finding,
        changes: {
          today: ['wigley-ai-gui: the approval card shows raw text'],
          after: [
            {
              text: 'wigley-ai-gui: the approval card shows hidden characters escaped',
              new: false,
            },
          ],
        },
        why: { problem: finding, seen: '1 session' },
        performance: {
          kind: 'pairwise',
          stale: false,
          line,
          rows: [
            {
              case: 'Command with a zero-width space',
              wins: 9,
              ties: 2,
              n: 12,
            },
            { case: 'Plain command', wins: 4, ties: 7, n: 12 },
          ],
        },
        confidence: null,
        risk: null,
        sources: {
          decision: line,
          edits: [],
          draft_text:
            "Show escaped control and zero-width characters in the app's approval card, the way Claude Code's own prompt now does.",
          occurrences: [{ date: session.date, note: session.note, new: false }],
          not_checked: [],
          disprove: null,
          counts: [],
        },
      },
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
