import { describe, expect, it } from 'vitest';
import type { Layout, LayoutCard, LayoutPane } from '../../layouts/layout';
import type { RoundState } from '../round-model';
import {
  apply,
  finding,
  initialState,
  presentedRound,
  question,
  type RoundParts,
} from '../test-rounds';
import {
  changedPicks,
  itemLayout,
  layoutChain,
  pickLayout,
  pickRoundLayouts,
  type LayoutPane as LayoutPaneName,
  type LayoutPart,
  type RoundPickChanges,
  type RoundPicks,
  roundLayoutNames,
} from './layout-resolver';

const card = (): LayoutCard => ({ element: {} as HTMLElement });
const pane = (): LayoutPane => ({ element: {} as HTMLElement });

function allCards(): Layout {
  return { cards: { question: card, finding: card } };
}

// The shown round of `parts`, with no questions unless they name some, and
// the round's own layout.
function round(
  parts: RoundParts & { layout?: string | null } = {},
): RoundState {
  const presented = presentedRound('r', { questions: [], ...parts });
  presented.round = { ...presented.round, layout: parts.layout ?? null };
  return apply(initialState([], presented.sessionId), {
    type: 'formShown',
    form: presented,
  }).forms[0];
}

describe('layoutChain', () => {
  it('layoutChain_DropsNullsAndRepeats_EndsAtDefault', () => {
    expect(layoutChain('a', null, 'a')).toEqual(['a', 'default']);
    expect(layoutChain(null, null, 'default')).toEqual(['default']);
    expect(layoutChain('i', 'r', 'u')).toEqual(['i', 'r', 'u', 'default']);
  });
});

describe('pickLayout', () => {
  it('pickLayout_PartialLayout_FallsToNextInChain', () => {
    const theirs: Layout = { cards: { question: card } };
    const loaded = new Map<string, Layout>([
      ['mine', { cards: { finding: card } }],
      ['theirs', theirs],
      ['default', allCards()],
    ]);

    const pick = pickLayout(
      { card: 'question' },
      ['mine', 'theirs', 'default'],
      loaded,
    );

    expect(pick.name).toBe('theirs');
    expect(pick.layout).toBe(theirs);
  });

  it.each<{ case: string; part: LayoutPart; theirs: Layout }>([
    { case: 'a pane', part: { pane: 'rail' }, theirs: { rail: pane } },
    {
      case: 'a popup part',
      part: { popup: 'tabStrip' },
      theirs: { tabStrip: pane },
    },
  ])('pickLayout_SkipsALayoutWithOnlyCards: $case', ({ part, theirs }) => {
    const loaded = new Map<string, Layout>([
      ['mine', allCards()],
      ['theirs', theirs],
      ['default', allCards()],
    ]);

    const pick = pickLayout(part, ['mine', 'theirs', 'default'], loaded);

    expect(pick).toEqual({ name: 'theirs', layout: theirs });
  });

  it('pickCard_PluginKind_KindsBuilderBeatsAnEarlierOther', () => {
    const byKind: Layout = { cards: { kinds: { poll: card } } };
    const loaded = new Map<string, Layout>([
      ['mine', { cards: { other: card, kinds: { vote: card } } }],
      ['theirs', byKind],
      ['default', allCards()],
    ]);

    const pick = pickLayout(
      { card: 'poll' },
      ['mine', 'theirs', 'default'],
      loaded,
    );

    expect(pick).toEqual({ name: 'theirs', layout: byKind });
  });

  it.each<{
    case: string;
    kind?: string;
    mine: Layout;
    theirs: Layout;
    picked: string;
  }>([
    {
      case: 'the first layout defining other',
      mine: { cards: { kinds: { vote: card } } },
      theirs: { cards: { other: card } },
      picked: 'theirs',
    },
    {
      case: 'default when no layout defines other',
      mine: { cards: { question: card } },
      theirs: { rail: pane },
      picked: 'default',
    },
    {
      case: 'an inherited kinds member is no builder',
      kind: 'constructor',
      mine: { cards: { kinds: { vote: card } } },
      theirs: { cards: { other: card } },
      picked: 'theirs',
    },
  ])(
    'pickCard_PluginKind_NoKindsBuilder_TakesFirstOther: $case',
    ({ kind = 'poll', mine, theirs, picked }) => {
      const loaded = new Map<string, Layout>([
        ['mine', mine],
        ['theirs', theirs],
        ['default', allCards()],
      ]);

      const pick = pickLayout(
        { card: kind },
        ['mine', 'theirs', 'default'],
        loaded,
      );

      expect(pick.name).toBe(picked);
    },
  );
});

describe('itemLayout', () => {
  it('itemLayout_ReadsEachKindsItem', () => {
    const named = round({
      findings: [finding('F1'), finding('F2', { layout: 'f' })],
      questions: [question('Q1')],
    });

    expect(itemLayout(named, { kind: 'finding', index: 2 })).toBe('f');
    expect(itemLayout(named, { kind: 'question', index: 1 })).toBeNull();
  });
});

describe('roundLayoutNames', () => {
  it('roundLayoutNames_RoundAndItems_UniqueWithoutNulls', () => {
    const named = round({
      layout: 'r',
      findings: [finding('F1', { layout: 'r' })],
      questions: [question('Q1', { layout: 'q' }), question('Q2')],
    });

    expect(roundLayoutNames(named)).toEqual(['r', 'q']);
  });
});

describe('pickRoundLayouts', () => {
  it('pickRoundLayouts_CardsPerStop_PanesWithoutItem', () => {
    const f = allCards();
    const u: Layout = {
      ...allCards(),
      head: () => undefined,
      railHead: pane,
      railFoot: pane,
      pager: pane,
    };
    const loaded = new Map([
      ['f', f],
      ['u', u],
      ['default', allCards()],
    ]);
    const named = round({
      findings: [finding('F1', { layout: 'f' })],
      questions: [question('Q1')],
    });

    const picks = pickRoundLayouts(named, 'u', loaded);

    expect(picks.cards.map((pick) => pick.name)).toEqual(['f', 'u']);
    expect(picks.cards[0].layout).toBe(f);
    expect(picks.panes.head).toEqual({ name: 'u', layout: u });
    expect(picks.panes.railHead).toEqual({ name: 'u', layout: u });
    expect(picks.panes.railFoot).toEqual({ name: 'u', layout: u });
    expect(picks.panes.pager).toEqual({ name: 'u', layout: u });
  });

  it('pickRoundLayouts_PanesSkipTheItemLayout', () => {
    const loaded = new Map<string, Layout>([
      [
        'f',
        {
          ...allCards(),
          review: pane,
          railHead: pane,
          railFoot: pane,
          pager: pane,
        },
      ],
      ['default', allCards()],
    ]);
    const named = round({
      findings: [finding('F1', { layout: 'f' })],
    });

    const picks = pickRoundLayouts(named, 'default', loaded);

    expect(picks.cards[0].name).toBe('f');
    expect(picks.panes.review.name).toBe('default');
    expect(picks.panes.railHead.name).toBe('default');
    expect(picks.panes.railFoot.name).toBe('default');
    expect(picks.panes.pager.name).toBe('default');
  });
});

describe('changedPicks', () => {
  // Finding F2 (rail position 1) names `f`, and the user's `u` draws only the
  // rail.
  const named = round({
    findings: [finding('F1'), finding('F2', { layout: 'f' })],
    questions: [question('Q1')],
  });
  const f = allCards();
  const u: Layout = { rail: pane };
  const loaded = new Map<string, Layout>([
    ['f', f],
    ['u', u],
    ['default', allCards()],
  ]);

  const first = pickRoundLayouts(named, 'u', loaded);
  // The picks with `name` loaded as `layout`.
  const reload = (name: string, layout: Layout) => (): RoundPicks =>
    pickRoundLayouts(named, 'u', new Map([...loaded, [name, layout]]));
  // The first picks with `paneName` picked from a layout of its own.
  const repick =
    (paneName: LayoutPaneName) =>
    (picks: RoundPicks): RoundPicks => ({
      ...picks,
      panes: { ...picks.panes, [paneName]: { name: 'x', layout: {} } },
    });

  it.each<{
    case: string;
    next: (picks: RoundPicks) => RoundPicks;
    expected: RoundPickChanges;
  }>([
    {
      case: 'the same maps',
      next: reload('f', f),
      expected: { cards: [], panes: [] },
    },
    {
      case: 'a new card layout object',
      next: reload('f', allCards()),
      expected: { cards: [1], panes: [] },
    },
    {
      case: 'a new pane layout object',
      next: reload('u', { rail: pane }),
      expected: { cards: [], panes: ['rail'] },
    },
    {
      case: 'a longer card list',
      next: (picks) => ({ ...picks, cards: [...picks.cards, picks.cards[0]] }),
      expected: { cards: [0, 1, 2, 3], panes: [] },
    },
    {
      case: 'a shorter card list',
      next: (picks) => ({ ...picks, cards: picks.cards.slice(0, 2) }),
      expected: { cards: [0, 1, 2], panes: [] },
    },
    {
      case: 'the rail head',
      next: repick('railHead'),
      expected: { cards: [], panes: ['railHead'] },
    },
    {
      case: 'the rail foot',
      next: repick('railFoot'),
      expected: { cards: [], panes: ['railFoot'] },
    },
    {
      case: 'the pager',
      next: repick('pager'),
      expected: { cards: [], panes: ['pager'] },
    },
  ])(
    'changedPicks_NamesAndObjects_ReportsEachChangedPart on $case',
    ({ next, expected }) => {
      expect(changedPicks(first, next(first))).toEqual(expected);
    },
  );
});
