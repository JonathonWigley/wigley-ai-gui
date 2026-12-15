import { describe, expect, it } from 'vitest';
import { FINAL_RESULT_LABELS, finalResultRefusal } from './final-result';

function bodyWithout(...dropped: string[]): string {
  return FINAL_RESULT_LABELS.filter((label) => !dropped.includes(label))
    .map((label) => `${label} x`)
    .join('\n');
}

describe('finalResultRefusal', () => {
  it.each<{ name: string; body: string; missing: string | null }>([
    { name: 'every label', body: bodyWithout(), missing: null },
    {
      name: 'one label missing',
      body: bodyWithout('Checks:'),
      missing: 'Checks:',
    },
    {
      name: 'several labels missing, listed in label order',
      body: bodyWithout('Paths:', 'Commits:'),
      missing: 'Commits:, Paths:',
    },
    {
      name: 'every label indented',
      body: bodyWithout()
        .split('\n')
        .map((line) => `  ${line}`)
        .join('\n'),
      missing: null,
    },
    {
      name: 'a label inside a sentence',
      body: `${bodyWithout('Paths:')}\nSee the Paths: below.`,
      missing: 'Paths:',
    },
    {
      name: 'an unlabelled body',
      body: 'Done.',
      missing: FINAL_RESULT_LABELS.join(', '),
    },
  ])('judges $name', ({ body, missing }) => {
    const refusal = finalResultRefusal(body);
    if (missing === null) {
      expect(refusal).toBeNull();
    } else {
      expect(refusal).toContain(`missing ${missing} (`);
    }
  });
});
