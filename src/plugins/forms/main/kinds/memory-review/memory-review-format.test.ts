import { describe, expect, it } from 'vitest';
import {
  type AnswerEntry,
  RoundError,
  type RoundItemPath,
} from '../../../contract';
import type { MemoryReview } from '../../../memory-review';
import { memoryReviewKind } from './memory-review-format';
import { memoryReview } from './memory-review.test-support';

const MEMORY_REVIEW_1: RoundItemPath = {
  at: 'item',
  kind: 'memory_review',
  number: 1,
};

const RESEARCH = {
  findings: ['R30.4'],
  searches: ['push guard'],
  forked: 'both hold',
};

const EVIDENCE = { lead: 'Built', text: 'The push guard asks already.' };

type JsonRecord = Record<string, unknown>;

// The part of the memory_reviews schema the parse's limits show in.
interface MemoryReviewsSchema {
  items: {
    required: string[];
    properties: {
      evidence: {
        minItems: number;
        maxItems: number;
        items: {
          properties: { lead: { minLength: number; maxLength: number } };
        };
      };
      recommend: { minimum: number; maximum: number };
    };
  };
}

function parse(raw: unknown): MemoryReview {
  return memoryReviewKind.parse(raw, MEMORY_REVIEW_1);
}

// The problem of the RoundError the parse throws for `raw`.
function parseProblem(raw: unknown): string {
  try {
    parse(raw);
  } catch (error) {
    if (error instanceof RoundError) {
      return error.problem;
    }
    throw error;
  }
  throw new Error('the memory review format accepted the item');
}

// False when the parse refuses `raw` with a RoundError.
function parsesCleanly(raw: unknown): boolean {
  try {
    parse(raw);
    return true;
  } catch (error) {
    if (error instanceof RoundError) {
      return false;
    }
    throw error;
  }
}

function without(field: string, ...more: string[]): Record<string, unknown> {
  const item = memoryReview();
  for (const name of [field, ...more]) {
    delete item[name];
  }
  return item;
}

function entry(overrides: Partial<AnswerEntry>): AnswerEntry {
  return {
    index: 1,
    choice: 0,
    not_applicable: false,
    notes: '',
    dont_ask: false,
    dont_ask_reason: '',
    ...overrides,
  };
}

const WITH_REPLACEMENT = memoryReview({
  replacement: 'Ask before a push past PR protection.',
});

describe('memoryReviewKind', () => {
  // Breaks if a check is dropped or reordered past another, a limit is off by
  // one, an optional text field takes a blank, `lead` is measured in UTF-16
  // units or untrimmed, or Replace is offered with no replacement.
  it.each<{ case: string; raw: unknown; problem: string }>([
    {
      case: 'not an object',
      raw: 'Ask before every push',
      problem: 'each memory review must be an object.',
    },
    {
      case: 'missing fields',
      raw: without('title', 'rule'),
      problem: 'missing rule, title.',
    },
    {
      case: 'an unknown field',
      raw: memoryReview({ choices: ['Keep', 'Discard'] }),
      problem: 'unknown field(s) choices.',
    },
    {
      case: 'a blank summary',
      raw: memoryReview({ summary: '  ' }),
      problem: 'summary must be a non-empty string.',
    },
    {
      case: 'a blank replacement',
      raw: memoryReview({ replacement: '' }),
      problem: 'replacement must be a non-empty string.',
    },
    {
      case: 'a blank sources',
      raw: memoryReview({ sources: ' ' }),
      problem: 'sources must be a non-empty string.',
    },
    {
      case: 'evidence not a list',
      raw: memoryReview({ evidence: EVIDENCE }),
      problem: 'evidence must be a list of 1 to 9 objects; it is not a list.',
    },
    {
      case: 'no evidence',
      raw: memoryReview({ evidence: [] }),
      problem: 'evidence must be a list of 1 to 9 objects; it has 0.',
    },
    {
      case: 'ten evidence items',
      raw: memoryReview({
        evidence: Array.from({ length: 10 }, () => EVIDENCE),
      }),
      problem: 'evidence must be a list of 1 to 9 objects; it has 10.',
    },
    {
      case: 'an evidence item that is not an object',
      raw: memoryReview({ evidence: [EVIDENCE, 'Gone'] }),
      problem: 'evidence[2] takes exactly lead and text.',
    },
    {
      case: 'an evidence item with an extra field',
      raw: memoryReview({ evidence: [{ ...EVIDENCE, why: 'x' }] }),
      problem: 'evidence[1] takes exactly lead and text.',
    },
    {
      case: 'a blank lead',
      raw: memoryReview({ evidence: [{ lead: ' ', text: 'x' }] }),
      problem: 'evidence[1].lead must be one line of 1 to 32 characters.',
    },
    {
      case: 'a lead with a line break',
      raw: memoryReview({ evidence: [{ lead: 'Built\nGone', text: 'x' }] }),
      problem: 'evidence[1].lead must be one line of 1 to 32 characters.',
    },
    {
      case: 'a lead of 33 code points',
      raw: memoryReview({ evidence: [{ lead: 'a'.repeat(33), text: 'x' }] }),
      problem: 'evidence[1].lead must be one line of 1 to 32 characters.',
    },
    {
      case: 'a blank evidence text',
      raw: memoryReview({ evidence: [{ lead: 'Built', text: '' }] }),
      problem: 'evidence[1].text must be a non-empty string.',
    },
    {
      case: 'a record with no folder',
      raw: memoryReview({ record: 'D7' }),
      problem: 'record must be a decision id such as managers/D7; it was "D7".',
    },
    {
      case: 'a record that is not a string',
      raw: memoryReview({ record: 7 }),
      problem: 'record must be a decision id such as managers/D7; it was 7.',
    },
    {
      case: 'recommend 3 with no replacement',
      raw: memoryReview({ recommend: 3 }),
      problem: "'Ask before every push' has 2 choices; recommend was 3.",
    },
    {
      case: 'recommend 4 with a replacement',
      raw: { ...WITH_REPLACEMENT, recommend: 4 },
      problem: "'Ask before every push' has 3 choices; recommend was 4.",
    },
    {
      case: 'malformed research',
      raw: memoryReview({ research: { findings: [] } }),
      problem: 'research takes exactly findings, searches and forked.',
    },
    {
      case: 'a blank layout',
      raw: memoryReview({ layout: '' }),
      problem: 'layout must be a layout name: a non-empty string.',
    },
  ])('parse_Malformed_ThrowsNamingTheField: $case', ({ raw, problem }) => {
    expect(parseProblem(raw)).toBe(problem);
  });

  const LEAD_OF_32 = `${'a'.repeat(31)}😀`;
  const NINE_EVIDENCE = Array.from({ length: 9 }, (_, i) => ({
    lead: `Fact ${i + 1}`,
    text: `Fact ${i + 1} holds.`,
  }));

  // Breaks if a field is dropped or renamed, an absent optional field reads
  // as anything but null or absent, or a limit refuses its edge.
  it.each<{ case: string; raw: Record<string, unknown>; item: MemoryReview }>([
    {
      case: 'every field sent',
      raw: memoryReview({
        replacement: 'Ask before a push past PR protection.',
        sources: '`managers/D7`',
        research: RESEARCH,
        layout: 'compact',
        recommend: 3,
      }),
      item: {
        title: 'Ask before every push',
        summary: 'Keep, discard or replace the push rule.',
        intro: 'The rule decides when a push waits on the user.',
        rule: 'Ask before every push.',
        evidence: [EVIDENCE],
        if_discarded: 'Pushes stop waiting on a chat question.',
        record: 'managers/D7',
        replacement: 'Ask before a push past PR protection.',
        sources: '`managers/D7`',
        recommend: 3,
        rationale: 'The guard covers the rule.',
        research: RESEARCH,
        layout: 'compact',
      },
    },
    {
      case: 'no replacement, sources or research',
      raw: memoryReview(),
      item: {
        title: 'Ask before every push',
        summary: 'Keep, discard or replace the push rule.',
        intro: 'The rule decides when a push waits on the user.',
        rule: 'Ask before every push.',
        evidence: [EVIDENCE],
        if_discarded: 'Pushes stop waiting on a chat question.',
        record: 'managers/D7',
        replacement: null,
        sources: null,
        recommend: 2,
        rationale: 'The guard covers the rule.',
        layout: null,
      },
    },
    {
      case: 'a lead of exactly 32 code points',
      raw: memoryReview({ evidence: [{ lead: LEAD_OF_32, text: 'x' }] }),
      item: {
        ...parse(memoryReview()),
        evidence: [{ lead: LEAD_OF_32, text: 'x' }],
      },
    },
    {
      case: 'a lead padded with spaces',
      raw: memoryReview({ evidence: [{ lead: '  Built ', text: 'x' }] }),
      item: {
        ...parse(memoryReview()),
        evidence: [{ lead: 'Built', text: 'x' }],
      },
    },
    {
      case: 'nine evidence items',
      raw: memoryReview({ evidence: NINE_EVIDENCE }),
      item: {
        ...parse(memoryReview()),
        evidence: NINE_EVIDENCE,
      },
    },
  ])('parse_Valid_ReadsEveryField: $case', ({ raw, item }) => {
    expect(parse(raw)).toStrictEqual(item);
  });

  // Breaks if a verdict is read off the wrong row, set on an unanswered
  // result, Replace answers an item with no replacement, or the record is
  // dropped.
  it.each<{
    case: string;
    raw: Record<string, unknown>;
    entry: AnswerEntry;
    status: string;
    choice: number;
    choiceText: string;
    verdict?: string;
  }>([
    {
      case: 'choice 1',
      raw: memoryReview(),
      entry: entry({ choice: 1 }),
      status: 'answered',
      choice: 1,
      choiceText: 'Keep',
      verdict: 'keep',
    },
    {
      case: 'choice 2',
      raw: memoryReview(),
      entry: entry({ choice: 2 }),
      status: 'answered',
      choice: 2,
      choiceText: 'Discard',
      verdict: 'discard',
    },
    {
      case: 'choice 3 with a replacement',
      raw: WITH_REPLACEMENT,
      entry: entry({ choice: 3 }),
      status: 'answered',
      choice: 3,
      choiceText: 'Replace',
      verdict: 'replace',
    },
    {
      case: 'choice 3 with no replacement',
      raw: memoryReview(),
      entry: entry({ choice: 3 }),
      status: 'untouched',
      choice: 0,
      choiceText: '',
    },
    {
      case: 'not applicable',
      raw: memoryReview(),
      entry: entry({ choice: 2, not_applicable: true }),
      status: 'not_applicable',
      choice: 0,
      choiceText: '',
    },
    {
      case: 'no pick',
      raw: memoryReview(),
      entry: entry({}),
      status: 'untouched',
      choice: 0,
      choiceText: '',
    },
  ])(
    'result_PerPick_SetsVerdictAndRecord: $case',
    ({ raw, entry: picked, status, choice, choiceText, verdict }) => {
      const result = memoryReviewKind.result(parse(raw), picked);

      expect(result).toStrictEqual({
        index: 1,
        title: 'Ask before every push',
        status,
        choice,
        choice_text: choiceText,
        took_recommendation: choice === 2,
        record: 'managers/D7',
        ...(verdict === undefined ? {} : { verdict }),
      });
    },
  );

  const DESCRIBED: unknown = memoryReviewKind.describe();
  const { items: SCHEMA } = DESCRIBED as MemoryReviewsSchema;
  const { evidence: EVIDENCE_SCHEMA, recommend: RECOMMEND_SCHEMA } =
    SCHEMA.properties;
  const LEAD_SCHEMA = EVIDENCE_SCHEMA.items.properties.lead;

  function withEvidenceCount(count: number): JsonRecord {
    return memoryReview({
      evidence: Array.from({ length: count }, () => EVIDENCE),
    });
  }

  function withLeadLength(length: number): JsonRecord {
    return memoryReview({
      evidence: [{ lead: 'a'.repeat(length), text: 'x' }],
    });
  }

  // Breaks if a limit the parse enforces is missing from the schema or
  // differs from it, so an agent sends what the call then refuses, or the
  // schema refuses what the call takes.
  it.each<{ case: string; raw: unknown; parses: boolean }>([
    {
      case: 'evidence at minItems',
      raw: withEvidenceCount(EVIDENCE_SCHEMA.minItems),
      parses: true,
    },
    {
      case: 'evidence under minItems',
      raw: withEvidenceCount(EVIDENCE_SCHEMA.minItems - 1),
      parses: false,
    },
    {
      case: 'evidence at maxItems',
      raw: withEvidenceCount(EVIDENCE_SCHEMA.maxItems),
      parses: true,
    },
    {
      case: 'evidence over maxItems',
      raw: withEvidenceCount(EVIDENCE_SCHEMA.maxItems + 1),
      parses: false,
    },
    {
      case: 'a lead at minLength',
      raw: withLeadLength(LEAD_SCHEMA.minLength),
      parses: true,
    },
    {
      case: 'a lead under minLength',
      raw: withLeadLength(LEAD_SCHEMA.minLength - 1),
      parses: false,
    },
    {
      case: 'a lead at maxLength',
      raw: withLeadLength(LEAD_SCHEMA.maxLength),
      parses: true,
    },
    {
      case: 'a lead over maxLength',
      raw: withLeadLength(LEAD_SCHEMA.maxLength + 1),
      parses: false,
    },
    {
      case: 'recommend at minimum',
      raw: memoryReview({ recommend: RECOMMEND_SCHEMA.minimum }),
      parses: true,
    },
    {
      case: 'recommend under minimum',
      raw: memoryReview({ recommend: RECOMMEND_SCHEMA.minimum - 1 }),
      parses: false,
    },
    {
      case: 'recommend at maximum, beside a replacement',
      raw: { ...WITH_REPLACEMENT, recommend: RECOMMEND_SCHEMA.maximum },
      parses: true,
    },
    {
      case: 'recommend over maximum, beside a replacement',
      raw: { ...WITH_REPLACEMENT, recommend: RECOMMEND_SCHEMA.maximum + 1 },
      parses: false,
    },
    ...SCHEMA.required.map((field) => ({
      case: `no ${field}, which the schema requires`,
      raw: without(field),
      parses: false,
    })),
  ])('describe_SchemaLimits_MatchTheParse: $case', ({ raw, parses }) => {
    expect(parsesCleanly(raw)).toBe(parses);
  });

  // Breaks if Replace is listed with no replacement, or the record or the
  // recommendation is left out of the hand-off line.
  it.each([
    {
      case: 'two choices',
      raw: memoryReview(),
      text: '"Ask before every push" (managers/D7) — choices: 1) Keep 2) Discard; recommended 2: The guard covers the rule.',
    },
    {
      case: 'three choices',
      raw: { ...WITH_REPLACEMENT, recommend: 3 },
      text: '"Ask before every push" (managers/D7) — choices: 1) Keep 2) Discard 3) Replace; recommended 3: The guard covers the rule.',
    },
  ])(
    'reviewText_ListsChoicesRecordAndRecommendation: $case',
    ({ raw, text }) => {
      expect(memoryReviewKind.reviewText?.(parse(raw))).toBe(text);
    },
  );

  // Breaks if a markdown field's images are skipped or come out of field
  // order.
  it('images_ReadsEachMarkdownFieldInOrder', () => {
    const image = (name: string) => `![render](/i/${name}.png)`;
    const item = parse(
      memoryReview({
        summary: `Decide. ${image('summary')}`,
        intro: image('intro'),
        rule: image('rule'),
        evidence: [
          { lead: 'Built', text: image('evidence-1') },
          { lead: 'Gone', text: image('evidence-2') },
        ],
        if_discarded: image('if-discarded'),
        replacement: image('replacement'),
        sources: image('sources'),
      }),
    );

    const images = memoryReviewKind.images?.(item, '/home/user') ?? [];

    expect(images.map((each) => each.path)).toEqual([
      '/i/summary.png',
      '/i/intro.png',
      '/i/rule.png',
      '/i/evidence-1.png',
      '/i/evidence-2.png',
      '/i/if-discarded.png',
      '/i/replacement.png',
      '/i/sources.png',
    ]);
  });
});
