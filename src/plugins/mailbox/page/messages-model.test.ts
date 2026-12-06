import { describe, expect, it } from 'vitest';
import type {
  MailMessage,
  MailView,
  Receipt,
  ReceiptState,
  RowMail,
} from '../contract';
import type { MessageItem } from '../layouts/layout';
import {
  MESSAGES_SHOWN,
  type MessagesModelInput,
  messagesModel,
} from './messages-model';

// The section's own row.
const ME = 'row-me';
// The rows the side bar holds, by their titles now.
const TITLES: Readonly<Record<string, string>> = {
  [ME]: 'Me',
  'row-ann': 'Ann',
  'row-bo': 'Bo',
};

function titleOf(rowId: string): string | null {
  return Object.hasOwn(TITLES, rowId) ? TITLES[rowId] : null;
}

// Epoch milliseconds of local December `day`, 2026, at `hour`:`minute`.
function localAt(day: number, hour: number, minute: number): number {
  return new Date(2026, 11, day, hour, minute).getTime();
}

const NOW = localAt(2, 9, 30);

// A note from Ann to the section's row, at 08:<id> today, every optional field
// empty.
function message(
  fields: Pick<MailMessage, 'id'> & Partial<MailMessage>,
): MailMessage {
  return {
    at: localAt(2, 8, fields.id),
    from: { agent: { rowId: 'row-ann', agentId: null, title: 'Ann' } },
    to: [ME],
    toTitles: ['Me'],
    copies: [],
    kind: 'note',
    subject: `subject ${fields.id}`,
    body: `body ${fields.id}`,
    refs: [],
    important: false,
    replyTo: null,
    forwardOf: null,
    answerBy: null,
    onNoAnswer: null,
    key: null,
    data: null,
    ...fields,
  };
}

function receipt(
  messageId: number,
  rowId: string,
  state: ReceiptState,
  copy = false,
): Receipt {
  return {
    messageId,
    rowId,
    state,
    at: NOW,
    turn: state === 'delivered' ? 3 : null,
    copy,
    reason: null,
  };
}

function entry(mail: MailMessage, ...receipts: Receipt[]): RowMail {
  return { message: mail, receipts };
}

function view(
  mail: readonly RowMail[],
  replies: Readonly<Record<string, string>> = {},
): MailView {
  return { mail, held: null, replies };
}

// Two more messages than the section shows until the user asks for all.
const WINDOW_TOTAL = MESSAGES_SHOWN + 2;

function idsFrom(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

function modelOf(
  mail: readonly RowMail[],
  overrides: Partial<MessagesModelInput> = {},
) {
  return messagesModel({
    rowId: ME,
    view: view(mail),
    titleOf,
    expanded: null,
    showAll: false,
    now: NOW,
    ...overrides,
  });
}

function onlyItem(mail: RowMail): MessageItem {
  return modelOf([mail]).items[0];
}

describe('messagesModel', () => {
  // Breaks if sides flip, a sender shows its title now in place of its title at send time, a copy or a manager's
  // watched exchange loses its recipients, a recipient the side bar dropped loses its title, a gone sender gets a link,
  // or an app event or progress note stops drawing dim.
  it.each<{
    case: string;
    mail: MailMessage;
    expected: Pick<MessageItem, 'side' | 'from' | 'fromRowId' | 'dim'>;
  }>([
    {
      case: 'received from an agent, by its title at send time',
      mail: message({
        id: 1,
        from: { agent: { rowId: 'row-ann', agentId: null, title: 'Ann then' } },
      }),
      expected: {
        side: 'left',
        from: 'Ann then',
        fromRowId: 'row-ann',
        dim: false,
      },
    },
    {
      case: "the row's own send",
      mail: message({
        id: 1,
        from: { agent: { rowId: ME, agentId: 'toolu_a', title: 'Me' } },
        to: ['row-ann'],
        toTitles: ['Ann'],
      }),
      expected: { side: 'right', from: 'Me', fromRowId: ME, dim: false },
    },
    {
      case: 'an app event',
      mail: message({ id: 1, from: { app: 'builds' }, kind: 'build-finished' }),
      expected: {
        side: 'left',
        from: 'app:builds',
        fromRowId: null,
        dim: true,
      },
    },
    {
      case: 'a progress note',
      mail: message({ id: 1, kind: 'progress' }),
      expected: { side: 'left', from: 'Ann', fromRowId: 'row-ann', dim: true },
    },
    {
      case: "a copy of two workers' exchange",
      mail: message({
        id: 1,
        to: ['row-bo'],
        toTitles: ['Bo then'],
        copies: [ME],
      }),
      expected: {
        side: 'left',
        from: 'Ann → Bo',
        fromRowId: 'row-ann',
        dim: false,
      },
    },
    {
      case: 'an exchange the row sees as their manager',
      mail: message({
        id: 1,
        to: ['row-bo', 'row-gone'],
        toTitles: ['Bo', 'Gone Task'],
      }),
      expected: {
        side: 'left',
        from: 'Ann → Bo, Gone Task',
        fromRowId: 'row-ann',
        dim: false,
      },
    },
    {
      case: 'a sender the side bar no longer holds',
      mail: message({
        id: 1,
        from: {
          agent: { rowId: 'row-gone', agentId: null, title: 'Gone Task' },
        },
      }),
      expected: {
        side: 'left',
        from: 'Gone Task',
        fromRowId: null,
        dim: false,
      },
    },
  ])('messagesModel_SideAndHead ($case)', ({ mail, expected }) => {
    const { side, from, fromRowId, dim } = onlyItem(entry(mail));

    expect({ side, from, fromRowId, dim }).toEqual(expected);
  });

  // Breaks if a state that leaves the message owed reads as taken in or the reverse, an earlier receipt or another
  // row's decides, a send or a watched exchange counts, or a copy goes uncounted.
  it.each<{ case: string; mail: RowMail; notTakenIn: boolean }>([
    ...(['queued', 'held', 'returned'] as const).map((state) => ({
      case: `received, last ${state}`,
      mail: entry(message({ id: 1 }), receipt(1, ME, state)),
      notTakenIn: true,
    })),
    ...(['delivered', 'read', 'recorded'] as const).map((state) => ({
      case: `received, last ${state}`,
      mail: entry(message({ id: 1 }), receipt(1, ME, state)),
      notTakenIn: false,
    })),
    {
      case: 'delivered, then handed back',
      mail: entry(
        message({ id: 1 }),
        receipt(1, ME, 'delivered'),
        receipt(1, ME, 'returned'),
      ),
      notTakenIn: true,
    },
    {
      case: "taken in, another recipient's still queued",
      mail: entry(
        message({ id: 1, to: [ME, 'row-bo'], toTitles: ['Me', 'Bo'] }),
        receipt(1, ME, 'delivered'),
        receipt(1, 'row-bo', 'queued'),
      ),
      notTakenIn: false,
    },
    {
      case: "the row's own send, its recipient's queued",
      mail: entry(
        message({
          id: 1,
          from: { agent: { rowId: ME, agentId: null, title: 'Me' } },
          to: ['row-ann'],
          toTitles: ['Ann'],
        }),
        receipt(1, 'row-ann', 'queued'),
      ),
      notTakenIn: false,
    },
    {
      case: 'a watched exchange, its recipient queued',
      mail: entry(
        message({ id: 1, to: ['row-bo'], toTitles: ['Bo'] }),
        receipt(1, 'row-bo', 'queued'),
      ),
      notTakenIn: false,
    },
    {
      case: 'a copy to the row, queued',
      mail: entry(
        message({ id: 1, to: ['row-bo'], toTitles: ['Bo'], copies: [ME] }),
        receipt(1, 'row-bo', 'delivered'),
        receipt(1, ME, 'queued', true),
      ),
      notTakenIn: true,
    },
  ])('messagesModel_NotTakenIn ($case)', ({ mail, notTakenIn }) => {
    const model = modelOf([mail]);

    expect({
      item: model.items[0].notTakenIn,
      count: model.notTakenIn,
    }).toEqual({ item: notTakenIn, count: notTakenIn ? 1 : 0 });
  });

  // Breaks if an answered question still warns, a blocker loses its warning, or a kind that asks nothing warns.
  it.each<{
    case: string;
    kind: MailMessage['kind'];
    isAnswered: boolean;
    warn: boolean;
  }>([
    {
      case: 'an unanswered question',
      kind: 'question',
      isAnswered: false,
      warn: true,
    },
    {
      case: 'an unanswered blocker',
      kind: 'blocker',
      isAnswered: false,
      warn: true,
    },
    {
      case: 'an answered question',
      kind: 'question',
      isAnswered: true,
      warn: false,
    },
    { case: 'an answer', kind: 'answer', isAnswered: false, warn: false },
  ])('messagesModel_Warn ($case)', ({ kind, isAnswered, warn }) => {
    const asked = entry(message({ id: 1, kind }));
    const reply = entry(
      message({
        id: 2,
        from: { agent: { rowId: ME, agentId: null, title: 'Me' } },
        to: ['row-ann'],
        toTitles: ['Ann'],
        kind: 'answer',
        replyTo: 1,
      }),
    );

    const model = modelOf(isAnswered ? [asked, reply] : [asked]);

    expect(model.items[0].warn).toBe(warn);
  });

  // Breaks if the window takes the oldest, drops its order, miscounts what it holds back, ignores `showAll`, or the
  // divider lands on a message the window holds back.
  it.each<{
    case: string;
    showAll: boolean;
    ids: number[];
    earlier: number;
    firstNotTakenIn: number;
  }>([
    {
      case: 'the newest few',
      showAll: false,
      ids: idsFrom(3, WINDOW_TOTAL),
      earlier: 2,
      firstNotTakenIn: 4,
    },
    {
      case: 'every message',
      showAll: true,
      ids: idsFrom(1, WINDOW_TOTAL),
      earlier: 0,
      firstNotTakenIn: 1,
    },
  ])(
    'messagesModel_Window ($case)',
    ({ showAll, ids, earlier, firstNotTakenIn }) => {
      const owed = new Set([1, 4, WINDOW_TOTAL - 1]);
      const mail = idsFrom(1, WINDOW_TOTAL).map((id) =>
        entry(
          message({ id }),
          receipt(id, ME, owed.has(id) ? 'queued' : 'delivered'),
        ),
      );

      const model = modelOf(mail, { showAll });

      expect({
        ids: model.items.map(({ id }) => id),
        earlier: model.earlier,
        firstNotTakenIn: model.firstNotTakenIn,
        notTakenIn: model.notTakenIn,
      }).toEqual({ ids, earlier, firstNotTakenIn, notTakenIn: owed.size });
    },
  );

  // Breaks if a message's day reads from the 24 hours before now rather than its calendar day, or its time loses its
  // local clock.
  it('messagesModel_DayLinesAcrossMidnight', () => {
    const model = modelOf([
      entry(message({ id: 1, at: localAt(1, 23, 50) })),
      entry(message({ id: 2, at: localAt(2, 0, 10) })),
    ]);

    expect(model.items.map(({ day, time }) => `${day} ${time}`)).toEqual([
      'Yesterday 23:50',
      'Today 00:10',
    ]);
  });

  // Breaks if an open bubble draws its subject twice, drops a body line that is not the subject, or keeps the blank
  // lines between the subject and the rest.
  it.each<{ case: string; subject: string; body: string; shown: string }>([
    {
      case: 'the first line is the subject',
      subject: 'Is it final?',
      body: 'Is it final?\n\nOr does it come again?',
      shown: 'Or does it come again?',
    },
    {
      case: 'the subject alone',
      subject: 'Merged it.',
      body: '  Merged it.  ',
      shown: '',
    },
    {
      case: 'a subject cut short of its line',
      subject: 'A long',
      body: 'A long line\nmore',
      shown: 'A long line\nmore',
    },
  ])(
    'messagesModel_OpenBodyUnderItsSubject ($case)',
    ({ subject, body, shown }) => {
      const model = modelOf([entry(message({ id: 1, subject, body }))], {
        expanded: 1,
      });

      expect(model.items[0].body).toBe(shown);
    },
  );

  // Breaks if a closed message carries its body or tags, the open one loses them, a ref or link drops from its tags,
  // or a reply lands on the wrong message.
  it('messagesModel_OpenItemAndReply', () => {
    const mail = [
      entry(message({ id: 1 })),
      entry(
        message({
          id: 2,
          refs: [
            { type: 'file', value: 'src/a.ts' },
            { type: 'message', value: '7' },
          ],
          replyTo: 1,
          forwardOf: 5,
        }),
      ),
    ];

    const model = modelOf(mail, {
      view: view(mail, { '2': 'Merged it.' }),
      expanded: 2,
    });

    expect(
      model.items.map(({ open, body, tags, reply, replyBy }) => ({
        open,
        body,
        tags,
        reply,
        replyBy,
      })),
    ).toEqual([
      { open: false, body: null, tags: [], reply: null, replyBy: 'Me' },
      {
        open: true,
        body: 'body 2',
        tags: ['file src/a.ts', 'message 7', 're #1', 'fwd #5'],
        reply: 'Merged it.',
        replyBy: 'Me',
      },
    ]);
  });
});
