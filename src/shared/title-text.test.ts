import { describe, expect, it } from 'vitest';
import { appNoteBlock } from './app-note';
import { envelopeLine } from './mail-envelope';
import { titleText } from './title-text';
import { writtenBy } from './written-by';

const NOTE = appNoteBlock('chat', 'pinned rules');
const MAIL = `${envelopeLine({
  id: 3,
  kind: 'note',
  copy: false,
  app: false,
  from: 'Planner',
  to: [],
  time: '14:02',
  forwarding: false,
})}\nrun the tests`;
const WRITER = { session: 'Planner' };
const CARRIED =
  '[carry-over v1 row row-7]\n**Note**\nhalfway there\n[end of the carried text]';

describe('titleText', () => {
  it.each([
    { given: 'plain text', text: '  fix the bug ', expected: 'fix the bug' },
    {
      given: 'a note ahead of text',
      text: `${NOTE}\n\nfix the bug`,
      expected: 'fix the bug',
    },
    { given: 'a note alone', text: NOTE, expected: '' },
    { given: 'mail first', text: MAIL, expected: 'run the tests' },
    {
      given: 'a leading mark',
      text: writtenBy(WRITER, 'fix the bug'),
      expected: 'fix the bug',
    },
    {
      given: 'a trailing mark on slash text',
      text: writtenBy(WRITER, '/review the diff'),
      expected: '/review the diff',
    },
    {
      given: 'a bare slash command with a mark',
      text: writtenBy(WRITER, '/compact'),
      expected: '/compact',
    },
    {
      given: 'a note, a mark and text',
      text: `${NOTE}\n\n${writtenBy(WRITER, 'fix the bug')}`,
      expected: 'fix the bug',
    },
    {
      given: 'a brief quoting mail',
      text: writtenBy(WRITER, `Read this:\n${MAIL}`),
      expected: `Read this:\n${MAIL}`,
    },
    {
      given: 'a brief quoting a note',
      text: writtenBy(WRITER, `Read this:\n${NOTE}`),
      expected: `Read this:\n${NOTE}`,
    },
    {
      given: "a mark below the user's text",
      text: `look\n${writtenBy(WRITER, 'fix the bug')}`,
      expected: `look\n${writtenBy(WRITER, 'fix the bug')}`,
    },
    {
      given: 'carried text ahead of text',
      text: `${CARRIED}\n\nfix the bug`,
      expected: 'fix the bug',
    },
    {
      given: 'carried text ahead of a marked brief',
      text: `${CARRIED}\n\n${writtenBy(WRITER, 'fix the bug')}`,
      expected: 'fix the bug',
    },
    { given: 'carried text alone', text: CARRIED, expected: '' },
  ])('reads $given', ({ text, expected }) => {
    expect(titleText(text)).toBe(expected);
  });
});
