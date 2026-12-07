import { describe, expect, it } from 'vitest';
import type {
  CardLineKit,
  InitiativeFoldInput,
  ManagerCardLineInput,
  InitiativesInput,
  InitiativesKit,
} from '../layout';
import layout from './layout.js';

// The DOM surface the default initiatives use. This layer may not import the
// page's shared fake DOM.
class FakeElement {
  className = '';
  title = '';
  children: FakeElement[] = [];
  // What a click on it runs, from the kit's `openWorker` or `toggleFold`.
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
};
const fakeKit = fakeParts as unknown as InitiativesKit;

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
  // Breaks if a folded worker loses its card, title or chip, the workers lose their order, or anything on the card
  // takes a click.
  it('cardLine_DrawsEachFoldedWorkerAsACard', () => {
    const parent = new FakeElement('parent') as unknown as HTMLElement;
    const input: ManagerCardLineInput = {
      workers: [
        { rowId: 'w2', title: 'Newer' },
        { rowId: 'w1', title: 'Older' },
      ],
    };

    const { element } = layout.cardLine(
      parent,
      input,
      fakeParts as unknown as CardLineKit,
    );

    expect({
      className: asFake(element).className,
      tree: treeLines(asFake(element)),
    }).toEqual({
      className: 'managers-card-line',
      tree: [
        'managers-card-worker div:',
        '  managers-card-worker-title span:Newer',
        '   chip:w2',
        'managers-card-worker div:',
        '  managers-card-worker-title span:Older',
        '   chip:w1',
      ],
    });
  });

  // Breaks if the stop hold is not drawn first as a group of one card, a group head joins its label and count or counts wrong, a card loses the request as its tooltip, waits
  // text draws beside worker rows or a worker row loses its dot, title, chip or click, the empty line goes or hides the
  // folds, a fold starts open, a zero-count fold draws, or an open fold's items land inside the foot.
  it.each<{ case: string; input: InitiativesInput; expected: string[] }>([
    {
      case: 'groups of cards: waits text, worker rows, or neither',
      input: { held: null, groups: GROUPS, folds: [fold(0, false)] },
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
      input: { held: null, groups: [], folds: [fold(1, false)] },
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
      input: { held: null, groups: [], folds: [fold(2, true)] },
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
      input: { held: null, groups: [], folds: [fold(0, true)] },
      expected: ['managers-initiatives-empty div:Nothing needs you'],
    },
    {
      case: 'the hold first, its summary over its text, and no empty line',
      input: {
        held: {
          title: 'Held messages',
          count: 2,
          summary: '2 messages wait since your stop',
          text: 'The manager moves on',
        },
        groups: [],
        folds: [],
      },
      expected: [
        'managers-initiative-group div:',
        '  managers-initiative-group-head div:',
        '     span:Held messages',
        '    managers-initiative-group-count span:2',
        '  managers-initiative div:',
        '    managers-initiative-title div:2 messages wait since your stop',
        '    managers-initiative-line div:The manager moves on',
      ],
    },
  ])('initiatives_DrawsEachGroupAndFold ($case)', ({ input, expected }) => {
    const parent = new FakeElement('parent') as unknown as HTMLElement;

    const { element } = layout.initiatives(parent, input, fakeKit);

    expect(asFake(element).className).toBe('managers-initiatives');
    expect(treeLines(asFake(element))).toEqual(expected);
  });
});
