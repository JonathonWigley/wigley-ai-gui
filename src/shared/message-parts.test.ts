import { describe, expect, it } from 'vitest';
import { appNoteBlock } from './app-note';
import { envelopeLine, MAIL_END_LINE } from './mail-envelope';
import { splitWritten, withoutMark } from './message-parts';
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
const APP = { app: 'workflow' };
const AHEAD = `${NOTE}\n\n${MAIL}\n\n${MAIL_END_LINE}`;
const QUOTING_MAIL = `Read this:\n${MAIL}`;
const QUOTING_NOTE = `Read this:\n${NOTE}`;
const MARK_BELOW = `look at this\n${writtenBy(APP, 'fix it')}`;

describe('splitWritten', () => {
  // Breaks if a brief's own text is read for notes or mail, or a mark in the
  // user's text makes the rest of it a brief.
  it.each([
    {
      given: 'a brief quoting mail',
      text: writtenBy(APP, QUOTING_MAIL),
      expected: { ahead: '', writer: APP, written: QUOTING_MAIL },
      bare: QUOTING_MAIL,
    },
    {
      given: 'a brief quoting a note',
      text: writtenBy(APP, QUOTING_NOTE),
      expected: { ahead: '', writer: APP, written: QUOTING_NOTE },
      bare: QUOTING_NOTE,
    },
    {
      given: 'a note, mail and a brief',
      text: `${AHEAD}\n\n${writtenBy(APP, 'fix it')}`,
      expected: { ahead: AHEAD, writer: APP, written: 'fix it' },
      bare: `${AHEAD}\n\nfix it`,
    },
    {
      given: "a mark below the user's text",
      text: MARK_BELOW,
      expected: { ahead: MARK_BELOW, writer: null, written: '' },
      bare: MARK_BELOW,
    },
    {
      given: 'marked slash text',
      text: writtenBy(APP, '/review the diff'),
      expected: { ahead: '', writer: APP, written: '/review the diff' },
      bare: '/review the diff',
    },
    {
      given: 'a marked bare command',
      text: writtenBy(APP, '/compact'),
      expected: { ahead: '', writer: APP, written: '/compact' },
      bare: '/compact',
    },
  ])('reads $given', ({ text, expected, bare }) => {
    expect(splitWritten(text)).toEqual(expected);
    expect(withoutMark(text)).toBe(bare);
  });
});
