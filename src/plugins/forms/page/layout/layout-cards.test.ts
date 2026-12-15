import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FormsCardPart, ItemAnswer } from '../../contract';
import type { KindKit, Layout } from '../../layouts/layout';
import {
  createFormsContributions,
  type FormsContributions,
} from '../contributions';
import type { RoundState, TextTarget } from '../round-model';
import type { CardDeps } from '../kinds/item-format';
import { poll, pollPageKind } from '../kinds/plugin-page-kind.test-support';
import { memoryReview } from '../kinds/memory-review/memory-review.test-support';
import { UNTOUCHED_ANSWER } from '../kinds/item-answer';
import { MEMORY_REVIEW_KIND_SPEC } from '../../memory-review';
import { fakeKitCommandsOf } from '../../../../shared/page/layout-host/fake-kit-commands.test-support';
import { formsManifest } from '../../manifest';
import defaultLayout from '../../layouts/default/layout.js';
import {
  apply,
  finding,
  formsWith,
  initialState,
  presentedRound,
  question,
} from '../test-rounds';
import { recordingAnchors } from '../../../../shared/page/layout-host/test-layouts';
import { buildLayoutCard, recordingDeps } from './layout-cards';
import {
  asFake,
  asHtml,
  FakeElement,
  findAll,
  installFakeDom,
} from '../../../../shared/page/test-dom';
import { NO_FENCES } from '../../../../shared/page/markdown-mount.test-support';
import { noLayoutState } from '../../../../shared/page/layout-host/fake-layout-state.test-support';

// A round of one finding, open and active.
function findingRound(): RoundState {
  const presented = presentedRound('r1', {
    questions: [],
    findings: [finding('Delta')],
  });
  return apply(initialState([], presented.sessionId), {
    type: 'formShown',
    form: presented,
  }).forms[0];
}

// Appends a new frame to `parent` and returns it, as placing a new box does.
function placeFakeFrame(parent: HTMLElement): HTMLElement {
  const frame = asHtml(new FakeElement('div'));
  parent.append(frame);
  return frame;
}

function fakeCardDeps(contributions: FormsContributions): CardDeps {
  return {
    markdown: {
      block: (text) => text,
      inline: (text) => text,
      document: async (text) => text,
      ...NO_FENCES,
    },
    placeBox: vi.fn(placeFakeFrame),
    releaseBox: vi.fn(),
    keys: {
      keysFor: () => null,
      anchor: () => ({ dispose: () => undefined }),
    },
    platform: 'macos',
    state: noLayoutState,
    log: vi.fn(),
    commands: fakeKitCommandsOf(formsManifest),
    contributions,
    recordAnchor: () => {},
    recordMount: () => {},
  };
}

// A layout whose finding card is a bare `div.ui-card` that never places the
// contributed parts, its `update` recorded in `calls`.
function bareFindingLayout(calls: string[]): Layout {
  return {
    cards: {
      finding: (parent, _input, kit) => ({
        element: kit.card(parent, 'bare'),
        update: () => calls.push('card'),
      }),
    },
  };
}

// A finding part whose `update` is recorded in `calls`.
function updatingPart(id: string, calls: string[]): FormsCardPart {
  return {
    id,
    kinds: ['finding'],
    build: () => ({ update: () => calls.push(id) }),
  };
}

function buildFindingCard(layout: Layout, contributions: FormsContributions) {
  const round = findingRound();
  const parent = new FakeElement('div');
  const card = buildLayoutCard(
    { name: 'bare', layout },
    asHtml(parent),
    round,
    { kind: 'finding', index: 1 },
    0,
    fakeCardDeps(contributions),
  ).built;
  return { card, round };
}

describe('hostCard', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('hostCard_ContributedPartsUncalled_AppendsThemAtTheEnd', () => {
    const contributions = createFormsContributions();
    contributions.addCardPart(updatingPart('p1', []));

    const { card } = buildFindingCard(bareFindingLayout([]), contributions);

    const last = asFake(card.element).children.at(-1);
    expect(last?.className).toBe('card-parts');
    expect(last?.children.map((wrapper) => wrapper.dataset.part)).toEqual([
      'p1',
    ]);
  });

  it('hostCard_Update_RunsEachPartUpdateAfterTheCard', () => {
    const calls: string[] = [];
    const contributions = createFormsContributions();
    contributions.addCardPart(updatingPart('p1', calls));
    contributions.addCardPart(updatingPart('p2', calls));
    const { card, round } = buildFindingCard(
      bareFindingLayout(calls),
      contributions,
    );

    card.update(round);

    expect(calls).toEqual(['card', 'p1', 'p2']);
  });
});

describe('recordingDeps', () => {
  it('recordingDeps_RecordAnchor_RecordsInDepsAndRollback', () => {
    const inDeps: unknown[] = [];
    const inRollback: unknown[] = [];
    const deps = recordingDeps(
      {
        ...fakeCardDeps(createFormsContributions()),
        recordAnchor: (anchor) => inDeps.push(anchor),
      },
      {
        recordBox: () => undefined,
        recordAnchor: (anchor) => inRollback.push(anchor),
      },
    );
    const handle = { dispose: () => undefined };

    deps.recordAnchor(handle);

    expect(inDeps).toEqual([handle]);
    expect(inRollback).toEqual([handle]);
  });
});

describe('buildLayoutCard', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('buildLayoutCard_WithRollback_RecordsItsDispose', () => {
    const presented = presentedRound('r1', {
      questions: [question('Alpha')],
    });
    const round = apply(initialState([], presented.sessionId), {
      type: 'formShown',
      form: presented,
    }).forms[0];
    const deps = fakeCardDeps(createFormsContributions());
    const undos: (() => void)[] = [];

    const drawn = buildLayoutCard(
      { name: 'default', layout: defaultLayout },
      asHtml(new FakeElement('div')),
      round,
      { kind: 'question', index: 1 },
      0,
      deps,
      {
        recordBox: (undo) => undos.push(undo),
        recordAnchor: () => {},
      },
    );
    for (const undo of [...undos, ...undos]) {
      undo();
    }

    expect(undos).toEqual([drawn.dispose]);
    expect(deps.releaseBox).toHaveBeenCalledTimes(2);
    expect(deps.releaseBox).toHaveBeenCalledWith({
      field: 'notes',
      item: { kind: 'question', index: 1 },
    });
    expect(deps.releaseBox).toHaveBeenCalledWith({
      field: 'dontAskReason',
      item: { kind: 'question', index: 1 },
    });
  });

  it('buildLayoutCard_CardThrowsAfterPlacingABox_ReleasesItAndDrawsDefault', () => {
    const notes: TextTarget = {
      field: 'notes',
      item: { kind: 'finding', index: 1 },
    };
    const { anchors, keys } = recordingAnchors();
    let anchorsAtThrow = 0;
    const deps: CardDeps = {
      ...fakeCardDeps(createFormsContributions()),
      keys,
    };
    const fancy: Layout = {
      cards: {
        finding(parent, _input, kit) {
          kit.textBox(kit.card(parent), 'notes');
          anchorsAtThrow = anchors.length;
          throw new Error('fancy failed');
        },
      },
    };
    const parent = new FakeElement('div');

    const card = buildLayoutCard(
      { name: 'fancy', layout: fancy },
      asHtml(parent),
      findingRound(),
      { kind: 'finding', index: 1 },
      0,
      deps,
    ).built;

    const notesPlaces = vi
      .mocked(deps.placeBox)
      .mock.calls.filter(([, target]) => target.field === 'notes');
    expect(notesPlaces).toHaveLength(2);
    expect(deps.releaseBox).toHaveBeenCalledTimes(1);
    expect(deps.releaseBox).toHaveBeenCalledWith(notes);
    expect(anchorsAtThrow).toBeGreaterThan(0);
    expect(
      anchors.slice(0, anchorsAtThrow).every((anchor) => anchor.isDisposed),
    ).toBe(true);
    expect(deps.log).toHaveBeenCalledWith(
      'layout fancy finding card failed: fancy failed',
    );
    expect(parent.children).toEqual([asFake(card.element)]);
    expect(card.element.dataset.layout).toBe('default');
  });

  it('buildLayoutCard_Dispose_DisposesEachContributedPart_LogsAThrow', () => {
    const disposed: string[] = [];
    const disposingPart = (id: string, throws = false): FormsCardPart => ({
      id,
      kinds: ['finding'],
      build: () => ({
        dispose() {
          disposed.push(id);
          if (throws) {
            throw new Error('boom');
          }
        },
      }),
    });
    const contributions = createFormsContributions();
    contributions.addCardPart(disposingPart('p1', true));
    contributions.addCardPart(disposingPart('p2'));
    const deps = fakeCardDeps(contributions);
    const drawn = buildLayoutCard(
      { name: 'bare', layout: bareFindingLayout([]) },
      asHtml(new FakeElement('div')),
      findingRound(),
      { kind: 'finding', index: 1 },
      0,
      deps,
    );
    const disposedAtBuild = [...disposed];

    drawn.dispose();

    expect([disposedAtBuild, disposed]).toEqual([[], ['p1', 'p2']]);
    expect(deps.log).toHaveBeenCalledWith('card part p1 dispose failed: boom');
  });
});

// A round of two questions and one finding, the first question and the
// finding each carrying a review callout, open and active.
function calloutRound(): RoundState {
  const presented = presentedRound('r1', { findings: [finding('Delta')] });
  return apply(initialState([], presented.sessionId), {
    type: 'formShown',
    form: {
      ...presented,
      round: {
        ...presented.round,
        callouts: [
          { kind: 'question', index: 1, text: 'Check **this**' },
          { kind: 'finding', index: 1, text: 'Check **this**' },
        ],
      },
    },
  }).forms[0];
}

// A layout whose question card is a bare `div.ui-card` with no head.
const HEADLESS_QUESTION_LAYOUT: Layout = {
  cards: {
    question: (parent, _input, kit) => ({ element: kit.card(parent, 'bare') }),
  },
};

describe('buildCard callout', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Breaks if the callout lands on the wrong item, inside the head (between a
  // finding's kind tag and its badges), or is lost on a card a layout draws
  // with no head.
  it.each([
    {
      case: 'a question card with a head',
      layout: defaultLayout,
      kind: 'question',
      index: 1,
      calloutAt: 'after the head',
    },
    {
      case: 'a finding card with a head and badges',
      layout: defaultLayout,
      kind: 'finding',
      index: 1,
      calloutAt: 'after the badges',
    },
    {
      case: 'a card with no head',
      layout: HEADLESS_QUESTION_LAYOUT,
      kind: 'question',
      index: 1,
      calloutAt: 'first',
    },
    {
      case: 'an item with no callout',
      layout: defaultLayout,
      kind: 'question',
      index: 2,
      calloutAt: 'none',
    },
  ])('buildCard_Callout_ $case', ({ layout, kind, index, calloutAt }) => {
    const card = asFake(
      buildLayoutCard(
        { name: 'mine', layout },
        asHtml(new FakeElement('div')),
        calloutRound(),
        { kind, index },
        index - 1,
        fakeCardDeps(createFormsContributions()),
      ).built.element,
    );

    const callouts = findAll(card, 'item-callout');
    const classes = card.children.map((child) => child.className);
    if (calloutAt === 'none') {
      expect(callouts).toEqual([]);
      return;
    }
    const at = classes.indexOf('item-callout');
    const headEnd = classes.indexOf(
      calloutAt === 'after the badges' ? 'verdict' : 'item-head',
    );
    expect(at).toBe(calloutAt === 'first' ? 0 : headEnd + 1);
    expect(callouts).toHaveLength(1);
    expect(
      callouts[0].children.map((child) => [child.className, child.textContent]),
    ).toEqual([
      ['item-callout-label', 'Review callout'],
      ['item-callout-text', 'Check **this**'],
    ]);
  });
});

// A round of one poll item, `Lunch`, after one finding, its poll kind
// answerable or not, open and active.
function pollRound(answerable: boolean): RoundState {
  const forms = formsWith([pollPageKind('poll', { answerable })]);
  const presented = presentedRound('r1', {
    questions: [],
    findings: [finding('Delta')],
    items: { poll: [poll('Lunch')] },
    bodyKeys: { poll: 'poll_answers' },
  });
  return forms.apply(forms.initialState([], presented.sessionId), {
    type: 'formShown',
    form: presented,
  }).forms[0];
}

// The card of the poll item at rail position 1, drawn with `layout` as `pick`.
function buildPollCard(answerable: boolean, layout: Layout, pick = 'mine') {
  const deps = fakeCardDeps(createFormsContributions());
  const card = buildLayoutCard(
    { name: pick, layout },
    asHtml(new FakeElement('div')),
    pollRound(answerable),
    { kind: 'poll', index: 1 },
    1,
    deps,
  ).built;
  return { card: asFake(card.element), deps };
}

describe('a plugin kind card', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    { answerable: true, toggles: 1 },
    { answerable: false, toggles: 0 },
  ])(
    'pluginKind_NoKindsBuilder_DrawsDefaultsOther (answerable $answerable)',
    ({ answerable, toggles }) => {
      const { card } = buildPollCard(answerable, defaultLayout, 'default');

      expect(card.classList.contains('item')).toBe(true);
      expect(card.classList.contains('other')).toBe(true);
      expect(card.dataset.layout).toBe('default');
      expect(findAll(card, 'item-head')[0].textContent).toBe('poll');
      expect(findAll(card, 'item-summary')[0].innerHTML).toBe('Lunch');
      expect(findAll(card, 'toggles')).toHaveLength(toggles);
    },
  );

  it.each([true, false])(
    'pluginKind_KindsBuilder_GetsTheKindsInputAndAKit (answerable %s)',
    (answerable) => {
      const seen: { input: unknown; kit: KindKit }[] = [];
      const layout: Layout = {
        cards: {
          other: () => {
            throw new Error('other drew');
          },
          kinds: {
            poll(parent, input, kit) {
              seen.push({ input, kit });
              return { element: kit.card(parent, 'poll') };
            },
          },
        },
      };

      const { card } = buildPollCard(answerable, layout);

      expect(card.dataset.layout).toBe('mine');
      expect(seen[0].input).toEqual({
        title: 'Lunch',
        options: ['Lunch yes', 'Lunch no'],
        index: 1,
      });
      expect(seen[0].kit.answerControls !== undefined).toBe(answerable);
      expect(seen[0].kit.choiceList !== undefined).toBe(answerable);
    },
  );

  it('pluginKind_KindsBuilderThrows_DefaultsOtherDrawsWithTheOtherCard', () => {
    const layout: Layout = {
      cards: {
        kinds: {
          poll: () => {
            throw new Error('poll failed');
          },
        },
      },
    };

    const { card, deps } = buildPollCard(true, layout);

    expect(deps.log).toHaveBeenCalledWith(
      'layout mine poll card failed: poll failed',
    );
    expect(card.dataset.layout).toBe('default');
    expect(card.classList.contains('other')).toBe(true);
    expect(findAll(card, 'item-head')[0].textContent).toBe('poll');
  });
});

const KEEP_LINE = 'Keep the rule as recorded.';
const DISCARD_LINE = 'Discard the rule.';
const REPLACE_LINE = 'Replace it with the proposed wording.';

// A round of one finding then one memory review, open and active.
function memoryReviewRound(replacement: string | null): RoundState {
  const presented = presentedRound('r1', {
    questions: [],
    findings: [finding('Delta')],
    items: { memory_review: [memoryReview('Push', { replacement })] },
    bodyKeys: { memory_review: MEMORY_REVIEW_KIND_SPEC.bodyKey },
  });
  return apply(initialState([], presented.sessionId), {
    type: 'formShown',
    form: presented,
  }).forms[0];
}

// The memory review's card at rail position 1, drawn by the default layout,
// its command runs recorded in `ran`.
function buildMemoryReviewCard(replacement: string | null = null) {
  const ran: unknown[][] = [];
  const round = memoryReviewRound(replacement);
  const deps: CardDeps = {
    ...fakeCardDeps(createFormsContributions()),
    commands: fakeKitCommandsOf(formsManifest, (id, arg) => {
      ran.push([id, arg]);
    }),
  };
  const built = buildLayoutCard(
    { name: 'default', layout: defaultLayout },
    asHtml(new FakeElement('div')),
    round,
    { kind: 'memory_review', index: 1 },
    1,
    deps,
  ).built;
  return { built, card: asFake(built.element), round, ran };
}

// `round` with the memory review's answer replaced by `answer`.
function withMemoryReviewAnswer(
  round: RoundState,
  answer: Partial<ItemAnswer>,
): RoundState {
  return {
    ...round,
    itemAnswers: {
      ...round.itemAnswers,
      memory_review: [{ ...UNTOUCHED_ANSWER, ...answer }],
    },
  };
}

describe('the memory review card', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Catches: the shared card drawn after the choices, Replace drawn with no
  // replacement, or the Recommended tag or rationale on the wrong choice.
  it.each([
    { replacement: null, lines: [KEEP_LINE, DISCARD_LINE] },
    {
      replacement: 'Ask before a push to `main`.',
      lines: [KEEP_LINE, DISCARD_LINE, REPLACE_LINE],
    },
  ])(
    'memoryReviewKind_DefaultLayout_DrawsTheCardThenItsChoices (replacement $replacement)',
    ({ replacement, lines }) => {
      const { card } = buildMemoryReviewCard(replacement);

      const classes = card.children.map((child) => child.className);
      const entries = findAll(card, 'choice');
      const onlySecond = lines.map((_, i) => (i === 1 ? 1 : 0));
      expect(card.classList.contains('item')).toBe(true);
      expect(card.classList.contains('memory-review')).toBe(true);
      expect(findAll(card, 'item-head')[0].textContent).toBe('Memory Review');
      expect(findAll(card, 'ui-memory-review-card')).toHaveLength(1);
      expect(
        classes.findIndex((name) => name.includes('ui-memory-review-card')),
      ).toBeLessThan(classes.indexOf('answer'));
      expect(
        entries.map((entry) => findAll(entry, 'choice-text')[0].innerHTML),
      ).toEqual(lines);
      expect(
        entries.map((entry) =>
          Number(entry.classList.contains('is-recommended')),
        ),
      ).toEqual(onlySecond);
      expect(entries.map((entry) => findAll(entry, 'ui-tag').length)).toEqual(
        onlySecond,
      );
      expect(
        entries.map((entry) => findAll(entry, 'choice-reason').length),
      ).toEqual(onlySecond);
      expect(findAll(card, 'toggles')).toHaveLength(1);
    },
  );

  it('memoryReviewKind_DefaultLayout_UpdateShowsThePick', () => {
    const { built, card, round } = buildMemoryReviewCard();

    built.update(withMemoryReviewAnswer(round, { choice: 2 }));
    const selected = findAll(card, 'choice').map((entry) =>
      entry.classList.contains('is-selected'),
    );
    built.update(withMemoryReviewAnswer(round, { notApplicable: true }));

    expect(selected).toEqual([false, true]);
    expect(findAll(card, 'choices')[0].classList.contains('is-locked')).toBe(
      true,
    );
  });

  it('memoryReviewKind_DefaultLayout_ClickRunsChooseAt', () => {
    const { card, ran } = buildMemoryReviewCard();

    findAll(card, 'choice-pick')[1].click();

    expect(ran).toEqual([['forms.chooseAt', { item: 1, number: 2 }]]);
  });
});
