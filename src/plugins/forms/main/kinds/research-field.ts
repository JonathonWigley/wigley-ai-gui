import {
  type MainItemKind,
  type QuestionResearch,
  RoundError,
  type RoundItemPath,
} from '../../contract';
import { isJsonObject } from '../../../../shared/json';
import { fieldsMissing, fieldsOutside, requireText } from './fields';

// The optional `research` field the question and memory review kinds share:
// its parse, its schema, and the registered kinds that read it out.

export const RESEARCH_FIELD = 'research';
const RESEARCH_FIELDS = ['findings', 'searches', 'forked'];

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
  if (findings.length === 0 && searches.length === 0) {
    throw new RoundError({
      path: at,
      problem:
        `${RESEARCH_FIELD}.searches needs at least one search when ` +
        `${RESEARCH_FIELD}.findings is empty.`,
    });
  }
  return { findings, searches, forked };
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
