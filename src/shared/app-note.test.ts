import { describe, expect, it } from 'vitest';
import { appNoteBlock, withoutAppNotes } from './app-note';

describe('withoutAppNotes', () => {
  // Breaks if a closed note shows, the user's text around it is lost, or a note with no end line hides what follows.
  it.each([
    {
      given: 'a note ahead of the user text',
      text: `${appNoteBlock('managers', '[Stop hold] 2 wait')}\n\nwhat needs me?`,
      expected: 'what needs me?',
    },
    {
      given: 'a note alone',
      text: appNoteBlock('managers', 'line one\nline two'),
      expected: '',
    },
    {
      given: 'no note',
      text: '  plain text \n',
      expected: 'plain text',
    },
    {
      given: 'a note with no end line',
      text: '[note from app:managers]\nkept',
      expected: '[note from app:managers]\nkept',
    },
    {
      given: 'an open line with no plugin name',
      text: '[note from app:]\nx\n[end of note]',
      expected: '[note from app:]\nx\n[end of note]',
    },
  ])('$given', ({ text, expected }) => {
    expect(withoutAppNotes(text)).toBe(expected);
  });
});
