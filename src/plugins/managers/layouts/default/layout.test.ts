import { describe, expect, it } from 'vitest';
import type {
  CardLineKit,
  InitiativeFoldId,
  InitiativeFoldInput,
  InitiativeGroupInput,
  InProgressCardInput,
  ManagerCardLineInput,
  InitiativesInput,
  InitiativesKit,
  NeedsYouCardInput,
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
function fakePart(parent: HTMLElement, name: string): HTMLElement {
  const node = new FakeElement(name);
  asFake(parent).children.push(node);
  return node as unknown as HTMLElement;
}

const fakeParts = {
  el: (parent: HTMLElement, tag: string, className = '', text = '') => {
    const element = fakePart(parent, `${tag}:${text}`);
    asFake(element).className = className;
    return element;
  },
  statusDot: (parent: HTMLElement, status: string) =>
    fakePart(parent, `dot:${status}`),
  tag: (parent: HTMLElement, text: string, tone = 'neutral') =>
    fakePart(parent, `tag:${tone}:${text}`),
  workerChip: (parent: HTMLElement, rowId: string) =>
    fakePart(parent, `chip:${rowId}`),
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
  const pending = root.children
    .map((node) => ({ node, depth: 0 }))
    .toReversed();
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
        .toReversed(),
    );
  }
  return lines;
}

function fold(
  id: InitiativeFoldId,
  title: string,
  count: number,
  open: boolean,
): InitiativeFoldInput {
  const items = Array.from({ length: count }, (_, index) => `${id} ${index}`);
  return { id, title, count, open, items };
}

function needsYou(
  items: NeedsYouCardInput[],
): InitiativeGroupInput<NeedsYouCardInput> {
  return { title: 'Needs you', items };
}

function inProgress(
  items: InProgressCardInput[],
): InitiativeGroupInput<InProgressCardInput> {
  return { title: 'In progress', items };
}

// A relayed card with waits text, and a card with neither.
const NEEDS_YOU_CARDS: NeedsYouCardInput[] = [
  {
    id: 'I52',
    title: 'Retro build',
    request: 'Check the stop hook in the retro build',
    reasons: [
      {
        reason: 'pick',
        reasonText: 'Pick now or backlog',
        waitsText: 'before the weekly retro',
      },
    ],
    from: 'from Software Factory',
    verdict: {
      kind: 'disproved',
      day: '2026-12-20',
      measured: 'saves $19/wk',
      source: 'metrics/x/report.md item 2',
      text: 'disproved 2026-12-20: saves $19/wk',
    },
  },
  {
    id: 'I47',
    title: 'Install 1.77.0',
    request: 'Install the app 1.77.0',
    reasons: [{ reason: 'install', reasonText: 'Install', waitsText: null }],
    from: null,
    verdict: null,
  },
];

// A relayed card waiting on an answer and a review, and an unrouted card that also waits on an answer.
const SEVERAL_REASONS_CARDS: NeedsYouCardInput[] = [
  {
    id: 'I54',
    title: 'Board card moves',
    request: 'Move the board cards',
    reasons: [
      { reason: 'answer', reasonText: 'Answer', waitsText: 'which look' },
      { reason: 'review', reasonText: 'Review', waitsText: 'plan ready' },
    ],
    from: 'from Software Factory',
    verdict: null,
  },
  {
    id: 'I53',
    title: 'Nightly logs',
    request: 'Check the nightly build logs',
    reasons: [
      { reason: 'answer', reasonText: 'Answer', waitsText: 'which build' },
      {
        reason: 'unrouted',
        reasonText: 'Unrouted',
        waitsText: 'Unrouted: your manager has not sorted this message yet',
      },
    ],
    from: null,
    verdict: null,
  },
];

// A card with a worker, and one with none.
const IN_PROGRESS_CARDS: InProgressCardInput[] = [
  {
    id: 'I29',
    title: 'Board plan',
    request: 'Build the enforced board',
    verdict: {
      kind: 'confirmed',
      day: '2026-12-19',
      measured: '12 of 12 runs',
      source: 'r.md',
      text: 'confirmed 2026-12-19: 12 of 12 runs',
    },
    workers: [{ rowId: 'w1', title: 'Board Plan', tone: 'running' }],
  },
  {
    id: 'I31',
    title: 'Rules revisit',
    request: 'Revisit the follow-up rules',
    verdict: null,
    workers: [],
  },
];

const NO_FOLDS = [
  fold('reset', 'At token reset', 0, false),
  fold('parked', 'Parked', 0, false),
  fold('done', 'Done today', 0, false),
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

  // Breaks if the stop hold is not drawn first, a group head joins its label and count or counts wrong, a card loses
  // its id, title, request tooltip or a reason tag (or the tag's warning tone), a Needs you head loses its wrapping
  // class, the from line or a waits line goes or swaps, a lone reason's line is led by its tag's word, one of several
  // is not, or a line already led is led twice, a verdict line loses its place under the from line and over the waits
  // and worker lines, its kind's class, its dim rest or its source tooltip, a worker row loses its dot, title, chip or click, the empty line goes
  // or draws beside the hold or a Needs you card, an empty group draws a head, a fold starts open, a zero-count fold draws, or an open fold's items land
  // anywhere but under its own row.
  it.each<{ case: string; input: InitiativesInput; expected: string[] }>([
    {
      case: 'a Needs you card and an In progress card',
      input: {
        held: null,
        needsYou: needsYou(NEEDS_YOU_CARDS),
        inProgress: inProgress(IN_PROGRESS_CARDS),
        folds: NO_FOLDS,
      },
      expected: [
        'managers-initiative-group div:',
        '  managers-initiative-group-head div:',
        '     span:Needs you',
        '    managers-initiative-group-count span:2',
        '  managers-initiative div: title=Check the stop hook in the retro build',
        '    managers-initiative-head managers-needs-you-head div:',
        '      managers-initiative-id span:I52',
        '      managers-initiative-title span:Retro build',
        '       tag:warning:Pick now or backlog',
        '    managers-initiative-from div:from Software Factory',
        '    managers-initiative-line managers-initiative-verdict div: title=metrics/x/report.md item 2',
        '      managers-verdict-kind managers-verdict-disproved span:disproved',
        '       span: 2026-12-20: saves $19/wk',
        '    managers-initiative-line div:before the weekly retro',
        '  managers-initiative div: title=Install the app 1.77.0',
        '    managers-initiative-head managers-needs-you-head div:',
        '      managers-initiative-id span:I47',
        '      managers-initiative-title span:Install 1.77.0',
        '       tag:warning:Install',
        'managers-initiative-group div:',
        '  managers-initiative-group-head div:',
        '     span:In progress',
        '    managers-initiative-group-count span:2',
        '  managers-initiative div: title=Build the enforced board',
        '    managers-initiative-head div:',
        '      managers-initiative-id span:I29',
        '      managers-initiative-title span:Board plan',
        '    managers-initiative-line managers-initiative-verdict div: title=r.md',
        '      managers-verdict-kind managers-verdict-confirmed span:confirmed',
        '       span: 2026-12-19: 12 of 12 runs',
        '    managers-initiative-worker div: (open w1)',
        '       dot:running',
        '      managers-initiative-worker-title span:Board Plan',
        '       chip:w1',
        '  managers-initiative div: title=Revisit the follow-up rules',
        '    managers-initiative-head div:',
        '      managers-initiative-id span:I31',
        '      managers-initiative-title span:Rules revisit',
      ],
    },
    {
      case: 'cards waiting on several things: a tag each in order, then the from line, then a led line each',
      input: {
        held: null,
        needsYou: needsYou(SEVERAL_REASONS_CARDS),
        inProgress: inProgress([]),
        folds: NO_FOLDS,
      },
      expected: [
        'managers-initiative-group div:',
        '  managers-initiative-group-head div:',
        '     span:Needs you',
        '    managers-initiative-group-count span:2',
        '  managers-initiative div: title=Move the board cards',
        '    managers-initiative-head managers-needs-you-head div:',
        '      managers-initiative-id span:I54',
        '      managers-initiative-title span:Board card moves',
        '       tag:warning:Answer',
        '       tag:warning:Review',
        '    managers-initiative-from div:from Software Factory',
        '    managers-initiative-line div:Answer: which look',
        '    managers-initiative-line div:Review: plan ready',
        '  managers-initiative div: title=Check the nightly build logs',
        '    managers-initiative-head managers-needs-you-head div:',
        '      managers-initiative-id span:I53',
        '      managers-initiative-title span:Nightly logs',
        '       tag:warning:Answer',
        '       tag:warning:Unrouted',
        '    managers-initiative-line div:Answer: which build',
        '    managers-initiative-line div:Unrouted: your manager has not sorted this message yet',
      ],
    },
    {
      case: 'nothing needs you, then the folds stacked, an open one listing its items under its own row',
      input: {
        held: null,
        needsYou: needsYou([]),
        inProgress: inProgress([]),
        folds: [
          fold('reset', 'At token reset', 2, true),
          fold('parked', 'Parked', 1, false),
          fold('done', 'Done today', 1, true),
        ],
      },
      expected: [
        'managers-initiatives-empty div:Nothing needs you',
        'managers-initiative-folds div:',
        '  managers-initiative-fold div: (toggle reset)',
        '    managers-initiative-chevron span:▾',
        '     span:At token reset · 2',
        '  managers-initiative-folded div:reset 0',
        '  managers-initiative-folded div:reset 1',
        '  managers-initiative-fold div: (toggle parked)',
        '    managers-initiative-chevron span:▸',
        '     span:Parked · 1',
        '  managers-initiative-fold div: (toggle done)',
        '    managers-initiative-chevron span:▾',
        '     span:Done today · 1',
        '  managers-initiative-folded div:done 0',
      ],
    },
    {
      case: 'none at all: zero-count folds and empty groups left out',
      input: {
        held: null,
        needsYou: needsYou([]),
        inProgress: inProgress([]),
        folds: NO_FOLDS.map((each) => ({ ...each, open: true })),
      },
      expected: ['managers-initiatives-empty div:Nothing needs you'],
    },
    {
      case: 'the hold first, its summary over its text, then Needs you, and no empty line',
      input: {
        held: {
          title: 'Held messages',
          count: 2,
          summary: '2 messages wait since your stop',
          text: 'The manager moves on',
        },
        needsYou: needsYou(NEEDS_YOU_CARDS.slice(1)),
        inProgress: inProgress([]),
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
        'managers-initiative-group div:',
        '  managers-initiative-group-head div:',
        '     span:Needs you',
        '    managers-initiative-group-count span:1',
        '  managers-initiative div: title=Install the app 1.77.0',
        '    managers-initiative-head managers-needs-you-head div:',
        '      managers-initiative-id span:I47',
        '      managers-initiative-title span:Install 1.77.0',
        '       tag:warning:Install',
      ],
    },
    {
      case: 'the hold alone: no empty line',
      input: {
        held: {
          title: 'Held messages',
          count: 1,
          summary: '1 message waits since your stop',
          text: 'The manager moves on',
        },
        needsYou: needsYou([]),
        inProgress: inProgress([]),
        folds: [],
      },
      expected: [
        'managers-initiative-group div:',
        '  managers-initiative-group-head div:',
        '     span:Held messages',
        '    managers-initiative-group-count span:1',
        '  managers-initiative div:',
        '    managers-initiative-title div:1 message waits since your stop',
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
