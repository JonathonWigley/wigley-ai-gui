import {
  type AnswerEntry,
  type MainItemKind,
  RoundError,
  type RoundItemPath,
} from '../../../contract';
import {
  MEMORY_REVIEW_CHOICES,
  MEMORY_REVIEW_KIND_SPEC,
  type MemoryReview,
  type MemoryReviewEvidence,
  type MemoryReviewResult,
  memoryReviewChoices,
} from '../../../memory-review';
import { markdownImages } from '../../images';
import {
  answerResult,
  readAnswerEntry,
  recommendedAnswerEntry,
  withoutDontAsk,
} from '../answer-results';
import {
  fieldsMissing,
  fieldsOutside,
  ItemErrors,
  ITEM_LAYOUT_SCHEMA,
  parseLayoutField,
  parseRecommend,
  requireText,
} from '../fields';
import type { AnswerSubject } from '../item-format';
import {
  parseResearch,
  RESEARCH_FIELD,
  researchSchema,
} from '../research-field';
import { cutToCodePoints } from '../../../../../shared/cut-to-code-points';
import { REVIEW_RATIONALE_MAX } from '../../mcp-wording';
import { isJsonObject } from '../../../../../shared/json';

const MEMORY_REVIEW_FIELDS = [
  'title',
  'summary',
  'intro',
  'rule',
  'evidence',
  'if_discarded',
  'record',
  'recommend',
  'rationale',
];
const REPLACEMENT_FIELD = 'replacement';
const SOURCES_FIELD = 'sources';
const MEMORY_REVIEW_KNOWN_FIELDS = [
  ...MEMORY_REVIEW_FIELDS,
  REPLACEMENT_FIELD,
  SOURCES_FIELD,
  RESEARCH_FIELD,
  'layout',
];
const EVIDENCE_FIELDS = ['lead', 'text'];
const EVIDENCE_MIN = 1;
const EVIDENCE_MAX = 9;
const LEAD_MAX = 32;
const RECORD_PATTERN = /^[a-z0-9][a-z0-9-]*\/D[1-9][0-9]*$/;

const MEMORY_REVIEWS_DESCRIPTION =
  'Recorded rules that look stale, one object per record, for the user to ' +
  'keep, discard or replace. The choices are fixed: send none. Each field: ' +
  'the auri:forms skill, Memory reviews.';

function parseEvidenceItem(
  raw: unknown,
  number: number,
  at: RoundItemPath,
): MemoryReviewEvidence {
  const name = `evidence[${number}]`;
  const hasExactlyItsFields =
    isJsonObject(raw) &&
    fieldsMissing(raw, EVIDENCE_FIELDS).length === 0 &&
    fieldsOutside(raw, EVIDENCE_FIELDS).length === 0;
  if (!hasExactlyItsFields) {
    throw new RoundError({
      path: at,
      problem: `${name} takes exactly lead and text.`,
    });
  }
  const { lead } = raw;
  const isOneShortLine =
    typeof lead === 'string' &&
    !/[\r\n]/.test(lead) &&
    lead.trim() !== '' &&
    Array.from(lead.trim()).length <= LEAD_MAX;
  if (!isOneShortLine) {
    throw new RoundError({
      path: at,
      problem: `${name}.lead must be one line of 1 to ${LEAD_MAX} characters.`,
    });
  }
  const text = requireText(raw.text, `${name}.text`, at);
  return { lead: lead.trim(), text };
}

function parseEvidence(
  raw: unknown,
  at: RoundItemPath,
): MemoryReviewEvidence[] {
  const isSizedList =
    Array.isArray(raw) &&
    raw.length >= EVIDENCE_MIN &&
    raw.length <= EVIDENCE_MAX;
  if (!isSizedList) {
    const size = Array.isArray(raw)
      ? `it has ${raw.length}.`
      : 'it is not a list.';
    throw new RoundError({
      path: at,
      problem:
        `evidence must be a list of ${EVIDENCE_MIN} to ${EVIDENCE_MAX} ` +
        `objects; ${size}`,
    });
  }
  return raw.map((item, i) => parseEvidenceItem(item, i + 1, at));
}

function parseRecord(raw: unknown, at: RoundItemPath): string {
  if (typeof raw !== 'string' || !RECORD_PATTERN.test(raw)) {
    throw new RoundError({
      path: at,
      problem:
        'record must be a decision id such as managers/D7; it was ' +
        `${JSON.stringify(raw)}.`,
    });
  }
  return raw;
}

// The field's text when sent, null when absent.
function optionalText(
  item: Readonly<Record<string, unknown>>,
  field: string,
  at: RoundItemPath,
): string | null {
  return Object.hasOwn(item, field)
    ? requireText(item[field], field, at)
    : null;
}

function parseMemoryReview(item: unknown, at: RoundItemPath): MemoryReview {
  if (!isJsonObject(item)) {
    throw new RoundError({
      path: at,
      problem: 'each memory review must be an object.',
    });
  }
  const missing = fieldsMissing(item, MEMORY_REVIEW_FIELDS);
  const errors = new ItemErrors(missing);
  if (missing.length > 0) {
    errors.add(
      new RoundError({
        path: at,
        problem: `missing ${missing.join(', ')}.`,
        detail: `Required: ${MEMORY_REVIEW_FIELDS.join(', ')}.`,
      }),
    );
  }
  const extra = fieldsOutside(item, MEMORY_REVIEW_KNOWN_FIELDS);
  if (extra.length > 0) {
    errors.add(
      new RoundError({
        path: at,
        problem: `unknown field(s) ${extra.join(', ')}.`,
        detail:
          'The kind draws Keep, Discard and Replace itself; send no choices.',
      }),
    );
  }
  const text = (field: string) =>
    errors.read(field, '', () => requireText(item[field], field, at));
  const title = text('title');
  const summary = text('summary');
  const intro = text('intro');
  const rule = text('rule');
  const evidence = errors.read('evidence', [], () =>
    parseEvidence(item.evidence, at),
  );
  const ifDiscarded = text('if_discarded');
  const record = errors.read('record', '', () => parseRecord(item.record, at));
  const replacementMark = errors.count;
  const replacement = errors.read(REPLACEMENT_FIELD, null, () =>
    optionalText(item, REPLACEMENT_FIELD, at),
  );
  // The choices, so the recommend's range, depend on the replacement.
  const replacementHeld = errors.count === replacementMark;
  const sources = errors.read(SOURCES_FIELD, null, () =>
    optionalText(item, SOURCES_FIELD, at),
  );
  const recommend = replacementHeld
    ? errors.read('recommend', 0, () =>
        parseRecommend(
          item.recommend,
          title,
          memoryReviewChoices({ replacement }).length,
          'choice',
          at,
        ),
      )
    : 0;
  const rationale = text('rationale');
  const layout = errors.read('layout', null, () => parseLayoutField(item, at));
  const review: MemoryReview = {
    title,
    summary,
    intro,
    rule,
    evidence,
    if_discarded: ifDiscarded,
    record,
    replacement,
    sources,
    recommend,
    rationale,
    layout,
  };
  if (Object.hasOwn(item, RESEARCH_FIELD)) {
    errors.read(RESEARCH_FIELD, undefined, () => {
      review.research = parseResearch(item[RESEARCH_FIELD], at);
    });
  }
  errors.throwAny();
  return review;
}

function memoryReviewAnswerSubject(review: MemoryReview): AnswerSubject {
  return {
    title: review.title,
    choiceTexts: memoryReviewChoices(review).map((choice) => choice.label),
    recommend: review.recommend,
  };
}

function memoryReviewResult(
  review: MemoryReview,
  entry: AnswerEntry,
): MemoryReviewResult {
  const result = answerResult(memoryReviewAnswerSubject(review), entry);
  return {
    ...result,
    record: review.record,
    ...(result.status === 'answered'
      ? { verdict: memoryReviewChoices(review)[result.choice - 1].verdict }
      : {}),
  };
}

// The item's markdown fields, in field order, each evidence text in turn.
function markdownTextsOf(review: MemoryReview): string[] {
  return [
    review.summary,
    review.intro,
    review.rule,
    ...review.evidence.map((item) => item.text),
    review.if_discarded,
    ...(review.replacement === null ? [] : [review.replacement]),
    ...(review.sources === null ? [] : [review.sources]),
  ];
}

// The item's line in a review hand-off: its record, choices and
// recommendation.
function memoryReviewText(review: MemoryReview): string {
  const choices = memoryReviewChoices(review)
    .map((choice, i) => `${i + 1}) ${choice.label}`)
    .join(' ');
  const rationale = cutToCodePoints(review.rationale, REVIEW_RATIONALE_MAX);
  return (
    `"${review.title}" (${review.record}) — choices: ${choices}; ` +
    `recommended ${review.recommend}: ${rationale}`
  );
}

export const memoryReviewKind: MainItemKind<
  MemoryReview,
  AnswerEntry,
  MemoryReviewResult
> = {
  spec: MEMORY_REVIEW_KIND_SPEC,
  noun: 'memory review',
  userOnly: true,
  describe: () => ({
    type: 'array',
    items: {
      type: 'object',
      additionalProperties: false,
      required: [...MEMORY_REVIEW_FIELDS],
      properties: {
        title: { type: 'string' },
        summary: { type: 'string' },
        intro: { type: 'string' },
        rule: { type: 'string' },
        evidence: {
          type: 'array',
          minItems: EVIDENCE_MIN,
          maxItems: EVIDENCE_MAX,
          items: {
            type: 'object',
            additionalProperties: false,
            required: [...EVIDENCE_FIELDS],
            properties: {
              lead: { type: 'string', minLength: 1, maxLength: LEAD_MAX },
              text: { type: 'string' },
            },
          },
        },
        if_discarded: { type: 'string' },
        record: { type: 'string', pattern: RECORD_PATTERN.source },
        replacement: { type: 'string' },
        sources: { type: 'string' },
        recommend: {
          type: 'integer',
          minimum: 1,
          maximum: MEMORY_REVIEW_CHOICES.length,
          description: '1 Keep, 2 Discard, 3 Replace (only with replacement).',
        },
        rationale: { type: 'string' },
        research: researchSchema(),
        layout: ITEM_LAYOUT_SCHEMA,
      },
    },
    description: MEMORY_REVIEWS_DESCRIPTION,
  }),
  parse: parseMemoryReview,
  layout: (review) => review.layout,
  // `replacement`, `sources` and `research` each join only when sent.
  fingerprintContent: (review) => ({
    title: review.title,
    summary: review.summary,
    intro: review.intro,
    rule: review.rule,
    evidence: review.evidence.map((item) => ({
      lead: item.lead,
      text: item.text,
    })),
    if_discarded: review.if_discarded,
    record: review.record,
    recommend: review.recommend,
    rationale: review.rationale,
    ...(review.replacement === null ? {} : { replacement: review.replacement }),
    ...(review.sources === null ? {} : { sources: review.sources }),
    ...(review.research === undefined
      ? {}
      : {
          research: {
            findings: review.research.findings,
            searches: review.research.searches,
            forked: review.research.forked,
          },
        }),
  }),
  readEntry: readAnswerEntry,
  recommendedEntry: (review, index) =>
    recommendedAnswerEntry(index, review.recommend),
  finishedEntry: withoutDontAsk,
  result: memoryReviewResult,
  status: (result) => result.status,
  reviewText: memoryReviewText,
  research: ({ title, research }) => ({ title, research }),
  images: (review, homeDir) =>
    markdownTextsOf(review).flatMap((text) => markdownImages(text, homeDir)),
};
