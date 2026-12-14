import {
  type MainItemKind,
  type QuestionResearch,
  RoundError,
  type RoundItemPath,
} from '../../contract';
import {
  REVIEW_RESEARCH_OUTCOMES,
  type ReviewResearch,
} from '../../../../contracts/agent-forms';
import { isJsonObject } from '../../../../shared/json';
import { fieldsMissing, fieldsOutside, requireText } from './fields';

// The optional `research` field the question and memory review kinds share:
// its parse, its schema, and the registered kinds that read it out; and the
// `research` entry a review call carries per item.

export const RESEARCH_FIELD = 'research';
const RESEARCH_FIELDS = ['findings', 'searches', 'forked'];
const REVIEW_RESEARCH_FIELDS = ['searches', 'findings', 'outcome'];

type ResearchKind = MainItemKind & Required<Pick<MainItemKind, 'research'>>;

// The registered kinds whose items carry `research`, in registration order.
export function researchKindsOf(
  kinds: readonly MainItemKind[],
): ResearchKind[] {
  return kinds.filter(
    (kind): kind is ResearchKind => kind.research !== undefined,
  );
}

function parseResearchList(
  raw: unknown,
  field: string,
  at: RoundItemPath,
): string[] {
  const isTextList =
    Array.isArray(raw) &&
    raw.every((entry) => typeof entry === 'string' && entry.trim() !== '');
  if (!isTextList) {
    throw new RoundError({
      path: at,
      problem: `${RESEARCH_FIELD}.${field} must be a list of non-blank strings.`,
    });
  }
  return raw as string[];
}

export function parseResearch(
  raw: unknown,
  at: RoundItemPath,
): QuestionResearch {
  const hasExactlyItsFields =
    isJsonObject(raw) &&
    fieldsMissing(raw, RESEARCH_FIELDS).length === 0 &&
    fieldsOutside(raw, RESEARCH_FIELDS).length === 0;
  if (!hasExactlyItsFields) {
    throw new RoundError({
      path: at,
      problem: `${RESEARCH_FIELD} takes exactly findings, searches and forked.`,
    });
  }
  const findings = parseResearchList(raw.findings, 'findings', at);
  const searches = parseResearchList(raw.searches, 'searches', at);
  const forked = requireText(raw.forked, `${RESEARCH_FIELD}.forked`, at);
  requireSearchWithoutFindings(findings, searches, at);
  return { findings, searches, forked };
}

function requireSearchWithoutFindings(
  findings: readonly string[],
  searches: readonly string[],
  at: RoundItemPath,
): void {
  if (findings.length === 0 && searches.length === 0) {
    throw new RoundError({
      path: at,
      problem:
        `${RESEARCH_FIELD}.searches needs at least one search when ` +
        `${RESEARCH_FIELD}.findings is empty.`,
    });
  }
}

function isReviewResearchOutcome(
  raw: unknown,
): raw is ReviewResearch['outcome'] {
  return REVIEW_RESEARCH_OUTCOMES.some((outcome) => outcome === raw);
}

// A review call's `research` entry on one item, refused with a RoundError at
// `at`.
export function parseReviewResearch(
  raw: unknown,
  at: RoundItemPath,
): ReviewResearch {
  const hasExactlyItsFields =
    isJsonObject(raw) &&
    fieldsMissing(raw, REVIEW_RESEARCH_FIELDS).length === 0 &&
    fieldsOutside(raw, REVIEW_RESEARCH_FIELDS).length === 0;
  if (!hasExactlyItsFields) {
    throw new RoundError({
      path: at,
      problem: `${RESEARCH_FIELD} takes exactly searches, findings and outcome.`,
    });
  }
  const searches = parseResearchList(raw.searches, 'searches', at);
  const findings = parseResearchList(raw.findings, 'findings', at);
  if (!isReviewResearchOutcome(raw.outcome)) {
    throw new RoundError({
      path: at,
      problem: `${RESEARCH_FIELD}.outcome must be settled, forked, send_back or no_hits.`,
    });
  }
  requireSearchWithoutFindings(findings, searches, at);
  return { searches, findings, outcome: raw.outcome };
}

export function researchSchema(description: string): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: [...RESEARCH_FIELDS],
    properties: {
      findings: { type: 'array', items: { type: 'string' } },
      searches: { type: 'array', items: { type: 'string' } },
      forked: { type: 'string' },
    },
    description,
  };
}

export function reviewResearchSchema(
  description: string,
): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: [...REVIEW_RESEARCH_FIELDS],
    properties: {
      searches: { type: 'array', items: { type: 'string' } },
      findings: { type: 'array', items: { type: 'string' } },
      outcome: { type: 'string', enum: [...REVIEW_RESEARCH_OUTCOMES] },
    },
    description,
  };
}
