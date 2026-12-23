import { describe, expect, it, vi } from 'vitest';
import type {
  MailNote,
  TurnBlock,
  UserMessage,
} from '../../../contracts/agent';
import type { ChatSessionInfo, SendPrefix } from '../../chat/contract';
import type { LeadBatch, MailKind, OutgoingMail, Sender } from '../contract';
import { createChatTransport } from './chat-transport';
import { mailMessage, stoppedWorker } from './mail-store.test-support';

const ROW = 'row-m';

type ChatState = Pick<
  ChatSessionInfo,
  'activity' | 'running' | 'userStopped' | 'blocked'
>;

const IDLE: ChatState = {
  activity: 'idle',
  running: true,
  userStopped: false,
  blocked: null,
};

const LIMIT: TurnBlock = {
  reason: 'limit',
  message: 'Limit reached',
  resetsAt: null,
};

const ANN: Sender = { agent: { rowId: 'row-a', agentId: null, title: 'Ann' } };
const BEN: Sender = { agent: { rowId: 'row-b', agentId: null, title: 'Ben' } };

function note(
  id: number,
  from: string,
  kind: string,
  subject: string,
): MailNote {
  return { id, from, kind, subject, copy: false, event: false };
}

function owed(
  id: number,
  fields: {
    kind?: MailKind;
    from?: Sender;
    body?: string;
    copy?: boolean;
    inConversation?: boolean;
  } = {},
): OutgoingMail {
  const body = fields.body ?? `subject ${id}`;
  return {
    message: mailMessage({
      id,
      kind: fields.kind ?? 'note',
      from: fields.from ?? ANN,
      body,
      subject: body,
      to: [ROW],
      data:
        fields.kind === 'worker-stopped'
          ? {
              kind: 'worker-stopped',
              worker: stoppedWorker('row-w1'),
              needsManager: true,
              terminal: null,
              waitingOn: null,
              refusal: null,
            }
          : null,
    }),
    copy: fields.copy ?? false,
    forwarded: null,
    inConversation: fields.inConversation ?? false,
  };
}

// The transport over a fake of chat's exports: `ROW` has profile `work` and
// `state`, and `sendForReview` resolves turn 9.
function startTransport(state: ChatState = IDLE) {
  const fake = {
    state: state as ChatState | undefined,
    profile: 'work' as string | null,
    prefixReader: null as
      | ((row: { rowId: string }) => SendPrefix | null)
      | null,
  };
  const sendForReview = vi.fn(
    async (_rowId: string, _message: UserMessage): Promise<number | null> => 9,
  );
  const transport = createChatTransport({
    chat: {
      profileOf: () => fake.profile,
      sendForReview,
      addSendPrefix: (read) => {
        fake.prefixReader = read;
        return { dispose: () => (fake.prefixReader = null) };
      },
    },
    chatState: () => fake.state,
    onTurnFinished: () => ({ dispose() {} }),
    onProcessStarted: () => ({ dispose() {} }),
    onMailTakenInLate: () => ({ dispose() {} }),
    onMailKept: () => ({ dispose() {} }),
    onContextReset: () => ({ dispose() {} }),
    onUnblocked: () => ({ dispose() {} }),
  });
  return { fake, transport, sendForReview };
}

// The message of the one write `deliver` makes for `batch`.
async function writtenFor(
  batch: readonly OutgoingMail[],
): Promise<UserMessage> {
  const { transport, sendForReview } = startTransport();
  await transport.deliver(ROW, batch);
  return sendForReview.mock.calls[0][1];
}

function leadBatch(mail: readonly OutgoingMail[]) {
  return {
    mail,
    taken: vi.fn<(turn: number) => void>(),
    returned: vi.fn<() => void>(),
  } satisfies LeadBatch;
}

describe('createChatTransport', () => {
  it.each<{
    name: string;
    profile: string | null;
    state: ChatState | undefined;
    expected: string | null;
  }>([
    {
      name: 'a row chat does not own',
      profile: null,
      state: IDLE,
      expected: null,
    },
    {
      name: 'a row with no chat state',
      profile: 'work',
      state: undefined,
      expected: null,
    },
    {
      name: 'a row the user stopped',
      profile: 'work',
      state: { ...IDLE, running: false, userStopped: true },
      expected: 'user-stopped',
    },
    {
      name: 'a running row whose turns are refused',
      profile: 'work',
      state: { ...IDLE, blocked: LIMIT },
      expected: 'blocked',
    },
    {
      name: 'a resting row whose turns are refused',
      profile: 'work',
      state: { ...IDLE, running: false, blocked: LIMIT },
      expected: 'blocked',
    },
    {
      name: 'a resting row',
      profile: 'work',
      state: { ...IDLE, running: false },
      expected: 'resting',
    },
    { name: 'an idle row', profile: 'work', state: IDLE, expected: 'idle' },
    {
      name: 'a working row',
      profile: 'work',
      state: { ...IDLE, activity: 'working' },
      expected: 'in-turn',
    },
    {
      name: 'a waiting row',
      profile: 'work',
      state: { ...IDLE, activity: 'waiting' },
      expected: 'in-turn',
    },
  ])('maps $name to $expected', ({ profile, state, expected }) => {
    const { fake, transport } = startTransport();
    fake.profile = profile;
    fake.state = state;

    expect(transport.stateOf(ROW)).toBe(expected);
  });

  // Breaks if the outcome's turn is not the one chat resolved with.
  it.each<{ review: number | null; expected: unknown }>([
    { review: 9, expected: { taken: true, turn: 9 } },
    { review: null, expected: { taken: false } },
  ])(
    'delivers through sendForReview, which resolves $review',
    async ({ review, expected }) => {
      const { transport, sendForReview } = startTransport();
      sendForReview.mockResolvedValue(review);

      const outcome = await transport.deliver(ROW, [owed(1)]);

      expect(outcome).toEqual(expected);
      expect(sendForReview).toHaveBeenCalledWith(
        ROW,
        expect.objectContaining({ mail: [expect.objectContaining({ id: 1 })] }),
      );
    },
  );

  // Breaks if a lead batch is taken with a turn chat did not name, or a row in
  // a turn (a turn the agent began itself) reads no lead.
  it.each<{ name: string; state: ChatState }>([
    { name: 'an idle row', state: IDLE },
    {
      name: 'a row in a turn',
      state: { ...IDLE, activity: 'working' },
    },
  ])(
    'takes a lead with the turn chat delivered it in, for $name',
    ({ state }) => {
      const { fake, transport } = startTransport(state);
      const batch = leadBatch([owed(1)]);
      transport.addLead(() => batch);

      const prefix = fake.prefixReader?.({ rowId: ROW });
      prefix?.delivered(4);

      expect(prefix?.mail?.map(({ id }) => id)).toEqual([1]);
      expect(prefix?.text).toContain('subject 1');
      expect(batch.taken.mock.calls).toEqual([[4]]);
      expect(batch.returned).not.toHaveBeenCalled();
    },
  );

  it('returns a lead whose write came back', () => {
    const { fake, transport } = startTransport();
    const batch = leadBatch([owed(1)]);
    transport.addLead(() => batch);

    fake.prefixReader?.({ rowId: ROW })?.returned?.();

    expect(batch.returned).toHaveBeenCalledOnce();
    expect(batch.taken).not.toHaveBeenCalled();
  });

  // Breaks if a retry writes mail the conversation holds a second time, or a
  // message the conversation loses before the write has no whole text to use.
  it('names in one line the mail the conversation holds, and sends the rest whole', async () => {
    const written = await writtenFor([
      owed(5, { inConversation: true }),
      owed(6, { inConversation: true }),
      owed(7),
    ]);

    expect(written.text.split('\n\n')[0]).toBe(
      '[#5, #6 above still to act on]',
    );
    expect(written.text).not.toContain('subject 5');
    expect(written.text).toContain('subject 7');
    expect(written.wholeText).toContain('subject 5');
    expect(written.wholeText).toContain('subject 6');
    expect(written.wholeText).toContain('subject 7');
    expect(written.wholeText).not.toContain('still to act on');
    expect(written.mail?.map(({ id }) => id)).toEqual([5, 6, 7]);
  });

  it('gives no whole text to mail sent whole', async () => {
    expect(await writtenFor([owed(5)])).not.toHaveProperty('wholeText');
  });

  // Breaks if a note's sender, kind, copy or event is mapped wrongly, or items are merged or reordered.
  it.each<{ batch: string; mail: OutgoingMail[]; expected: MailNote[] }>([
    {
      batch: "an agent's item",
      mail: [owed(5, { kind: 'question', from: ANN, body: 'First' })],
      expected: [note(5, 'Ann', 'question', 'First')],
    },
    {
      batch: 'a copy',
      mail: [owed(5, { from: ANN, body: 'First', copy: true })],
      expected: [{ ...note(5, 'Ann', 'note', 'First'), copy: true }],
    },
    {
      batch: 'an app event',
      mail: [
        owed(7, {
          kind: 'worker-stopped',
          from: { app: 'managers' },
          body: 'Stopped',
        }),
      ],
      expected: [
        {
          ...note(7, 'app:managers', 'worker-stopped', 'Stopped'),
          event: true,
        },
      ],
    },
    {
      batch: 'two items',
      mail: [
        owed(6, { from: ANN, body: 'Second' }),
        owed(2, { kind: 'answer', from: BEN, body: 'Other' }),
      ],
      expected: [
        note(6, 'Ann', 'note', 'Second'),
        note(2, 'Ben', 'answer', 'Other'),
      ],
    },
  ])('writes the mail notes of $batch', async ({ mail, expected }) => {
    const written = await writtenFor(mail);

    expect(written.mail).toEqual(expected);
    expect(written).not.toHaveProperty('notice');
  });
});
