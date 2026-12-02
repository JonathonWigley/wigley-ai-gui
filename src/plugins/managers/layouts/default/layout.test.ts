import { describe, expect, it } from 'vitest';
import type {
  InitiativeFoldInput,
  InitiativesInput,
  InitiativesKit,
} from '../layout';
import layout from './layout.js';

// The DOM surface the default initiatives use. This layer may not import the
// page's shared fake DOM.
class FakeElement {
  className = '';
  children: FakeElement[] = [];
  // What a click on it runs, from the kit's `openWorker` or `toggleFold`.
  click = '';

  constructor(readonly part: string) {}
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

const fakeKit = {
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
} as unknown as InitiativesKit;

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
});
