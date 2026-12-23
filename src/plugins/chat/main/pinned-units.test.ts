import { describe, expect, it } from 'vitest';
import { pinnedChanges } from './pinned-units';

const HEAD = '# Rules';

function block(...lines: string[]): string {
  return lines.join('\n');
}

describe('pinnedChanges', () => {
  it.each<{
    name: string;
    held: string[];
    current: string[];
    changed: string;
    gone: string[];
  }>([
    {
      name: 'a list item with indented lines goes whole under its heading',
      held: [
        block(
          HEAD,
          '## Commits',
          '- Commit only the files the task named, each by path.',
          '  Never add all.',
          '',
          '  Say which were left.',
          '- Keep',
        ),
      ],
      current: [
        block(
          HEAD,
          '## Commits',
          '- Commit only the files the task named, each by path.',
          '  Never add all.',
          '',
          '  Say which were skipped.',
          '- Keep',
        ),
      ],
      changed: block(
        '## Commits',
        '- Commit only the files the task named, each by path.',
        '  Never add all.',
        '',
        '  Say which were skipped.',
      ),
      gone: [],
    },
    {
      name: 'one paragraph of two changed',
      held: [block(HEAD, '', 'one', 'two', '', 'three')],
      current: [block(HEAD, '', 'one', 'deux', '', 'three')],
      changed: block('one', 'deux'),
      gone: ['one two'],
    },
    {
      name: 'a table row',
      held: [block(HEAD, '| key | use |', '|---|---|', '| a | open |')],
      current: [block(HEAD, '| key | use |', '|---|---|', '| a | close |')],
      changed: '| a | close |',
      gone: ['| a | open |'],
    },
    {
      name: 'a fenced block, blank lines and all',
      held: [block(HEAD, 'Run:', '```sh', 'one', '', 'two', '```', 'after')],
      current: [block(HEAD, 'Run:', '```sh', 'one', '', '- 2', '```', 'after')],
      changed: block('```sh', 'one', '', '- 2', '```'),
      gone: ['```sh one two ```'],
    },
    {
      name: 'records with no blank line between them and the line after',
      held: [block(HEAD, 'D1 a', 'D2 b', 'Not shown: 3 more in force.')],
      current: [block(HEAD, 'D1 a', 'D2 c', 'Not shown: 4 more in force.')],
      changed: block('D2 c', 'Not shown: 4 more in force.'),
      gone: [],
    },
    {
      name: 'a Not shown line that left',
      held: [block(HEAD, 'D1 a', 'Not shown: 3 more in force.')],
      current: [block(HEAD, 'D1 a')],
      changed: '',
      gone: [],
    },
    {
      name: 'blocks of one first line, their units together',
      held: [block(HEAD, '- a', '- b'), block(HEAD, '- c')],
      current: [block(HEAD, '- c', '- a'), block(HEAD, '- b', '- a')],
      changed: '',
      gone: [],
    },
    {
      name: 'a long unit gone, its opening cut',
      held: [block(HEAD, `- ${'x'.repeat(120)}`)],
      current: [HEAD],
      changed: '',
      gone: [`${'x'.repeat(99)}…`],
    },
    {
      name: 'an added unit opening as a held one does',
      held: [block(HEAD, `- ${'y'.repeat(60)} old`)],
      current: [block(HEAD, `- ${'y'.repeat(60)} new`)],
      changed: `- ${'y'.repeat(60)} new`,
      gone: [],
    },
    {
      name: 'a heading added with its item',
      held: [block(HEAD, '- a')],
      current: [block(HEAD, '- a', '## New', '- b')],
      changed: block('## New', '- b'),
      gone: [],
    },
  ])('pinnedChanges: $name', ({ held, current, changed, gone }) => {
    expect(pinnedChanges(held, current)).toEqual({ changed, gone });
  });
});
