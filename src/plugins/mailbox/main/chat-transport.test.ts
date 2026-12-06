import { describe, expect, it, vi } from 'vitest';
import type { MailNote, UserMessage } from '../../../contracts/agent';
import type { ChatSessionInfo, SendPrefix } from '../../chat/contract';
import type { LeadBatch, MailKind, OwedMail, Sender } from '../contract';
import { createChatTransport } from './chat-transport';
import { mailMessage, stoppedWorker } from './mail-store.test-support';

const ROW = 'row-m';

type ChatState = Pick<ChatSessionInfo, 'activity' | 'running' | 'userStopped'>;

const IDLE: ChatState = { activity: 'idle', running: true, userStopped: false };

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
  } = {},
): OwedMail {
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
              waitingOn: null,
            }
          : null,
    }),
    copy: fields.copy ?? false,
    forwarded: null,
  };
}

// The transport over a fake of chat's exports: `ROW` has profile `work` and
// `state`; `turnStarted` and `turnFinished` are fired by the test.
function startTransport(state: ChatState = IDLE) {
  const fake = {
    state: state as ChatState | undefined,
    profile: 'work' as string | null,
    prefixReader: null as
      | ((row: { rowId: string }) => SendPrefix | null)
      | null,
    turnStarted: (_rowId: string, _turn: number): void => undefined,
  };
  const sendIntoTurn = vi.fn(
    async (_rowId: string, _message: UserMessage) => true,
  );
  const sendForReview = vi.fn(
    async (_rowId: string, _message: UserMessage): Promise<number | null> => 9,
  );
  const transport = createChatTransport({
    chat: {
      profileOf: () => fake.profile,
      sendIntoTurn,
      sendForReview,
      addSendPrefix: (read) => {
        fake.prefixReader = read;
        return { dispose: () => (fake.prefixReader = null) };
      },
    },
    chatState: () => fake.state,
    onTurnStarted: (listener) => {
      fake.turnStarted = listener;
      return { dispose() {} };
    },
    onTurnFinished: () => ({ dispose() {} }),
    onProcessStarted: () => ({ dispose() {} }),
  });
  return { fake, transport, sendIntoTurn, sendForReview };
}

// The message of the one write `deliver` makes for `batch`.
async function writtenFor(batch: readonly OwedMail[]): Promise<UserMessage> {
  const { transport, sendIntoTurn } = startTransport();
  await transport.deliver(ROW, batch, 'into-turn');
  return sendIntoTurn.mock.calls[0][1];
}

function leadBatch(mail: readonly OwedMail[]) {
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
      state: { activity: 'idle', running: false, userStopped: true },
      expected: 'user-stopped',
    },
    {
      name: 'a resting row',
      profile: 'work',
      state: { activity: 'idle', running: false, userStopped: false },
      expected: 'resting',
    },
    { name: 'an idle row', profile: 'work', state: IDLE, expected: 'idle' },
    {
      name: 'a working row',
      profile: 'work',
      state: { activity: 'working', running: true, userStopped: false },
      expected: 'in-turn',
    },
    {
      name: 'a waiting row',
      profile: 'work',
      state: { activity: 'waiting', running: true, userStopped: false },
      expected: 'in-turn',
    },
  ])('maps $name to $expected', ({ profile, state, expected }) => {
    const { fake, transport } = startTransport();
    fake.profile = profile;
    fake.state = state;

    expect(transport.stateOf(ROW)).toBe(expected);
  });

  it.each<{
    mode: 'into-turn' | 'start-turn';
    intoTurn: boolean;
    review: number | null;
    expected: unknown;
  }>([
    {
      mode: 'into-turn',
      intoTurn: true,
      review: 9,
      expected: { taken: true, turn: 4 },
    },
    {
      mode: 'into-turn',
      intoTurn: false,
      review: 9,
      expected: { taken: false },
    },
    {
      mode: 'start-turn',
      intoTurn: true,
      review: 9,
      expected: { taken: true, turn: 9 },
    },
    {
      mode: 'start-turn',
      intoTurn: true,
      review: null,
      expected: { taken: false },
    },
  ])(
    'delivers $mode through its chat call (into turn $intoTurn, review $review)',
    async ({ mode, intoTurn, review, expected }) => {
      const { fake, transport, sendIntoTurn, sendForReview } = startTransport();
      sendIntoTurn.mockResolvedValue(intoTurn);
      sendForReview.mockResolvedValue(review);
      fake.turnStarted(ROW, 3);
      fake.turnStarted(ROW, 4);

      const outcome = await transport.deliver(ROW, [owed(1)], mode);

      const called = mode === 'into-turn' ? sendIntoTurn : sendForReview;
      expect(outcome).toEqual(expected);
      expect(called).toHaveBeenCalledWith(
        ROW,
        expect.objectContaining({ mail: [expect.objectContaining({ id: 1 })] }),
      );
    },
  );

  it.each<{ name: string; startedBeforeDelivered: boolean }>([
    { name: 'before', startedBeforeDelivered: true },
    { name: 'after', startedBeforeDelivered: false },
  ])(
    'takes a lead with the turn that starts after the read when delivered comes $name it',
    ({ startedBeforeDelivered }) => {
      const { fake, transport } = startTransport();
      const batch = leadBatch([owed(1)]);
      transport.addLead(() => batch);
      fake.turnStarted(ROW, 3);

      const prefix = fake.prefixReader?.({ rowId: ROW });
      if (startedBeforeDelivered) {
        fake.turnStarted(ROW, 4);
        prefix?.delivered();
      } else {
        prefix?.delivered();
        fake.turnStarted(ROW, 4);
      }
      fake.turnStarted(ROW, 5);

      expect(prefix?.mail?.map(({ id }) => id)).toEqual([1]);
      expect(prefix?.text).toContain('subject 1');
      expect(batch.taken.mock.calls).toEqual([[4]]);
      expect(batch.returned).not.toHaveBeenCalled();
    },
  );

  it('reads no lead for a row in a turn', () => {
    const { fake, transport } = startTransport({
      activity: 'working',
      running: true,
      userStopped: false,
    });
    const read = vi.fn(() => leadBatch([owed(1)]));
    transport.addLead(read);

    expect(fake.prefixReader?.({ rowId: ROW })).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  // Breaks if a note's sender, kind, copy or event is mapped wrongly, or items are merged or reordered.
  it.each<{ batch: string; mail: OwedMail[]; expected: MailNote[] }>([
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
