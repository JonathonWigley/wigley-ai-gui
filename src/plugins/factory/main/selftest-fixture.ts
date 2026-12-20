import {
  FACTORY_FIXTURE_RETRO_TASK_ID,
  FACTORY_REPORT_SCHEMA,
  type FactoryCandidate,
  type FactoryCard,
  type FactoryReport,
  type FactoryState,
  type FactoryTaskRow,
} from '../contract';
import { untestedCard } from '../sample-card';

// The sample week's Monday, 30 November 2026, at `hour`:`minute` local time,
// as ISO: each time shows as written in any time zone.
function mondayAt(hour: number, minute: number): string {
  return new Date(2026, 10, 30, hour, minute).toISOString();
}

const RAN_AT = mondayAt(11, 17);

const PLAN_READER_TARGET = '~/fixture/skills/feature/plan-reader.md';
const NOTES_TARGET = '~/fixture/agent-plugin/skills/notes/SKILL.md';

// The report's changes for a card with no authored `## Card`: each edited
// path today, and `<path>: edited` after.
function fallbackChanges(paths: string[]): FactoryCard['changes'] {
  return {
    today: paths,
    after: paths.map((path) => ({ text: `${path}: edited`, new: false })),
    build: null,
  };
}

// One row per edit challenge, each passed but those `failed` names, with its
// note, and a caution on those `cautions` names that `failed` also names: the
// contract allows a caution only on a row that did not pass.
function challengeRows(
  failed: Record<string, string> = {},
  cautions: readonly string[] = [],
): NonNullable<FactoryCard['challenges']> {
  const passed: [string, string][] = [
    ['General', 'Fits every message the log carries, not only the one seen.'],
    ['One home', 'Stated once in the notes skill; the README points there.'],
    ['In place', 'Narrows the line on who reads the log.'],
    ['Brief and clear', 'Two sentences, each changing where a question goes.'],
    ['Fits its scope', 'A skill rule for every session that writes notes.'],
    ['Still true', 'The notes log and its readers work this way today.'],
    ['No clash', 'No recorded decision says the user reads the log.'],
    ["The user's intent", 'Says the log is agent traffic, as the user put it.'],
  ];
  return passed.map(([challenge, note]) => ({
    challenge,
    ok: !(challenge in failed),
    note: failed[challenge] ?? note,
    ...(challenge in failed && cautions.includes(challenge)
      ? { caution: true as const }
      : {}),
  }));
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
  const notesFinding =
    'The notes skill says you read the whole log and tells agents to write blockers naming you. You said you never read the notes log.';
  const notesSession = {
    id: '9797b59a',
    date: '2026-11-25',
    note: 'An agent proposed sending the weekly review through the notes log.',
  };
  return [
    {
      slug: 'plan-reader-renames',
      title: 'Plan reader: list every name a rename touches',
      kind: 'Skill fix',
      severity: null,
      status: 'carded',
      sessions: planReaderSessions,
      draft: 'stale',
      commit: null,
      card: {
        headline: planReaderFinding,
        size: 'small',
        challenges: null,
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
              section: 'Checks',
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
      slug: 'notes-agent-only',
      title: 'The notes log carries agent traffic only',
      kind: 'Skill fix',
      severity: null,
      status: 'carded',
      sessions: [notesSession],
      draft: 'fresh',
      commit: null,
      card: {
        headline: notesFinding,
        size: 'large',
        challenges: challengeRows(
          {
            'One home':
              'The notes README repeats the who-reads line; the two agree, so the edit still passes.',
            'No clash':
              'The notes README still says the user skims the log weekly; this card names the clash.',
          },
          ['One home'],
        ),
        changes: {
          today: [
            'notes/SKILL.md § Who reads it: entries go to every session',
            'notes/SKILL.md § Blockers: a blocker names the user',
          ],
          after: [
            {
              text: 'notes/SKILL.md § Who reads it: a question for the user goes to the user only',
              new: false,
            },
            {
              text: 'notes/SKILL.md § Blockers: a blocker names the session that can act',
              new: false,
            },
          ],
          build: null,
        },
        why: { problem: notesFinding, seen: '1 session' },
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
              path: NOTES_TARGET,
              section: 'Who reads it',
              old: 'shared by its agent sessions, their subagents and the user, who reads all of it.',
              new: "shared by its agent sessions and their subagents. The user does not read it,\nso anything the user must answer goes in the session's reply or a form.",
            },
            {
              path: NOTES_TARGET,
              section: 'Blockers',
              old: 'A blocker names the user, who picks it up from the log.',
              new: 'A blocker names the session that can act on it.',
            },
          ],
          draft_text: null,
          occurrences: [
            {
              date: notesSession.date,
              note: notesSession.note,
              new: true,
            },
          ],
          not_checked: ['The opus arm has no proposed-text result.'],
          disprove: null,
          counts: ['1 session'],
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
      sessions: [session],
      draft: 'missing',
      commit: null,
      card: {
        headline: finding,
        size: 'small',
        challenges: challengeRows({
          'No clash':
            'The approval card design says it shows the command verbatim; this card names the clash.',
        }),
        changes: {
          today: ['wigley-ai-gui: the approval card shows raw text'],
          after: [
            {
              text: 'wigley-ai-gui: the approval card shows hidden characters escaped',
              new: false,
            },
          ],
          build:
            'The approval card escapes hidden characters in the command it shows.',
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

function decisionsReviewCandidates(): FactoryCandidate[] {
  const relaySummary =
    'Recorded in March; no manager session since has relayed an approval to a worker.';
  const relaySession = {
    id: '5e0c2a91',
    date: '2026-11-30',
    note: 'managers/D13 came due with no use in 40 sessions.',
  };
  const handoffSummary =
    "The handoff rule names domains and workers, but a new manager also needs the board's open claims.";
  const handoffSession = {
    id: '5e0c2a91',
    date: '2026-11-30',
    note: 'A handoff on 27 November lost two open claims.',
  };
  return [
    {
      slug: 'managers-d13',
      title: 'Managers relay worker approvals',
      kind: 'withdraw',
      severity: 'medium',
      status: 'carded',
      sessions: [relaySession],
      draft: 'fresh',
      commit: null,
      card: untestedCard(relaySummary),
      memory_review: {
        title: 'Managers relay worker approvals',
        summary: relaySummary,
        intro:
          'A manager session passes an approval the user gave in its own form on to the worker that asked for it.',
        rule: "A manager forwards the user's approval to its worker as the user's own message.",
        evidence: [
          {
            lead: 'Unused',
            text: 'No manager session relayed an approval in the last 40 sessions.',
          },
          {
            lead: 'Replaced',
            text: 'Workers now ask the user through their own form.',
          },
          {
            lead: 'Contradicted',
            text: 'The rule on worker questions says a worker asks the user directly.',
          },
        ],
        if_discarded:
          'Managers stop relaying approvals, and a worker asks the user itself.',
        record: 'managers/D13',
        replacement: null,
        sources: '- `decision show managers D13`\n- Session `5e0c2a91`',
      },
    },
    {
      slug: 'managers-d14',
      title: 'Manager handoff carries the board',
      kind: 'supersede',
      severity: 'medium',
      status: 'carded',
      sessions: [handoffSession],
      draft: 'fresh',
      commit: null,
      card: untestedCard(handoffSummary),
      memory_review: {
        title: 'Manager handoff carries the board',
        summary: handoffSummary,
        intro:
          'When a manager hands its work to a new manager, the rule lists what moves with it.',
        rule: 'A manager hands off its domains and its workers to the new manager.',
        evidence: [
          {
            lead: 'Missed',
            text: 'A handoff on 27 November dropped two open board claims.',
          },
          {
            lead: 'Narrow',
            text: 'The rule names domains and workers only.',
          },
        ],
        if_discarded:
          'A handoff follows no recorded rule, and each manager decides what moves.',
        record: 'managers/D14',
        replacement:
          'A manager hands off its domains, its workers and its open board claims to the new manager.',
        sources: null,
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
            offered: { card: 2 },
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
            offered: { card: 1 },
            test_usd: 0,
          },
        ],
        candidates: harnessCandidates(),
      },
      {
        name: 'decisions-review',
        task: 'Decisions review',
        kind: 'watch',
        report: null,
        runs: [
          {
            run: '5e0c2a91',
            date: '2026-11-30',
            source: 'run',
            note: null,
            offered: { card: 2 },
            test_usd: 0,
          },
        ],
        candidates: decisionsReviewCandidates(),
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
      taskId: 'fixture-decisions-review',
      name: 'Decisions review',
      due: mondayAt(8, 0),
      factory: 'decisions-review',
      result: 'ran',
      runs: [{ at: mondayAt(8, 0), outcome: 'finished', rowId: null }],
      toDecide: 2,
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
// main's real state: five scheduled tasks, the retro's two cards, the harness
// watch's one card, the decisions review's two Memory Review cards (one with
// proposed wording), a failure from an earlier apply and a blocker. A fresh
// value on each call; no clock read.
export function factoryFixtureState(): FactoryState {
  return {
    status: 'ready',
    error: null,
    unseen: 2,
    batchToastDay: null,
    week: {
      start: '2026-11-30',
      counts: { scheduled: 5, ran: 4, paused: 1, missed: 0 },
      notes: [
        "Three runs started late, at 11:17, because the app wasn't open at the scheduled times.",
      ],
    },
    tasks: fixtureTasks(),
    report: fixtureReport(),
    decisions: {},
    failures: { 'retro/notes-agent-only': 'git push was refused' },
    apply: { phase: 'idle', sessionRow: null, steps: [] },
  };
}
