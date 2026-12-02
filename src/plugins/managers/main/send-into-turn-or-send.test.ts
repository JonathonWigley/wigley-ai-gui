import { describe, expect, it } from 'vitest';
import { sendIntoTurnOrSend } from './send-into-turn-or-send';

// A send, as [row id, text, the call that took it].
type Sent = [string, string, 'into' | 'send'];

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('sendIntoTurnOrSend', () => {
  // Breaks if a joined turn is sent again, a turn not joined gets no `send`, a rejected `sendIntoTurn` is followed by a
  // `send`, or a rejection goes untold.
  it.each<{
    given: string;
    intoTurn: 'joined' | 'not joined' | 'rejects';
    sendRejects?: true;
    sent: Sent[];
    notSent: string[];
  }>([
    {
      given: 'the turn joined',
      intoTurn: 'joined',
      sent: [['row-m', 'Hello', 'into']],
      notSent: [],
    },
    {
      given: 'the turn not joined',
      intoTurn: 'not joined',
      sent: [
        ['row-m', 'Hello', 'into'],
        ['row-m', 'Hello', 'send'],
      ],
      notSent: [],
    },
    {
      given: 'a send that rejects',
      intoTurn: 'not joined',
      sendRejects: true,
      sent: [
        ['row-m', 'Hello', 'into'],
        ['row-m', 'Hello', 'send'],
      ],
      notSent: ['gone'],
    },
    {
      given: 'a sendIntoTurn that rejects',
      intoTurn: 'rejects',
      sent: [['row-m', 'Hello', 'into']],
      notSent: ['gone'],
    },
  ])('sendIntoTurnOrSend_JoinsElseSends: $given', async (row) => {
    const sent: Sent[] = [];
    const notSent: string[] = [];

    sendIntoTurnOrSend(
      {
        sendIntoTurn: async (sessionId, message) => {
          sent.push([sessionId, message.text, 'into']);
          if (row.intoTurn === 'rejects') {
            throw new Error('gone');
          }
          return row.intoTurn === 'joined';
        },
        send: async (sessionId, message) => {
          sent.push([sessionId, message.text, 'send']);
          if (row.sendRejects === true) {
            throw new Error('gone');
          }
        },
      },
      'row-m',
      'Hello',
      (reason) => notSent.push(reason),
    );
    await settle();

    expect({ sent, notSent }).toEqual({ sent: row.sent, notSent: row.notSent });
  });
});
