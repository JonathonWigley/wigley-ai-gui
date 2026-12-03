import { describe, expect, it } from 'vitest';
import { type ChatEntry, MAIN_AGENT_ID } from '../../contracts/agent';
import { frameNotice } from './notice-frame';
import { noticeTurnEntryIds, tookInNoticesOnly } from './notice-turns';

const NOTICE = frameNotice({ from: 'Docs audit', kind: 'stopped' }, 'done');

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

function reply(id: string): ChatEntry {
  return {
    kind: 'assistant',
    id,
    at: 0,
    agentId: MAIN_AGENT_ID,
    text: '.',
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

describe('notice turns', () => {
  // Breaks if a turn the user's own message started or joined is left out, or a worker-woken turn is drawn.
  it.each([
    {
      given: 'a turn a notice started',
      entries: [user('u1', NOTICE), reply('a1'), result('r1')],
      hidden: ['u1', 'a1', 'r1'],
    },
    {
      given: "a turn the user's message started",
      entries: [user('u1', 'go on'), reply('a1'), result('r1')],
      hidden: [],
    },
    {
      given: "a notice turn the user's message joins",
      entries: [
        user('u1', NOTICE),
        reply('a1'),
        user('u2', 'wait'),
        result('r1'),
      ],
      hidden: [],
    },
    {
      given: "a notice with the user's text in one message",
      entries: [user('u1', `${NOTICE}\n\nship it`), reply('a1'), result('r1')],
      hidden: [],
    },
    {
      given: 'a notice with an image',
      entries: [user('u1', NOTICE, 1), reply('a1'), result('r1')],
      hidden: [],
    },
    {
      given: 'a notice turn still running',
      entries: [
        user('u0', 'hi'),
        result('r0'),
        user('u1', NOTICE),
        reply('a1'),
      ],
      hidden: ['u1', 'a1'],
    },
    {
      given: 'an error in a notice turn',
      entries: [user('u1', NOTICE), errorNotice('e1'), result('r1')],
      hidden: ['u1', 'r1'],
    },
    {
      given: 'a turn that took in no message',
      entries: [reply('a1'), result('r1')],
      hidden: [],
    },
  ])(
    'noticeTurnEntryIds_LeavesOutWorkerWokenTurns ($given)',
    ({ entries, hidden }) => {
      expect([...noticeTurnEntryIds(entries)]).toEqual(hidden);
    },
  );

  // Breaks if a turn end reports notices alone for a turn the user's message started, or misses a worker-woken one.
  it.each([
    {
      given: 'a notice turn since the mark',
      entries: [
        user('u0', 'hi'),
        result('r0'),
        user('u1', NOTICE),
        reply('a1'),
        result('r1'),
      ],
      sinceId: 'r0',
      noticesOnly: true,
    },
    {
      given: "the user's turn since the mark",
      entries: [
        user('u0', NOTICE),
        result('r0'),
        user('u1', 'hi'),
        result('r1'),
      ],
      sinceId: 'r0',
      noticesOnly: false,
    },
    {
      given: "a notice turn then the user's turn since the mark",
      entries: [
        user('u1', NOTICE),
        result('r1'),
        user('u2', 'hi'),
        result('r2'),
      ],
      sinceId: null,
      noticesOnly: false,
    },
    {
      given: "only the last turn's late result since the mark",
      entries: [user('u1', NOTICE), reply('a1'), result('r1')],
      sinceId: 'a1',
      noticesOnly: false,
    },
    {
      given: 'no message since the mark',
      entries: [user('u1', NOTICE), result('r1'), reply('a2'), result('r2')],
      sinceId: 'r1',
      noticesOnly: false,
    },
    {
      given: 'a mark no longer held',
      entries: [
        user('u0', 'hi'),
        result('r0'),
        user('u1', NOTICE),
        result('r1'),
      ],
      sinceId: 'gone',
      noticesOnly: true,
    },
  ])(
    'tookInNoticesOnly_ReadsTheTurnsSinceTheMark ($given)',
    ({ entries, sinceId, noticesOnly }) => {
      expect(tookInNoticesOnly(entries, sinceId)).toBe(noticesOnly);
    },
  );
});
