import { describe, expect, it, vi } from 'vitest';
import type { ManagersState } from '../contract';
import {
  type ChatSource,
  type ForwardApprovalDeps,
  type FormSource,
  forwardApproval,
  type ForwardRun,
} from './forward-approval';

// Manager `m` with worker `w`, manager `m2` with worker `w2`.
const STATE: ManagersState = {
  managers: {
    m: { answersForms: false, workerRules: '' },
    m2: { answersForms: false, workerRules: '' },
  },
  workers: { w: 'm', w2: 'm2' },
};

// Form `r` of `m`'s host session `host-m` approved two actions; form `empty` approved none.
const APPROVED: Record<string, readonly string[]> = {
  'host-m/r': ['push main', 'delete branch old'],
  'host-m/empty': [],
};

// What the user typed in `m`'s chat, oldest first.
const TYPED: Record<string, readonly string[]> = {
  m: ['push it later', 'no', 'yes, push it to origin', 'thanks'],
};

const FORM_RUN: ForwardRun<FormSource> = {
  arg: { worker: 'w', roundId: 'r' },
  callerSessionId: 'm',
};

const CHAT_RUN: ForwardRun<ChatSource> = {
  arg: { worker: 'w', quote: 'push it' },
  callerSessionId: 'm',
};

const FORM_LINES =
  'Approved in form: push main\nApproved in form: delete branch old';

const CHAT_LINE = 'Approved by the user in "Docs": "yes, push it to origin"';

type Forward = ReturnType<typeof forwardApproval>;

// Fakes for every dep: `m` has host session `host-m` and title `Docs`; `sendIntoTurn` joins the turn unless
// `joinsTurn` is false.
function setUp(
  options: {
    joinsTurn?: boolean;
    hostSessionIds?: Record<string, string>;
  } = {},
) {
  const hostSessionIds = options.hostSessionIds ?? {
    m: 'host-m',
    m2: 'host-m2',
  };
  const chat = {
    send: vi.fn(async () => undefined),
    sendIntoTurn: vi.fn(async () => options.joinsTurn ?? true),
  };
  const deps: ForwardApprovalDeps = {
    state: () => STATE,
    hostSessionIdOf: (rowId) => hostSessionIds[rowId] ?? null,
    title: (rowId) => (rowId === 'm' ? 'Docs' : rowId),
    approvedActions: async (hostSessionId, roundId) =>
      APPROVED[`${hostSessionId}/${roundId}`] ?? null,
    userTyped: (sessionId) => TYPED[sessionId] ?? [],
    chat,
  };
  return { chat, forward: forwardApproval(deps) };
}

function byUser(text: string) {
  return { text, images: [], byUser: true };
}

describe('forwardApproval', () => {
  // Breaks if the lines are not the forms approval lines, are split into several messages, or lose `byUser`.
  it('forwardFormApproval_PostsTheApprovedLines', async () => {
    const { chat, forward } = setUp();

    await forward.forwardFormApproval(FORM_RUN);

    expect(chat.sendIntoTurn).toHaveBeenCalledExactlyOnceWith(
      'w',
      byUser(FORM_LINES),
    );
    expect(chat.send).not.toHaveBeenCalled();
  });

  // Breaks if an older match wins, or only the quote is posted instead of the whole message.
  it('forwardChatApproval_PostsTheWholeTypedMessage', async () => {
    const { chat, forward } = setUp();

    await forward.forwardChatApproval(CHAT_RUN);

    expect(chat.sendIntoTurn).toHaveBeenCalledExactlyOnceWith(
      'w',
      byUser(CHAT_LINE),
    );
  });

  // Breaks if a quote padded with spaces fails to match.
  it('forwardChatApproval_TrimsTheQuote', async () => {
    const { chat, forward } = setUp();

    await forward.forwardChatApproval({
      ...CHAT_RUN,
      arg: { worker: 'w', quote: '  push it  ' },
    });

    expect(chat.sendIntoTurn).toHaveBeenCalledExactlyOnceWith(
      'w',
      byUser(CHAT_LINE),
    );
  });

  // Breaks if a resting worker's refused `sendIntoTurn` drops the message.
  it.each<{
    given: string;
    run: (forward: Forward) => Promise<void>;
    text: string;
  }>([
    {
      given: 'a form',
      run: (forward) => forward.forwardFormApproval(FORM_RUN),
      text: FORM_LINES,
    },
    {
      given: 'a chat quote',
      run: (forward) => forward.forwardChatApproval(CHAT_RUN),
      text: CHAT_LINE,
    },
  ])('forward_FallsBackToSend: $given', async ({ run, text }) => {
    const { chat, forward } = setUp({ joinsTurn: false });

    await run(forward);

    expect(chat.send).toHaveBeenCalledExactlyOnceWith('w', byUser(text));
  });

  // Breaks if any guard is dropped, or a guard posts before it refuses.
  it.each<{
    given: string;
    run: (forward: Forward) => Promise<void>;
    hostSessionIds?: Record<string, string>;
    error: string;
  }>([
    {
      given: 'a form run with no caller',
      run: (forward) => forward.forwardFormApproval({ arg: FORM_RUN.arg }),
      error: "managers.forwardFormApproval: run it from a manager's session",
    },
    {
      given: 'a chat run with no caller',
      run: (forward) => forward.forwardChatApproval({ arg: CHAT_RUN.arg }),
      error: "managers.forwardChatApproval: run it from a manager's session",
    },
    {
      given: 'a caller that manages another worker',
      run: (forward) =>
        forward.forwardFormApproval({ ...FORM_RUN, callerSessionId: 'm2' }),
      error: 'managers.forwardFormApproval: w is not a worker of this manager',
    },
    {
      given: 'a demo-only link, absent from the real state',
      run: (forward) =>
        forward.forwardChatApproval({
          ...CHAT_RUN,
          arg: { worker: 'd2', quote: 'push it' },
        }),
      error: 'managers.forwardChatApproval: d2 is not a worker of this manager',
    },
    {
      given: 'a manager with no host session',
      run: (forward) => forward.forwardFormApproval(FORM_RUN),
      hostSessionIds: {},
      error: 'managers.forwardFormApproval: this manager has no session yet',
    },
    {
      given: 'a form the manager does not have',
      run: (forward) =>
        forward.forwardFormApproval({
          ...FORM_RUN,
          arg: { worker: 'w', roundId: 'r9' },
        }),
      error: 'managers.forwardFormApproval: no form r9 of this manager',
    },
    {
      given: 'a form with no submitted approval',
      run: (forward) =>
        forward.forwardFormApproval({
          ...FORM_RUN,
          arg: { worker: 'w', roundId: 'empty' },
        }),
      error:
        'managers.forwardFormApproval: form empty holds no approval the user submitted',
    },
    {
      given: 'a blank quote',
      run: (forward) =>
        forward.forwardChatApproval({
          ...CHAT_RUN,
          arg: { worker: 'w', quote: ' \n ' },
        }),
      error: 'managers.forwardChatApproval: no quote',
    },
    {
      given: 'a quote that matches only in another case',
      run: (forward) =>
        forward.forwardChatApproval({
          ...CHAT_RUN,
          arg: { worker: 'w', quote: 'Push it' },
        }),
      error:
        'managers.forwardChatApproval: no message the user typed in this manager holds that quote',
    },
  ])('forward_Refuses: $given', async ({ run, hostSessionIds, error }) => {
    const { chat, forward } = setUp({ hostSessionIds });

    await expect(run(forward)).rejects.toThrow(error);
    expect(chat.sendIntoTurn).not.toHaveBeenCalled();
    expect(chat.send).not.toHaveBeenCalled();
  });

  // Breaks if a failed send is swallowed, or a rejected `sendIntoTurn` falls back to a second send.
  it('forward_RejectsWhenTheSendFails', async () => {
    const intoTurnFails = setUp();
    intoTurnFails.chat.sendIntoTurn.mockRejectedValue(new Error('turn gone'));
    const sendFails = setUp({ joinsTurn: false });
    sendFails.chat.send.mockRejectedValue(new Error('row gone'));

    await expect(
      intoTurnFails.forward.forwardFormApproval(FORM_RUN),
    ).rejects.toThrow('turn gone');
    await expect(
      sendFails.forward.forwardChatApproval(CHAT_RUN),
    ).rejects.toThrow('row gone');
    expect(intoTurnFails.chat.send).not.toHaveBeenCalled();
  });
});
