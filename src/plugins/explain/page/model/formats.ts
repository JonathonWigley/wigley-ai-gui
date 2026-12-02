// The fence languages of the explain blocks, one per format.
export const EXPLAIN_LANGUAGES = [
  'explain-lens',
  'explain-compare',
  'explain-walk',
  'explain-tour',
] as const;

export type ExplainLanguage = (typeof EXPLAIN_LANGUAGES)[number];
