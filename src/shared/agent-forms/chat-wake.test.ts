import { describe, expect, it } from 'vitest';
import type { UserMessage } from '../../contracts/agent';
import type {
  AgentFormPostedApproval,
  AgentFormWake,
} from '../../contracts/agent-forms';
import {
  type ChatFormWakeMessage,
  type ChatFormWakeTarget,
  createChatFormWake,
  NO_FORM_WAKE,
} from './chat-wake';

const TEXT = 'The user submitted the round "Naming" in the forms app.';
const APPROVAL = 'Approved in form: push main past PR protection';

// A chat whose `profileOf` answers `profile` for every session, recording
// each send: `sentForReview` holds the wakes, settled with `reviewResult`,
// and `sentIntoTurn` the sends into a running turn, settled with
// `sendResult`.
function fakeChat(
  profile: string | null,
  sendResult: () => Promise<void> = () => Promise.resolve(),
  reviewResult: () => Promise<number | null> = () => Promise.resolve(1),
): ChatFormWakeTarget & {
  sentForReview: [string, ChatFormWakeMessage][];
  sentIntoTurn: [string, ChatFormWakeMessage][];
} {
  const sentForReview: [string, ChatFormWakeMessage][] = [];
  const sentIntoTurn: [string, ChatFormWakeMessage][] = [];
  return {
    sentForReview,
    sentIntoTurn,
    profileOf: () => profile,
    sendForReview: (sessionId, message) => {
      sentForReview.push([sessionId, message]);
      return reviewResult();
    },
    sendIntoTurn: async (sessionId, message) => {
      sentIntoTurn.push([sessionId, message]);
      await sendResult();
      return true;
    },
  };
}

describe('createChatFormWake', () => {
  // Breaks if a session the wake cannot reach returns its forms at once, so
  // their answers never arrive, or a session chat owns still waits.
  it.each([
    {
      wake: 'chat, a session with a profile',
      profile: 'claude',
      isWakeable: true,
    },
    { wake: 'chat, a session without one', profile: null, isWakeable: false },
    { wake: 'NO_FORM_WAKE', profile: 'claude', isWakeable: false },
  ])(
    'canWake answers $isWakeable for $wake',
    ({ wake, profile, isWakeable }) => {
      const subject =
        wake === 'NO_FORM_WAKE'
          ? NO_FORM_WAKE
          : createChatFormWake(fakeChat(profile), () => {});

      expect(subject.canWake('s1')).toBe(isWakeable);
    },
  );

  // Breaks if the wake reports a send no turn took in as heard, so an
  // approval is marked posted the agent never saw, or if it reaches a
  // session chat does not own.
  it.each<{
    case: string;
    profile: string | null;
    reviewResult: () => Promise<number | null>;
    isHeard: boolean;
    sent: [string, UserMessage][];
    isLogged: boolean;
  }>([
    {
      case: 'a turn took it in',
      profile: 'claude',
      reviewResult: () => Promise.resolve(3),
      isHeard: true,
      sent: [['s1', { text: TEXT, images: [], byUser: true }]],
      isLogged: false,
    },
    {
      case: 'no turn took it in',
      profile: 'claude',
      reviewResult: () => Promise.resolve(null),
      isHeard: false,
      sent: [['s1', { text: TEXT, images: [], byUser: true }]],
      isLogged: false,
    },
    {
      case: 'the send rejects',
      profile: 'claude',
      reviewResult: () => Promise.reject(new Error('process gone')),
      isHeard: false,
      sent: [['s1', { text: TEXT, images: [], byUser: true }]],
      isLogged: true,
    },
    {
      case: 'chat does not own the session',
      profile: null,
      reviewResult: () => Promise.resolve(3),
      isHeard: false,
      sent: [],
      isLogged: false,
    },
  ])(
    'a wake reports whether it was heard when $case',
    async ({ profile, reviewResult, isHeard, sent, isLogged }) => {
      const chat = fakeChat(profile, undefined, reviewResult);
      const logged: string[] = [];

      const heard = await createChatFormWake(chat, (message: string) =>
        logged.push(message),
      ).formFinishedUnheard('s1', TEXT);

      expect(heard).toBe(isHeard);
      expect(chat.sentForReview).toEqual(sent);
      expect(chat.sentIntoTurn).toEqual([]);
      expect(logged.some((line) => line.includes('process gone'))).toBe(
        isLogged,
      );
    },
  );

  it.each([
    {
      session: 'owned by chat',
      profile: 'claude',
      expected: [['s1', { text: APPROVAL, images: [], byUser: true }]],
      isQueued: true,
    },
    {
      session: 'chat does not own',
      profile: null,
      expected: [],
      isQueued: false,
    },
  ])(
    'sends a message ahead of the answers into the turn of a session $session',
    async ({ profile, expected, isQueued }) => {
      const chat = fakeChat(profile);

      const queued = await createChatFormWake(chat, () => {}).sendBeforeAnswers(
        's1',
        APPROVAL,
      );

      expect(queued).toBe(isQueued);
      expect(chat.sentIntoTurn).toEqual(expected);
      expect(chat.sentForReview).toEqual([]);
    },
  );

  it('settles a message ahead of the answers whose send rejects, logging it', async () => {
    const chat = fakeChat('claude', () =>
      Promise.reject(new Error('process gone')),
    );
    const logged: string[] = [];

    const queued = await createChatFormWake(chat, (message: string) =>
      logged.push(message),
    ).sendBeforeAnswers('s1', APPROVAL);

    expect(queued).toBe(false);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain('process gone');
  });

  const APPROVALS: readonly AgentFormPostedApproval[] = [
    {
      roundId: 'round-1',
      action: 'push main past PR protection',
      text: APPROVAL,
    },
    {
      roundId: 'round-1',
      action: 'tag the release',
      text: 'Approved in form: tag the release',
    },
  ];

  it.each<{ method: 'formFinishedUnheard' | 'sendBeforeAnswers' }>([
    { method: 'formFinishedUnheard' },
    { method: 'sendBeforeAnswers' },
  ])('approvals_Given_OnTheMessage: $method', async ({ method }) => {
    const chat = fakeChat('claude');
    const wake: AgentFormWake = createChatFormWake(chat, () => {});

    await wake[method]('s1', TEXT, APPROVALS);

    expect([...chat.sentForReview, ...chat.sentIntoTurn]).toEqual([
      ['s1', { text: TEXT, images: [], byUser: true, approvals: APPROVALS }],
    ]);
  });

  it.each<{
    method: 'formFinishedUnheard' | 'sendBeforeAnswers';
    given: string;
    approvals: readonly AgentFormPostedApproval[] | undefined;
  }>([
    { method: 'formFinishedUnheard', given: 'empty', approvals: [] },
    { method: 'formFinishedUnheard', given: 'absent', approvals: undefined },
    { method: 'sendBeforeAnswers', given: 'empty', approvals: [] },
    { method: 'sendBeforeAnswers', given: 'absent', approvals: undefined },
  ])(
    'approvals_EmptyOrAbsent_NoKey: $method, $given',
    async ({ method, approvals }) => {
      const chat = fakeChat('claude');
      const wake: AgentFormWake = createChatFormWake(chat, () => {});

      await wake[method]('s1', TEXT, approvals);

      const sent = [...chat.sentForReview, ...chat.sentIntoTurn];
      expect(sent).toHaveLength(1);
      expect(sent[0][1]).not.toHaveProperty('approvals');
    },
  );
});
