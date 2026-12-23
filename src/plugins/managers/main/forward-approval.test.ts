import { describe, expect, it, vi } from 'vitest';
import type { OutgoingMessage, PostedApproval } from '../../chat/contract';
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
    m: { answersForms: false },
    m2: { answersForms: false },
  },
  workers: { w: 'm', w2: 'm2' },
  ended: {},
};

// Form `r` of `m` approved two actions; form `empty` approved none.
const APPROVED: Record<string, readonly string[]> = {
  'm/r': ['push main', 'delete branch old'],
  'm/empty': [],
};

// What the user typed in `m`'s chat, oldest first.
const TYPED: Record<string, readonly string[]> = {
  m: [
    'push it later',
    'no',
    'yes, push it to origin',
    String.raw`merge "main" from C:\repo`,
    'thanks',
  ],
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

const CHAT_LINE = `The user wrote in their manager's chat: "yes, push it to origin"`;

const FORM_APPROVALS: readonly PostedApproval[] = [
  {
    roundId: 'r',
    action: 'push main',
    text: 'Approved in form: push main',
  },
  {
    roundId: 'r',
    action: 'delete branch old',
    text: 'Approved in form: delete branch old',
  },
];

const CHAT_APPROVALS: readonly PostedApproval[] = [
  { roundId: null, action: 'yes, push it to origin', text: CHAT_LINE },
];

type Forward = ReturnType<typeof forwardApproval>;

// Fakes for every dep: `sendIntoTurn` joins the turn unless `joinsTurn` is false.
function setUp(options: { joinsTurn?: boolean } = {}) {
  const chat = {
    send: vi.fn(async () => undefined),
    sendIntoTurn: vi.fn(async () => options.joinsTurn ?? true),
  };
  const deps: ForwardApprovalDeps = {
    state: () => STATE,
    approvedActions: async (rowId, roundId) =>
      APPROVED[`${rowId}/${roundId}`] ?? null,
    userTyped: (sessionId) => TYPED[sessionId] ?? [],
    chat,
  };
  return { chat, forward: forwardApproval(deps) };
}

function byUser(
  text: string,
  approvals: readonly PostedApproval[],
): OutgoingMessage {
  return { text, images: [], byUser: true, approvals };
}

describe('forwardApproval', () => {
  // Breaks if the lines are not the forms approval lines, are split into several messages, or lose `byUser` or an
  // approval.
  it('forwardFormApproval_PostsTheApprovedLines', async () => {
    const { chat, forward } = setUp();

    await forward.forwardFormApproval(FORM_RUN);

    expect(chat.sendIntoTurn).toHaveBeenCalledExactlyOnceWith(
      'w',
      byUser(FORM_LINES, FORM_APPROVALS),
    );
    expect(chat.send).not.toHaveBeenCalled();
  });

  // Breaks if an older match wins, only the quote is posted instead of the whole message, a quote mark or backslash
  // goes unescaped into the line, or the approval's action is escaped too.
  it.each<{ given: string; quote: string; action: string; text: string }>([
    {
      given: 'a quote two messages hold',
      quote: 'push it',
      action: 'yes, push it to origin',
      text: CHAT_LINE,
    },
    {
      given: 'a message with quote marks and a backslash',
      quote: 'merge',
      action: String.raw`merge "main" from C:\repo`,
      text: String.raw`The user wrote in their manager's chat: "merge \"main\" from C:\\repo"`,
    },
  ])(
    'forwardChatApproval_PostsTheWholeTypedMessage: $given',
    async ({ quote, action, text }) => {
      const { chat, forward } = setUp();

      await forward.forwardChatApproval({
        ...CHAT_RUN,
        arg: { worker: 'w', quote },
      });

      expect(chat.sendIntoTurn).toHaveBeenCalledExactlyOnceWith(
        'w',
        byUser(text, [{ roundId: null, action, text }]),
      );
    },
  );

  // Breaks if a quote padded with spaces fails to match, or the approval holds the quote as its action.
  it('forwardChatApproval_TrimsTheQuote', async () => {
    const { chat, forward } = setUp();

    await forward.forwardChatApproval({
      ...CHAT_RUN,
      arg: { worker: 'w', quote: '  push it  ' },
    });

    expect(chat.sendIntoTurn).toHaveBeenCalledExactlyOnceWith(
      'w',
      byUser(CHAT_LINE, CHAT_APPROVALS),
    );
  });

  // Breaks if a resting worker's refused `sendIntoTurn` drops the message or its approvals.
  it.each<{
    given: string;
    run: (forward: Forward) => Promise<void>;
    message: OutgoingMessage;
  }>([
    {
      given: 'a form',
      run: (forward) => forward.forwardFormApproval(FORM_RUN),
      message: byUser(FORM_LINES, FORM_APPROVALS),
    },
    {
      given: 'a chat quote',
      run: (forward) => forward.forwardChatApproval(CHAT_RUN),
      message: byUser(CHAT_LINE, CHAT_APPROVALS),
    },
  ])('forward_FallsBackToSend: $given', async ({ run, message }) => {
    const { chat, forward } = setUp({ joinsTurn: false });

    await run(forward);

    expect(chat.sendIntoTurn).toHaveBeenCalledExactlyOnceWith('w', message);
    expect(chat.send).toHaveBeenCalledExactlyOnceWith('w', message);
  });

  // Breaks if any guard is dropped, or a guard posts before it refuses.
  it.each<{
    given: string;
    run: (forward: Forward) => Promise<void>;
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
  ])('forward_Refuses: $given', async ({ run, error }) => {
    const { chat, forward } = setUp();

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
