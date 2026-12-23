import { describe, expect, it } from 'vitest';
import { type TextWriter, readWrittenBy, writtenBy } from './written-by';

const APP: TextWriter = { app: 'auto-retro' };
const SESSION: TextWriter = { session: 'Docs audit' };

describe('writtenBy and readWrittenBy', () => {
  // Breaks if a mark moves off the end its text kind takes it at, or a title or body does not survive the round trip.
  it.each([
    {
      given: 'ordinary text',
      writer: APP,
      text: 'Do the retro.',
      marked: '[written by app:auto-retro]\n\nDo the retro.',
    },
    {
      given: 'slash text',
      writer: SESSION,
      text: '/retro 12',
      marked: '/retro 12\n\n[written by "Docs audit"]',
    },
    {
      given: 'a bare command',
      writer: APP,
      text: '/retro',
      marked: '/retro [written by app:auto-retro]',
    },
    {
      given: 'a bare command under a session title holding spaces',
      writer: SESSION,
      text: ' /retro \n',
      marked: '/retro [written by "Docs audit"]',
      read: '/retro',
    },
    {
      given: 'slash text behind a space',
      writer: APP,
      text: '  /retro\nsecond line',
      marked: '  /retro\nsecond line\n\n[written by app:auto-retro]',
      read: '/retro\nsecond line',
    },
    {
      given: 'multi-line text',
      writer: SESSION,
      text: 'one\n\ntwo',
      marked: '[written by "Docs audit"]\n\none\n\ntwo',
    },
    {
      given: 'a title with quotes, brackets and a backslash',
      writer: { session: 'Fix "a] [b" \\ c' },
      text: 'go',
      marked: '[written by "Fix \\"a] [b\\" \\\\ c"]\n\ngo',
    },
  ])('$given', ({ writer, text, marked, read = text }) => {
    expect(writtenBy(writer, text)).toBe(marked);
    expect(readWrittenBy(marked)).toEqual({ writer, text: read });
  });

  it('keeps the mark of a title with line breaks on one line', () => {
    expect(readWrittenBy(writtenBy({ session: 'a\r\nb\nc' }, 'go'))).toEqual({
      writer: { session: 'a b c' },
      text: 'go',
    });
  });

  // Breaks if text nobody marked reads as written by the app or an agent.
  it.each([
    { given: 'no mark', text: '  plain text \n' },
    {
      given: 'a mark-like line in the middle',
      text: 'one\n[written by app:chat]\ntwo',
    },
    {
      given: 'a mark-like last line under ordinary text',
      text: 'one\n\n[written by app:chat]',
    },
    { given: 'a title with no quotes', text: '[written by Docs]\n\ngo' },
    {
      given: "a mark after a command's arguments",
      text: '/retro 12 [written by app:x]',
    },
  ])('reads no writer from $given', ({ text }) => {
    expect(readWrittenBy(text)).toEqual({ writer: null, text });
  });
});
