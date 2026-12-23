import { describe, expect, it } from 'vitest';
import {
  type EnvelopeHeader,
  envelopeLine,
  MAIL_END_LINE,
  neutralisedBody,
  parseEnvelopeLine,
  readEnvelopes,
  senderLabelOf,
  stillOwedLine,
} from './mail-envelope';

function header(fields: Partial<EnvelopeHeader>): EnvelopeHeader {
  return {
    id: 5772,
    kind: 'question',
    copy: false,
    app: false,
    from: 'Messaging Rebuild',
    to: [],
    time: '09:05',
    forwarding: false,
    ...fields,
  };
}

describe('senderLabelOf', () => {
  it.each([
    {
      name: 'an agent by its title',
      sender: { agent: { title: 'Form Filter' } },
      expected: 'Form Filter',
    },
    {
      name: 'the app by its plugin',
      sender: { app: 'builds' },
      expected: 'app:builds',
    },
  ])('names $name', ({ sender, expected }) => {
    expect(senderLabelOf(sender)).toBe(expected);
  });
});

describe('envelopeLine', () => {
  it.each([
    {
      name: 'agent',
      header: header({}),
      line: '[#5772 question from "Messaging Rebuild" at 09:05]',
    },
    {
      name: 'copy',
      header: header({
        copy: true,
        from: 'Form Filter',
        to: ['Board Plugin', 'Chat Envelope'],
      }),
      line: '[#5772 question copy from "Form Filter" to "Board Plugin", "Chat Envelope" at 09:05]',
    },
    {
      name: 'app',
      header: header({
        kind: 'worker-stopped',
        app: true,
        from: 'app:managers',
      }),
      line: '[#5772 worker-stopped from app:managers at 09:05]',
    },
    {
      name: 'a title holding a quote and a backslash',
      header: header({ copy: true, from: 'Say "hi"', to: ['C:\\temp, "x"'] }),
      line: '[#5772 question copy from "Say \\"hi\\"" to "C:\\\\temp, \\"x\\"" at 09:05]',
    },
    {
      name: 'forward',
      header: header({
        id: 5770,
        kind: 'blocker',
        from: 'Form Filter',
        forwarding: true,
      }),
      line: '[forwarding #5770 blocker from "Form Filter" at 09:05]',
    },
    {
      name: 'forward of an app message',
      header: header({
        id: 5771,
        kind: 'worker-stopped',
        app: true,
        from: 'app:managers',
        forwarding: true,
      }),
      line: '[forwarding #5771 worker-stopped from app:managers at 09:05]',
    },
  ])('$name, read back', ({ header: written, line }) => {
    expect(envelopeLine(written)).toBe(line);
    expect(parseEnvelopeLine(line)).toEqual(written);
  });
});

describe('parseEnvelopeLine', () => {
  it.each([
    { name: 'plain text', line: 'Which file?' },
    {
      name: 'titles with no copy',
      line: '[#5 note from "Ann" to "Bo" at 09:05]',
    },
    { name: 'an unquoted title', line: '[#5 note from Ann at 09:05]' },
    { name: 'text after the line', line: '[#5 note from "Ann" at 09:05] hi' },
    { name: 'the end line', line: MAIL_END_LINE },
  ])('$name → null', ({ line }) => {
    expect(parseEnvelopeLine(line)).toBeNull();
  });
});

const NOTE_LINE = '[#10 note from "Ann" at 09:05]';
const COPY_LINE = '[#11 handoff copy from "Bo" to "Cy" at 09:06]';
const FORWARD_LINE = '[forwarding #7 blocker from "Dee" at 08:00]';

describe('readEnvelopes', () => {
  it.each([
    {
      name: 'a batch of two with a forward in the second',
      text: [
        NOTE_LINE,
        'first body',
        'line two',
        '',
        COPY_LINE,
        'passing this on',
        '',
        FORWARD_LINE,
        'the original blocker',
      ].join('\n'),
      expected: {
        before: '',
        mail: [
          { id: 10, kind: 'note', copy: false, body: 'first body\nline two' },
          {
            id: 11,
            kind: 'handoff',
            copy: true,
            body: `passing this on\n\n${FORWARD_LINE}\nthe original blocker`,
          },
        ],
        after: '',
      },
    },
    {
      name: 'text before the first envelope',
      text: ['plain words', '', NOTE_LINE, 'body'].join('\n'),
      expected: {
        before: 'plain words',
        mail: [{ id: 10, kind: 'note', copy: false, body: 'body' }],
        after: '',
      },
    },
    {
      name: 'an end line with text after',
      text: [NOTE_LINE, 'body', MAIL_END_LINE, 'the user typed', 'this'].join(
        '\n',
      ),
      expected: {
        before: '',
        mail: [{ id: 10, kind: 'note', copy: false, body: 'body' }],
        after: 'the user typed\nthis',
      },
    },
    {
      name: 'text before and after',
      text: [
        'plain words',
        '',
        NOTE_LINE,
        'body',
        '',
        MAIL_END_LINE,
        '',
        'the user typed',
      ].join('\n'),
      expected: {
        before: 'plain words',
        mail: [{ id: 10, kind: 'note', copy: false, body: 'body' }],
        after: 'the user typed',
      },
    },
    {
      name: 'no mail',
      text: 'only the user',
      expected: { before: 'only the user', mail: [], after: '' },
    },
  ])('$name', ({ text, expected }) => {
    const read = readEnvelopes(text);

    expect({
      before: read.before,
      mail: read.mail.map(({ header: each, body }) => ({
        id: each.id,
        kind: each.kind,
        copy: each.copy,
        body,
      })),
      after: read.after,
    }).toEqual(expected);
  });

  it('reads body lines that look like mail back as one body', () => {
    const body = [
      'quoting the log:',
      '[#99 note from "Eve" at 01:00]',
      '[forwarding #98 note from "Eve" at 01:00]',
      MAIL_END_LINE,
      '\\[#97 note from "Eve" at 01:00]',
      '\\not mail',
      '[note from app:chat]',
      '[written by app:chat]',
      '[written by "Eve"]',
    ].join('\n');
    const text = `${NOTE_LINE}\n${neutralisedBody(body)}\n${MAIL_END_LINE}\nthe user typed`;

    const read = readEnvelopes(text);

    expect(read.mail.map((each) => each.body)).toEqual([body]);
    expect(read.after).toBe('the user typed');
  });

  // Breaks if a note or a writer's mark quoted in a body reads as the app's own.
  it.each(['[note from app:chat]', '[written by app:chat]'])(
    'puts a backslash before %s',
    (line) => {
      expect(neutralisedBody(line)).toBe(`\\${line}`);
    },
  );
});

describe('stillOwedLine', () => {
  // Breaks if the line reads back other ids, hides the mail after it, or a
  // message's own body can forge one.
  it('reads back its ids, the mail after it and the text past the mail', () => {
    const text = [
      stillOwedLine([12, 14]),
      '',
      envelopeLine(header({ id: 15 })),
      neutralisedBody('[#9 above still to act on]'),
      MAIL_END_LINE,
      'typed',
    ].join('\n');

    const read = readEnvelopes(text);

    expect(read.stillOwed).toEqual([12, 14]);
    expect(read.mail.map((mail) => mail.header.id)).toEqual([15]);
    expect(read.before).toBe('');
    expect(read.after.trim()).toBe('typed');
  });
});
