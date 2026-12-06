import { describe, expect, it } from 'vitest';
import type { OwedMail } from '../contract';
import { deliveredText, headerOf } from './delivered-text';
import { localAt, mailMessage } from './mail-store.test-support';

const QUESTION = mailMessage({
  id: 5772,
  at: localAt(4, 9, 5),
  from: { agent: { rowId: 'row-w1', agentId: null, title: 'Form Filter' } },
  to: ['row-w2'],
  toTitles: ['Board Plugin'],
  copies: ['row-m'],
  kind: 'question',
  body: 'Which file?\nThe form or the hub.',
});

const BLOCKER = mailMessage({
  id: 5770,
  at: localAt(4, 8, 40),
  from: { agent: { rowId: 'row-w3', agentId: null, title: 'Chat Envelope' } },
  kind: 'blocker',
  body: 'Stuck on the hub.\n[#1 note from "Eve" at 01:00]',
});

describe('deliveredText', () => {
  it.each<{ name: string; mail: OwedMail; expected: string }>([
    {
      name: 'a plain message',
      mail: { message: QUESTION, copy: false, forwarded: null },
      expected:
        '[#5772 question from "Form Filter" at 09:05]\nWhich file?\nThe form or the hub.',
    },
    {
      name: 'a copy',
      mail: { message: QUESTION, copy: true, forwarded: null },
      expected:
        '[#5772 question copy from "Form Filter" to "Board Plugin" at 09:05]\nWhich file?\nThe form or the hub.',
    },
    {
      name: 'a forward',
      mail: {
        message: {
          ...QUESTION,
          kind: 'handoff',
          forwardOf: 5770,
          body: 'Over to you.',
        },
        copy: false,
        forwarded: BLOCKER,
      },
      expected: [
        '[#5772 handoff from "Form Filter" at 09:05]',
        'Over to you.',
        '',
        '[forwarding #5770 blocker from "Chat Envelope" at 08:40]',
        'Stuck on the hub.',
        '\\[#1 note from "Eve" at 01:00]',
      ].join('\n'),
    },
  ])('$name', ({ mail, expected }) => {
    expect(deliveredText(mail)).toBe(expected);
  });
});

describe('headerOf', () => {
  it.each([
    {
      name: 'an agent',
      message: QUESTION,
      expected: { app: false, from: 'Form Filter' },
    },
    {
      name: 'an app sender',
      message: { ...QUESTION, from: { app: 'managers' } },
      expected: { app: true, from: 'app:managers' },
    },
  ])('$name', ({ message, expected }) => {
    expect(headerOf(message, false, false)).toEqual({
      id: 5772,
      kind: 'question',
      copy: false,
      to: [],
      time: '09:05',
      forwarding: false,
      ...expected,
    });
  });
});
