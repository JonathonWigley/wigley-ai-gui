import { describe, expect, it } from 'vitest';
import type { Question, RepeatProbe, SavedProbe } from '../contract';
import {
  drawProbes,
  drawSettleAuditLine,
  isEngaged,
  isSettleAuditDue,
  type ProbeSettings,
} from './probes';

type SavedFile = Record<string, unknown>;

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// Local noon, so an hour either side stays on the same local day.
const NOW = new Date(2026, 5, 15, 12).getTime();
const YESTERDAY_LATE = new Date(2026, 5, 14, 23).getTime();

const HOST = 'host-1';

const SETTINGS: ProbeSettings = {
  probeBlindEnabled: true,
  probeBlindRate: 0.1,
  probeBlindMaxPerDay: 3,
  probeFormatEnabled: true,
  probeFormatRate: 0.5,
  probeSettleAuditEnabled: true,
  probeSettleAuditRate: 0.05,
  probeSettleAuditMaxPerDay: 1,
  probeRepeatEnabled: true,
  probeRepeatShare: 0.05,
  probeRepeatMaxPerDay: 1,
};

function seconds(ms: number): number {
  return ms / 1000;
}

function question(overrides: Partial<Question> = {}): Question {
  return {
    title: 'Pick one',
    summary: 'Which way?',
    context: '',
    choices: ['first', 'second', 'third'],
    recommend: 1,
    rationale: '',
    approves: [],
    layout: null,
    ...overrides,
  };
}

const DESIGN = question({ kind: 'design' });
const SCOPE_WITH_REASONS = question({
  kind: 'scope',
  choice_reasons: ['a', 'b', 'c'],
});
const SETTLE_AUDIT = { would_pick: 1, rule: 'follow the pattern' };

// `values` in order; throws once they run out, so a row whose queue is too
// short shows an extra draw.
function scripted(values: readonly number[]): {
  random: () => number;
  left: () => number;
} {
  const queue = [...values];
  return {
    random: () => {
      const next = queue.shift();
      if (next === undefined) {
        throw new Error('random drawn past the script');
      }
      return next;
    },
    left: () => queue.length,
  };
}

function savedFile(fields: SavedFile): SavedFile {
  return {
    id: 'file',
    session_id: HOST,
    fingerprint: 'fp',
    created: seconds(NOW - 100 * DAY_MS),
    outcome: 'submitted',
    args: { questions: [question(), question()] },
    body: {},
    ...fields,
  };
}

// A long-past file of HOST holding two answer notes.
const ENGAGING = savedFile({
  id: 'engaging',
  fingerprint: 'fp-engaging',
  body: {
    answers: [
      { index: 1, notes: 'one' },
      { index: 2, notes: 'two' },
    ],
  },
});

function blindProbe(index: number, propensity = 0.1): SavedProbe {
  return {
    index,
    probe: 'blind',
    arm: 'blind',
    propensity,
    first_pick: null,
    revealed_at: null,
  };
}

function formatProbe(
  index: number,
  arm: 'reasons_all' | 'reasons_recommended',
  propensity: number,
): SavedProbe {
  return {
    index,
    probe: 'format',
    arm,
    propensity,
    first_pick: null,
    revealed_at: null,
  };
}

// A file created at `createdMs` holding `count` blind probes.
function blindsAt(
  id: string,
  createdMs: number,
  count: number,
  fields: SavedFile = {},
): SavedFile {
  return savedFile({
    id,
    fingerprint: `fp-${id}`,
    created: seconds(createdMs),
    probes: Array.from({ length: count }, (_, i) => blindProbe(i)),
    ...fields,
  });
}

interface DrawRow {
  case: string;
  questions: Question[];
  answered?: boolean[];
  saved?: SavedFile[];
  settings?: Partial<ProbeSettings>;
  random: number[];
  sessionId?: string | null;
  headless?: boolean;
  expected: SavedProbe[];
}

describe('drawProbes', () => {
  it.each<DrawRow>([
    {
      case: 'a session not engaged',
      questions: [DESIGN],
      // ENGAGING is HOST's, so another session with one note is not engaged.
      sessionId: 'host-2',
      saved: [
        savedFile({
          session_id: 'host-2',
          body: { answers: [{ index: 1, notes: 'only one' }] },
        }),
      ],
      random: [],
      expected: [],
    },
    {
      case: 'a headless session',
      questions: [DESIGN],
      headless: true,
      random: [],
      expected: [],
    },
    {
      case: 'a null session',
      questions: [DESIGN],
      sessionId: null,
      random: [],
      expected: [],
    },
    {
      case: 'a question with approves',
      questions: [
        question({ kind: 'design', approves: [{ choice: 1, action: 'push' }] }),
      ],
      random: [],
      expected: [],
    },
    ...(['approval', 'factual', 'unblock', 'other', undefined] as const).map(
      (kind) => ({
        case: `kind ${String(kind)}`,
        questions: [question({ kind, choice_reasons: ['a', 'b', 'c'] })],
        random: [],
        expected: [],
      }),
    ),
    {
      case: 'an answered question',
      questions: [DESIGN],
      answered: [true],
      random: [],
      expected: [],
    },
    {
      case: 'a settle audit, drawing no random number',
      questions: [question({ kind: 'design', settle_audit: SETTLE_AUDIT })],
      settings: { probeBlindMaxPerDay: 0 },
      random: [],
      expected: [
        {
          index: 0,
          probe: 'settle_audit',
          arm: 'blind',
          propensity: 1,
          first_pick: null,
          revealed_at: null,
        },
      ],
    },
    {
      case: 'a settle audit on a design question with audits off',
      questions: [question({ kind: 'design', settle_audit: SETTLE_AUDIT })],
      settings: { probeSettleAuditEnabled: false },
      random: [],
      expected: [],
    },
    {
      case: 'a settle audit on an answered question',
      questions: [question({ kind: 'design', settle_audit: SETTLE_AUDIT })],
      answered: [true],
      random: [],
      expected: [],
    },
    {
      case: 'a blind hit just under the rate',
      questions: [DESIGN],
      random: [0.099],
      expected: [blindProbe(0)],
    },
    {
      case: 'a blind miss at the rate',
      questions: [DESIGN],
      random: [0.1],
      expected: [],
    },
    {
      case: 'a second blind-eligible question after a hit',
      questions: [DESIGN, question({ kind: 'architecture' })],
      random: [0.05],
      expected: [blindProbe(0)],
    },
    {
      case: "a day's blinds at the cap",
      questions: [DESIGN],
      saved: [blindsAt('today', NOW - HOUR_MS, 3)],
      random: [],
      expected: [],
    },
    {
      case: "yesterday's blinds",
      questions: [DESIGN],
      saved: [blindsAt('yesterday', YESTERDAY_LATE, 3)],
      random: [0.05],
      expected: [blindProbe(0)],
    },
    {
      case: "another session's blinds today",
      questions: [DESIGN],
      saved: [
        blindsAt('elsewhere', NOW - HOUR_MS, 3, { session_id: 'host-2' }),
      ],
      random: [],
      expected: [],
    },
    {
      case: 'two blinds today, one in a re-sent copy, under a cap of 2',
      questions: [DESIGN],
      settings: { probeBlindMaxPerDay: 2 },
      saved: [
        blindsAt('sent', NOW - 2 * HOUR_MS, 1, { fingerprint: 'fp-same' }),
        blindsAt('resent', NOW - HOUR_MS, 1, { fingerprint: 'fp-same' }),
      ],
      random: [0.05],
      expected: [blindProbe(0)],
    },
    {
      case: 'a blind rate of 0',
      questions: [DESIGN],
      settings: { probeBlindRate: 0 },
      random: [0],
      expected: [],
    },
    {
      case: 'a blind rate of 1',
      questions: [DESIGN],
      settings: { probeBlindRate: 1 },
      random: [0.99],
      expected: [blindProbe(0, 1)],
    },
    {
      case: 'a blind rate of 1.5, clamped',
      questions: [DESIGN],
      settings: { probeBlindRate: 1.5 },
      random: [0.99],
      expected: [blindProbe(0, 1)],
    },
    {
      case: 'a blind cap of 2.5 with two today, floored',
      questions: [DESIGN],
      settings: { probeBlindMaxPerDay: 2.5 },
      saved: [blindsAt('today', NOW - HOUR_MS, 2)],
      random: [],
      expected: [],
    },
    {
      case: 'blinds switched off',
      questions: [DESIGN],
      settings: { probeBlindEnabled: false },
      random: [],
      expected: [],
    },
    {
      case: 'a format draw under the rate',
      questions: [question({ kind: 'triage', choice_reasons: ['a', 'b'] })],
      settings: { probeBlindEnabled: false },
      random: [0.49],
      expected: [formatProbe(0, 'reasons_all', 0.5)],
    },
    {
      case: 'a format draw at the rate',
      questions: [question({ kind: 'triage', choice_reasons: ['a', 'b'] })],
      settings: { probeBlindEnabled: false },
      random: [0.5],
      expected: [formatProbe(0, 'reasons_recommended', 0.5)],
    },
    {
      case: 'a blind miss then a format hit',
      questions: [SCOPE_WITH_REASONS],
      random: [0.7, 0.3],
      expected: [formatProbe(0, 'reasons_all', 0.5)],
    },
    {
      case: 'a scope question without choice reasons',
      questions: [question({ kind: 'scope' })],
      settings: { probeBlindEnabled: false },
      random: [],
      expected: [],
    },
    {
      case: 'a design question with choice reasons',
      questions: [
        question({ kind: 'design', choice_reasons: ['a', 'b', 'c'] }),
      ],
      settings: { probeBlindEnabled: false },
      random: [],
      expected: [],
    },
    {
      case: 'a blind hit on a format-eligible question',
      questions: [SCOPE_WITH_REASONS],
      random: [0.05],
      expected: [blindProbe(0)],
    },
  ])('$case', (row) => {
    const rng = scripted(row.random);

    const draw = drawProbes({
      settings: { ...SETTINGS, ...row.settings },
      random: rng.random,
      now: NOW,
      questions: row.questions,
      answered: row.answered ?? row.questions.map(() => false),
      sessionId: row.sessionId === undefined ? HOST : row.sessionId,
      headless: row.headless ?? false,
      saved: [ENGAGING, ...(row.saved ?? [])],
    });

    expect(draw.probes).toEqual(row.expected);
    expect(draw.repeat).toBeNull();
    expect(rng.left()).toBe(0);
  });
});

function engagedBody(body: SavedFile): SavedFile {
  return savedFile({ body });
}

describe('isEngaged', () => {
  it.each<{
    case: string;
    sessionId: string | null;
    saved: SavedFile[];
    expected: boolean;
  }>([
    {
      case: 'two answer notes',
      sessionId: HOST,
      saved: [ENGAGING],
      expected: true,
    },
    {
      case: 'one answer note and one notice comment, across files',
      sessionId: HOST,
      saved: [
        engagedBody({ answers: [{ index: 1, notes: 'why' }] }),
        engagedBody({ notice_comments: [{ index: 1, comment: 'no' }] }),
      ],
      expected: true,
    },
    {
      case: 'one form note and one finding note',
      sessionId: HOST,
      saved: [
        engagedBody({
          note: 'overall',
          finding_answers: [{ index: 1, notes: 'fix it' }],
        }),
      ],
      expected: true,
    },
    {
      case: 'one form note, counted once per form',
      sessionId: HOST,
      saved: [engagedBody({ note: 'overall' })],
      expected: false,
    },
    {
      case: 'text only in cancelled and open files',
      sessionId: HOST,
      saved: [
        savedFile({ outcome: 'cancelled', body: ENGAGING.body }),
        savedFile({ outcome: null, body: ENGAGING.body }),
      ],
      expected: false,
    },
    {
      case: 'blank notes only',
      sessionId: HOST,
      saved: [
        engagedBody({
          note: '  ',
          answers: [
            { index: 1, notes: '' },
            { index: 2, notes: ' \n' },
          ],
        }),
      ],
      expected: false,
    },
    {
      case: 'text in an auto-answered file',
      sessionId: HOST,
      saved: [savedFile({ auto_answered: true, body: ENGAGING.body })],
      expected: false,
    },
    {
      case: "text in another session's file",
      sessionId: 'host-2',
      saved: [ENGAGING],
      expected: false,
    },
    {
      case: 'one answer note and a note past the sent questions',
      sessionId: HOST,
      saved: [
        engagedBody({
          answers: [
            { index: 2, notes: 'sent' },
            { index: 3, notes: 'repeat card' },
          ],
        }),
      ],
      expected: false,
    },
    {
      case: 'a null session',
      sessionId: null,
      saved: [savedFile({ session_id: null, body: ENGAGING.body })],
      expected: false,
    },
    {
      case: 'a body of the wrong shape',
      sessionId: HOST,
      saved: [
        savedFile({ body: ['not', 'an', 'object'] }),
        savedFile({
          body: { answers: 'many', note: 7, notice_comments: [null] },
        }),
        savedFile({
          args: null,
          body: { answers: [{ index: 1, notes: 'x' }] },
        }),
      ],
      expected: false,
    },
  ])(
    'isEngaged counts $case as $expected',
    ({ sessionId, saved, expected }) => {
      expect(isEngaged(sessionId, saved)).toBe(expected);
    },
  );
});

// A submitted file of another session, `daysOld` days before NOW, holding a
// three-choice question picked blind.
function repeatSource(
  id: string,
  daysOld: number,
  fields: SavedFile = {},
): SavedFile {
  return savedFile({
    id,
    session_id: 'host-old',
    fingerprint: `fp-${id}`,
    created: seconds(NOW - daysOld * DAY_MS),
    args: { questions: [question()] },
    probes: [{ ...blindProbe(0), first_pick: 2, revealed_at: 1 }],
    ...fields,
  });
}

function repeatOf(id: string, order: number[]): RepeatProbe {
  return { source_round: id, source_index: 0, order, pick: null };
}

interface RepeatRow {
  case: string;
  questions?: Question[];
  saved: SavedFile[];
  settings?: Partial<ProbeSettings>;
  random: number[];
  expected: RepeatProbe | null;
}

// 0.5 then 0.9 shuffles three choices to [1, 3, 2].
const SHUFFLE_TO_1_3_2 = [0.5, 0.9];

describe('the repeat draw', () => {
  it.each<RepeatRow>([
    {
      case: 'draws a 14-day-old source',
      saved: [repeatSource('src-1', 14)],
      random: SHUFFLE_TO_1_3_2,
      expected: repeatOf('src-1', [1, 3, 2]),
    },
    {
      case: 'skips a 13-day-old source',
      saved: [repeatSource('src-1', 13)],
      random: [],
      expected: null,
    },
    {
      case: 'draws a 42-day-old source',
      saved: [repeatSource('src-1', 42)],
      random: SHUFFLE_TO_1_3_2,
      expected: repeatOf('src-1', [1, 3, 2]),
    },
    {
      case: 'skips a 43-day-old source',
      saved: [repeatSource('src-1', 43)],
      random: [],
      expected: null,
    },
    {
      case: 'skips a source already repeated',
      saved: [
        repeatSource('src-1', 20),
        savedFile({
          id: 'repeater',
          created: seconds(NOW - 3 * DAY_MS),
          repeat_probes: [repeatOf('src-1', [2, 1, 3])],
        }),
      ],
      random: [],
      expected: null,
    },
    {
      case: 'skips a re-sent copy of a source already repeated',
      saved: [
        repeatSource('src-1', 30),
        repeatSource('src-1-copy', 20, { fingerprint: 'fp-src-1' }),
        savedFile({
          id: 'repeater',
          created: seconds(NOW - 3 * DAY_MS),
          repeat_probes: [repeatOf('src-1', [2, 1, 3])],
        }),
      ],
      random: [],
      expected: null,
    },
    {
      case: 'skips a cancelled source',
      saved: [repeatSource('src-1', 20, { outcome: 'cancelled' })],
      random: [],
      expected: null,
    },
    {
      case: 'skips an auto-answered source',
      saved: [repeatSource('src-1', 20, { auto_answered: true })],
      random: [],
      expected: null,
    },
    {
      case: 'draws a source its hash selects (0.196 under 0.2)',
      saved: [repeatSource('src-1', 20)],
      settings: { probeRepeatShare: 0.2 },
      random: SHUFFLE_TO_1_3_2,
      expected: repeatOf('src-1', [1, 3, 2]),
    },
    {
      case: 'skips a source its hash leaves out (0.196 over 0.19)',
      saved: [repeatSource('src-1', 20)],
      settings: { probeRepeatShare: 0.19 },
      random: [],
      expected: null,
    },
    {
      case: "skips once today's repeats reach the cap",
      saved: [
        repeatSource('src-1', 20),
        savedFile({
          id: 'today',
          created: seconds(NOW - HOUR_MS),
          repeat_probes: [repeatOf('elsewhere', [2, 1])],
        }),
      ],
      random: [],
      expected: null,
    },
    {
      case: 'skips a source whose question left its args',
      saved: [repeatSource('src-1', 20, { args: { questions: [] } })],
      random: [],
      expected: null,
    },
    {
      case: 'draws the oldest selected source',
      saved: [repeatSource('src-new', 20), repeatSource('src-old', 30)],
      random: SHUFFLE_TO_1_3_2,
      expected: repeatOf('src-old', [1, 3, 2]),
    },
    {
      case: 'shuffles four choices to a permutation',
      saved: [
        repeatSource('src-1', 20, {
          args: { questions: [question({ choices: ['a', 'b', 'c', 'd'] })] },
        }),
      ],
      random: [0, 0, 0],
      expected: repeatOf('src-1', [2, 3, 4, 1]),
    },
    {
      case: 'draws after the questions: a blind miss, then the shuffle',
      questions: [DESIGN],
      saved: [repeatSource('src-1', 20)],
      random: [0.95, 0.5, 0.9],
      expected: repeatOf('src-1', [1, 3, 2]),
    },
    {
      case: 'redraws a shuffle that came out unshuffled',
      saved: [repeatSource('src-1', 20)],
      random: [0.99, 0.99, ...SHUFFLE_TO_1_3_2],
      expected: repeatOf('src-1', [1, 3, 2]),
    },
  ])('$case', (row) => {
    const rng = scripted(row.random);

    const draw = drawProbes({
      settings: { ...SETTINGS, probeRepeatShare: 1, ...row.settings },
      random: rng.random,
      now: NOW,
      questions: row.questions ?? [],
      answered: (row.questions ?? []).map(() => false),
      sessionId: HOST,
      headless: false,
      saved: [ENGAGING, ...row.saved],
    });

    expect(draw.repeat).toEqual(row.expected);
    expect(rng.left()).toBe(0);
  });
});

function postedMarker(createdMs: number, fields: SavedFile = {}): SavedFile {
  return savedFile({
    id: `marker-${createdMs}`,
    created: seconds(createdMs),
    outcome: 'submitted',
    settle_audit_posted: seconds(createdMs),
    ...fields,
  });
}

function answeredAudit(createdMs: number): SavedFile {
  return savedFile({
    id: `audit-${createdMs}`,
    created: seconds(createdMs),
    args: { questions: [question({ settle_audit: SETTLE_AUDIT })] },
  });
}

describe('isSettleAuditDue', () => {
  it.each<{ case: string; saved: SavedFile[]; expected: boolean }>([
    {
      case: 'no posted marker',
      saved: [answeredAudit(NOW - 2 * HOUR_MS)],
      expected: false,
    },
    {
      case: 'a marker newer than the last answered audit',
      saved: [answeredAudit(NOW - 2 * HOUR_MS), postedMarker(NOW - HOUR_MS)],
      expected: true,
    },
    {
      case: 'an audit answered after the marker',
      saved: [postedMarker(NOW - 2 * HOUR_MS), answeredAudit(NOW - HOUR_MS)],
      expected: false,
    },
    {
      case: "another session's marker",
      saved: [postedMarker(NOW - HOUR_MS, { session_id: 'host-2' })],
      expected: false,
    },
    {
      case: "yesterday's marker with no audit since",
      saved: [postedMarker(YESTERDAY_LATE)],
      expected: false,
    },
  ])('settleAuditDue is $expected when $case', ({ saved, expected }) => {
    expect(isSettleAuditDue(HOST, saved, NOW)).toBe(expected);
  });
});

describe('drawSettleAuditLine', () => {
  // A marker of another session, so it counts toward the day's cap without
  // making HOST's audit due.
  function elsewhereMarker(postedMs: number, createdMs = postedMs): SavedFile {
    return postedMarker(createdMs, {
      session_id: 'host-2',
      settle_audit_posted: seconds(postedMs),
    });
  }

  it.each<{
    case: string;
    saved?: SavedFile[];
    settings?: Partial<ProbeSettings>;
    decidedNotices?: number;
    sessionId?: string | null;
    headless?: boolean;
    random: number[];
    expected: boolean;
  }>([
    {
      case: 'the probe is off',
      settings: { probeSettleAuditEnabled: false },
      random: [],
      expected: false,
    },
    {
      case: 'the session is not engaged',
      saved: [],
      random: [],
      expected: false,
    },
    {
      case: 'the session is null',
      sessionId: null,
      random: [],
      expected: false,
    },
    {
      case: 'the session is headless',
      headless: true,
      random: [],
      expected: false,
    },
    {
      case: 'an audit is already due',
      saved: [ENGAGING, postedMarker(NOW - HOUR_MS)],
      settings: { probeSettleAuditMaxPerDay: 2 },
      random: [],
      expected: false,
    },
    {
      case: "today's lines across sessions reach the cap",
      saved: [ENGAGING, elsewhereMarker(NOW - HOUR_MS)],
      random: [],
      expected: false,
    },
    {
      case: 'a line posted today on a file created yesterday reaches the cap',
      saved: [ENGAGING, elsewhereMarker(NOW - HOUR_MS, YESTERDAY_LATE)],
      random: [],
      expected: false,
    },
    {
      case: "yesterday's line leaves today's cap free",
      saved: [ENGAGING, elsewhereMarker(YESTERDAY_LATE)],
      random: [0.049],
      expected: true,
    },
    {
      case: 'the round holds no Decided notice',
      decidedNotices: 0,
      random: [],
      expected: false,
    },
    {
      case: 'the second Decided notice draws under the rate',
      random: [0.5, 0.049],
      expected: true,
    },
    {
      case: 'every Decided notice draws at the rate',
      random: [0.05, 0.05],
      expected: false,
    },
  ])('is $expected when $case', (row) => {
    const rng = scripted(row.random);

    const drawn = drawSettleAuditLine({
      settings: { ...SETTINGS, ...row.settings },
      random: rng.random,
      now: NOW,
      decidedNotices: row.decidedNotices ?? 2,
      sessionId: row.sessionId === undefined ? HOST : row.sessionId,
      headless: row.headless ?? false,
      saved: row.saved ?? [ENGAGING],
    });

    expect(drawn).toBe(row.expected);
    expect(rng.left()).toBe(0);
  });
});
