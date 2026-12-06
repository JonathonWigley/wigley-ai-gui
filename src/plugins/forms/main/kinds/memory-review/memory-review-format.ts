import {
  type AnswerEntry,
  type AnswerResult,
  type MainItemKind,
  RoundError,
  type RoundItemPath,
} from '../../../contract';
import {
  MEMORY_REVIEW_CHOICES,
  MEMORY_REVIEW_KIND_SPEC,
  type MemoryReview,
  type MemoryReviewEvidence,
  type MemoryReviewVerdict,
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
  ITEM_LAYOUT_SCHEMA,
  parseLayoutField,
  parseRecommend,
  requireText,
} from '../fields';
import type { AnswerSubject } from '../item-format';
import {
  QUESTION_RATIONALE_DESCRIPTION,
  QUESTION_RECOMMEND_DESCRIPTION,
} from '../question/question-format';
import {
  parseResearch,
  RESEARCH_FIELD,
  researchSchema,
} from '../research-field';
import { cutToCodePoints } from '../../../../../shared/cut-to-code-points';
import { REVIEW_RATIONALE_MAX } from '../../mcp-wording';
import { isJsonObject } from '../../../../../shared/json';

export interface MemoryReviewResult extends AnswerResult {
  record: string;
  // Only on an answered item: the picked choice's verdict.
  verdict?: MemoryReviewVerdict;
}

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
  'Stale recorded rules for the user to keep, discard or replace, one ' +
  'object per decision record. Each draws as a Memory Review card after the ' +
  'findings and before the questions: Memory Review: <title>, the summary, ' +
  'the intro, the rule, the evidence, If discarded, the proposed wording ' +
  'and the sources. The card offers Keep, Discard and, when replacement is ' +
  'sent, Replace; send no choices. Wording: the auri:forms skill.';

const RESEARCH_DESCRIPTION =
  'Required when a reviewer reads the form first; optional otherwise. The ' +
  "same shape as a question's research. The user never sees it. The " +
  'auri:forms skill § Questions.';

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
  return { lead, text };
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
  if (missing.length > 0) {
    throw new RoundError({
      path: at,
      problem: `missing ${missing.join(', ')}.`,
      detail: `Required: ${MEMORY_REVIEW_FIELDS.join(', ')}.`,
    });
  }
  const extra = fieldsOutside(item, MEMORY_REVIEW_KNOWN_FIELDS);
  if (extra.length > 0) {
    throw new RoundError({
      path: at,
      problem: `unknown field(s) ${extra.join(', ')}.`,
      detail:
        'The kind draws Keep, Discard and Replace itself; send no choices.',
    });
  }
  const title = requireText(item.title, 'title', at);
  const summary = requireText(item.summary, 'summary', at);
  const intro = requireText(item.intro, 'intro', at);
  const rule = requireText(item.rule, 'rule', at);
  const evidence = parseEvidence(item.evidence, at);
  const ifDiscarded = requireText(item.if_discarded, 'if_discarded', at);
  const record = parseRecord(item.record, at);
  const replacement = optionalText(item, REPLACEMENT_FIELD, at);
  const sources = optionalText(item, SOURCES_FIELD, at);
  const recommend = parseRecommend(
    item.recommend,
    title,
    memoryReviewChoices({ replacement }).length,
    'choice',
    at,
  );
  const rationale = requireText(item.rationale, 'rationale', at);
  const layout = parseLayoutField(item, at);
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
    review.research = parseResearch(item[RESEARCH_FIELD], at);
  }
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
  describe: () => ({
    type: 'array',
    items: {
      type: 'object',
      additionalProperties: false,
      required: [...MEMORY_REVIEW_FIELDS],
      properties: {
        title: {
          type: 'string',
          description:
            "The rule's short name. The card heads it Memory Review: " +
            '<title>, and the rail names the item by it.',
        },
        summary: {
          type: 'string',
          description:
            'One or two plain sentences: what the user is asked to decide ' +
            'about the rule. Inline markdown.',
        },
        intro: {
          type: 'string',
          description:
            'What the rule is about and where the user meets it, in a few ' +
            'short sentences. Markdown.',
        },
        rule: {
          type: 'string',
          description:
            "The rule in the user's own words, as the decision record holds " +
            'them. Markdown.',
        },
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
          description:
            `${EVIDENCE_MIN} to ${EVIDENCE_MAX} items, each one fact that ` +
            'makes the rule look stale: lead, a bold label of 1 to ' +
            `${LEAD_MAX} characters (such as Built or Gone); text, the fact ` +
            'in inline markdown.',
        },
        if_discarded: {
          type: 'string',
          description:
            'What changes for the user when the record goes. Markdown.',
        },
        record: {
          type: 'string',
          pattern: RECORD_PATTERN.source,
          description: 'The decision id the card reviews, such as managers/D7.',
        },
        replacement: {
          type: 'string',
          description:
            'Optional. Proposed new wording for the rule. When sent, the ' +
            'card offers Replace as choice 3. Markdown.',
        },
        sources: {
          type: 'string',
          description:
            'Optional. Where the evidence comes from. The card draws it ' +
            'folded. Markdown.',
        },
        recommend: {
          type: 'integer',
          minimum: 1,
          maximum: MEMORY_REVIEW_CHOICES.length,
          description:
            `${QUESTION_RECOMMEND_DESCRIPTION} 1 Keep, 2 Discard, 3 Replace ` +
            '(only with replacement).',
        },
        rationale: {
          type: 'string',
          description: QUESTION_RATIONALE_DESCRIPTION,
        },
        research: researchSchema(RESEARCH_DESCRIPTION),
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
    ...(review.replacement === null
      ? {}
      : { replacement: review.replacement }),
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
  images: (review, homeDir) =>
    markdownTextsOf(review).flatMap((text) => markdownImages(text, homeDir)),
};
