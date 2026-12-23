import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FINAL_RESULT_LABELS,
  type FinalResultLabel,
  finalResultFields,
  finalResultRefusal,
  resultStatusOf,
} from './final-result';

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

describe('finalResultFields', () => {
  const FULL =
    'Status: done — Fixed the login.\n' +
    'You need to: nothing\n' +
    'Commits: a1b2 (pushed)\n' +
    'Checks: unit tests pass\n' +
    'Decided alone: none\n' +
    'Follow-ups: none\n' +
    'Paths: src/login.ts';

  // Breaks if a label's value keeps the label, its `**` marks or its `\r`, an indented label is missed, a later line
  // wins over the first, or a missing label maps to an empty value.
  it.each<{
    given: string;
    text: string;
    expected: [FinalResultLabel, string][];
  }>([
    {
      given: 'a full result',
      text: FULL,
      expected: [
        ['Status:', 'done — Fixed the login.'],
        ['You need to:', 'nothing'],
        ['Commits:', 'a1b2 (pushed)'],
        ['Checks:', 'unit tests pass'],
        ['Decided alone:', 'none'],
        ['Follow-ups:', 'none'],
        ['Paths:', 'src/login.ts'],
      ],
    },
    {
      given: 'a label line indented',
      text: '   Status:  done ',
      expected: [['Status:', 'done']],
    },
    {
      given: 'a value with ** marks',
      text: 'Status: **done** — x',
      expected: [['Status:', 'done — x']],
    },
    {
      given: 'a label twice',
      text: 'Status: partial\nStatus: done',
      expected: [['Status:', 'partial']],
    },
    {
      given: 'a missing label',
      text: 'Status: done\nSee the Paths: below.',
      expected: [['Status:', 'done']],
    },
    {
      given: 'CRLF line ends',
      text: 'Status: done\r\nYou need to: nothing\r\n',
      expected: [
        ['Status:', 'done'],
        ['You need to:', 'nothing'],
      ],
    },
  ])('finalResultFields_ReadsEachLabelsLine ($given)', ({ text, expected }) => {
    expect(finalResultFields(text)).toEqual(new Map(expected));
  });
});

describe('resultStatusOf', () => {
  it.each<{ given: string; text: string; expected: string }>([
    { given: 'done and a reason', text: 'Status: done — x', expected: 'done' },
    {
      given: 'a capital and a full stop',
      text: 'Status: Done.',
      expected: 'done',
    },
    {
      given: 'a bold word',
      text: 'Status: **blocked** — x',
      expected: 'blocked',
    },
    {
      given: 'no word leading the value',
      text: 'Status: — done',
      expected: '',
    },
    { given: 'no Status: line', text: 'Done.', expected: '' },
  ])('resultStatusOf_ReadsTheStatusWord ($given)', ({ text, expected }) => {
    expect(resultStatusOf(text)).toBe(expected);
  });
});

describe('the pinned worker rules', () => {
  it.each(FINAL_RESULT_LABELS)('hold the label %s', (label) => {
    const rules = readFileSync(
      new URL('../../agent-plugin/rules/worker-of-manager.md', import.meta.url),
      'utf8',
    );
    expect(rules).toContain(label);
  });
});
