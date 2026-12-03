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
  title = '';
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

// Every element under `root`, depth first, as `<class> <part>`, then `title=<title>` when it has one and its click,
// indented two spaces per level below `root`'s children.
function treeLines(root: FakeElement): string[] {
  const lines: string[] = [];
  const pending = root.children.map((node) => ({ node, depth: 0 })).reverse();
  while (pending.length > 0) {
    const { node, depth } = pending.pop()!;
    lines.push(
      [
        `${'  '.repeat(depth)}${node.className} ${node.part}`,
        ...(node.title === '' ? [] : [`title=${node.title}`]),
        ...(node.click === '' ? [] : [`(${node.click})`]),
      ].join(' '),
    );
    pending.push(
      ...node.children
        .map((child) => ({ node: child, depth: depth + 1 }))
        .reverse(),
    );
  }
  return lines;
}

function fold(count: number, open: boolean): InitiativeFoldInput {
  const items = Array.from({ length: count }, (_, index) => `parked ${index}`);
  return { id: 'parked', title: 'Parked', count, open, items };
}

// An answer item with waits text and a worker, then a review group of an item with a worker and one with neither.
const GROUPS: InitiativesInput['groups'] = [
  {
    id: 'answer',
    title: 'Needs your answer',
    items: [
      {
        title: 'Transport',
        request: 'Move transport to relay',
        waitsText: 'which retry policy',
        workers: [{ rowId: 'w2', title: 'Relay', tone: 'idle' }],
      },
    ],
  },
  {
    id: 'review',
    title: 'Needs your review',
    items: [
      {
        title: 'Intake',
        request: 'Build the intake tool',
        waitsText: null,
        workers: [{ rowId: 'w1', title: 'Intake Tool Plan', tone: 'running' }],
      },
      {
        title: 'Docs pass',
        request: 'Write the docs pass',
        waitsText: null,
        workers: [],
      },
    ],
  },
];

describe('default managers layout', () => {
  // Breaks if the state loses its own class (the error colour), the count shows at 0, the separator leads a line
  // with no state, a held line loses its Move on button and click, or another state gets either.
  it.each<{ case: string; input: ManagerCardLineInput; expected: string[] }>([
    {
      case: 'error and need you',
      input: {
        state: 'error',
        word: 'error',
        needYou: 2,
        text: 'error · 2 need you',
      },
      expected: [
        'managers-card-state managers-card-state--error span:error',
        ' span: · 2 need you',
      ],
    },
    {
      case: 'compacting',
      input: {
        state: 'compacting',
        word: 'compacting',
        needYou: 0,
        text: 'compacting',
      },
      expected: [
        'managers-card-state managers-card-state--compacting span:compacting',
      ],
    },
    {
      case: 'needs you: the count alone',
      input: { state: null, word: null, needYou: 3, text: '3 need you' },
      expected: [' span:3 need you'],
    },
    {
      case: 'none needing you',
      input: { state: 'idle', word: 'idle', needYou: 0, text: 'idle' },
      expected: ['managers-card-state managers-card-state--idle span:idle'],
    },
    {
      case: 'held with two waiting',
      input: {
        state: 'held',
        word: 'held · 2 waiting',
        needYou: 1,
        text: 'held · 2 waiting · 1 need you',
      },
      expected: [
        'managers-card-state managers-card-state--held span:held · 2 waiting',
        ' span: · 1 need you',
        'managers-move-on button:Move on (move on) type=button',
      ],
    },
    {
      case: 'held with none waiting',
      input: { state: 'held', word: 'held', needYou: 0, text: 'held' },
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

  // Breaks if a group head joins its label and count or counts wrong, a card loses the request as its tooltip, waits
  // text draws beside worker rows or a worker row loses its dot, title, chip or click, the empty line goes or hides the
  // folds, a fold starts open, a zero-count fold draws, or an open fold's items land inside the foot.
  it.each<{ case: string; input: InitiativesInput; expected: string[] }>([
    {
      case: 'groups of cards: waits text, worker rows, or neither',
      input: { groups: GROUPS, folds: [fold(0, false)] },
      expected: [
        'managers-initiative-group div:',
        '  managers-initiative-group-head div:',
        '     span:Needs your answer',
        '    managers-initiative-group-count span:1',
        '  managers-initiative div: title=Move transport to relay',
        '    managers-initiative-title div:Transport',
        '    managers-initiative-line div:which retry policy',
        'managers-initiative-group div:',
        '  managers-initiative-group-head div:',
        '     span:Needs your review',
        '    managers-initiative-group-count span:2',
        '  managers-initiative div: title=Build the intake tool',
        '    managers-initiative-title div:Intake',
        '    managers-initiative-worker div: (open w1)',
        '       dot:running',
        '      managers-initiative-worker-title span:Intake Tool Plan',
        '       chip:w1',
        '  managers-initiative div: title=Write the docs pass',
        '    managers-initiative-title div:Docs pass',
      ],
    },
    {
      case: 'nothing needs you, then the fold closed with no items',
      input: { groups: [], folds: [fold(1, false)] },
      expected: [
        'managers-initiatives-empty div:Nothing needs you',
        'managers-initiative-folds div:',
        '  managers-initiative-fold div: (toggle parked)',
        '    managers-initiative-chevron span:▸',
        '     span:Parked · 1',
      ],
    },
    {
      case: 'an open fold lists its items under the foot',
      input: { groups: [], folds: [fold(2, true)] },
      expected: [
        'managers-initiatives-empty div:Nothing needs you',
        'managers-initiative-folds div:',
        '  managers-initiative-fold div: (toggle parked)',
        '    managers-initiative-chevron span:▾',
        '     span:Parked · 2',
        'managers-initiative-folded div:parked 0',
        'managers-initiative-folded div:parked 1',
      ],
    },
    {
      case: 'none at all: a zero-count fold left out',
      input: { groups: [], folds: [fold(0, true)] },
      expected: ['managers-initiatives-empty div:Nothing needs you'],
    },
  ])('initiatives_DrawsEachGroupAndFold ($case)', ({ input, expected }) => {
    const parent = new FakeElement('parent') as unknown as HTMLElement;

    const { element } = layout.initiatives(parent, input, fakeKit);

    expect(asFake(element).className).toBe('managers-initiatives');
    expect(treeLines(asFake(element))).toEqual(expected);
  });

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
