import { readFileSync } from 'node:fs';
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
      name: 'a bullet before a label (the label must start its line)',
      body: `${bodyWithout('Status:')}\n- Status: done`,
      missing: 'Status:',
    },
    {
      name: 'CRLF line endings',
      body: bodyWithout().split('\n').join('\r\n'),
      missing: null,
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

describe('the pinned worker rules', () => {
  it.each(FINAL_RESULT_LABELS)('hold the label %s', (label) => {
    const rules = readFileSync(
      new URL(
        '../../../../agent-plugin/rules/worker-of-manager.md',
        import.meta.url,
      ),
      'utf8',
    );
    expect(rules).toContain(label);
  });
});
