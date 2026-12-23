import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPartStore,
  type PartStore,
} from '../../../shared/page/contributed-parts';
import {
  FakeElement,
  findAll,
  FocusFakeElement,
  installFakeDom,
  installFocusFakeDom,
} from '../../../shared/page/test-dom';
import { withUser } from '../../../shared/page/layout-host/test-layouts';
import {
  NEEDS_YOU_ACTIVITY,
  type SessionPart,
  type SessionRow,
  type SidebarSection,
} from '../contract';
import { sessionRow } from '../contract.test-support';
import defaultLayout from '../layouts/default/layout.js';
import type { Layout } from '../layouts/layout';
import { fakeUiState } from './session-fakes';
import { drawnRows, rowNamed, sessionsViewSetup } from './sessions-view-fakes';

// A row `id`, in `project`, under host session id `hostSessionId`.
function rowIn(
  id: string,
  project: string,
  hostSessionId: string | null = null,
): SessionRow {
  return sessionRow(id, { project, hostSessionId });
}

function stateWith(rows: SessionRow[]) {
  return { rows, selectedSessionId: null };
}

type Setup = ReturnType<typeof sessionsViewSetup>;

// The drawn group whose header names `project`.
function groupNamed({ sideBar }: Setup, project: string): FakeElement {
  const found = findAll(sideBar, 'session-group').find(
    (group) => findAll(group, 'session-group-name')[0]?.textContent === project,
  );
  if (found === undefined) {
    throw new Error(`no group ${project}`);
  }
  return found;
}

function clickStar(setup: Setup, project: string) {
  findAll(groupNamed(setup, project), 'session-group-star')[0].click();
}

function sectionGroups({ sideBar }: Setup, index: 0 | 1): FakeElement {
  return findAll(sideBar, 'session-section-groups')[index];
}

function headerOf(setup: Setup, project: string): FakeElement {
  return findAll(groupNamed(setup, project), 'session-group-header')[0];
}

// A `DataTransfer` for one drag: the primitive checks its own type on it.
function fakeTransfer() {
  const types: string[] = [];
  return {
    types,
    setData: (type: string) => types.push(type),
    effectAllowed: '',
    dropEffect: '',
  };
}

// Drags `project`'s header onto section `index`'s groups box at `clientY`: the
// fake rects' midpoint is 0, so the default lands above every item and 1 below.
function drag(setup: Setup, project: string, index: 0 | 1, clientY = -1) {
  const dataTransfer = fakeTransfer();
  const header = headerOf(setup, project);
  header.fire('dragstart', { dataTransfer });
  sectionGroups(setup, index).fire('drop', { dataTransfer, clientY });
  header.fire('dragend', { dataTransfer });
}

const PREVIEW_IGNORED_LINE = 'projects ignored: the layout preview shows';

// A top section `plugin-a` claiming p1 and c1, c1 nested under p1.
function nestingSection(): SidebarSection {
  return {
    id: 'plugin-a',
    label: 'Nested',
    order: 0,
    placement: 'top',
    claims: (row) => row.sessionId === 'p1' || row.sessionId === 'c1',
    parentOf: (row) => (row.sessionId === 'c1' ? 'p1' : null),
  };
}

// The side bar over `nestingSection`'s p1 and c1, f1 in the favorite gamma
// and x in beta under Recent, the rows in `folded` folded.
function nestingSetup(folded: string[] = []) {
  const uiState = fakeUiState([
    ['favorites', ['gamma']],
    ['folded', folded],
  ]);
  const setup = sessionsViewSetup(undefined, undefined, undefined, {
    uiState,
  });
  setup.sections.add(nestingSection());
  setup.view.render(stateWith(NESTING_ROWS));
  return { ...setup, uiState };
}

const NESTING_ROWS = [
  rowIn('p1', 'alpha'),
  rowIn('c1', 'alpha'),
  rowIn('f1', 'gamma'),
  rowIn('x', 'beta'),
];

// A drawn row's session id, read from its tooltip.
function drawnId(row: FakeElement): string {
  return row.title.replace(/.*label /, '');
}

// The drawn row of session `id`.
function drawnRowOf({ sideBar }: Setup, id: string): FakeElement {
  return rowNamed(drawnRows(sideBar), `label ${id}`);
}

// Two panes side by side, `a` showing `left` and `b` showing `right`, the
// pane `focusedId` focused.
function restoreSplit(
  setup: Setup,
  focusedId: 'a' | 'b',
  left: string,
  right: string,
) {
  setup.view.panes.restore(
    {
      focusedId,
      root: {
        kind: 'split',
        axis: 'row',
        ratio: 0.5,
        first: { kind: 'leaf', id: 'a' },
        second: { kind: 'leaf', id: 'b' },
      },
    },
    new Map([
      ['a', left],
      ['b', right],
    ]),
  );
}

beforeEach(() => {
  installFakeDom(vi.stubGlobal);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sessions view side bar', () => {
  it.each<{
    case: string;
    rows: SessionRow[];
    favorites: string[];
    act?: (setup: Setup) => void;
    order: string[];
    saved: string[];
    line?: string;
  }>([
    {
      case: 'a favorite project draws first',
      rows: [rowIn('a1', 'alpha'), rowIn('g1', 'gamma')],
      favorites: ['gamma'],
      order: ['g1', 'a1'],
      saved: ['gamma'],
    },
    {
      case: 'a new session enters on top of its group, which holds its place',
      rows: [rowIn('a1', 'alpha'), rowIn('b1', 'beta'), rowIn('a2', 'alpha')],
      favorites: [],
      order: ['b1', 'a2', 'a1'],
      saved: [],
    },
    {
      case: 'a session in a new project enters on top',
      rows: [rowIn('a1', 'alpha'), rowIn('b1', 'beta'), rowIn('g1', 'gamma')],
      favorites: [],
      order: ['g1', 'b1', 'a1'],
      saved: [],
    },
    {
      case: 'needs you moves no row',
      rows: [rowIn('a1', 'alpha'), rowIn('b1', 'beta')],
      favorites: [],
      act: ({ view }) => view.setActivity('a1', 'forms', NEEDS_YOU_ACTIVITY),
      order: ['b1', 'a1'],
      saved: [],
    },
    {
      case: 'another activity moves no row',
      rows: [rowIn('a1', 'alpha'), rowIn('b1', 'beta')],
      favorites: [],
      act: ({ view }) =>
        view.setActivity('a1', 'chat', {
          word: 'working',
          tone: 'running',
          rank: 20,
        }),
      order: ['b1', 'a1'],
      saved: [],
    },
    {
      case: 'picking a row moves no row',
      rows: [rowIn('a1', 'alpha'), rowIn('b1', 'beta')],
      favorites: [],
      act: (setup) => {
        rowNamed(drawnRows(setup.sideBar), 'label a1').click();
        setup.view.panes.load(setup.view.panes.focusedPaneId(), 'a1');
      },
      order: ['b1', 'a1'],
      saved: [],
    },
    {
      case: 'the preview star saves nothing',
      rows: [rowIn('a1', 'alpha'), rowIn('g1', 'gamma')],
      favorites: ['gamma'],
      act: (setup) => {
        setup.view.showPreview(true);
        clickStar(setup, 'new-games-prototypes');
        clickStar(setup, 'wigley-ai-gui');
        setup.view.showPreview(false);
        expect(setup.logged).not.toContain(PREVIEW_IGNORED_LINE);
      },
      order: ['g1', 'a1'],
      saved: ['gamma'],
    },
    {
      case: 'the project keys under the preview save nothing',
      rows: [rowIn('a1', 'alpha'), rowIn('g1', 'gamma')],
      favorites: ['gamma', 'alpha'],
      act: (setup) => {
        setup.view.showPreview(true);
        setup.view.toggleFavorite('gamma');
        setup.view.moveFavorite('gamma', 1);
        setup.view.showPreview(false);
      },
      order: ['g1', 'a1'],
      saved: ['gamma', 'alpha'],
      line: PREVIEW_IGNORED_LINE,
    },
    {
      case: 'moving a project that is no favorite saves nothing',
      rows: [rowIn('a1', 'alpha'), rowIn('g1', 'gamma')],
      favorites: ['gamma'],
      act: ({ view }) => view.moveFavorite('alpha', 1),
      order: ['g1', 'a1'],
      saved: ['gamma'],
      line: 'alpha is not a favorite',
    },
    {
      case: 'moving a favorite down saves the new order',
      rows: [rowIn('a1', 'alpha'), rowIn('g1', 'gamma')],
      favorites: ['alpha', 'gamma'],
      act: ({ view }) => view.moveFavorite('alpha', 1),
      order: ['g1', 'a1'],
      saved: ['gamma', 'alpha'],
      line: 'moved alpha down',
    },
    {
      case: 'a preview drop saves nothing',
      rows: [rowIn('a1', 'alpha'), rowIn('g1', 'gamma')],
      favorites: ['gamma'],
      act: (setup) => {
        setup.view.showPreview(true);
        drag(setup, 'wigley-agents', 0);
        drag(setup, 'wigley-ai-gui', 1);
        setup.view.showPreview(false);
      },
      order: ['g1', 'a1'],
      saved: ['gamma'],
    },
    {
      case: 'a star favorites its project',
      rows: [rowIn('a1', 'alpha'), rowIn('g1', 'gamma')],
      favorites: [],
      act: (setup) => clickStar(setup, 'alpha'),
      order: ['a1', 'g1'],
      saved: ['alpha'],
      line: 'favorited alpha',
    },
    {
      case: 'a star unfavorites its project',
      rows: [rowIn('a1', 'alpha'), rowIn('g1', 'gamma')],
      favorites: ['alpha'],
      act: (setup) => clickStar(setup, 'alpha'),
      order: ['g1', 'a1'],
      saved: [],
      line: 'unfavorited alpha',
    },
    {
      case: 'a drop in Favorites favorites at the drop point',
      rows: [rowIn('a1', 'alpha'), rowIn('b1', 'beta'), rowIn('g1', 'gamma')],
      favorites: ['beta'],
      act: (setup) => drag(setup, 'alpha', 0),
      order: ['a1', 'b1', 'g1'],
      saved: ['alpha', 'beta'],
      line: 'moved alpha to favorites 0',
    },
    {
      case: 'a drop below a favorite favorites after it',
      rows: [rowIn('a1', 'alpha'), rowIn('b1', 'beta'), rowIn('g1', 'gamma')],
      favorites: ['beta'],
      act: (setup) => drag(setup, 'alpha', 0, 1),
      order: ['b1', 'a1', 'g1'],
      saved: ['beta', 'alpha'],
      line: 'moved alpha to favorites 1',
    },
    {
      case: 'a drop of a favorite in Recent unfavorites it',
      rows: [rowIn('a1', 'alpha'), rowIn('g1', 'gamma')],
      favorites: ['alpha'],
      act: (setup) => drag(setup, 'alpha', 1),
      order: ['g1', 'a1'],
      saved: [],
      line: 'unfavorited alpha',
    },
    {
      case: 'a drop of a recent group in Recent changes nothing',
      rows: [rowIn('a1', 'alpha'), rowIn('g1', 'gamma')],
      favorites: [],
      act: (setup) => drag(setup, 'alpha', 1),
      order: ['g1', 'a1'],
      saved: [],
    },
  ])(
    'sidebarOrderFollowsFavoritesAndNeedsYou ($case)',
    ({ rows, favorites, act, order, saved, line }) => {
      const clock = { time: 1, now: () => clock.time };
      const uiState = fakeUiState([['favorites', favorites]]);
      const setup = sessionsViewSetup(undefined, undefined, undefined, {
        uiState,
        clock,
      });
      // Each row arrives in its own state, a tick after the one before.
      for (let count = 1; count <= rows.length; count++) {
        clock.time = count;
        setup.view.render(stateWith(rows.slice(0, count)));
      }
      clock.time = rows.length + 1;

      act?.(setup);

      const ids = setup.view.orderedRows().map((row) => row.sessionId);
      expect(ids).toEqual(order);
      expect(uiState.get('favorites')).toEqual(saved);
      expect(drawnRows(setup.sideBar)).toHaveLength(rows.length);
      for (const [position, id] of order.entries()) {
        expect(drawnRows(setup.sideBar)[position].title).toContain(
          `label ${id}`,
        );
      }
      if (line !== undefined) {
        expect(setup.logged).toContain(line);
      }
    },
  );

  it.each<{
    case: string;
    click: (setup: Setup) => void;
    runs: [string, unknown][];
  }>([
    {
      case: 'sidebarRow_Click_RunsSelectRow',
      click: (setup) => rowNamed(drawnRows(setup.sideBar), 'label g1').click(),
      runs: [['sessions.selectRow', 'g1']],
    },
    {
      case: 'favoriteToggle_Click_RunsFavoriteProjectAt',
      click: (setup) => clickStar(setup, 'gamma'),
      runs: [['sessions.favoriteProjectAt', 'gamma']],
    },
  ])('sidebarClick_RunsItsCommand ($case)', ({ click, runs }) => {
    const setup = sessionsViewSetup();
    setup.view.render(stateWith([rowIn('a1', 'alpha'), rowIn('g1', 'gamma')]));

    click(setup);

    expect(setup.runs).toEqual(runs);
  });

  // The preview's sample selects `preview-1` and holds project `wigley-agents`.
  it.each<{ case: string; click: (setup: Setup) => void; selected: string }>([
    {
      case: 'a row click',
      click: (setup) =>
        rowNamed(drawnRows(setup.sideBar), 'new-games-prototypes').click(),
      selected: 'new-games-prototypes',
    },
    {
      case: 'a star click',
      click: (setup) => clickStar(setup, 'wigley-agents'),
      selected: 'wigley-ai-gui',
    },
  ])(
    'sidebarClick_PreviewShown_RunsNoCommand ($case)',
    ({ click, selected }) => {
      const uiState = fakeUiState([['favorites', []]]);
      const setup = sessionsViewSetup(undefined, undefined, undefined, {
        uiState,
      });
      setup.view.render(stateWith([rowIn('a1', 'alpha')]));
      setup.view.showPreview(true);

      click(setup);

      expect(setup.runs).toEqual([]);
      expect(setup.activated).toEqual([]);
      expect(uiState.get('favorites')).toEqual([]);
      const marked = drawnRows(setup.sideBar).filter((row) =>
        row.classList.contains('is-selected'),
      );
      expect(marked.map((row) => row.title.includes(selected))).toEqual([true]);
    },
  );

  it.each<{
    case: string;
    stamps: Record<string, number>;
    // Each state main sends the fresh view, in turn.
    states: SessionRow[][];
    act?: (setup: Setup) => void;
    order: string[];
    stampsAfter: Record<string, number>;
  }>([
    {
      case: 'a page reload keeps the order',
      stamps: { a1: 9, b1: 5 },
      states: [[rowIn('b1', 'beta'), rowIn('a1', 'alpha')]],
      order: ['a1', 'b1'],
      stampsAfter: { a1: 9, b1: 5 },
    },
    {
      case: 'a preview over a page reload saves nothing',
      stamps: { a1: 9, b1: 5 },
      states: [[rowIn('b1', 'beta'), rowIn('a1', 'alpha')]],
      act: ({ view }) => {
        view.showPreview(true);
        view.showPreview(false);
      },
      order: ['a1', 'b1'],
      stampsAfter: { a1: 9, b1: 5 },
    },
    {
      case: 'a relaunch keeps stamps under the rows host ids',
      stamps: { h1: 5, h2: 9 },
      states: [[rowIn('new1', 'alpha', 'h1'), rowIn('new2', 'beta', 'h2')]],
      order: ['new2', 'new1'],
      stampsAfter: { h1: 5, h2: 9 },
    },
    {
      case: 'a first state missing a row keeps its stamp',
      stamps: { h1: 5, h2: 9 },
      states: [
        [rowIn('new1', 'alpha', 'h1')],
        [rowIn('new1', 'alpha', 'h1'), rowIn('new2', 'beta', 'h2')],
      ],
      order: ['new2', 'new1'],
      stampsAfter: { h1: 5, h2: 9 },
    },
    {
      case: 'a row that leaves drops its stamp',
      stamps: { a1: 9, h2: 5 },
      states: [
        [rowIn('a1', 'alpha'), rowIn('b1', 'beta', 'h2')],
        [rowIn('a1', 'alpha')],
      ],
      order: ['a1'],
      stampsAfter: { a1: 9 },
    },
    {
      case: 'a new host id takes the stamp along',
      stamps: { a1: 9, h2: 5 },
      states: [
        [rowIn('a1', 'alpha'), rowIn('b1', 'beta', 'h2')],
        [rowIn('a1', 'alpha', 'h1'), rowIn('b1', 'beta', 'h3')],
      ],
      order: ['a1', 'b1'],
      stampsAfter: { h1: 9, h3: 5 },
    },
  ])(
    'sessionsView_RecencyAcrossReloadAndRelaunch ($case)',
    ({ stamps, states, act, order, stampsAfter }) => {
      const uiState = fakeUiState([['recency', { stamps }]]);
      const setup = sessionsViewSetup(undefined, undefined, undefined, {
        uiState,
        clock: { now: () => 100 },
      });

      for (const rows of states) {
        setup.view.render(stateWith(rows));
      }
      act?.(setup);

      expect(setup.view.orderedRows().map((row) => row.sessionId)).toEqual(
        order,
      );
      expect(uiState.get('recency')).toEqual({ stamps: stampsAfter });
    },
  );

  it('sessionsView_RowsOfOneState_KeepMainsOrderAcrossAClockTick', () => {
    const clock = { time: 0, now: () => ++clock.time };
    const { view } = sessionsViewSetup(undefined, undefined, undefined, {
      clock,
    });

    view.render(
      stateWith([
        rowIn('a1', 'alpha'),
        rowIn('b1', 'beta'),
        rowIn('g1', 'gamma'),
      ]),
    );

    expect(view.orderedRows().map((row) => row.sessionId)).toEqual([
      'a1',
      'b1',
      'g1',
    ]);
  });

  it('sidebarGroup_HeaderTooltipIsItsProject', () => {
    const setup = sessionsViewSetup();

    setup.view.render(stateWith([rowIn('a1', 'alpha'), rowIn('b1', 'beta')]));

    expect(headerOf(setup, 'alpha').title).toBe('alpha');
    expect(headerOf(setup, 'beta').title).toBe('beta');
  });

  // A header is draggable, so its press keeps the default that moves focus to
  // the rows box; the composer never got it back. The star sits inside the
  // header, so its click reaches the header too.
  it.each([
    { pressed: 'session-group-header', pressEnd: 'mouseup', end: 'click' },
    { pressed: 'session-group-header', pressEnd: 'dragstart', end: 'dragend' },
    { pressed: 'session-group-star', pressEnd: 'mouseup', end: 'click' },
  ])(
    'sidebarGroup_APressOn $pressed then $end GivesFocusBack',
    ({ pressed, pressEnd, end }) => {
      const doc = installFocusFakeDom(vi.stubGlobal);
      const page = new FocusFakeElement('div');
      page.isPageRoot = true;
      const composer = new FocusFakeElement('textarea');
      page.append(composer);
      const setup = sessionsViewSetup();
      setup.view.render(stateWith([rowIn('a1', 'alpha')]));
      const [list] = findAll(setup.sideBar, 'session-sidebar');
      const [target] = findAll(groupNamed(setup, 'alpha'), pressed);
      const dataTransfer = fakeTransfer();
      composer.focus();

      target.bubble('mousedown');
      (list as FocusFakeElement).focus();
      if (pressEnd === 'dragstart') {
        target.fire('dragstart', { dataTransfer });
        target.fire('dragend', { dataTransfer });
      } else {
        target.bubble(pressEnd);
        target.bubble(end);
      }

      expect(doc.activeElement).toBe(composer);
    },
  );

  // Breaks on a section row's drop not saved, saved under the wrong section,
  // drawn without its nested rows after it, or marking the Favorites drop
  // boxes.
  it('sectionDrag_DroppedTopRow_SavesAndDrawsTheSectionOrder', () => {
    const uiState = fakeUiState([]);
    const setup = sessionsViewSetup(undefined, undefined, undefined, {
      uiState,
    });
    setup.sections.add({
      ...nestingSection(),
      claims: (row) => ['p1', 'c1', 'p2'].includes(row.sessionId),
      reorderTopRows: true,
    });
    setup.view.render(stateWith([...NESTING_ROWS, rowIn('p2', 'alpha')]));
    const [list] = findAll(setup.sideBar, 'session-sidebar');
    const dropRow = (id: string, clientY: number) => {
      const [zone] = findAll(setup.sideBar, 'session-section-groups');
      const dataTransfer = fakeTransfer();
      const row = drawnRowOf(setup, id);
      row.fire('dragstart', { dataTransfer });
      expect(list.classList.contains('is-reordering')).toBe(false);
      zone.fire('drop', { dataTransfer, clientY });
      row.fire('dragend', { dataTransfer });
    };

    dropRow('p1', 1);
    const sectionRows = () =>
      drawnRows(setup.sideBar)
        .map(drawnId)
        .filter((id) => ['p1', 'c1', 'p2'].includes(id));
    expect(sectionRows()).toEqual(['p2', 'p1', 'c1']);
    expect(uiState.get('section-orders')).toEqual({ 'plugin-a': ['p2', 'p1'] });
    expect(setup.logged).toContain('moved label p1 to plugin-a 1');

    dropRow('p1', -1);
    expect(sectionRows()).toEqual(['p1', 'c1', 'p2']);
    expect(uiState.get('section-orders')).toEqual({ 'plugin-a': ['p1', 'p2'] });

    // Neither drag lands in the other's zone.
    const drawnBefore = drawnRows(setup.sideBar).map(drawnId);
    const crossDrop = (source: FakeElement, zoneIndex: number) => {
      const dataTransfer = fakeTransfer();
      source.fire('dragstart', { dataTransfer });
      findAll(setup.sideBar, 'session-section-groups')[zoneIndex].fire('drop', {
        dataTransfer,
        clientY: -1,
      });
      source.fire('dragend', { dataTransfer });
    };
    crossDrop(drawnRowOf(setup, 'p2'), 1);
    crossDrop(headerOf(setup, 'gamma'), 0);
    expect(drawnRows(setup.sideBar).map(drawnId)).toEqual(drawnBefore);
    expect(uiState.get('section-orders')).toEqual({ 'plugin-a': ['p1', 'p2'] });
  });

  // Breaks if a render during a section row's drag draws the rows away under
  // it, or the held draw never lands once the drag ends.
  it('sectionDrag_RenderMidDrag_HoldsTheDrawUntilTheDragEnds', () => {
    const setup = sessionsViewSetup();
    setup.sections.add({ ...nestingSection(), reorderTopRows: true });
    setup.view.render(stateWith(NESTING_ROWS));
    const row = drawnRowOf(setup, 'p1');
    const dataTransfer = fakeTransfer();

    row.fire('dragstart', { dataTransfer });
    setup.view.render(stateWith([...NESTING_ROWS, rowIn('x2', 'beta')]));
    expect(drawnRowOf(setup, 'p1')).toBe(row);
    expect(drawnRows(setup.sideBar).map(drawnId)).not.toContain('x2');

    row.fire('dragend', { dataTransfer });
    expect(drawnRows(setup.sideBar).map(drawnId)).toContain('x2');
  });

  it('sidebarDrag_HoldsRedrawsAndMarksReorderingOnTheNextTick', () => {
    let tick: (() => void) | null = null;
    const setup = sessionsViewSetup(undefined, undefined, undefined, {
      timers: {
        set(run) {
          tick = run;
          return 1;
        },
        clear() {
          tick = null;
        },
      },
    });
    const { view, sideBar } = setup;
    view.render(stateWith([rowIn('a1', 'alpha')]));
    const [list] = findAll(sideBar, 'session-sidebar');
    const header = headerOf(setup, 'alpha');
    const dataTransfer = fakeTransfer();

    header.fire('dragstart', { dataTransfer });
    expect(list.classList.contains('is-reordering')).toBe(false);
    tick!();
    expect(list.classList.contains('is-reordering')).toBe(true);

    view.render(stateWith([rowIn('b1', 'beta')]));
    expect(headerOf(setup, 'alpha')).toBe(header);

    header.fire('dragend', { dataTransfer });
    expect(list.classList.contains('is-reordering')).toBe(false);
    expect(drawnRows(sideBar)).toHaveLength(1);
    expect(drawnRows(sideBar)[0].title).toContain('label b1');
  });

  it('sidebarDrag_RedrawnBeforeTheTick_ClearsTheTimerAndTheMark', () => {
    let tick: (() => void) | null = null;
    const setup = sessionsViewSetup(undefined, undefined, undefined, {
      timers: {
        set(run) {
          tick = run;
          return 1;
        },
        clear() {
          tick = null;
        },
      },
    });
    setup.view.render(stateWith([rowIn('a1', 'alpha')]));
    const dataTransfer = fakeTransfer();

    headerOf(setup, 'alpha').fire('dragstart', { dataTransfer });
    expect(tick).not.toBeNull();
    setup.view.setLayouts(withUser<Layout>(defaultLayout, {}));

    expect(tick).toBeNull();
    const [list] = findAll(setup.sideBar, 'session-sidebar');
    expect(list.classList.contains('is-reordering')).toBe(false);
    expect(drawnRows(setup.sideBar)).toHaveLength(1);
  });

  it('dispose_DuringADrag_EndsTheDragAndRunsNoHeldDraw', () => {
    let tick: (() => void) | null = null;
    const setup = sessionsViewSetup(undefined, undefined, undefined, {
      timers: {
        set(run) {
          tick = run;
          return 1;
        },
        clear() {
          tick = null;
        },
      },
    });
    setup.view.render(stateWith([rowIn('a1', 'alpha')]));
    const header = headerOf(setup, 'alpha');
    header.fire('dragstart', { dataTransfer: fakeTransfer() });
    setup.view.render(stateWith([rowIn('b1', 'beta')]));

    setup.view.dispose();

    expect(tick).toBeNull();
    expect(header.classList.contains('is-dragging')).toBe(false);
    expect(drawnRows(setup.sideBar)[0].title).toContain('label a1');
  });

  // Breaks: a dispose that leaves the view following a part store, or ends one
  // subscription twice.
  it.each(['rowParts', 'barParts', 'sections'] as const)(
    'mountSessionsView dispose ends its subscription to the %s once',
    (store) => {
      const live = { rowParts: 0, barParts: 0, sections: 0 };
      const counted = <P extends { id: string }>(
        name: keyof typeof live,
      ): PartStore<P> => {
        const inner = createPartStore<P>();
        return {
          ...inner,
          onChanged(listener) {
            live[name]++;
            const handle = inner.onChanged(listener);
            return {
              dispose() {
                live[name]--;
                handle.dispose();
              },
            };
          },
        };
      };
      const setup = sessionsViewSetup(
        counted<SessionPart>('rowParts'),
        counted<SessionPart>('barParts'),
        undefined,
        { sections: counted<SidebarSection>('sections') },
      );
      expect(live[store]).toBe(1);

      setup.view.dispose();

      expect(live[store]).toBe(0);
    },
  );

  it('sidebarDrag_EndedBeforeTheTick_NeverMarksReordering', () => {
    let tick: (() => void) | null = null;
    const setup = sessionsViewSetup(undefined, undefined, undefined, {
      timers: {
        set(run) {
          tick = run;
          return 1;
        },
        clear() {
          tick = null;
        },
      },
    });
    setup.view.render(stateWith([rowIn('a1', 'alpha')]));
    const header = headerOf(setup, 'alpha');
    const dataTransfer = fakeTransfer();

    header.fire('dragstart', { dataTransfer });
    header.fire('dragend', { dataTransfer });

    expect(tick).toBeNull();
  });

  it.each([
    { favorites: ['alpha'], hasFavorites: true },
    { favorites: ['absent'], hasFavorites: false },
    { favorites: [], hasFavorites: false },
  ])(
    'sidebarSections_HasFavoritesOnlyWhileOneShows ($favorites)',
    ({ favorites, hasFavorites }) => {
      const { view, sideBar } = sessionsViewSetup(
        undefined,
        undefined,
        undefined,
        { uiState: fakeUiState([['favorites', favorites]]) },
      );

      view.render(stateWith([rowIn('a1', 'alpha')]));

      const [list] = findAll(sideBar, 'session-sidebar');
      expect(list.classList.contains('has-favorites')).toBe(hasFavorites);
      expect(findAll(sideBar, 'session-section')).toHaveLength(2);
    },
  );

  it('sessionsView_SectionAddedThenDisposed_RedrawsTheSideBar', () => {
    const setup = sessionsViewSetup();
    const { view, sideBar, sections } = setup;
    let headerDisposes = 0;
    const retro: SidebarSection = {
      id: 'retro',
      label: 'Retro',
      order: 0,
      claims: (row) => row.sessionId === 'r1',
      header: {
        build(parent) {
          const span = document.createElement('span');
          span.textContent = '2 queued';
          parent.append(span);
          return {
            dispose: () => {
              headerDisposes++;
            },
          };
        },
      },
    };
    const state = stateWith([rowIn('r1', 'alpha'), rowIn('a1', 'alpha')]);
    view.render(state);
    const orderedIds = () => view.orderedRows().map((row) => row.sessionId);

    const added = sections.add(retro);

    const [section] = findAll(sideBar, 'session-section--plugin');
    expect(findAll(section, 'session-section-label')[0].textContent).toContain(
      'Retro',
    );
    expect(findAll(section, 'session-section-part')[0].textContent).toBe(
      '2 queued',
    );
    const claimed = drawnRows(sideBar).filter((row) =>
      row.classList.contains('session-row--claimed'),
    );
    expect(claimed).toEqual([rowNamed(drawnRows(sideBar), 'label r1')]);
    expect(findAll(section, 'session-row--claimed')).toEqual(claimed);
    expect(orderedIds()).toEqual(['a1', 'r1']);
    view.render(state);
    expect(headerDisposes).toBe(1);

    added.dispose();

    expect(findAll(sideBar, 'session-section--plugin')).toEqual([]);
    expect(orderedIds()).toEqual(['r1', 'a1']);
    expect(
      rowNamed(
        findAll(groupNamed(setup, 'alpha'), 'ui-row'),
        'label r1',
      ).classList.contains('session-row--claimed'),
    ).toBe(false);
    expect(headerDisposes).toBe(2);
  });

  it('sessionsView_ClaimsThrows_RowStaysInItsGroupAndLogs', () => {
    const setup = sessionsViewSetup();
    setup.sections.add({
      id: 'retro',
      label: 'Retro',
      order: 0,
      claims(row) {
        if (row.sessionId === 'r1') {
          throw new Error('boom');
        }
        return false;
      },
    });

    setup.view.render(stateWith([rowIn('a1', 'alpha'), rowIn('r1', 'alpha')]));

    expect(
      setup.logged.filter(
        (line) => line === 'section retro claims failed: boom',
      ),
    ).toHaveLength(1);
    const r1 = rowNamed(
      findAll(groupNamed(setup, 'alpha'), 'ui-row'),
      'label r1',
    );
    expect(r1.classList.contains('session-row--claimed')).toBe(false);
    expect(findAll(setup.sideBar, 'session-section--plugin')).toEqual([]);
  });

  it('sessionsView_ShowOnly_DrawsOnlyThatSectionAndOrdersItsRows', () => {
    const setup = sessionsViewSetup(undefined, undefined, undefined, {
      uiState: fakeUiState([['favorites', ['alpha']]]),
    });
    setup.sections.add(sectionClaiming('demo', 'Demo', 0, ['d1', 'd2']));
    setup.view.render(
      stateWith([
        rowIn('a1', 'alpha'),
        rowIn('d1', 'alpha'),
        rowIn('b1', 'beta'),
        rowIn('d2', 'beta'),
        rowIn('c1', 'gamma'),
      ]),
    );

    setup.view.showOnly('demo');

    expect(shownSideBar(setup)).toEqual({
      labels: [expect.stringContaining('Demo')],
      groups: 0,
      rows: ['d1', 'd2'],
      ordered: ['d1', 'd2'],
    });
    expect(setup.logged).toContain('side bar shows only demo');
  });

  it('sessionsView_ShowOnlyTwoHolders_LatestWinsAndDisposeReveals', () => {
    const setup = sessionsViewSetup();
    let otherBuilds = 0;
    setup.sections.add(sectionClaiming('demo', 'Demo', 0, ['d1']));
    setup.sections.add({
      ...sectionClaiming('other', 'Other', 1, []),
      header: {
        build() {
          otherBuilds++;
          return {};
        },
      },
    });
    setup.view.render(stateWith([rowIn('a1', 'alpha'), rowIn('d1', 'alpha')]));
    const shown = () => shownSideBar(setup);
    const showLines = () =>
      setup.logged.filter((line) => line.startsWith('side bar shows'));

    const demo = setup.view.showOnly('demo');
    const other = setup.view.showOnly('other');
    const whileOther = shown();
    other.dispose();
    const afterOther = shown();
    const otherAgain = setup.view.showOnly('other');
    const buildsBeforeLowerDispose = otherBuilds;
    demo.dispose();
    const afterLowerDispose = shown();
    const buildsAfterLowerDispose = otherBuilds;
    otherAgain.dispose();
    const linesAtLastDispose = showLines();
    otherAgain.dispose();
    demo.dispose();

    expect({
      whileOther,
      afterOther,
      afterLowerDispose,
      lowerDisposeBuilds: buildsAfterLowerDispose - buildsBeforeLowerDispose,
      afterAll: shown(),
    }).toEqual({
      whileOther: {
        labels: [expect.stringContaining('Other')],
        groups: 0,
        rows: [],
        ordered: [],
      },
      afterOther: {
        labels: [expect.stringContaining('Demo')],
        groups: 0,
        rows: ['d1'],
        ordered: ['d1'],
      },
      afterLowerDispose: whileOther,
      lowerDisposeBuilds: 0,
      afterAll: {
        labels: [expect.stringContaining('Demo')],
        groups: 1,
        rows: ['a1', 'd1'],
        ordered: ['a1', 'd1'],
      },
    });
    expect(showLines()).toEqual([
      'side bar shows only demo',
      'side bar shows only other',
      'side bar shows only demo',
      'side bar shows only other',
      'side bar shows every section',
    ]);
    expect(showLines()).toEqual(linesAtLastDispose);
  });

  it('sessionsView_ShowOnly_ShownSectionKeepsARowAnotherSectionClaims', () => {
    const setup = sessionsViewSetup();
    setup.sections.add(sectionClaiming('demo', 'Demo', 0, ['x1']));
    setup.sections.add(sectionClaiming('auto-retro', 'Retro', 1000, ['x1']));
    setup.view.render(stateWith([rowIn('a1', 'alpha'), rowIn('x1', 'alpha')]));
    setup.view.showOnly('demo');

    const retro = setup.view.showOnly('auto-retro');
    const whileRetro = shownSideBar(setup);
    retro.dispose();

    expect([whileRetro, shownSideBar(setup)]).toEqual([
      {
        labels: [expect.stringContaining('Retro')],
        groups: 0,
        rows: ['x1'],
        ordered: ['x1'],
      },
      {
        labels: [expect.stringContaining('Demo')],
        groups: 0,
        rows: ['x1'],
        ordered: ['x1'],
      },
    ]);
  });

  it('sessionsView_ShowOnly_MoveFavoriteReordersTheRealFavorites', () => {
    const uiState = fakeUiState([['favorites', ['alpha', 'gamma']]]);
    const setup = sessionsViewSetup(undefined, undefined, undefined, {
      uiState,
    });
    setup.sections.add(sectionClaiming('demo', 'Demo', 0, ['d1']));
    setup.view.render(
      stateWith([
        rowIn('a1', 'alpha'),
        rowIn('g1', 'gamma'),
        rowIn('d1', 'beta'),
      ]),
    );
    const held = setup.view.showOnly('demo');

    setup.view.moveFavorite('alpha', 1);
    const savedWhileHeld = uiState.get('favorites');
    held.dispose();

    expect(savedWhileHeld).toEqual(['gamma', 'alpha']);
    expect(setup.view.orderedRows().map((row) => row.sessionId)).toEqual([
      'g1',
      'a1',
      'd1',
    ]);
    expect(setup.logged).toContain('moved alpha down');
  });

  it('sessionsView_TopSection_DrawsBeforeFavoritesWithNestedRows', () => {
    const setup = nestingSetup();

    expect({
      drawn: drawnRows(setup.sideBar).map(drawnId),
      ordered: setup.view.orderedRows().map((row) => row.sessionId),
      isChildNested: drawnRowOf(setup, 'c1').classList.contains(
        'session-row--nested',
      ),
      isParentFoldable: drawnRowOf(setup, 'p1').classList.contains(
        'session-row--foldable',
      ),
      isTopPlaced: findAll(setup.sideBar, 'session-section--top').length === 1,
    }).toEqual({
      drawn: ['p1', 'c1', 'f1', 'x'],
      ordered: ['p1', 'c1', 'f1', 'x'],
      isChildNested: true,
      isParentFoldable: true,
      isTopPlaced: true,
    });
  });

  // Breaks on the seam not wired, a slim parent, or a section with no line
  // drawing its nested rows slim.
  it.each([
    {
      case: 'with a nested line',
      hasLine: true,
      child: { isSlim: true, lines: ['the line'], partHolders: 0 },
    },
    {
      case: 'without one',
      hasLine: false,
      child: { isSlim: false, lines: [], partHolders: 1 },
    },
  ])(
    'sessionsView_SectionNestedLine_DrawsNestedRowsSlim ($case)',
    ({ hasLine, child }) => {
      const setup = sessionsViewSetup();
      const nestedLine: SessionPart = {
        id: 'plugin-a.line',
        build(wrapper) {
          wrapper.textContent = 'the line';
          return {};
        },
      };
      setup.sections.add({
        ...nestingSection(),
        ...(hasLine ? { nestedLine } : {}),
      });

      setup.view.render(stateWith(NESTING_ROWS));

      const shapeOf = (row: FakeElement) => ({
        isSlim: row.classList.contains('session-row--slim'),
        lines: findAll(row, 'session-row-line').map((line) => line.textContent),
        partHolders: findAll(row, 'session-row-parts').length,
      });
      expect({
        parent: shapeOf(drawnRowOf(setup, 'p1')),
        child: shapeOf(drawnRowOf(setup, 'c1')),
      }).toEqual({
        parent: { isSlim: false, lines: [], partHolders: 1 },
        child,
      });
    },
  );

  it('sessionsView_ParentOfThrows_RowDrawsTopAndLogsOnce', () => {
    const setup = sessionsViewSetup();
    setup.sections.add({
      ...nestingSection(),
      parentOf(row) {
        if (row.sessionId === 'c1') {
          throw new Error('boom');
        }
        return null;
      },
    });

    // One draw: the guard logs a section's first failure once per draw.
    setup.view.render(stateWith(NESTING_ROWS));

    expect(
      setup.logged.filter(
        (line) => line === 'section plugin-a parentOf failed: boom',
      ),
    ).toHaveLength(1);
    expect(
      drawnRowOf(setup, 'c1').classList.contains('session-row--nested'),
    ).toBe(false);
    expect(
      drawnRowOf(setup, 'p1').classList.contains('session-row--foldable'),
    ).toBe(false);
  });

  it('sessionsView_ChevronClick_RunsFoldRowAtAndNotActivate', () => {
    const setup = nestingSetup();
    let stopped = 0;

    findAll(drawnRowOf(setup, 'p1'), 'session-row-fold')[0].fire('click', {
      stopPropagation: () => stopped++,
    });

    expect({
      runs: setup.runs,
      activated: setup.activated,
      stopped,
      drawn: drawnRows(setup.sideBar).map(drawnId),
      saved: setup.uiState.get('folded'),
    }).toEqual({
      runs: [['sessions.foldRowAt', 'p1']],
      activated: [],
      stopped: 1,
      drawn: ['p1', 'f1', 'x'],
      saved: ['p1'],
    });
    expect(setup.logged).toContain('folded label p1');
  });

  it('sessionsView_FoldedRowLeaves_FoldedDropsItsId', () => {
    const setup = nestingSetup();
    setup.view.toggleFold('p1');
    const savedFolded = setup.uiState.get('folded');

    setup.view.render(stateWith(NESTING_ROWS.slice(1)));

    expect([savedFolded, setup.uiState.get('folded')]).toEqual([['p1'], []]);
  });

  it.each<{
    case: string;
    show: (setup: Setup) => void;
    ordered: string[];
  }>([
    {
      case: 'the focused pane shows the hidden row',
      show: (setup) =>
        setup.view.panes.load(setup.view.panes.focusedPaneId(), 'c1'),
      ordered: ['p1', 'c1', 'f1', 'x'],
    },
    {
      case: 'only another pane shows the hidden row',
      show: (setup) => restoreSplit(setup, 'b', 'c1', 'x'),
      ordered: ['p1', 'f1', 'x'],
    },
  ])(
    'sessionsView_FoldHidingTheFocusedSession_KeepsThePaneAndTheRowSteppable: $case',
    ({ show, ordered }) => {
      const setup = nestingSetup();
      show(setup);
      setup.activated.length = 0;

      setup.view.toggleFold('p1');

      expect({
        activated: setup.activated,
        ordered: setup.view.orderedRows().map((row) => row.sessionId),
      }).toEqual({ activated: [], ordered });
    },
  );

  it.each<{ case: string; focused: string; ordered: string[] }>([
    {
      case: 'the focused pane shows the hidden row',
      focused: 'c1',
      ordered: ['p1', 'c1', 'f1', 'x'],
    },
    {
      case: 'the focused pane shows another row',
      focused: 'x',
      ordered: ['p1', 'f1', 'x'],
    },
  ])(
    'sessionsView_OrderedRows_KeepsTheFocusedHiddenRowAtItsPlace: $case',
    ({ focused, ordered }) => {
      const setup = nestingSetup(['p1']);

      setup.view.panes.load(setup.view.panes.focusedPaneId(), focused);

      expect({
        ordered: setup.view.orderedRows().map((row) => row.sessionId),
        drawn: drawnRows(setup.sideBar).map(drawnId),
      }).toEqual({ ordered, drawn: ['p1', 'f1', 'x'] });
    },
  );

  it('sessionsView_SetRowTag_DrawsTagsBeforeTheActivityAndDropsWithTheRow', () => {
    const setup = nestingSetup();
    setup.view.setRowTag('x', 'nest', {
      text: 'Lead',
      tone: 'accent-outline',
    });
    setup.view.setRowTag('x', 'review', { text: 'Review', tone: 'info' });
    // A success activity with no emphasis draws as text, not as a Tag.
    setup.view.setActivity('x', 'forms', {
      word: 'done',
      tone: 'success',
      rank: 10,
    });
    const trailingOf = () =>
      findAll(drawnRowOf(setup, 'x'), 'ui-row-trailing')[0]?.children ?? [];
    const drawnTrailing = trailingOf().map((child) =>
      child.classList.contains('ui-tag') ? child.textContent : 'activity',
    );

    setup.view.render(stateWith(NESTING_ROWS.slice(0, 3)));
    setup.view.render(stateWith(NESTING_ROWS));

    expect({
      drawnTrailing,
      tagsAfterReturn: findAll(drawnRowOf(setup, 'x'), 'ui-tag').length,
    }).toEqual({
      drawnTrailing: ['Lead', 'Review', 'activity'],
      tagsAfterReturn: 0,
    });
  });

  it('sessionsView_FoldWhilePreviewShows_LogsAndFoldsNothing', () => {
    const setup = nestingSetup();
    setup.view.showPreview(true);

    setup.view.toggleFold('p1');
    setup.view.listFold('c1');
    setup.view.showPreview(false);

    expect({
      saved: setup.uiState.get('folded'),
      lines: setup.logged.filter(
        (line) => line === 'fold ignored: the layout preview shows',
      ).length,
      drawn: drawnRows(setup.sideBar).map(drawnId),
    }).toEqual({ saved: [], lines: 2, drawn: ['p1', 'c1', 'f1', 'x'] });
  });
});

// A side bar section `id` that claims the rows in `sessionIds`.
function sectionClaiming(
  id: string,
  label: string,
  order: number,
  sessionIds: string[],
): SidebarSection {
  return {
    id,
    label,
    order,
    claims: (row) => sessionIds.includes(row.sessionId),
  };
}

// What the side bar shows: its plugin sections' labels, how many project
// groups it draws, its drawn rows' ids and `orderedRows`' ids.
function shownSideBar({ sideBar, view }: Setup) {
  return {
    labels: findAll(sideBar, 'session-section--plugin').map(
      (section) => findAll(section, 'session-section-label')[0].textContent,
    ),
    groups: findAll(sideBar, 'session-group').length,
    rows: drawnRows(sideBar).map((row) => row.title.replace(/.*label /, '')),
    ordered: view.orderedRows().map((row) => row.sessionId),
  };
}

describe('the sessions list', () => {
  beforeEach(() => {
    installFocusFakeDom(vi.stubGlobal);
  });

  // Rows a and b in the favorite gamma, then c in alpha under Recent, with b
  // selected: the focused pane shows it.
  function listSetup() {
    const setup = sessionsViewSetup(undefined, undefined, undefined, {
      uiState: fakeUiState([['favorites', ['gamma']]]),
    });
    setup.view.render(
      stateWith([
        rowIn('a', 'gamma'),
        rowIn('b', 'gamma'),
        rowIn('c', 'alpha'),
      ]),
    );
    setup.view.panes.load(setup.view.panes.focusedPaneId(), 'b');
    return setup;
  }

  // What the side bar draws of the list: the rows ringed as the cursor, and
  // the prompted rows with how many keys each cursor prompt names.
  function drawnList({ sideBar }: Setup) {
    const rows = drawnRows(sideBar);
    const idOf = (row: FakeElement) => row.title.replace(/.*label /, '');
    const prompted = rows.filter(
      (row) => findAll(row, 'session-row-actions').length > 0,
    );
    return {
      ringed: rows
        .filter((row) => row.classList.contains('is-cursor'))
        .map(idOf),
      prompted: prompted.map((row) => ({
        row: idOf(row),
        keys: findAll(row, 'session-row-actions')[0].children.length,
      })),
    };
  }

  it.each<{
    case: string;
    act: (setup: Setup) => unknown;
    result: unknown;
    ringed: string[];
    prompted: { row: string; keys: number }[];
  }>([
    {
      case: 'enter puts the cursor on the selected row',
      act: ({ view }) => view.list.enter()?.sessionId,
      result: 'b',
      ringed: ['b'],
      prompted: [{ row: 'b', keys: 5 }],
    },
    {
      case: 'a move to the last row takes the ring and a Recent prompt',
      act: ({ view }) => {
        view.list.enter();
        return view.list.move('last')?.sessionId;
      },
      result: 'c',
      ringed: ['c'],
      prompted: [{ row: 'c', keys: 3 }],
    },
    {
      case: 'leave takes the ring and the prompt off',
      act: ({ view }) => {
        view.list.enter();
        view.list.move('last');
        return view.list.leave();
      },
      result: true,
      ringed: [],
      prompted: [],
    },
    {
      case: 'a second leave does nothing',
      act: ({ view }) => {
        view.list.enter();
        view.list.leave();
        return view.list.leave();
      },
      result: false,
      ringed: [],
      prompted: [],
    },
  ])(
    'sessionList_EntryMovesAndLeave: $case',
    ({ act, result, ringed, prompted }) => {
      const setup = listSetup();

      expect(act(setup)).toEqual(result);

      expect(drawnList(setup)).toEqual({ ringed, prompted });
    },
  );

  it('sessionList_RowsBoxIsFocusableOnlyWhileTheListHoldsTheKeys', () => {
    const setup = listSetup();
    const [box] = findAll(setup.sideBar, 'session-sidebar');
    const tabindexes = [box.getAttribute('tabindex')];

    setup.view.list.enter();
    tabindexes.push(box.getAttribute('tabindex'));
    setup.view.list.leave();
    tabindexes.push(box.getAttribute('tabindex'));

    expect(tabindexes).toEqual([null, '-1', null]);
  });

  // Breaks: the scroll run on every draw, yanking a wheel scroll back, or
  // skipped on a move.
  it('sessionList_ScrollsTheCursorOnlyOnEntryOrAMove', () => {
    const setup = listSetup();
    const scrolled = vi.spyOn(FakeElement.prototype, 'scrollIntoView');
    const scrolls: number[] = [];

    setup.view.list.enter();
    scrolls.push(scrolled.mock.calls.length);
    setup.view.render(
      stateWith([
        rowIn('a', 'gamma'),
        rowIn('b', 'gamma'),
        rowIn('c', 'alpha'),
      ]),
    );
    scrolls.push(scrolled.mock.calls.length);
    setup.view.list.move('last');
    scrolls.push(scrolled.mock.calls.length);

    expect(scrolls).toEqual([1, 1, 2]);
  });

  it('sessionList_RowLeaving_MovesTheCursorAndReports', () => {
    const setup = listSetup();
    setup.view.list.enter();
    setup.view.list.move('last');

    setup.view.render(stateWith([rowIn('a', 'gamma'), rowIn('b', 'gamma')]));

    expect(setup.cursorMoves).toEqual(['b']);
    expect(setup.view.list.cursorSessionId()).toBe('b');
    expect(drawnList(setup).ringed).toEqual(['b']);
  });

  it('sessionList_RowClick_MovesTheCursorWhileTheListHoldsTheKeys', () => {
    const setup = listSetup();
    setup.view.list.enter();

    rowNamed(drawnRows(setup.sideBar), 'label a').click();

    expect(setup.cursorMoves).toEqual(['a']);
    expect(setup.activated).toEqual(['a']);
    expect(drawnList(setup).ringed).toEqual(['a']);
  });

  // The live key hints in the cursor row's prompt, as `<command> <label>`.
  function promptHints(setup: Setup, id: string): string[] {
    const actions = findAll(drawnRowOf(setup, id), 'session-row-actions')[0];
    const hints: unknown[] = actions?.children ?? [];
    return setup.anchors
      .filter((anchor) => !anchor.isDisposed && hints.includes(anchor.element))
      .map((anchor) => `${anchor.command} ${String(anchor.label)}`);
  }

  it.each<{ case: string; folded: string[]; cursor: string; first: string }>([
    {
      case: 'an open parent',
      folded: [],
      cursor: 'p1',
      first: 'sessions.listFold fold',
    },
    {
      case: 'a folded parent',
      folded: ['p1'],
      cursor: 'p1',
      first: 'sessions.listFold unfold',
    },
  ])(
    'sessionsView_CursorPrompt_FoldActionFirstOnANestingRow: $case',
    ({ folded, cursor, first }) => {
      const setup = nestingSetup(folded);
      setup.view.list.enter();

      expect(setup.view.list.cursorSessionId()).toBe(cursor);
      expect(promptHints(setup, cursor)[0]).toBe(first);
    },
  );

  it('sessionsView_CursorPrompt_NoFoldActionOnARowWithNothingToFold', () => {
    const setup = nestingSetup();
    setup.view.list.enter();

    setup.view.list.move('last');

    expect(setup.view.list.cursorSessionId()).toBe('x');
    expect(promptHints(setup, 'x')).not.toEqual([]);
    expect(
      promptHints(setup, 'x').filter((hint) =>
        hint.startsWith('sessions.listFold'),
      ),
    ).toEqual([]);
  });

  it.each<{
    case: string;
    folded: string[];
    act: (setup: Setup) => unknown;
    result: unknown;
    cursor: string;
    line?: string;
    cursorMoves?: (string | null)[];
  }>([
    {
      case: 'a fold from a child moves the cursor to its parent',
      folded: [],
      act: ({ view }) => {
        view.list.enter();
        view.list.move(1);
        view.listFold('c1');
        return view.orderedRows().map((row) => row.sessionId);
      },
      result: ['p1', 'f1', 'x'],
      cursor: 'p1',
      line: 'folded label p1',
      cursorMoves: ['p1'],
    },
    {
      case: 'an unfold on the parent',
      folded: ['p1'],
      act: ({ view }) => {
        view.list.enter();
        view.listFold('p1');
        return view.orderedRows().map((row) => row.sessionId);
      },
      result: ['p1', 'c1', 'f1', 'x'],
      cursor: 'p1',
      line: 'unfolded label p1',
    },
    {
      case: 'a row with no nest folds nothing',
      folded: [],
      act: ({ view }) => {
        view.list.enter();
        view.list.move('last');
        view.listFold('x');
        return view.orderedRows().map((row) => row.sessionId);
      },
      result: ['p1', 'c1', 'f1', 'x'],
      cursor: 'x',
      line: 'label x has no nested rows',
    },
    {
      case: 'a move from a folded parent lands past its rows',
      folded: ['p1'],
      act: ({ view }) => {
        view.list.enter();
        return view.list.move(1)?.sessionId;
      },
      result: 'f1',
      cursor: 'f1',
    },
    {
      case: 'entry while a fold hides the selected row lands on its parent',
      folded: ['p1'],
      act: ({ view }) => {
        view.panes.load(view.panes.focusedPaneId(), 'c1');
        return view.list.enter()?.sessionId;
      },
      result: 'p1',
      cursor: 'p1',
    },
  ])(
    'sessionList_Fold_SkipsHiddenRowsAndMovesTheCursorToTheParent: $case',
    ({ folded, act, result, cursor, line, cursorMoves }) => {
      const setup = nestingSetup(folded);

      expect(act(setup)).toEqual(result);

      expect(setup.view.list.cursorSessionId()).toBe(cursor);
      if (line !== undefined) {
        expect(setup.logged).toContain(line);
      }
      if (cursorMoves !== undefined) {
        expect(setup.cursorMoves).toEqual(cursorMoves);
      }
    },
  );
});
