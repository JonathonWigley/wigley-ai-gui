import { describe, expect, it } from 'vitest';
import { type ChatEntry, MAIN_AGENT_ID } from '../../contracts/agent';
import { appNoteBlock } from '../../shared/app-note';
import {
  MAIL_END_LINE,
  envelopeLine,
  stillOwedLine,
} from '../../shared/mail-envelope';
import { writtenBy } from '../../shared/written-by';
import {
  mailIdsIn,
  mailTurnEntryIds,
  mailTurnReplies,
  mailTurnReply,
  tookInMailOnly,
} from './mail-turns';

const MAIL = `${envelopeLine({
  id: 41,
  kind: 'worker-stopped',
  copy: false,
  app: false,
  from: 'Docs audit',
  to: [],
  time: '14:02',
  forwarding: false,
})}\ndone`;

const EVENT = `${envelopeLine({
  id: 42,
  kind: 'build-finished',
  copy: false,
  app: true,
  from: 'app:builds',
  to: [],
  time: '14:03',
  forwarding: false,
})}\nbuild 12 passed`;

const NOTE = appNoteBlock('managers', 'held');

function user(id: string, text: string, images = 0): ChatEntry {
  return {
    kind: 'user',
    id,
    at: 0,
    text,
    images: Array.from({ length: images }, () => ({
      mediaType: 'image/png',
      data: '',
    })),
    delivery: null,
    raw: [],
  } as ChatEntry;
}

function reply(id: string, text = '.', agentId = MAIN_AGENT_ID): ChatEntry {
  return {
    kind: 'assistant',
    id,
    at: 0,
    agentId,
    text,
    streaming: false,
    raw: [],
  };
}

function result(id: string): ChatEntry {
  return {
    kind: 'result',
    id,
    at: 0,
    stopReason: 'end_turn',
    costUsd: null,
    durationMs: null,
    raw: [],
  };
}

// `entry` as the last of a turn read from saved history.
function lastOfTurn(entry: ChatEntry): ChatEntry {
  return { ...entry, endsTurn: true };
}

function tellUser(id: string, text: string): ChatEntry {
  return {
    kind: 'tool',
    id,
    at: 0,
    agentId: MAIN_AGENT_ID,
    toolUseId: `use-${id}`,
    name: 'tell_user',
    input: { text },
    summary: text,
    result: null,
    raw: [],
  };
}

function errorNotice(id: string): ChatEntry {
  return {
    kind: 'notice',
    id,
    at: 0,
    text: 'API error',
    tone: 'error',
    raw: [],
  };
}

describe('mail turns', () => {
  // Breaks if a turn the user's own message started or joined is left out, or a mail-woken turn is drawn.
  it.each([
    {
      given: 'a turn mail started',
      entries: [user('u1', MAIL), reply('a1'), result('r1')],
      hidden: ['u1', 'a1', 'r1'],
    },
    {
      given: 'a turn two messages started in one write',
      entries: [user('u1', `${MAIL}\n\n${EVENT}`), reply('a1'), result('r1')],
      hidden: ['u1', 'a1', 'r1'],
    },
    {
      given: "a turn the user's message started",
      entries: [user('u1', 'go on'), reply('a1'), result('r1')],
      hidden: [],
    },
    {
      given: "a mail turn the user's message joins",
      entries: [
        user('u1', MAIL),
        reply('a1'),
        user('u2', 'wait'),
        result('r1'),
      ],
      hidden: [],
    },
    {
      given: "mail leading the user's text in one message",
      entries: [
        user('u1', `${MAIL}\n\n${MAIL_END_LINE}\n\nship it`),
        reply('a1'),
        result('r1'),
      ],
      hidden: [],
    },
    {
      given: 'a plain text leading mail in one message',
      entries: [user('u1', `Role note.\n\n${MAIL}`), reply('a1'), result('r1')],
      hidden: [],
    },
    {
      given: 'an app note alone',
      entries: [user('u1', NOTE), reply('a1'), result('r1')],
      hidden: [],
    },
    {
      given: 'an app note ahead of mail',
      entries: [user('u1', `${NOTE}\n\n${MAIL}`), reply('a1'), result('r1')],
      hidden: ['u1', 'a1', 'r1'],
    },
    {
      given: 'an app note ahead of typed text',
      entries: [user('u1', `${NOTE}\n\nship it`), reply('a1'), result('r1')],
      hidden: [],
    },
    {
      given: 'an app note, mail and typed text',
      entries: [
        user('u1', `${NOTE}\n\n${MAIL}\n\n${MAIL_END_LINE}\n\nship it`),
        reply('a1'),
        result('r1'),
      ],
      hidden: [],
    },
    {
      given: 'a brief from the app',
      entries: [
        user('u1', writtenBy({ app: 'auto-retro' }, 'Do the retro.')),
        reply('a1'),
        result('r1'),
      ],
      hidden: [],
    },
    {
      given: 'a brief from a session',
      entries: [
        user('u1', writtenBy({ session: 'Docs audit' }, 'Look.')),
        reply('a1'),
        result('r1'),
      ],
      hidden: [],
    },
    {
      given: 'a brief quoting mail',
      entries: [
        user('u1', writtenBy({ app: 'workflow' }, MAIL)),
        reply('a1'),
        result('r1'),
      ],
      hidden: [],
    },
    {
      given: 'mail ahead of a brief',
      entries: [
        user(
          'u1',
          `${MAIL}\n\n${MAIL_END_LINE}\n\n${writtenBy({ app: 'workflow' }, 'Go.')}`,
        ),
        reply('a1'),
        result('r1'),
      ],
      hidden: [],
    },
    {
      given: 'mail with an image',
      entries: [user('u1', MAIL, 1), reply('a1'), result('r1')],
      hidden: [],
    },
    {
      given: 'a mail turn still running',
      entries: [user('u0', 'hi'), result('r0'), user('u1', MAIL), reply('a1')],
      hidden: ['u1', 'a1'],
    },
    {
      given: "saved mail turns around the user's, then a live one",
      entries: [
        user('u1', MAIL),
        lastOfTurn(reply('a1')),
        user('u2', 'go on'),
        lastOfTurn(reply('a2')),
        user('u3', MAIL),
        lastOfTurn(reply('a3')),
        user('u4', 'and now?'),
        reply('a4'),
        result('r4'),
      ],
      hidden: ['u1', 'a1', 'u3', 'a3'],
    },
    {
      given: 'an error in a mail turn',
      entries: [user('u1', MAIL), errorNotice('e1'), result('r1')],
      hidden: ['u1', 'r1'],
    },
    {
      given: "an answer to the user's own command in a mail turn",
      entries: [
        user('u1', MAIL),
        {
          ...errorNotice('n1'),
          tone: 'info',
          answersUser: true,
        } as ChatEntry,
        { ...errorNotice('n2'), tone: 'info' } as ChatEntry,
        result('r1'),
      ],
      hidden: ['u1', 'n2', 'r1'],
    },
    {
      given: 'a turn that took in no message',
      entries: [reply('a1'), result('r1')],
      hidden: [],
    },
    {
      given: "the agent's own turn mail joins",
      entries: [reply('a1'), user('u1', MAIL), reply('a2'), result('r1')],
      hidden: [],
    },
    {
      given: 'an app notice ahead of a mail turn',
      entries: [
        result('r0'),
        { ...errorNotice('n1'), tone: 'info' } as ChatEntry,
        user('u1', MAIL),
        reply('a1'),
        result('r1'),
      ],
      hidden: ['u1', 'a1', 'r1'],
    },
    {
      given: 'a call shown anyway in a mail turn',
      entries: [
        user('u1', MAIL),
        reply('a1', 'x'),
        tellUser('t1', 'Done'),
        reply('a2', 'y'),
      ],
      shownAnyway: (entry: ChatEntry) => entry.kind === 'tool',
      hidden: ['u1', 'a1', 'a2'],
    },
    {
      given: 'the same call with nothing shown anyway',
      entries: [
        user('u1', MAIL),
        reply('a1', 'x'),
        tellUser('t1', 'Done'),
        reply('a2', 'y'),
      ],
      hidden: ['u1', 'a1', 't1', 'a2'],
    },
  ])(
    'mailTurnEntryIds leaves out the turns mail alone started ($given)',
    ({ entries, shownAnyway, hidden }) => {
      expect([...mailTurnEntryIds(entries, shownAnyway)]).toEqual(hidden);
    },
  );

  // Breaks if a turn end reports mail alone for a turn the user's message started, or misses a mail-woken one.
  it.each([
    {
      given: 'a mail turn since the mark',
      entries: [
        user('u0', 'hi'),
        result('r0'),
        user('u1', MAIL),
        reply('a1'),
        result('r1'),
      ],
      sinceId: 'r0',
      mailOnly: true,
    },
    {
      given: "the user's turn since the mark",
      entries: [user('u0', MAIL), result('r0'), user('u1', 'hi'), result('r1')],
      sinceId: 'r0',
      mailOnly: false,
    },
    {
      given: "a mail turn then the user's turn since the mark",
      entries: [user('u1', MAIL), result('r1'), user('u2', 'hi'), result('r2')],
      sinceId: null,
      mailOnly: false,
    },
    {
      given: "only the last turn's late result since the mark",
      entries: [user('u1', MAIL), reply('a1'), result('r1')],
      sinceId: 'a1',
      mailOnly: false,
    },
    {
      given: 'no message since the mark',
      entries: [user('u1', MAIL), result('r1'), reply('a2'), result('r2')],
      sinceId: 'r1',
      mailOnly: false,
    },
    {
      given: 'a mark no longer held',
      entries: [user('u0', 'hi'), result('r0'), user('u1', MAIL), result('r1')],
      sinceId: 'gone',
      mailOnly: true,
    },
  ])(
    'tookInMailOnly reads the turns since the mark ($given)',
    ({ entries, sinceId, mailOnly }) => {
      expect(tookInMailOnly(entries, sinceId)).toBe(mailOnly);
    },
  );

  // Breaks if a turn end loses the reply of a turn a chat-only row hid, or gets one the row drew.
  it.each([
    {
      given: 'a mail turn',
      entries: [user('u1', MAIL), reply('a1', ' Merged. '), result('r1')],
      reply: 'Merged.' as string | null,
    },
    {
      given: "a mail turn then the user's turn with no idle between",
      entries: [
        user('u1', MAIL),
        reply('a1', 'Merged.'),
        result('r1'),
        user('u2', 'hi'),
        reply('a2', 'Hello.'),
        result('r2'),
      ],
      reply: 'Merged.',
    },
    {
      given: 'a reply before a second message joined, then only tool calls',
      entries: [
        user('u1', MAIL),
        reply('a1', 'Looking.'),
        user('u2', EVENT),
        result('r1'),
      ],
      reply: 'Looking.',
    },
    {
      given: "the user's turn",
      entries: [user('u1', 'go'), reply('a1', 'Done.'), result('r1')],
      reply: null,
    },
    {
      given: "a subagent's text and a blank reply",
      entries: [
        user('u1', MAIL),
        reply('a1', 'sub', 'agent-1'),
        reply('a2', '  '),
        result('r1'),
      ],
      reply: null,
    },
  ])(
    "mailTurnReply reads the hidden turns' last text ($given)",
    ({ entries, reply: replyEntry }) => {
      expect(mailTurnReply([result('r0'), ...entries], 'r0')).toBe(replyEntry);
    },
  );
});

// Breaks if a reload keeps a reply the row drew or a turn still running, takes a
// turn's first text for its last, or gives a reply another turn's mail.
describe('mailTurnReplies', () => {
  it('reads the reply and the mail of each finished turn mail alone started', () => {
    const entries = [
      user('u1', MAIL),
      reply('a1', 'Reading it.'),
      user('u2', EVENT),
      lastOfTurn(reply('a2', ' Filed. ')),
      user('u3', MAIL),
      lastOfTurn(tellUser('t3', 'Done')),
      user('u4', 'go on'),
      lastOfTurn(reply('a4', 'Going.')),
      user('u7', MAIL),
      reply('a7', 'Let me check.'),
      lastOfTurn(tellUser('t7', 'cut here')),
      user('u8', MAIL),
      lastOfTurn(errorNotice('n8')),
      user('u5', EVENT),
      reply('a5', 'Built.'),
      result('r5'),
      user('u6', MAIL),
      reply('a6', 'Still at it.'),
    ];

    expect(mailTurnReplies(entries)).toEqual([
      { mailIds: [41, 42], reply: 'Filed.' },
      { mailIds: [42], reply: 'Built.' },
    ]);
  });
});

describe('mailIdsIn', () => {
  it('names the mail still owed, then the mail held', () => {
    expect(mailIdsIn(`${stillOwedLine([7, 8])}\n\n${MAIL}`)).toEqual([
      7, 8, 41,
    ]);
  });

  // Breaks if mail a brief quotes counts as taken in.
  it('names none of the mail a brief quotes', () => {
    const brief = writtenBy(
      { app: 'workflow' },
      `${stillOwedLine([7])}\n${MAIL}`,
    );

    expect(mailIdsIn(`${EVENT}\n\n${MAIL_END_LINE}\n\n${brief}`)).toEqual([42]);
  });

  // Breaks if a turn a retry's short line started reads as the user's.
  it('counts a turn the still-owed line started as mail alone', () => {
    const entries = [user('u1', stillOwedLine([7])), reply('a1')];

    expect([...mailTurnEntryIds(entries, () => false)]).toContain('a1');
  });
});
