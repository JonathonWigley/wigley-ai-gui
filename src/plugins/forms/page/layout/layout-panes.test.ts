import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FormsReviewColumn } from '../../contract';
import defaultLayout from '../../layouts/default/layout.js';
import type {
  Layout,
  RailInput,
  ReviewInput,
  ReviewKit,
} from '../../layouts/layout';
import {
  createFormsContributions,
  type FormsContributions,
} from '../contributions';
import type { FormsState } from '../form-state';
import { fakeKitCommandsOf } from '../../../../shared/page/layout-host/fake-kit-commands.test-support';
import { formsManifest } from '../../manifest';
import {
  apply,
  formsWith,
  initialState,
  presentedRound,
  question,
} from '../test-rounds';
import { poll, pollPageKind } from '../kinds/plugin-page-kind.test-support';
import { pagerInput, railFootInput, railHeadInput } from '../view-model';
import {
  buildRailPane,
  buildReviewPane,
  drawPager,
  drawRailFoot,
  drawRailHead,
  drawTabStrip,
  type PaneDeps,
} from './layout-panes';
import type { LayoutPick } from './layout-resolver';
import {
  asFake,
  asHtml,
  FakeElement,
  findAll,
  installFakeDom,
} from '../../../../shared/page/test-dom';
import { NO_FENCES } from '../../../../shared/page/markdown-mount.test-support';
import { noLayoutState } from '../../../../shared/page/layout-host/fake-layout-state.test-support';

// Round r1, two questions, open and active.
function openRound(): FormsState {
  const presented = presentedRound('r1');
  return apply(initialState([], presented.sessionId), {
    type: 'formShown',
    form: presented,
  });
}

// Appends a new frame to `parent` and returns it, as placing a new box does.
function placeFakeFrame(parent: HTMLElement): HTMLElement {
  const frame = asHtml(new FakeElement('div'));
  parent.append(frame);
  return frame;
}

// Pane deps over `contributions` whose commands register every forms
// command, each run recorded.

function fakePaneDeps(contributions: FormsContributions) {
  const keysFor = vi.fn(() => null);
  const anchor = vi.fn(
    (_element: HTMLElement, _command: string, _options?: unknown) => ({
      dispose: () => undefined,
    }),
  );
  const log = vi.fn();
  const run = vi.fn();
  const deps: PaneDeps = {
    markdown: {
      block: (text) => text,
      inline: (text) => text,
      document: async (text) => text,
      ...NO_FENCES,
    },
    platform: 'macos',
    state: noLayoutState,
    log,
    keys: { keysFor, anchor },
    run: vi.fn(),
    placeBox: vi.fn(placeFakeFrame),
    releaseBox: vi.fn(),
    commands: fakeKitCommandsOf(formsManifest, run),
    contributions,
    recordAnchor: () => {},
    recordMount: () => {},
  };
  return { deps, keysFor, anchor, log, run };
}

// A review drawing only row 0 into its `ul`; `onKit` sees the kit as it
// builds.
function oneRowReview(onKit: (kit: ReviewKit) => void = () => {}): Layout {
  return {
    review(parent, _input, kit) {
      onKit(kit);
      const pane = kit.el(parent, 'div', 'review');
      const rows = kit.el(pane, 'ul', 'review-rows');
      kit.row(rows, 0);
      return { element: pane };
    },
  };
}

function column(id: string, cell: FormsReviewColumn['cell']) {
  return { id, title: `${id} title`, cell };
}

// The review pane built and updated once, and its row 0.
function drawRow(contributions: FormsContributions) {
  const state = openRound();
  const round = state.forms[0];
  const { deps, log, run } = fakePaneDeps(contributions);
  const pane = buildReviewPane(
    { name: 'test', layout: oneRowReview() },
    asHtml(new FakeElement('div')),
    round,
    deps,
  ).built;
  pane.update(round, true);
  const [row] = findAll(asFake(pane.element), 'review-row');
  return { row, log, run };
}

describe('review pane', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reviewRow_DrawsOneCellPerColumnWithItsTitle', () => {
    const contributions = createFormsContributions();
    contributions.addReviewColumn(
      column('c1', (roundId, item) => `${roundId} ${item.kind} ${item.index}`),
    );
    contributions.addReviewColumn(column('c2', () => 'second'));

    const { row } = drawRow(contributions);

    const cells = row.children.slice(-2);
    expect(
      cells.map((cell) => [
        cell.className,
        cell.dataset.column,
        cell.textContent,
        cell.title,
      ]),
    ).toEqual([
      ['review-cell', 'c1', 'r1 question 1', 'c1 title'],
      ['review-cell', 'c2', 'second', 'c2 title'],
    ]);
  });

  it('reviewRow_ColumnThrows_LogsAndDrawsTheRow', () => {
    const contributions = createFormsContributions();
    contributions.addReviewColumn(
      column('c1', () => {
        throw new Error('boom');
      }),
    );
    contributions.addReviewColumn(column('c2', () => 'second'));

    const { row, log } = drawRow(contributions);

    expect(log).toHaveBeenCalledWith(expect.stringContaining('boom'));
    expect(findAll(row, 'review-pick')).toHaveLength(1);
    expect(
      findAll(row, 'review-cell').map((cell) => cell.dataset.column),
    ).toEqual(['c2']);
  });

  it('reviewPick_Click_RunsReviewJumpAt', () => {
    const { row, run } = drawRow(createFormsContributions());

    findAll(row, 'review-pick')[0].click();

    expect(run.mock.calls).toEqual([['forms.reviewJumpAt', 0]]);
  });

  it('reviewKit_KeysFor_ReadsTheReviewScope', () => {
    const state = openRound();
    const { deps, keysFor } = fakePaneDeps(createFormsContributions());
    let read: string | null | undefined;

    buildReviewPane(
      {
        name: 'test',
        layout: oneRowReview((kit) => {
          read = kit.keysFor('demo.run');
        }),
      },
      asHtml(new FakeElement('div')),
      state.forms[0],
      deps,
    );

    expect(read).toBeNull();
    expect(keysFor).toHaveBeenCalledWith(
      'demo.run',
      'forms.review',
      undefined,
      undefined,
    );
  });

  it('reviewKit_KeyHint_AnchorsInTheReviewScope', () => {
    const state = openRound();
    const { deps, anchor } = fakePaneDeps(createFormsContributions());

    buildReviewPane(
      {
        name: 'test',
        layout: oneRowReview((kit) => {
          kit.keyHint(asHtml(new FakeElement('div')), 'askCancel');
        }),
      },
      asHtml(new FakeElement('div')),
      state.forms[0],
      deps,
    );

    expect(anchor).toHaveBeenCalledWith(expect.anything(), 'forms.askCancel', {
      scope: 'forms.review',
    });
    expect(anchor).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ scope: 'forms.forms' }),
    );
  });

  it('reviewRow_CursorRow_HoldsTheJumpPrompt', () => {
    const opened = openRound();
    const round = { ...opened.forms[0], reviewRow: 1 };
    const { deps, anchor } = fakePaneDeps(createFormsContributions());
    const pane = buildReviewPane(
      {
        name: 'test',
        layout: {
          review(parent, input, kit) {
            const rows = kit.el(parent, 'ul', 'review-rows');
            for (const row of input.rows) {
              kit.row(rows, row.row);
            }
            return { element: rows };
          },
        },
      },
      asHtml(new FakeElement('div')),
      round,
      deps,
    ).built;

    pane.update(round, true);

    const rows = findAll(asFake(pane.element), 'review-row');
    expect(
      rows.map((row) => findAll(row, 'review-jump-prompt').length),
    ).toEqual([0, 1]);
    const jumpAnchors = anchor.mock.calls.filter(
      ([, command]) => command === 'forms.reviewJump',
    );
    expect(jumpAnchors).toEqual([
      [
        expect.anything(),
        'forms.reviewJump',
        { scope: 'forms.review', label: true },
      ],
    ]);
  });
});

// A layout's pane drawn into a fresh parent over `state`'s first round, with
// its deps.
function drawPane(
  build: typeof buildRailPane | typeof buildReviewPane,
  layout: Layout,
  state: FormsState = openRound(),
) {
  const { deps, log, run } = fakePaneDeps(createFormsContributions());
  const parent = new FakeElement('div');
  const pane = build(
    { name: 'test', layout },
    asHtml(parent),
    state.forms[0],
    deps,
  ).built;
  return { pane, parent, deps, log, run };
}

// A review that appends a stray node and places the round note, then throws.
function throwingReview(): Layout {
  return {
    review(parent, _input, kit) {
      const pane = kit.el(parent, 'div', 'stray');
      kit.roundNote(pane);
      throw new Error('boom');
    },
  };
}

describe('panes', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reviewPane_Throws_ReleasesTheBoxesItPlaced', () => {
    const { deps } = drawPane(buildReviewPane, throwingReview());

    expect(deps.releaseBox).toHaveBeenCalledTimes(1);
    expect(deps.releaseBox).toHaveBeenCalledWith({ field: 'note' });
  });

  it('pane_PickedDraws_MarksItWithItsLayout_rail', () => {
    const { pane, log } = drawPane(buildRailPane, {
      rail: (parent, _input, kit) => ({
        element: kit.el(parent, 'nav', 'rail'),
      }),
    });

    expect(log).not.toHaveBeenCalled();
    expect(pane.element.dataset.layout).toBe('test');
    expect(pane.element.dataset.layoutOwner).toBe('forms');
  });

  it('reviewPane_NoteLeftOut_AppendsItToThePane', () => {
    const { deps } = drawPane(buildReviewPane, oneRowReview());

    expect(deps.placeBox).toHaveBeenCalledWith(
      expect.anything(),
      { field: 'note' },
      expect.any(String),
    );
  });

  it('railEntry_KindWithNoAnswer_CarriesItsKindAndStatusNone', () => {
    const inputs: RailInput[] = [];
    const forms = formsWith([pollPageKind('poll', { answerable: false })]);
    const presented = presentedRound('r1', {
      questions: [question('Alpha')],
      items: { poll: [poll('Lunch')] },
      bodyKeys: { poll: 'poll_answers' },
    });
    const state = forms.initialState([presented], presented.sessionId);

    const { pane } = drawPane(
      buildRailPane,
      {
        rail(parent, input, kit) {
          inputs.push(input);
          const nav = kit.el(parent, 'nav', 'rail');
          kit.entry(nav, 0);
          return { element: nav };
        },
      },
      state,
    );
    (pane as ReturnType<typeof buildRailPane>['built']).update(
      state.forms[0],
      'review',
    );

    expect(inputs[0].items[0]).toEqual({
      position: 0,
      kind: 'poll',
      label: 'P1',
      title: 'Lunch',
    });
    const [entry] = findAll(asFake(pane.element), 'rail-entry');
    expect(entry.dataset.status).toBe('none');
    expect(entry.classList.contains('is-flagged')).toBe(false);
  });

  it('reviewRow_AnswerableKind_CarriesItsKind', () => {
    const inputs: ReviewInput[] = [];
    const forms = formsWith([pollPageKind('poll')]);
    const presented = presentedRound('r1', {
      questions: [question('Alpha')],
      items: { poll: [poll('Lunch')] },
      bodyKeys: { poll: 'poll_answers' },
    });
    const state = forms.initialState([presented], presented.sessionId);

    drawPane(
      buildReviewPane,
      {
        review(parent, input, kit) {
          inputs.push(input);
          return { element: kit.el(parent, 'div', 'review') };
        },
      },
      state,
    );

    expect(inputs[0].rows).toEqual([
      { row: 0, kind: 'poll', label: 'P1', title: 'Lunch' },
      { row: 1, kind: 'question', label: '1', title: expect.any(String) },
    ]);
  });

  it('railEntry_Click_RunsPickRailItem', () => {
    const { pane, run } = drawPane(buildRailPane, {
      rail(parent, _input, kit) {
        const nav = kit.el(parent, 'nav', 'rail');
        kit.entry(nav, 1);
        return { element: nav };
      },
    });

    findAll(asFake(pane.element), 'rail-entry')[0].click();

    expect(run.mock.calls).toEqual([['forms.pickRailItem', 1]]);
  });

  it.each([-1, 0.5, 99])(
    'railKit_EntryAt_%s_FallsBackToDefault',
    (position) => {
      const { pane, log } = drawPane(buildRailPane, {
        rail(parent, _input, kit) {
          const nav = kit.el(parent, 'nav', 'rail');
          kit.entry(nav, position);
          return { element: nav };
        },
      });

      expect(log).toHaveBeenCalledWith(
        expect.stringContaining(String(position)),
      );
      expect(pane.element.dataset.layout).toBe('default');
    },
  );

  it.each([-1, 0.5, 2])('reviewKit_RowAt_%s_FallsBackToDefault', (row) => {
    const { pane, log } = drawPane(buildReviewPane, {
      review(parent, _input, kit) {
        const rows = kit.el(parent, 'ul', 'review-rows');
        kit.row(rows, row);
        return { element: rows };
      },
    });

    expect(log).toHaveBeenCalledWith(expect.stringContaining(String(row)));
    expect(pane.element.dataset.layout).toBe('default');
  });
});

type ChromePart = 'railHead' | 'railFoot' | 'pager';

// `part` drawn with `layout` into a fresh parent over openRound's round, with
// its deps; the rail head places `saveStatus`.
function drawChrome(
  part: ChromePart,
  layout: Layout,
  saveStatus: FakeElement = new FakeElement('span'),
) {
  const round = openRound().forms[0];
  const { deps, anchor, run } = fakePaneDeps(createFormsContributions());
  const parent = asHtml(new FakeElement('div'));
  const pick: LayoutPick = { name: 'test', layout };
  const drawn =
    part === 'railHead'
      ? drawRailHead(
          pick,
          parent,
          railHeadInput(round),
          asHtml(saveStatus),
          deps,
        )
      : part === 'railFoot'
        ? drawRailFoot(pick, parent, railFootInput(round), deps)
        : drawPager(pick, parent, pagerInput(round), deps);
  return { drawn, anchor, run };
}

describe('chrome strips', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    {
      part: 'railHead' as const,
      commands: ['forms.prevUnanswered', 'forms.nextUnanswered'],
    },
    { part: 'railFoot' as const, commands: ['forms.openReview'] },
    { part: 'pager' as const, commands: ['forms.prevItem', 'forms.nextItem'] },
  ])(
    'formsChrome_DefaultLayout_AnchorsItsKeysInTheFormsScope $part',
    ({ part, commands }) => {
      const { anchor } = drawChrome(part, defaultLayout);

      expect(
        anchor.mock.calls.map(([, command, options]) => [command, options]),
      ).toEqual(commands.map((command) => [command, { scope: 'forms.forms' }]));
    },
  );

  it('railFoot_ReviewClick_RunsOpenReview', () => {
    const { drawn, run } = drawChrome('railFoot', defaultLayout);

    findAll(asFake(drawn.built.element), 'ui-button')[0].click();

    expect(run.mock.calls.map(([command]) => command)).toEqual([
      'forms.openReview',
    ]);
  });

  it('railHead_LeavesOutSaveStatus_PlacesItAtItsRootsEnd', () => {
    const saveStatus = new FakeElement('span');
    const { drawn } = drawChrome(
      'railHead',
      {
        railHead(parent, input, kit) {
          const head = kit.el(parent, 'header', 'mine');
          kit.el(head, 'span', 'mine-text', input.text);
          return { element: head };
        },
      },
      saveStatus,
    );

    const root = asFake(drawn.built.element);
    expect(root.classList.contains('mine')).toBe(true);
    expect(root.children[root.children.length - 1]).toBe(saveStatus);
  });
});

// The fake DOM has no layout: each tab is 50 wide at `lefts` and the tab list
// is `listWidth` wide at `listLeft`, read when the strip scrolls.
const tabLayout = { listWidth: 0, listLeft: 0, lefts: [0, 0] };

function stubTabLayout() {
  tabLayout.listWidth = 0;
  tabLayout.listLeft = 0;
  tabLayout.lefts = [0, 0];
  const define = (name: string, descriptor: PropertyDescriptor) =>
    Object.defineProperty(FakeElement.prototype, name, {
      configurable: true,
      ...descriptor,
    });
  define('scrollLeft', { value: 0, writable: true });
  define('offsetLeft', {
    get(this: FakeElement) {
      const formId = this.dataset.formId;
      if (formId !== undefined) {
        return tabLayout.lefts[Number(formId.slice(1)) - 1];
      }
      return this.className.includes('form-tabs-list') ? tabLayout.listLeft : 0;
    },
  });
  define('offsetWidth', { get: () => 50 });
  define('clientWidth', {
    get(this: FakeElement) {
      return this.className.includes('form-tabs-list')
        ? tabLayout.listWidth
        : 0;
    },
  });
}

function unstubTabLayout() {
  for (const name of [
    'scrollLeft',
    'offsetLeft',
    'offsetWidth',
    'clientWidth',
  ]) {
    Reflect.deleteProperty(FakeElement.prototype, name);
  }
}

// The popup's tab strip drawn with `layout` over two forms, f2 active and
// sent from session w.
function drawTabs(layout: Layout = defaultLayout) {
  const { deps, anchor, run } = fakePaneDeps(createFormsContributions());
  const drawn = drawTabStrip(
    { name: 'test', layout },
    asHtml(new FakeElement('div')),
    {
      tabs: [
        { formId: 'f1', heading: 'One', sender: null, active: false },
        { formId: 'f2', heading: 'Two', sender: 'Form from w', active: true },
      ],
    },
    deps,
  );
  const tabs = findAll(asFake(drawn.built.element), 'form-tab-button');
  const [list] = findAll(asFake(drawn.built.element), 'form-tabs-list') as [
    FakeElement & { scrollLeft: number },
  ];
  return { tabs, anchor, run, list, drawn };
}

describe('tab strip', () => {
  beforeEach(() => {
    installFakeDom((name, value) => vi.stubGlobal(name, value));
    stubTabLayout();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    unstubTabLayout();
  });

  it('tabStrip_DefaultLayout_MarksTheActiveTabAndDrawsSendersOnly', () => {
    const { tabs } = drawTabs();

    expect(
      tabs.map((tab) => ({
        formId: tab.dataset.formId,
        active: tab.classList.contains('is-active'),
        senders: findAll(tab, 'form-tab-sender').length,
      })),
    ).toEqual([
      { formId: 'f1', active: false, senders: 0 },
      { formId: 'f2', active: true, senders: 1 },
    ]);
  });

  it('tabStrip_Draw_ScrollsOnlyTheActiveTabIntoView', () => {
    const scrolled = vi.spyOn(FakeElement.prototype, 'scrollIntoView');
    tabLayout.listWidth = 100;
    tabLayout.lefts = [0, 90];

    const { list } = drawTabs();

    expect(list.scrollLeft).toBe(40);
    expect(scrolled).not.toHaveBeenCalled();
  });

  // Breaks: a tab already in view scrolled, a tab left of the view not brought
  // back, a far tab left off-screen by a strip drawn while hidden, a strip
  // with no layout scrolled, or a list's own left taken as tab offset.
  it.each([
    { row: 'in view stays', width: 100, from: 0, lefts: [0, 30], want: 0 },
    { row: 'right of view', width: 100, from: 0, lefts: [0, 90], want: 40 },
    { row: 'left of view', width: 100, from: 80, lefts: [0, 10], want: 10 },
    { row: 'no layout', width: 0, from: 0, lefts: [0, 90], want: 0 },
    {
      row: 'list after the start edge',
      width: 100,
      from: 0,
      listLeft: 20,
      lefts: [20, 110],
      want: 40,
    },
  ])(
    'tabStrip_RevealActive_ScrollsTheListNearest: $row',
    ({ width, from, listLeft = 0, lefts, want }) => {
      tabLayout.listWidth = 0;
      const { list, drawn } = drawTabs();
      tabLayout.listWidth = width;
      tabLayout.listLeft = listLeft;
      tabLayout.lefts = lefts;
      list.scrollLeft = from;

      drawn.built.revealActive();

      expect(list.scrollLeft).toBe(want);
    },
  );

  it('tabStrip_TabClick_RunsSelectFormWithItsFormId', () => {
    const { tabs, run } = drawTabs();

    tabs[0].click();

    expect(run.mock.calls).toEqual([['forms.selectForm', 'f1']]);
  });

  it('tabStrip_DefaultLayout_AnchorsTheFormKeysInTheFormAndReviewScopes', () => {
    const { anchor } = drawTabs();

    expect(
      anchor.mock.calls.map(([, command, options]) => [command, options]),
    ).toEqual([
      ['forms.prevForm', { scope: 'forms.forms' }],
      ['forms.prevForm', { scope: 'forms.review' }],
      ['forms.nextForm', { scope: 'forms.forms' }],
      ['forms.nextForm', { scope: 'forms.review' }],
    ]);
  });
});
