import { describe, expect, it, vi } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import type { MailMessage, Receipt, RowMail } from '../../mailbox/contract';
import {
  createRequestFiles,
  type RequestMessage,
  type RetroRequest,
  requestFilePath,
  retroRequest,
} from './request-file';
import type { RetroItem } from './retro-queue';

const T1 = Date.UTC(2026, 11, 2, 9, 30, 0);
const T2 = Date.UTC(2026, 11, 2, 9, 45, 0);
const T3 = Date.UTC(2026, 11, 2, 9, 52, 0);

const WORKER = { rowId: 'w', agentId: null, title: 'Fix login' };
const MANAGER = { rowId: 'm', agentId: null, title: 'Docs' };

// Message `id` from the worker's main agent to its manager at T1, with no receipts.
function mail(
  id: number,
  {
    receipts = [],
    ...fields
  }: Partial<MailMessage> & { receipts?: readonly Receipt[] } = {},
): RowMail {
  return {
    message: {
      id,
      at: T1,
      from: { agent: WORKER },
      to: ['m'],
      toTitles: ['Docs'],
      copies: [],
      kind: 'note',
      subject: `subject ${id}`,
      body: `body ${id}`,
      refs: [],
      important: false,
      replyTo: null,
      forwardOf: null,
      answerBy: null,
      onNoAnswer: null,
      key: null,
      data: null,
      ...fields,
    },
    receipts,
  };
}

function receipt(
  messageId: number,
  rowId: string,
  state: Receipt['state'],
  at: number,
  fields: Partial<Receipt> = {},
): Receipt {
  return {
    messageId,
    rowId,
    state,
    at,
    turn: null,
    copy: false,
    reason: null,
    ...fields,
  };
}

// The request message of `mail(id)` as the worker's row reads it.
function requestMessage(
  id: number,
  fields: Partial<RequestMessage> = {},
): RequestMessage {
  return {
    id,
    at: '2026-12-02T09:30:00.000Z',
    from: 'Fix login',
    fromRow: 'w',
    fromAgent: null,
    to: ['Docs'],
    toRows: ['m'],
    copy: false,
    kind: 'note',
    subject: `subject ${id}`,
    body: `body ${id}`,
    important: false,
    replyTo: null,
    forwardOf: null,
    refs: [],
    data: null,
    receipts: [],
    ...fields,
  };
}

const QUESTION = mail(1, {
  kind: 'question',
  receipts: [
    receipt(1, 'm', 'queued', T1),
    receipt(1, 'm', 'delivered', T2, { turn: 3 }),
  ],
});
const ANSWER = mail(2, {
  at: T2,
  from: { agent: MANAGER },
  to: ['w'],
  toTitles: ['Fix login'],
  kind: 'answer',
  replyTo: 1,
  receipts: [receipt(2, 'w', 'read', T3)],
});

const ITEM: RetroItem = {
  hostIds: ['hw'],
  profile: 'work',
  title: 'Fix login',
};

const WORKER_CLOSE: RetroItem = {
  ...ITEM,
  rowId: 'w',
  trigger: 'close',
  until: new Date(T3).toISOString(),
};

// A close of `hostId`'s session that reads `messages`.
function closeRequest(
  hostId: string,
  messages: RequestMessage[],
): RetroRequest {
  return {
    version: 1,
    sessions: [
      {
        hostId,
        until: null,
        trigger: 'close',
        note: null,
        manager: null,
        messages,
      },
    ],
  };
}

describe('request-file', () => {
  it.each<{
    case: string;
    items: RetroItem[];
    rowMail: RowMail[][];
    expected: RetroRequest;
  }>([
    {
      case: "a worker's close writes until null, its question and the answer, oldest first, with receipts",
      items: [WORKER_CLOSE],
      rowMail: [[QUESTION, ANSWER]],
      expected: closeRequest('hw', [
        requestMessage(1, {
          kind: 'question',
          receipts: [
            {
              row: 'm',
              state: 'queued',
              at: '2026-12-02T09:30:00.000Z',
              turn: null,
              copy: false,
              reason: null,
            },
            {
              row: 'm',
              state: 'delivered',
              at: '2026-12-02T09:45:00.000Z',
              turn: 3,
              copy: false,
              reason: null,
            },
          ],
        }),
        requestMessage(2, {
          at: '2026-12-02T09:45:00.000Z',
          from: 'Docs',
          fromRow: 'm',
          to: ['Fix login'],
          toRows: ['w'],
          kind: 'answer',
          replyTo: 1,
          receipts: [
            {
              row: 'w',
              state: 'read',
              at: '2026-12-02T09:52:00.000Z',
              turn: null,
              copy: false,
              reason: null,
            },
          ],
        }),
      ]),
    },
    {
      case: 'a stretch writes its until and trigger',
      items: [
        {
          ...ITEM,
          hostIds: ['hm'],
          rowId: 'm',
          trigger: 'managerCompaction',
          until: '2026-12-02T09:45:00.000Z',
        },
      ],
      rowMail: [[]],
      expected: {
        version: 1,
        sessions: [
          {
            hostId: 'hm',
            until: '2026-12-02T09:45:00.000Z',
            trigger: 'managerCompaction',
            note: null,
            manager: null,
            messages: [],
          },
        ],
      },
    },
    {
      case: 'an asked item writes its note',
      items: [
        {
          ...ITEM,
          hostIds: ['hm'],
          rowId: 'm',
          trigger: 'asked',
          until: '2026-12-02T09:30:00.000Z',
          note: 'user said: always run the tests',
        },
      ],
      rowMail: [[]],
      expected: {
        version: 1,
        sessions: [
          {
            hostId: 'hm',
            until: '2026-12-02T09:30:00.000Z',
            trigger: 'asked',
            note: 'user said: always run the tests',
            manager: null,
            messages: [],
          },
        ],
      },
    },
    {
      case: "a worker's close writes its manager",
      items: [
        {
          ...ITEM,
          rowId: 'w',
          trigger: 'close',
          until: '2026-12-02T09:30:00.000Z',
          manager: { hostId: 'hm', title: 'Docs' },
        },
      ],
      rowMail: [[]],
      expected: {
        version: 1,
        sessions: [
          {
            hostId: 'hw',
            until: null,
            trigger: 'close',
            note: null,
            manager: { hostId: 'hm', title: 'Docs' },
            messages: [],
          },
        ],
      },
    },
    {
      case: 'an old item with no new fields writes trigger close, null fields and no messages',
      items: [ITEM],
      rowMail: [[]],
      expected: closeRequest('hw', []),
    },
    {
      case: "a subagent's send writes its agent id beside the row's title and every envelope field",
      items: [WORKER_CLOSE],
      rowMail: [
        [
          mail(3, {
            from: {
              agent: { rowId: 'w', agentId: 'sub-7', title: 'Fix login' },
            },
            to: ['m', 'w2'],
            toTitles: ['Docs', 'Fix signup'],
            kind: 'handoff',
            important: true,
            replyTo: 1,
            forwardOf: 2,
            refs: [
              { type: 'file', value: 'src/login.ts' },
              { type: 'commit', value: 'abc123' },
            ],
          }),
        ],
      ],
      expected: closeRequest('hw', [
        requestMessage(3, {
          fromAgent: 'sub-7',
          to: ['Docs', 'Fix signup'],
          toRows: ['m', 'w2'],
          kind: 'handoff',
          important: true,
          replyTo: 1,
          forwardOf: 2,
          refs: [
            { type: 'file', value: 'src/login.ts' },
            { type: 'commit', value: 'abc123' },
          ],
        }),
      ]),
    },
    {
      case: 'an app event to the row writes app:<plugin>, no sender row and its data',
      items: [WORKER_CLOSE],
      rowMail: [
        [
          mail(4, {
            from: { app: 'builds' },
            to: ['w'],
            toTitles: ['Fix login'],
            kind: 'build-finished',
            data: {
              kind: 'build-finished',
              stage: 'ended',
              backendId: 'teamcity',
              gameId: 'game-a',
              setRunId: null,
              builds: [{ buildId: 'b-12', result: 'failure' }],
            },
          }),
        ],
      ],
      expected: closeRequest('hw', [
        requestMessage(4, {
          from: 'app:builds',
          fromRow: null,
          to: ['Fix login'],
          toRows: ['w'],
          kind: 'build-finished',
          data: {
            kind: 'build-finished',
            stage: 'ended',
            backendId: 'teamcity',
            gameId: 'game-a',
            setRunId: null,
            builds: [{ buildId: 'b-12', result: 'failure' }],
          },
        }),
      ]),
    },
    {
      case: "a manager's copy of its workers' message is copy, and a message another row got a copy of is not",
      items: [{ ...WORKER_CLOSE, hostIds: ['hm'], rowId: 'm' }],
      rowMail: [
        [
          mail(5, {
            to: ['w2'],
            toTitles: ['Fix signup'],
            copies: ['m'],
            receipts: [
              receipt(5, 'w2', 'queued', T1),
              receipt(5, 'm', 'recorded', T1, { copy: true }),
            ],
          }),
          mail(6, {
            from: { agent: MANAGER },
            to: ['w'],
            toTitles: ['Fix login'],
            copies: ['lead'],
            receipts: [receipt(6, 'lead', 'recorded', T1, { copy: true })],
          }),
        ],
      ],
      expected: closeRequest('hm', [
        requestMessage(5, {
          to: ['Fix signup'],
          toRows: ['w2'],
          copy: true,
          receipts: [
            {
              row: 'w2',
              state: 'queued',
              at: '2026-12-02T09:30:00.000Z',
              turn: null,
              copy: false,
              reason: null,
            },
            {
              row: 'm',
              state: 'recorded',
              at: '2026-12-02T09:30:00.000Z',
              turn: null,
              copy: true,
              reason: null,
            },
          ],
        }),
        requestMessage(6, {
          from: 'Docs',
          fromRow: 'm',
          to: ['Fix login'],
          toRows: ['w'],
          receipts: [
            {
              row: 'lead',
              state: 'recorded',
              at: '2026-12-02T09:30:00.000Z',
              turn: null,
              copy: true,
              reason: null,
            },
          ],
        }),
      ]),
    },
    {
      case: 'a recipient the side bar no longer holds keeps its send-time title',
      items: [WORKER_CLOSE],
      rowMail: [[mail(7, { to: ['gone'], toTitles: ['Closed worker'] })]],
      expected: closeRequest('hw', [
        requestMessage(7, { to: ['Closed worker'], toRows: ['gone'] }),
      ]),
    },
    {
      case: 'receipts write ISO times, their turn and their reason, in log order',
      items: [WORKER_CLOSE],
      rowMail: [
        [
          mail(8, {
            receipts: [
              receipt(8, 'm', 'held', T1),
              receipt(8, 'm', 'delivered', T2, { turn: 4 }),
              receipt(8, 'm', 'dropped', T3, { reason: 'row closed' }),
            ],
          }),
        ],
      ],
      expected: closeRequest('hw', [
        requestMessage(8, {
          receipts: [
            {
              row: 'm',
              state: 'held',
              at: '2026-12-02T09:30:00.000Z',
              turn: null,
              copy: false,
              reason: null,
            },
            {
              row: 'm',
              state: 'delivered',
              at: '2026-12-02T09:45:00.000Z',
              turn: 4,
              copy: false,
              reason: null,
            },
            {
              row: 'm',
              state: 'dropped',
              at: '2026-12-02T09:52:00.000Z',
              turn: null,
              copy: false,
              reason: 'row closed',
            },
          ],
        }),
      ]),
    },
    {
      case: 'a batch writes each item its own sessions and its own mail, in item order',
      items: [
        { ...WORKER_CLOSE, manager: { hostId: 'hm', title: 'Docs' } },
        {
          ...ITEM,
          hostIds: ['hm'],
          rowId: 'm',
          trigger: 'asked',
          until: '2026-12-02T09:45:00.000Z',
          note: 'keep it short',
        },
      ],
      rowMail: [[mail(9)], [mail(10)]],
      expected: {
        version: 1,
        sessions: [
          {
            hostId: 'hw',
            until: null,
            trigger: 'close',
            note: null,
            manager: { hostId: 'hm', title: 'Docs' },
            messages: [requestMessage(9)],
          },
          {
            hostId: 'hm',
            until: '2026-12-02T09:45:00.000Z',
            trigger: 'asked',
            note: 'keep it short',
            manager: null,
            messages: [requestMessage(10)],
          },
        ],
      },
    },
  ])(
    'retroRequest_BuildsEachSession: $case',
    ({ items, rowMail, expected }) => {
      expect(retroRequest(items, rowMail)).toEqual(expected);
    },
  );

  it('requestFilePath_IsTheFirstItemsFirstHostIdInRequests', () => {
    expect(
      requestFilePath([
        { ...ITEM, hostIds: ['h1', 'h2'] },
        { ...ITEM, hostIds: ['h0'] },
      ]),
    ).toBe('requests/h1.json');
  });
});

describe('createRequestFiles', () => {
  const H0: RetroItem = { ...ITEM, hostIds: ['h0'] };
  const H1: RetroItem = { ...ITEM, hostIds: ['h1'] };
  const H2: RetroItem = { ...ITEM, hostIds: ['h2'] };

  function requestFilesOver(data = createMemoryFiles()) {
    const lines: string[] = [];
    const requests = createRequestFiles(data, (line) => lines.push(line));
    const fileNames = async () =>
      (await data.list('requests')).map((entry) => entry.path).toSorted();
    return { data, lines, requests, fileNames };
  }

  // Breaks: a request written somewhere `requestFilePath` does not name, or without its messages.
  it('write_WritesTheRequestAtItsPath', async () => {
    const { data, requests } = requestFilesOver();

    expect(await requests.write([H1], [[QUESTION]])).toBe(true);

    expect(JSON.parse(await data.read('requests/h1.json'))).toEqual(
      retroRequest([H1], [[QUESTION]]),
    );
  });

  // Breaks: a failed write thrown into the launch, or not logged.
  it('write_Fails_LogsAndReadsFalse', async () => {
    const data = createMemoryFiles();
    vi.spyOn(data, 'write').mockRejectedValue(new Error('disk full'));
    const { lines, requests } = requestFilesOver(data);

    expect(await requests.write([H1], [[]])).toBe(false);

    expect(lines).toEqual(['retro request not written for h1: disk full']);
  });

  // Breaks: a closed run's file left behind.
  it('remove_DeletesTheItemsFileOnly', async () => {
    const { requests, fileNames } = requestFilesOver();
    await requests.write([H1], [[]]);
    await requests.write([H2], [[]]);

    await requests.remove([H1]);

    expect(await fileNames()).toEqual(['h2.json']);
  });

  // Breaks: an orphan a quit left kept, or the kept run's file deleted.
  it.each<{ case: string; keep: RetroItem[] | null; expected: string[] }>([
    { case: 'keeps the given item', keep: [H1], expected: ['h1.json'] },
    {
      case: "keeps a batch's file, named by its first item",
      keep: [H0, H1],
      expected: ['h0.json'],
    },
    { case: 'with none to keep, deletes every file', keep: null, expected: [] },
  ])('sweep_DeletesEveryFileButKeeps: $case', async ({ keep, expected }) => {
    const { data, requests, fileNames } = requestFilesOver();
    await requests.write([H1], [[]]);
    await data.write('requests/h0.json', '{}');

    await requests.sweep(keep);

    expect(await fileNames()).toEqual(expected);
  });
});
