import { describe, expect, it } from 'vitest';
import type {
  CardLineKit,
  InitiativeFoldInput,
  ManagerCardLineInput,
  InitiativesInput,
  InitiativesKit,
  WorkerChatInput,
  WorkerChatKit,
  WorkerChatMessage,
} from '../layout';
import layout from './layout.js';

// The DOM surface the default initiatives use. This layer may not import the
// page's shared fake DOM.
class FakeElement {
  className = '';
  children: FakeElement[] = [];
  // What a click on it runs, from the kit's `openWorker`, `toggleFold`, `showAll` or `moveOn`.
  click = '';
  attributes: Record<string, string> = {};

  constructor(readonly part: string) {}

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }
}

function asFake(element: HTMLElement): FakeElement {
  return element as unknown as FakeElement;
}

// A fake kit part's element, named after the part and its arguments and
// appended to `parent`, as every kit part appends.
function part(parent: HTMLElement, name: string): HTMLElement {
  const node = new FakeElement(name);
  asFake(parent).children.push(node);
  return node as unknown as HTMLElement;
}

const fakeParts = {
  el: (parent: HTMLElement, tag: string, className = '', text = '') => {
    const element = part(parent, `${tag}:${text}`);
    asFake(element).className = className;
    return element;
  },
  statusDot: (parent: HTMLElement, status: string) =>
    part(parent, `dot:${status}`),
  workerChip: (parent: HTMLElement, rowId: string) =>
    part(parent, `chip:${rowId}`),
  openWorker(element: HTMLElement, rowId: string) {
    asFake(element).click = `open ${rowId}`;
  },
  toggleFold(element: HTMLElement, id: string) {
    asFake(element).click = `toggle ${id}`;
  },
  showAll(element: HTMLElement) {
    asFake(element).click = 'show all';
  },
  moveOn(element: HTMLElement) {
    asFake(element).click = 'move on';
  },
};
const fakeKit = fakeParts as unknown as InitiativesKit;
const fakeChatKit = fakeParts as unknown as WorkerChatKit;

// A drawn child as `<class> <part>`, then its own parts and its click.
function shown(node: FakeElement): string {
  const inner = node.children.map((child) => child.part).join(' | ');
  return [
    `${node.className} ${node.part}`,
    ...(inner === '' ? [] : [`[${inner}]`]),
    ...(node.click === '' ? [] : [`(${node.click})`]),
  ].join(' ');
}

function fold(
  id: 'parked' | 'done',
  count: number,
  open: boolean,
): InitiativeFoldInput {
  const title = id === 'parked' ? 'Parked' : 'Done';
  const items = Array.from({ length: count }, (_, index) => `${id} ${index}`);
  return { id, title, count, open, items };
}

const OPEN: InitiativesInput['open'] = [
  {
    text: 'Intake tool',
    workers: [{ rowId: 'w1', title: 'Intake Tool Plan', tone: 'running' }],
  },
  { text: 'Docs pass', workers: [] },
];

describe('default managers layout', () => {
  // Breaks if the state loses its own class (the error colour), the count shows at 0, the separator leads a line
  // with no state, a held line loses its Move on button and click, or another state gets either.
  it.each<{ case: string; input: ManagerCardLineInput; expected: string[] }>([
    {
      case: 'error and open',
      input: {
        state: 'error',
        word: 'error',
        open: 2,

        text: 'error · 2 open',
      },
      expected: [
        'managers-card-state managers-card-state--error span:error',
        ' span: · 2 open',
      ],
    },
    {
      case: 'needs you: open alone',
      input: { state: null, word: null, open: 3, text: '3 open' },
      expected: [' span:3 open'],
    },
    {
      case: 'none open',
      input: {
        state: 'idle',
        word: 'idle',
        open: 0,

        text: 'idle',
      },
      expected: ['managers-card-state managers-card-state--idle span:idle'],
    },
    {
      case: 'held with two waiting',
      input: {
        state: 'held',
        word: 'held · 2 waiting',
        open: 1,
        text: 'held · 2 waiting · 1 open',
      },
      expected: [
        'managers-card-state managers-card-state--held span:held · 2 waiting',
        ' span: · 1 open',
        'managers-move-on button:Move on (move on) type=button',
      ],
    },
    {
      case: 'held with none waiting',
      input: {
        state: 'held',
        word: 'held',
        open: 0,

        text: 'held',
      },
      expected: [
        'managers-card-state managers-card-state--held span:held',
        'managers-move-on button:Move on (move on) type=button',
      ],
    },
  ])('cardLine ($case)', ({ input, expected }) => {
    const parent = new FakeElement('parent') as unknown as HTMLElement;

    const { element } = layout.cardLine(
      parent,
      input,
      fakeParts as unknown as CardLineKit,
    );

    const [text, ...after] = asFake(element).children;
    expect(text.className).toBe('managers-card-text');
    expect([
      ...text.children.map((child) => `${child.className} ${child.part}`),
      ...after.map((child) =>
        [
          `${child.className} ${child.part}`,
          `(${child.click})`,
          ...Object.entries(child.attributes).map(
            ([name, value]) => `${name}=${value}`,
          ),
        ].join(' '),
      ),
    ]).toEqual(expected);
  });

  // Breaks if a fold starts open, a zero-count fold draws, an initiative with
  // no worker loses its `not started` line, or a worker line loses its dot,
  // title, chip or click.
  it.each<{ case: string; input: InitiativesInput; expected: string[] }>([
    {
      case: 'labels, workers and not started',
      input: { open: OPEN, folds: [fold('parked', 0, false)] },
      expected: [
        'managers-initiative-label div:Intake tool',
        'managers-initiative-worker div: [dot:running | span:Intake Tool Plan | chip:w1] (open w1)',
        'managers-initiative-label div:Docs pass',
        'managers-initiative-worker is-dim div:not started',
      ],
    },
    {
      case: 'folds closed with no items',
      input: {
        open: [],
        folds: [fold('parked', 1, false), fold('done', 6, false)],
      },
      expected: [
        'managers-initiative-fold div: [span:▸ | span:Parked · 1] (toggle parked)',
        'managers-initiative-fold div: [span:▸ | span:Done · 6] (toggle done)',
      ],
    },
    {
      case: 'an open fold lists its items',
      input: {
        open: [],
        folds: [fold('parked', 1, false), fold('done', 2, true)],
      },
      expected: [
        'managers-initiative-fold div: [span:▸ | span:Parked · 1] (toggle parked)',
        'managers-initiative-fold div: [span:▾ | span:Done · 2] (toggle done)',
        'managers-initiative-folded div:done 0',
        'managers-initiative-folded div:done 1',
      ],
    },
    {
      case: 'a zero-count fold left out',
      input: {
        open: [],
        folds: [fold('parked', 0, true), fold('done', 1, false)],
      },
      expected: [
        'managers-initiative-fold div: [span:▸ | span:Done · 1] (toggle done)',
      ],
    },
    {
      case: 'none at all',
      input: {
        open: [],
        folds: [fold('parked', 0, false), fold('done', 0, false)],
      },
      expected: ['managers-initiatives-empty div:No initiatives'],
    },
  ])(
    'initiatives_DrawsEachInitiativeAndFold ($case)',
    ({ input, expected }) => {
      const parent = new FakeElement('parent') as unknown as HTMLElement;

      const { element } = layout.initiatives(parent, input, fakeKit);

      expect(asFake(element).className).toBe('managers-initiatives');
      expect(asFake(element).children.map(shown)).toEqual(expected);
    },
  );

  // Breaks if the earlier link draws at 0 or loses its click, a marker lands beside the wrong message, a day line
  // repeats within a day, a warning kind loses its class, a new message loses its mark, a sender with no worker gets a
  // click, an empty bubble draws, or a bubble goes anywhere but the left (a class of its own beside a message).
  it.each<{ case: string; input: WorkerChatInput; expected: string[] }>([
    {
      case: 'earlier link, day lines, divider and seen mark',
      input: {
        messages: [
          chatMessage('a', { day: 'Yesterday' }),
          chatMessage('b', { kind: 'question', warn: true }),
          chatMessage('c', { takenIn: false, workerRowId: null, text: '' }),
        ],
        earlier: 3,
        firstNotTakenIn: 'c',
        lastTakenIn: 'b',
      },
      expected: [
        'managers-worker-chat-earlier div:Show 3 earlier (show all)',
        'managers-worker-chat-day div:Yesterday',
        'managers-worker-chat-message div: [div: | div:text a]',
        'managers-worker-chat-day div:Today',
        'managers-worker-chat-message div: [div: | div:text b]',
        'managers-worker-chat-seen div:✓ seen by manager',
        'managers-worker-chat-divider div: [span:not taken in]',
        'managers-worker-chat-message is-new div: [div:]',
      ],
    },
    {
      case: 'no earlier link at 0 and no markers when none named',
      input: {
        messages: [chatMessage('a')],
        earlier: 0,
        firstNotTakenIn: null,
        lastTakenIn: null,
      },
      expected: [
        'managers-worker-chat-day div:Today',
        'managers-worker-chat-message div: [div: | div:text a]',
      ],
    },
  ])('workerChat_DrawsEachMessageAndMarker ($case)', ({ input, expected }) => {
    const parent = new FakeElement('parent') as unknown as HTMLElement;

    const { element } = layout.workerChat(parent, input, fakeChatKit);

    expect(asFake(element).className).toBe('managers-worker-chat');
    expect(asFake(element).children.map(shown)).toEqual(expected);
  });

  // Breaks if a message's head loses its sender's click, its kind's warn class or its time, or the bubble draws in
  // the head.
  it.each<{ case: string; message: WorkerChatMessage; expected: string[] }>([
    {
      case: 'a question from a worker',
      message: chatMessage('a', { kind: 'question', warn: true }),
      expected: [
        'managers-worker-chat-head div: [span:Fix login | span:question | span:09:05]',
        'managers-worker-chat-bubble div:text a',
      ],
    },
    {
      case: 'a result from no worker, no text',
      message: chatMessage('a', { workerRowId: null, text: '' }),
      expected: [
        'managers-worker-chat-head div: [span:Fix login | span:result | span:09:05]',
      ],
    },
    {
      case: 'a stop report the manager replied to',
      message: chatMessage('a', { kind: 'stopped', reply: 'Merged it.' }),
      expected: [
        'managers-worker-chat-head div: [span:Fix login | span:stopped | span:09:05]',
        'managers-worker-chat-bubble div:text a',
        'managers-worker-chat-reply div: [span:manager | span:Merged it.]',
      ],
    },
  ])('workerChat_DrawsAMessage ($case)', ({ message, expected }) => {
    const parent = new FakeElement('parent') as unknown as HTMLElement;

    const { element } = layout.workerChat(
      parent,
      {
        messages: [message],
        earlier: 0,
        firstNotTakenIn: null,
        lastTakenIn: null,
      },
      fakeChatKit,
    );

    const [, item] = asFake(element).children;
    expect(item.children.map(shown)).toEqual(expected);
    expect(
      item.children[0].children.map((child) =>
        [child.className, child.click].join(' ').trim(),
      ),
    ).toEqual([
      message.workerRowId === null
        ? 'managers-worker-chat-from'
        : `managers-worker-chat-from is-link open ${message.workerRowId}`,
      message.warn
        ? 'managers-worker-chat-kind is-warn'
        : 'managers-worker-chat-kind',
      'managers-worker-chat-time',
    ]);
  });
});

// A message `id` from `Fix login` (row `w1`) at 09:05 today, a `result` taken in, unless `overrides` says otherwise.
function chatMessage(
  id: string,
  overrides: Partial<WorkerChatMessage> = {},
): WorkerChatMessage {
  return {
    id,
    takenIn: true,
    kind: 'result',
    warn: false,
    from: 'Fix login',
    text: `text ${id}`,
    time: '09:05',
    day: 'Today',
    workerRowId: 'w1',
    reply: null,
    ...overrides,
  };
}
