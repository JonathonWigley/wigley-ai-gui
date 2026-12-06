import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPartStore,
  type PartStore,
} from '../../../../shared/page/contributed-parts';
import type { PromptActionInput } from '../../../../shared/page/layout-host/kit';
import { withUser } from '../../../../shared/page/layout-host/test-layouts';
import {
  asFake,
  asHtml,
  FakeElement,
  findAll,
  installFakeDom,
} from '../../../../shared/page/test-dom';
import {
  rowNeedsYou,
  type SectionPart,
  type SessionPart,
  type SessionTabView,
} from '../../contract';
import defaultLayout from '../../layouts/default/layout.js';
import type {
  GroupInput,
  GroupKit,
  GroupPane,
  Layout,
  PickerRowInput,
  PopupBarInput,
  SectionInput,
  SessionRowInput,
} from '../../layouts/layout';
import {
  drawnRows,
  rowNamed,
  sessionsPartsSetup,
  sessionsViewSetup,
  stateOf,
} from '../sessions-view-fakes';
import { drawSlimParts, type SessionsParts } from './sessions-parts';

type Setup = ReturnType<typeof sessionsViewSetup>;

const FAVORITE: GroupInput = { project: 'gamma', count: 2, isFavorite: true };
const NON_FAVORITE: GroupInput = {
  project: 'delta',
  count: 3,
  isFavorite: false,
};
// Two hidden popups, one with a status and one without.
const POPUP_BAR_INPUT: PopupBarInput = {
  entries: [
    { title: 'Round', icon: 'bell', status: 'R1' },
    { title: 'Primer', icon: 'book', status: '' },
  ],
};
const RECENT: SectionInput = {
  kind: 'recent',
  id: 'recent',
  label: 'Recent',
  dropHint: 'Drop here',
  isEmpty: false,
  placement: null,
};

// What a drawn section or group shows: the layout that drew it, what its
// element (a section) or header (a group) holds in order, each child by its
// text or else its Codicon, whether its boxes sit inside its element, and a
// group's star or a section's `is-empty`.
interface DrawnShape {
  drawnBy: string;
  holds: string[];
  boxesInside: boolean;
  star?: { icon: string; label: string; isActive: boolean } | null;
  isMarkedEmpty?: boolean;
}

function codiconOf(node: FakeElement): string {
  return findAll(node, 'codicon')[0].className.replace('codicon codicon-', '');
}

function shownBy(children: FakeElement[]): string[] {
  return children.map((child) => child.textContent || codiconOf(child));
}

const RETRO: SectionInput = {
  kind: 'plugin',
  id: 'retro',
  label: 'Retro',
  dropHint: '',
  isEmpty: false,
  placement: 'end',
};

// A header part that draws `text`.
function textHeader(text: string): SectionPart {
  return {
    build(parent) {
      const span = document.createElement('span');
      span.textContent = text;
      parent.append(span);
      return {};
    },
  };
}

function sectionShape(
  parts: SessionsParts,
  input: SectionInput,
  header: SectionPart | null = null,
): DrawnShape {
  const drawn = parts.section(document.createElement('div'), input, header);
  const element = asFake(drawn.built.element);
  return {
    drawnBy: drawn.layoutName,
    holds: element.children.slice(0, -1).map((child) => child.textContent),
    boxesInside: element.lastElementChild === asFake(drawn.built.groups),
    isMarkedEmpty: element.classList.contains('is-empty'),
  };
}

function groupShape(parts: SessionsParts, input: GroupInput): DrawnShape {
  const drawn = parts.group(document.createElement('div'), input);
  const { element, header, rows, favoriteToggle } = drawn.built;
  const star = favoriteToggle === null ? null : asFake(favoriteToggle);
  return {
    drawnBy: drawn.layoutName,
    holds: shownBy(asFake(header).children),
    boxesInside:
      asFake(element).contains(asFake(header)) &&
      asFake(element).contains(asFake(rows)),
    star:
      star === null
        ? null
        : {
            icon: codiconOf(star),
            label: star.attributes.get('aria-label') ?? '',
            isActive: star.classList.contains('is-active'),
          },
  };
}

// A user layout's `group`: `placeInHeader` places the kit's parts in its
// header, and `boxes` replaces its header or rows box.
function userGroup(
  placeInHeader: (kit: GroupKit, header: HTMLElement) => void,
  boxes: () => Partial<Omit<GroupPane, 'element'>> = () => ({}),
): Layout {
  return {
    group(parent, input, kit) {
      const element = kit.el(parent, 'div', 'mine-group');
      const header = kit.el(element, 'div', 'mine-header');
      placeInHeader(kit, header);
      kit.el(header, 'span', 'mine-name', input.project);
      const rows = kit.el(element, 'div', 'mine-rows');
      return { element, header, rows, ...boxes() };
    },
  };
}

function tabView(id: string): SessionTabView {
  return {
    id,
    title: `title ${id}`,
    icon: 'comment',
    element: asHtml(new FakeElement('div')),
    beforeClose: () => true,
    shown: () => undefined,
  };
}

// A session part writing `text` into its wrapper.
function textPart(id: string, text: string): SessionPart {
  return {
    id,
    build(parent) {
      parent.textContent = text;
      return {};
    },
  };
}

// A row part whose `build` writes `full <id>` and whose `slimBuild` writes
// `slim <id>`.
function slimPart(id: string): SessionPart {
  return {
    id,
    build(parent) {
      parent.textContent = `full ${id}`;
      return {};
    },
    slimBuild(parent) {
      parent.textContent = `slim ${id}`;
      return {};
    },
  };
}

// A row part whose `slimBuild` writes `slim <id>` and records
// `<id>:<session>` in `record` at its dispose.
function disposingSlimPart(id: string, record: string[]): SessionPart {
  return {
    id,
    build: () => ({}),
    slimBuild(parent, sessionId) {
      parent.textContent = `slim ${id}`;
      return { dispose: () => record.push(`${id}:${sessionId}`) };
    },
  };
}

// Where a drawn row's slim parts holder sits: `trailing` in the title line's
// trailing cell, `before line` just before the slim line, `none` with no
// holder, else `elsewhere`.
function slimPartsPlace(row: FakeElement): string {
  const [holder] = findAll(row, 'session-row-slim-parts');
  if (holder === undefined) {
    return 'none';
  }
  const parent = holder.parentNode;
  if (parent?.classList.contains('ui-row-trailing')) {
    return 'trailing';
  }
  const siblings = parent?.children ?? [];
  const next = siblings[siblings.indexOf(holder) + 1];
  return next?.classList.contains('session-row-line')
    ? 'before line'
    : 'elsewhere';
}

// A session part recording `build:<id>:<sessionId>` and
// `dispose:<id>:<sessionId>` into `record`.
function recordingPart(id: string, record: string[]): SessionPart {
  return {
    id,
    build(_parent, sessionId) {
      record.push(`build:${id}:${sessionId}`);
      return { dispose: () => record.push(`dispose:${id}:${sessionId}`) };
    },
  };
}

// One sessions surface that draws session parts: the store its parts are
// added to, how the view draws it for `sessionIds` (the first one's tab bar
// in the pane) and draws it again, the elements each holding one session's
// parts holder, the holder's and each wrapper's class, and a user layout of
// that part which never calls `contributedParts`.
interface Surface {
  surface: string;
  store(setup: Setup): PartStore<SessionPart>;
  draw(setup: Setup, sessionIds: string[]): void;
  drawAgain(setup: Setup): void;
  roots(setup: Setup): FakeElement[];
  holderClass: string;
  wrapperClass: string;
  noun: string;
  withoutSlot: Layout;
}

const ROW_SURFACE: Surface = {
  surface: 'row',
  store: (setup) => setup.rowParts,
  draw: ({ view }, sessionIds) =>
    view.render(stateOf(sessionIds, sessionIds[0])),
  drawAgain: ({ view }) => view.render(stateOf(['a'], 'a')),
  roots: ({ sideBar }) => drawnRows(sideBar),
  holderClass: 'session-row-parts',
  wrapperClass: 'session-row-part',
  noun: 'row part',
  withoutSlot: {
    row: (parent, input, kit) => {
      const element = kit.el(parent, 'div', 'bare');
      kit.el(element, 'span', 'bare-label', input.label);
      return { element };
    },
  },
};

const BAR_SURFACE: Surface = {
  surface: 'tab bar',
  store: (setup) => setup.barParts,
  draw({ view }, [shown, ...rest]) {
    view.panes.load(view.panes.focusedPaneId(), shown);
    for (const sessionId of rest) {
      view.tabs.add(sessionId, tabView(`tab ${sessionId}`));
    }
  },
  drawAgain: ({ view }) => view.tabs.redrawBars(),
  // The shown pane's frame sits before the holder of the rest.
  roots: ({ area }) =>
    findAll(area, 'session-tabs-host').map((host) => host.children[0]),
  holderClass: 'session-bar-parts',
  wrapperClass: 'session-bar-part',
  noun: 'bar part',
  withoutSlot: {
    tabBar: (parent, kit) => {
      const element = kit.el(parent, 'div', 'bare');
      return { element, strip: kit.el(element, 'nav', 'bare-strip') };
    },
  },
};

const SURFACES = [ROW_SURFACE, BAR_SURFACE];

// The `data-part` of each of `surface`'s part wrappers under `root`.
function partIds(surface: Surface, root: FakeElement): string[] {
  return findAll(root, surface.wrapperClass).map(
    (wrapper) => wrapper.dataset.part,
  );
}

// What a drawn popup holds: `body` for the box the part returned as its body,
// each other child by its text.
function popupShape(parts: SessionsParts) {
  const drawn = parts.popup(document.createElement('div'), {
    title: 'Round',
    icon: 'bell',
  });
  const body = asFake(drawn.built.body);
  return {
    drawnBy: drawn.layoutName,
    holds: asFake(drawn.built.element).children.map((child) =>
      child === body ? 'body' : child.textContent,
    ),
  };
}

// What a drawn drawer holds: `handle` and `body` for the boxes the part
// returned as those, each other child by its text.
function drawerShape(parts: SessionsParts) {
  const drawn = parts.drawer(document.createElement('div'), { id: 'terminal' });
  const body = asFake(drawn.built.body);
  const handle = asFake(drawn.built.handle);
  return {
    drawnBy: drawn.layoutName,
    holds: asFake(drawn.built.element).children.map((child) => {
      if (child === handle) {
        return 'handle';
      }
      return child === body ? 'body' : child.textContent;
    }),
  };
}

// What a drawn popup bar's entries show, by their text, each checked to sit in
// the bar.
function popupBarShape(parts: SessionsParts) {
  const drawn = parts.popupBar(document.createElement('div'), POPUP_BAR_INPUT);
  const element = asFake(drawn.built.element);
  return {
    drawnBy: drawn.layoutName,
    holds: drawn.built.entries.map((entry) =>
      element.contains(asFake(entry)) ? asFake(entry).textContent : 'outside',
    ),
  };
}

// A user layout's `popupBar` drawing each entry's title, returning the entries
// `pick` keeps.
function userPopupBar(
  pick: (entries: HTMLElement[]) => HTMLElement[],
): Layout['popupBar'] {
  return (parent, input, kit) => {
    const element = kit.el(parent, 'div', 'mine-bar');
    const entries = input.entries.map((entry) =>
      kit.el(element, 'div', 'mine-entry', entry.title),
    );
    kit.toggleHint(element);
    return { element, entries: pick(entries) };
  };
}

// A slim nested row's input with `activity` and `marked`.
function slimRowInput({
  activity,
  marked,
}: Pick<SessionRowInput, 'activity' | 'marked'>): SessionRowInput {
  return {
    sessionId: 'w1',
    title: 'Fix login',
    label: 'w1',
    harness: '',
    marked,
    activity,
    needsYou: rowNeedsYou(activity, marked),
    onScreen: false,
    section: 'nest',
    depth: 1,
    fold: null,
    tags: [],
    isPrompted: false,
    prompt: [],
    slim: true,
    brief: false,
    reorderable: false,
  };
}

// A top row's input in a section that draws its top rows brief, with `activity`, `marked` and `tags`.
function briefRowInput({
  activity,
  marked,
  tags,
}: Pick<SessionRowInput, 'activity' | 'marked' | 'tags'>): SessionRowInput {
  return {
    ...slimRowInput({ activity, marked }),
    sessionId: 'm1',
    title: 'Docs',
    label: 'm1',
    depth: 0,
    fold: 'open',
    tags,
    slim: false,
    brief: true,
  };
}

// A row part whose `build` writes `full <id>`, `slimBuild` `slim <id>` and `briefBuild` `brief <id>`.
function briefPart(id: string): SessionPart {
  return {
    ...slimPart(id),
    briefBuild(parent) {
      parent.textContent = `brief ${id}`;
      return {};
    },
  };
}

function fail(): never {
  throw new Error('broken part');
}

beforeEach(() => {
  installFakeDom(vi.stubGlobal);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sessions parts', () => {
  it.each<{
    case: string;
    layout: Layout;
    partName: string;
    roots: (setup: Setup) => FakeElement[];
    // Nests row b under row a in a top section.
    nests?: boolean;
    // Nests row b under row a in a top section that draws a nested line.
    slim?: boolean;
  }>([
    {
      case: 'row throws',
      layout: { row: fail },
      partName: 'row',
      roots: ({ sideBar }) => drawnRows(sideBar),
    },
    {
      case: 'row places contributed parts twice',
      layout: {
        row: (parent, input, kit) => {
          const element = kit.el(parent, 'div', 'bare', input.label);
          kit.contributedParts(element);
          kit.contributedParts(element);
          return { element };
        },
      },
      partName: 'row',
      roots: ({ sideBar }) => drawnRows(sideBar),
    },
    {
      case: 'row places foldToggle twice',
      layout: {
        row: (parent, input, kit) => {
          const element = kit.el(parent, 'div', 'bare', input.label);
          if (input.fold !== null) {
            kit.foldToggle(element);
            kit.foldToggle(element);
          }
          return { element };
        },
      },
      partName: 'row',
      roots: ({ sideBar }) => [rowNamed(drawnRows(sideBar), 'label a')],
      nests: true,
    },
    {
      case: 'row places contributedParts on a slim row',
      layout: {
        row: (parent, input, kit) => {
          const element = kit.el(parent, 'div', 'bare', input.label);
          kit.contributedParts(element);
          return { element };
        },
      },
      partName: 'row',
      roots: ({ sideBar }) => [rowNamed(drawnRows(sideBar), 'label b')],
      slim: true,
    },
    {
      case: 'row places slimLine twice',
      layout: {
        row: (parent, input, kit) => {
          const element = kit.el(parent, 'div', 'bare', input.label);
          if (input.slim) {
            kit.slimLine(element);
            kit.slimLine(element);
          }
          return { element };
        },
      },
      partName: 'row',
      roots: ({ sideBar }) => [rowNamed(drawnRows(sideBar), 'label b')],
      slim: true,
    },
    {
      case: 'row places slimLine on a row that is not slim',
      layout: {
        row: (parent, input, kit) => {
          const element = kit.el(parent, 'div', 'bare', input.label);
          kit.slimLine(element);
          return { element };
        },
      },
      partName: 'row',
      roots: ({ sideBar }) => drawnRows(sideBar),
    },
    {
      case: 'row places dragHandle on a row that is not reorderable',
      layout: {
        row: (parent, input, kit) => {
          const element = kit.el(parent, 'div', 'bare', input.label);
          kit.dragHandle(element);
          return { element };
        },
      },
      partName: 'row',
      roots: ({ sideBar }) => drawnRows(sideBar),
    },
    {
      case: 'row places foldToggle on a row with no nested rows',
      layout: {
        row: (parent, input, kit) => {
          const element = kit.el(parent, 'div', 'bare', input.label);
          kit.foldToggle(element);
          return { element };
        },
      },
      partName: 'row',
      roots: ({ sideBar }) => drawnRows(sideBar),
    },
    {
      case: 'tab throws',
      layout: { tab: fail },
      partName: 'tab',
      roots: ({ area }) => findAll(area, 'ui-tab'),
    },
    {
      case: 'sideBar returns rows outside its element',
      layout: {
        sideBar: (parent, kit) => ({
          element: kit.el(parent, 'div', 'mine-side'),
          rows: document.createElement('nav'),
        }),
      },
      partName: 'sideBar',
      roots: ({ sideBar }) => findAll(sideBar, 'session-side'),
    },
    {
      case: 'tabBar returns an element not in parent',
      layout: {
        tabBar: (_parent, kit) => {
          const element = document.createElement('div');
          return { element, strip: kit.el(element, 'nav', 'mine-strip') };
        },
      },
      partName: 'tabBar',
      roots: ({ area }) => findAll(area, 'session-tabs-bar'),
    },
    {
      case: 'tabBar places contributed parts twice',
      layout: {
        tabBar: (parent, kit) => {
          const element = kit.el(parent, 'div', 'bare');
          kit.contributedParts(element);
          kit.contributedParts(element);
          return { element, strip: kit.el(element, 'nav', 'bare-strip') };
        },
      },
      partName: 'tabBar',
      roots: ({ area }) => findAll(area, 'session-tabs-bar'),
    },
    {
      case: 'pane throws',
      layout: { pane: fail },
      partName: 'pane',
      roots: ({ area }) => findAll(area, 'session-pane'),
    },
    {
      case: 'pane returns a body outside its element',
      layout: {
        pane: (parent, _input, kit) => ({
          element: kit.el(parent, 'div', 'mine-pane'),
          body: document.createElement('div'),
        }),
      },
      partName: 'pane',
      roots: ({ area }) => findAll(area, 'session-pane'),
    },
  ])(
    'sessionsParts_PartFails_DrawsWithDefault ($case)',
    ({ layout, partName, roots, nests = false, slim = false }) => {
      const setup = sessionsViewSetup();
      if (nests || slim) {
        setup.sections.add({
          id: 'nest',
          label: 'Nest',
          order: 0,
          placement: 'top',
          claims: () => true,
          parentOf: (row) => (row.sessionId === 'b' ? 'a' : null),
          ...(slim ? { nestedLine: textPart('nest.line', 'the line') } : {}),
        });
      }
      setup.view.setLayouts(withUser<Layout>(defaultLayout, layout));
      setup.view.tabs.add('a', tabView('t1'));
      setup.view.tabs.add('a', tabView('t2'));
      setup.view.panes.load(setup.view.panes.focusedPaneId(), 'a');

      setup.view.render(stateOf(['a', 'b'], 'a'));
      setup.view.render(stateOf(['a', 'b'], 'a'));

      const drawn = roots(setup);
      expect(drawn.length).toBeGreaterThan(0);
      for (const root of drawn) {
        expect(root.dataset).toMatchObject({
          layout: 'default',
          layoutOwner: 'sessions',
        });
      }
      expect(
        setup.logged.filter((line) =>
          line.startsWith(`layout mine ${partName} failed`),
        ),
      ).toHaveLength(1);
    },
  );

  it.each<{ case: string; layout: Layout; drawnBy: string }>([
    {
      case: 'layout leaves the box out',
      layout: {
        renameDialog: (parent, input, kit) => {
          const element = kit.el(parent, 'div', 'mine-rename');
          kit.el(element, 'p', 'mine-hint', input.hint);
          return { element };
        },
      },
      drawnBy: 'mine',
    },
    {
      case: 'layout places the box twice',
      layout: {
        renameDialog: (parent, _input, kit) => {
          const element = kit.el(parent, 'div', 'mine-rename');
          kit.textBox(element);
          kit.textBox(element);
          return { element };
        },
      },
      drawnBy: 'default',
    },
  ])(
    'sessionsParts_RenameDialog_BodyStartsWithTheBox ($case)',
    ({ layout, drawnBy }) => {
      const { view } = sessionsViewSetup();
      view.setLayouts(withUser<Layout>(defaultLayout, layout));
      const parent = document.createElement('div');
      const box = document.createElement('div');

      const drawn = view.parts.renameDialog(
        parent,
        { problem: null, hint: 'the hint' },
        box,
      );

      const element = asFake(drawn.built.element);
      expect(drawn.layoutName).toBe(drawnBy);
      expect(element.children[0]).toBe(asFake(box));
      expect(element.textContent).toContain('the hint');
    },
  );

  it.each<{ case: string; input: PickerRowInput; hasTrailing: boolean }>([
    {
      case: 'session item with trailing',
      input: {
        item: {
          kind: 'session',
          sessionId: 's1',
          title: 'Fix toasts',
          label: 'gamma 2',
          project: 'gamma',
          harness: 'Claude Code',
          activity: { word: 'running', tone: 'running', emphasis: null },
        },
        label: 'gamma 2',
      },
      hasTrailing: true,
    },
    {
      case: 'new item without trailing',
      input: { item: { kind: 'new' }, label: 'New session' },
      hasTrailing: false,
    },
  ])(
    'pickerRow_Draw_HandsTheItemAndTrailing ($case)',
    ({ input, hasTrailing }) => {
      const { parts } = sessionsPartsSetup();
      const recorded: PickerRowInput[] = [];
      const handed: (HTMLElement | null)[] = [];
      parts.setLayouts(
        withUser<Layout>(defaultLayout, {
          pickerRow: (parent, rowInput, kit) => {
            recorded.push(rowInput);
            handed.push(kit.trailing());
            return { element: kit.el(parent, 'li', 'mine-row') };
          },
        }),
      );
      const trailing = hasTrailing ? asHtml(new FakeElement('span')) : null;

      const drawn = parts.pickerRow(
        document.createElement('ul'),
        input,
        trailing,
      );

      expect(recorded).toEqual([input]);
      expect(handed).toHaveLength(1);
      expect(handed[0]).toBe(trailing);
      expect(drawn.built.element.dataset.layout).toBe('mine');
      expect(drawn.built.element.dataset.layoutOwner).toBe('sessions');
    },
  );

  const DEFAULT_GROUP_FAVORITE: DrawnShape = {
    drawnBy: 'default',
    holds: ['gamma', '2', 'star-full', 'gripper'],
    boxesInside: true,
    star: { icon: 'star-full', label: 'Unfavorite', isActive: true },
  };
  const DEFAULT_SECTION: DrawnShape = {
    drawnBy: 'default',
    holds: ['Recent', 'Drop here'],
    boxesInside: true,
    isMarkedEmpty: false,
  };
  const DEFAULT_PLUGIN_SECTION: DrawnShape = {
    drawnBy: 'default',
    holds: ['Retro1 queued'],
    boxesInside: true,
    isMarkedEmpty: false,
  };

  it.each<{
    case: string;
    layout: Layout;
    draw: (parts: SessionsParts) => DrawnShape;
    expected: DrawnShape;
    failure: string | null;
  }>([
    {
      case: 'default group, a favorite',
      layout: {},
      draw: (parts) => groupShape(parts, FAVORITE),
      expected: DEFAULT_GROUP_FAVORITE,
      failure: null,
    },
    {
      case: 'default group, not a favorite',
      layout: {},
      draw: (parts) => groupShape(parts, NON_FAVORITE),
      expected: {
        drawnBy: 'default',
        holds: ['delta', '3', 'star-empty', 'gripper'],
        boxesInside: true,
        star: { icon: 'star-empty', label: 'Favorite', isActive: false },
      },
      failure: null,
    },
    {
      case: 'default section',
      layout: {},
      draw: (parts) => sectionShape(parts, RECENT),
      expected: DEFAULT_SECTION,
      failure: null,
    },
    {
      case: 'default plugin section',
      layout: {},
      draw: (parts) => sectionShape(parts, RETRO, textHeader('1 queued')),
      expected: DEFAULT_PLUGIN_SECTION,
      failure: null,
    },
    {
      case: 'user section places its header part twice',
      layout: {
        section: (parent, input, kit) => {
          const element = kit.el(parent, 'div', 'mine-section');
          const label = kit.el(element, 'p', 'mine-label', input.label);
          kit.headerPart(label);
          kit.headerPart(label);
          return { element, groups: kit.el(element, 'div', 'mine-groups') };
        },
      },
      draw: (parts) => sectionShape(parts, RETRO, textHeader('1 queued')),
      expected: DEFAULT_PLUGIN_SECTION,
      failure: 'headerPart placed twice',
    },
    {
      case: 'header part build throws',
      layout: {},
      draw: (parts) => sectionShape(parts, RETRO, { build: fail }),
      expected: { ...DEFAULT_PLUGIN_SECTION, holds: ['Retro'] },
      failure: 'section part retro failed',
    },
    {
      case: 'user group returns rows outside its element',
      layout: userGroup(
        () => undefined,
        () => ({ rows: document.createElement('div') }),
      ),
      draw: (parts) => groupShape(parts, FAVORITE),
      expected: DEFAULT_GROUP_FAVORITE,
      failure: 'group rows',
    },
    {
      case: 'user group returns a header outside its element',
      layout: userGroup(
        () => undefined,
        () => ({ header: document.createElement('div') }),
      ),
      draw: (parts) => groupShape(parts, FAVORITE),
      expected: DEFAULT_GROUP_FAVORITE,
      failure: 'group header',
    },
    {
      case: 'user group places the star twice',
      layout: userGroup((kit, header) => {
        kit.favoriteToggle(header);
        kit.favoriteToggle(header);
      }),
      draw: (parts) => groupShape(parts, FAVORITE),
      expected: DEFAULT_GROUP_FAVORITE,
      failure: 'favoriteToggle placed twice',
    },
    {
      case: 'user group places the grip twice',
      layout: userGroup((kit, header) => {
        kit.dragHandle(header);
        kit.dragHandle(header);
      }),
      draw: (parts) => groupShape(parts, FAVORITE),
      expected: DEFAULT_GROUP_FAVORITE,
      failure: 'dragHandle placed twice',
    },
    {
      case: 'user group leaves the star out',
      layout: userGroup((kit, header) => {
        kit.dragHandle(header);
      }),
      draw: (parts) => groupShape(parts, FAVORITE),
      expected: {
        drawnBy: 'mine',
        holds: ['gripper', 'gamma'],
        boxesInside: true,
        star: null,
      },
      failure: null,
    },
    {
      case: 'user section returns groups outside its element',
      layout: {
        section: (parent, _input, kit) => ({
          element: kit.el(parent, 'div', 'mine-section'),
          groups: document.createElement('div'),
        }),
      },
      draw: (parts) => sectionShape(parts, RECENT),
      expected: DEFAULT_SECTION,
      failure: 'section groups',
    },
    {
      case: 'user section with no groups carries is-empty',
      layout: {
        section: (parent, input, kit) => {
          const element = kit.el(parent, 'div', 'mine-section');
          kit.el(element, 'p', 'mine-label', input.label);
          return { element, groups: kit.el(element, 'div', 'mine-groups') };
        },
      },
      draw: (parts) => sectionShape(parts, { ...RECENT, isEmpty: true }),
      expected: {
        drawnBy: 'mine',
        holds: ['Recent'],
        boxesInside: true,
        isMarkedEmpty: true,
      },
      failure: null,
    },
  ])(
    'groupAndSectionParts_Draw_KeepsTheContract ($case)',
    ({ layout, draw, expected, failure }) => {
      const { parts, logged } = sessionsPartsSetup();
      parts.setLayouts(withUser<Layout>(defaultLayout, layout));

      expect(draw(parts)).toEqual(expected);

      expect(logged).toEqual(
        failure === null ? [] : [expect.stringContaining(failure)],
      );
    },
  );

  // Breaks: the row kit built with no scope, so its hints never hide outside
  // `sessions.sidebar`; the default drawing a hint for an empty prompt or
  // dropping an action; a layout that draws no prompt still showing one.
  it.each<{
    case: string;
    layout: Layout;
    prompt: PromptActionInput[];
    expected: {
      drawnBy: string;
      anchors: { command: string; scope: string | undefined }[];
    };
  }>([
    {
      case: 'the default row, prompted',
      layout: {},
      prompt: [
        { command: 'sessions.listFavorite', label: 'unfavorite' },
        { command: 'sessions.listMoveUp', label: 'up' },
        { command: 'sessions.listClose', label: 'close' },
      ],
      expected: {
        drawnBy: 'default',
        anchors: [
          { command: 'sessions.listFavorite', scope: 'sessions.sidebar' },
          { command: 'sessions.listMoveUp', scope: 'sessions.sidebar' },
          { command: 'sessions.listClose', scope: 'sessions.sidebar' },
        ],
      },
    },
    {
      case: 'the default row, not prompted',
      layout: {},
      prompt: [],
      expected: { drawnBy: 'default', anchors: [] },
    },
    {
      case: 'a row that draws no prompt',
      layout: {
        row: (parent, input, kit) => ({
          element: kit.el(parent, 'div', 'bare', input.label),
        }),
      },
      prompt: [{ command: 'sessions.listClose', label: 'close' }],
      expected: { drawnBy: 'mine', anchors: [] },
    },
  ])(
    'rowPart_PromptActions_DrawnThroughTheLayoutInTheSidebarScope ($case)',
    ({ layout, prompt, expected }) => {
      const { parts, anchors } = sessionsPartsSetup();
      parts.setLayouts(withUser<Layout>(defaultLayout, layout));

      const drawn = parts.row(
        document.createElement('div'),
        {
          sessionId: 'a',
          title: 'Title',
          label: 'a',
          harness: '',
          marked: false,
          activity: null,
          needsYou: false,
          onScreen: false,
          section: null,
          depth: 0,
          fold: null,
          tags: [],
          isPrompted: prompt.length > 0,
          prompt,
          slim: false,
          brief: false,
          reorderable: false,
        },
        null,
      );

      expect({
        drawnBy: drawn.layoutName,
        anchors: anchors
          .filter((anchor) => !anchor.isDisposed)
          .map(({ command, scope }) => ({ command, scope })),
      }).toEqual(expected);
    },
  );

  it.each<{
    case: string;
    layout: Layout;
    draw: (parts: SessionsParts) => { drawnBy: string; holds: string[] };
    expected: { drawnBy: string; holds: string[] };
    failure: string | null;
  }>([
    {
      case: 'default popup',
      layout: {},
      draw: (parts) => popupShape(parts),
      expected: { drawnBy: 'default', holds: ['body'] },
      failure: null,
    },
    {
      case: 'user popup returns a body outside its element',
      layout: {
        popup: (parent, _input, kit) => ({
          element: kit.el(parent, 'div', 'mine-popup'),
          body: document.createElement('div'),
        }),
      },
      draw: (parts) => popupShape(parts),
      expected: { drawnBy: 'default', holds: ['body'] },
      failure: 'popup body',
    },
    {
      case: 'default bar',
      layout: {},
      draw: (parts) => popupBarShape(parts),
      expected: { drawnBy: 'default', holds: ['R1', 'Primer'] },
      failure: null,
    },
    {
      case: 'user bar draws each entry',
      layout: { popupBar: userPopupBar((entries) => entries) },
      draw: (parts) => popupBarShape(parts),
      expected: { drawnBy: 'mine', holds: ['Round', 'Primer'] },
      failure: null,
    },
    {
      case: 'user bar leaves an entry out',
      layout: { popupBar: userPopupBar((entries) => entries.slice(1)) },
      draw: (parts) => popupBarShape(parts),
      expected: { drawnBy: 'default', holds: ['R1', 'Primer'] },
      failure: 'popupBar drew 1 entries for 2 popups',
    },
    {
      case: 'user bar returns an entry outside its element',
      layout: {
        popupBar: userPopupBar((entries) => [
          entries[0],
          document.createElement('div'),
        ]),
      },
      draw: (parts) => popupBarShape(parts),
      expected: { drawnBy: 'default', holds: ['R1', 'Primer'] },
      failure: 'popupBar entry',
    },
  ])(
    'popupParts_Draw_KeepsTheContract ($case)',
    ({ layout, draw, expected, failure }) => {
      const { parts, logged } = sessionsPartsSetup();
      parts.setLayouts(withUser<Layout>(defaultLayout, layout));

      expect(draw(parts)).toEqual(expected);

      expect(logged).toEqual(
        failure === null ? [] : [expect.stringContaining(failure)],
      );
    },
  );

  it.each<{
    case: string;
    layout: Layout;
    expected: { drawnBy: string; holds: string[] };
    failure: string | null;
  }>([
    {
      case: 'default drawer',
      layout: {},
      expected: { drawnBy: 'default', holds: ['handle', 'body'] },
      failure: null,
    },
    {
      case: 'user drawer draws both',
      layout: {
        drawer: (parent, _input, kit) => {
          const element = kit.el(parent, 'div', 'mine-drawer');
          const body = kit.el(element, 'div');
          return { element, body, handle: kit.el(element, 'div') };
        },
      },
      expected: { drawnBy: 'mine', holds: ['body', 'handle'] },
      failure: null,
    },
    {
      case: "user drawer's body outside its element",
      layout: {
        drawer: (parent, _input, kit) => {
          const element = kit.el(parent, 'div', 'mine-drawer');
          return {
            element,
            body: document.createElement('div'),
            handle: kit.el(element, 'div'),
          };
        },
      },
      expected: { drawnBy: 'default', holds: ['handle', 'body'] },
      failure: 'drawer body',
    },
    {
      case: "user drawer's handle outside its element",
      layout: {
        drawer: (parent, _input, kit) => {
          const element = kit.el(parent, 'div', 'mine-drawer');
          return {
            element,
            body: kit.el(element, 'div'),
            handle: document.createElement('div'),
          };
        },
      },
      expected: { drawnBy: 'default', holds: ['handle', 'body'] },
      failure: 'drawer handle',
    },
  ])(
    'drawerPart_Draw_KeepsTheContract ($case)',
    ({ layout, expected, failure }) => {
      const { parts, logged } = sessionsPartsSetup();
      parts.setLayouts(withUser<Layout>(defaultLayout, layout));

      expect(drawerShape(parts)).toEqual(expected);

      expect(logged).toEqual(
        failure === null ? [] : [expect.stringContaining(failure)],
      );
    },
  );

  it('popupBar_DefaultLayout_AnchorsTheToggleOnce', () => {
    const { parts, anchors } = sessionsPartsSetup();

    parts.popupBar(document.createElement('div'), POPUP_BAR_INPUT);

    expect(
      anchors
        .filter((anchor) => !anchor.isDisposed)
        .map((anchor) => anchor.command),
    ).toEqual(['sessions.togglePopup']);
  });

  // Breaks on the wrong state on the dot, a lost Needs you Tag, or a slim row
  // drawing row parts or losing its line.
  it.each<{
    case: string;
    activity: SessionRowInput['activity'];
    marked: boolean;
    dot: string;
    tag: string | null;
  }>([
    {
      case: 'working',
      activity: { word: 'working', tone: 'running', emphasis: null },
      marked: false,
      dot: 'running',
      tag: null,
    },
    {
      case: 'marked with no activity',
      activity: null,
      marked: true,
      dot: 'attention',
      tag: 'Needs you',
    },
    {
      case: 'an idle activity',
      activity: { word: 'waiting', tone: 'idle', emphasis: null },
      marked: false,
      dot: 'idle',
      tag: null,
    },
    {
      case: 'no activity',
      activity: null,
      marked: false,
      dot: 'idle',
      tag: null,
    },
  ])(
    'row_SlimRow_DotTitleAndLine ($case)',
    ({ activity, marked, dot, tag }) => {
      const { parts } = sessionsPartsSetup();

      const drawn = parts.row(
        document.createElement('div'),
        slimRowInput({ activity, marked }),
        textPart('nest.line', 'the line'),
      );

      const row = asFake(drawn.built.element);
      expect({
        drawnBy: drawn.layoutName,
        dots: findAll(row, 'ui-dot').map((each) => each.dataset.status),
        tags: findAll(row, 'ui-tag').map((each) => each.textContent),
        lines: findAll(row, 'session-row-line').map((each) => each.textContent),
        partHolders: findAll(row, 'session-row-parts').length,
      }).toEqual({
        drawnBy: 'default',
        dots: [dot],
        tags: tag === null ? [] : [tag],
        lines: ['the line'],
        partHolders: 0,
      });
    },
  );

  // Breaks on a lost line when a user layout leaves `slimLine` out.
  it('row_SlimRowWithoutSlimLine_AppendsTheLine', () => {
    const { parts } = sessionsPartsSetup();
    parts.setLayouts(
      withUser<Layout>(defaultLayout, {
        row: (parent, input, kit) => {
          const element = kit.el(parent, 'div', 'bare');
          kit.el(element, 'span', 'bare-label', input.label);
          return { element };
        },
      }),
    );

    const drawn = parts.row(
      document.createElement('div'),
      slimRowInput({ activity: null, marked: false }),
      textPart('nest.line', 'the line'),
    );

    const children = asFake(drawn.built.element).children;
    expect({
      drawnBy: drawn.layoutName,
      last: children.at(-1)?.classList.contains('session-row-line'),
      text: children.at(-1)?.textContent,
    }).toEqual({ drawnBy: 'mine', last: true, text: 'the line' });
  });

  // Breaks when a throwing `nestedLine` part loses the row or goes unlogged.
  it('row_NestedLinePartThrows_DrawsTheRowAndLogsTheFailure', () => {
    const { parts, logged } = sessionsPartsSetup();

    const drawn = parts.row(
      document.createElement('div'),
      slimRowInput({ activity: null, marked: false }),
      { id: 'nest.line', build: fail },
    );

    expect({
      drawnBy: drawn.layoutName,
      hasRow: drawn.built.element !== undefined,
      logged: logged.filter((line) => line.includes('row line nest.line')),
    }).toEqual({
      drawnBy: 'default',
      hasRow: true,
      logged: ['row line nest.line failed: broken part'],
    });
  });

  // Breaks if a part without `slimBuild` leaks onto a slim row, a full row
  // draws a slim build, a layout that skips `slimParts` loses the chip, a
  // misplaced `slimParts` goes unrefused, or one throwing slim build drops the
  // others.
  it.each<{
    case: string;
    row?: Layout['row'];
    rowParts: SessionPart[];
    slim?: boolean;
    expected: {
      drawnBy: string;
      slimParts: string[];
      fullParts: string[];
      place: string;
      failures: string[];
    };
  }>([
    {
      case: 'placed by the layout',
      rowParts: [slimPart('a'), slimPart('b')],
      expected: {
        drawnBy: 'default',
        slimParts: ['slim a', 'slim b'],
        fullParts: [],
        place: 'trailing',
        failures: [],
      },
    },
    {
      case: 'left out: appended before the line',
      row: (parent, input, kit) => {
        const element = kit.el(parent, 'div', 'bare');
        kit.el(element, 'span', 'bare-label', input.label);
        return { element };
      },
      rowParts: [slimPart('a')],
      expected: {
        drawnBy: 'mine',
        slimParts: ['slim a'],
        fullParts: [],
        place: 'before line',
        failures: [],
      },
    },
    {
      case: 'a part with no slimBuild',
      rowParts: [textPart('plain', 'full plain'), slimPart('a')],
      expected: {
        drawnBy: 'default',
        slimParts: ['slim a'],
        fullParts: [],
        place: 'trailing',
        failures: [],
      },
    },
    {
      case: 'placed twice throws',
      row: (parent, input, kit) => {
        const element = kit.el(parent, 'div', 'bare', input.label);
        kit.slimParts(element);
        kit.slimParts(element);
        return { element };
      },
      rowParts: [slimPart('a')],
      expected: {
        drawnBy: 'default',
        slimParts: ['slim a'],
        fullParts: [],
        place: 'trailing',
        failures: ['layout mine row failed: slimParts placed twice'],
      },
    },
    {
      case: 'on a full row throws',
      row: (parent, input, kit) => {
        const element = kit.el(parent, 'div', 'bare', input.label);
        kit.slimParts(element);
        return { element };
      },
      rowParts: [slimPart('a')],
      slim: false,
      expected: {
        drawnBy: 'default',
        slimParts: [],
        fullParts: ['full a'],
        place: 'none',
        failures: [
          'layout mine row failed: slimParts on a row that is not slim',
        ],
      },
    },
    {
      case: 'slimBuild throws: logged, others draw',
      rowParts: [
        { id: 'bad', build: () => ({}), slimBuild: fail },
        slimPart('a'),
      ],
      expected: {
        drawnBy: 'default',
        slimParts: ['slim a'],
        fullParts: [],
        place: 'trailing',
        failures: ['row part bad failed: broken part'],
      },
    },
  ])(
    'slimParts_PartsWithSlimBuild_DrawOnTheSlimRow ($case)',
    ({ row, rowParts, slim = true, expected }) => {
      const store = createPartStore<SessionPart>();
      for (const part of rowParts) {
        store.add(part);
      }
      const { parts, logged } = sessionsPartsSetup(store);
      if (row !== undefined) {
        parts.setLayouts(withUser<Layout>(defaultLayout, { row }));
      }
      const slimInput = slimRowInput({ activity: null, marked: false });

      const drawn = parts.row(
        document.createElement('div'),
        slim ? slimInput : { ...slimInput, slim: false, depth: 0 },
        slim ? textPart('nest.line', 'the line') : null,
      );

      const element = asFake(drawn.built.element);
      expect({
        drawnBy: drawn.layoutName,
        slimParts: findAll(element, 'session-row-slim-part').map(
          (wrapper) => wrapper.textContent,
        ),
        fullParts: findAll(element, 'session-row-part').map(
          (wrapper) => wrapper.textContent,
        ),
        place: slimPartsPlace(element),
        failures: logged.filter((line) => line.includes(' failed: ')),
      }).toEqual(expected);
    },
  );

  // Breaks if a brief row draws a part's full or slim build (the workflow chip on a manager's card), loses its brief
  // builds, takes `slimParts`, or one throwing brief build drops the others.
  it.each<{
    case: string;
    row?: Layout['row'];
    rowParts: SessionPart[];
    brief?: boolean;
    expected: {
      drawnBy: string;
      slimParts: string[];
      rowParts: string[];
      failures: string[];
    };
  }>([
    {
      case: 'default: brief builds in the foot, no slim builds',
      rowParts: [briefPart('a'), slimPart('b')],
      expected: {
        drawnBy: 'default',
        slimParts: [],
        rowParts: ['brief a'],
        failures: [],
      },
    },
    {
      case: 'a part with only build draws nothing',
      rowParts: [textPart('plain', 'full plain'), briefPart('a')],
      expected: {
        drawnBy: 'default',
        slimParts: [],
        rowParts: ['brief a'],
        failures: [],
      },
    },
    {
      case: 'slimParts from a user layout throws',
      row: (parent, input, kit) => {
        const element = kit.el(parent, 'div', 'bare', input.label);
        kit.slimParts(element);
        kit.contributedParts(element);
        return { element };
      },
      rowParts: [briefPart('a')],
      expected: {
        drawnBy: 'default',
        slimParts: [],
        rowParts: ['brief a'],
        failures: [
          'layout mine row failed: slimParts on a row that is not slim',
        ],
      },
    },
    {
      case: 'parts left out: brief builds appended',
      row: (parent, input, kit) => {
        const element = kit.el(parent, 'div', 'bare');
        kit.el(element, 'span', 'bare-label', input.label);
        return { element };
      },
      rowParts: [briefPart('a')],
      expected: {
        drawnBy: 'mine',
        slimParts: [],
        rowParts: ['brief a'],
        failures: [],
      },
    },
    {
      case: 'a full row still draws build',
      rowParts: [briefPart('a')],
      brief: false,
      expected: {
        drawnBy: 'default',
        slimParts: [],
        rowParts: ['full a'],
        failures: [],
      },
    },
    {
      case: 'briefBuild throws: logged, others draw',
      rowParts: [
        { id: 'bad', build: () => ({}), briefBuild: fail },
        briefPart('a'),
      ],
      expected: {
        drawnBy: 'default',
        slimParts: [],
        rowParts: ['brief a'],
        failures: ['row part bad failed: broken part'],
      },
    },
  ])(
    'briefRow_PartsWithBriefBuild ($case)',
    ({ row, rowParts, brief = true, expected }) => {
      const store = createPartStore<SessionPart>();
      for (const part of rowParts) {
        store.add(part);
      }
      const { parts, logged } = sessionsPartsSetup(store);
      if (row !== undefined) {
        parts.setLayouts(withUser<Layout>(defaultLayout, { row }));
      }
      const briefInput = briefRowInput({
        activity: null,
        marked: false,
        tags: [],
      });

      const drawn = parts.row(
        document.createElement('div'),
        brief ? briefInput : { ...briefInput, brief: false },
        null,
      );

      const element = asFake(drawn.built.element);
      expect({
        drawnBy: drawn.layoutName,
        slimParts: findAll(element, 'session-row-slim-part').map(
          (wrapper) => wrapper.textContent,
        ),
        rowParts: findAll(element, 'session-row-part').map(
          (wrapper) => wrapper.textContent,
        ),
        failures: logged.filter((line) => line.includes(' failed: ')),
      }).toEqual(expected);
    },
  );

  // Breaks if a brief card loses its row tags, shows a Tag or edge for an activity that does not need the user, or
  // loses the Needs you Tag.
  it.each<{
    case: string;
    activity: SessionRowInput['activity'];
    marked: boolean;
    tags: string[];
    edge: boolean;
  }>([
    {
      case: 'working',
      activity: { word: 'working', tone: 'running', emphasis: null },
      marked: false,
      tags: ['Review'],
      edge: false,
    },
    {
      case: 'turn finished',
      activity: { word: 'Turn finished', tone: 'idle', emphasis: null },
      marked: false,
      tags: ['Review'],
      edge: false,
    },
    {
      case: 'marked with no activity',
      activity: null,
      marked: true,
      tags: ['Review', 'Needs you'],
      edge: true,
    },
  ])(
    'row_BriefRow_TagOnlyWhenItNeedsYou ($case)',
    ({ activity, marked, tags, edge }) => {
      const { parts } = sessionsPartsSetup();

      const drawn = parts.row(
        document.createElement('div'),
        briefRowInput({
          activity,
          marked,
          tags: [{ text: 'Review', tone: 'info' }],
        }),
        null,
      );

      const row = asFake(drawn.built.element);
      expect({
        drawnBy: drawn.layoutName,
        brief: row.classList.contains('session-row--brief'),
        tags: findAll(row, 'ui-tag').map((each) => each.textContent),
        edge: row.className.includes('session-row-edge--'),
        feet: findAll(row, 'session-row-foot').length,
      }).toEqual({ drawnBy: 'default', brief: true, tags, edge, feet: 1 });
    },
  );

  // Breaks if the default layout drops the grip from a reorderable card or brief card, draws one on a row that is not
  // reorderable, or a layout placing it twice stops falling back to the default.
  it.each<{
    case: string;
    brief: boolean;
    reorderable: boolean;
    layout?: Layout;
    expected: { drawnBy: string; grips: number; failures: string[] };
  }>([
    {
      case: 'a reorderable brief card',
      brief: true,
      reorderable: true,
      expected: { drawnBy: 'default', grips: 1, failures: [] },
    },
    {
      case: 'a reorderable card',
      brief: false,
      reorderable: true,
      expected: { drawnBy: 'default', grips: 1, failures: [] },
    },
    {
      case: 'a brief card that is not reorderable',
      brief: true,
      reorderable: false,
      expected: { drawnBy: 'default', grips: 0, failures: [] },
    },
    {
      case: 'a layout placing the grip twice',
      brief: false,
      reorderable: true,
      layout: {
        row: (parent, input, kit) => {
          const element = kit.el(parent, 'div', 'bare', input.label);
          kit.dragHandle(element);
          kit.dragHandle(element);
          return { element };
        },
      },
      expected: {
        drawnBy: 'default',
        grips: 1,
        failures: ['layout mine row failed: dragHandle placed twice'],
      },
    },
  ])(
    'row_Reorderable_DrawsTheGrip ($case)',
    ({ brief, reorderable, layout, expected }) => {
      const { parts, logged } = sessionsPartsSetup();
      if (layout !== undefined) {
        parts.setLayouts(withUser<Layout>(defaultLayout, layout));
      }

      const drawn = parts.row(
        document.createElement('div'),
        {
          ...briefRowInput({ activity: null, marked: false, tags: [] }),
          brief,
          reorderable,
        },
        null,
      );

      expect({
        drawnBy: drawn.layoutName,
        grips: findAll(asFake(drawn.built.element), 'session-row-grip').length,
        failures: logged.filter((line) => line.includes(' failed: ')),
      }).toEqual(expected);
    },
  );

  // Breaks if a brief build misses the rows its fold hides, or a tag's emphasis stops drawing it solid with the
  // row's edge in its tone, or a plain tag gets either.
  it('briefRow_HandsTheFoldedRowsAndDrawsAnEmphasisedTag', () => {
    const store = createPartStore<SessionPart>();
    const handed: (readonly string[])[] = [];
    store.add({
      id: 'cards',
      build: () => ({}),
      briefBuild(_parent, _sessionId, { folded }) {
        handed.push(folded);
        return {};
      },
    });
    const { parts } = sessionsPartsSetup(store);

    const drawn = parts.row(
      document.createElement('div'),
      briefRowInput({
        activity: null,
        marked: false,
        tags: [
          { text: 'work', tone: 'neutral' },
          { text: 'Needs you', tone: 'attention', emphasis: 'urgent' },
        ],
      }),
      null,
      ['w2', 'w1'],
    );

    const row = asFake(drawn.built.element);
    expect({
      handed,
      tags: findAll(row, 'ui-tag').map(
        (each) =>
          `${each.textContent} ${each.classList.contains('session-row-tag--solid')}`,
      ),
      edge: row.classList.contains('session-row-edge--attention'),
    }).toEqual({
      handed: [['w2', 'w1']],
      tags: ['work false', 'Needs you true'],
      edge: true,
    });
  });

  // Breaks if a part without `slimBuild` draws in the hub, one throwing slim
  // build drops the others, or the dispose misses a build.
  it.each<{
    case: string;
    rowParts: (record: string[]) => SessionPart[];
    dispose: boolean;
    expected: { slimParts: string[]; disposed: string[]; failures: string[] };
  }>([
    {
      case: 'drawn outside a row',
      rowParts: (record) => [
        textPart('plain', 'full plain'),
        { id: 'bad', build: () => ({}), slimBuild: fail },
        disposingSlimPart('a', record),
        disposingSlimPart('b', record),
      ],
      dispose: false,
      expected: {
        slimParts: ['slim a', 'slim b'],
        disposed: [],
        failures: ['row part bad failed: broken part'],
      },
    },
    {
      case: 'no part has a slimBuild',
      rowParts: () => [textPart('plain', 'full plain')],
      dispose: false,
      expected: { slimParts: [], disposed: [], failures: [] },
    },
    {
      case: 'disposed',
      rowParts: (record) => [
        disposingSlimPart('a', record),
        disposingSlimPart('b', record),
      ],
      dispose: true,
      expected: {
        slimParts: ['slim a', 'slim b'],
        disposed: ['a:w1', 'b:w1'],
        failures: [],
      },
    },
  ])(
    'drawSlimParts_PartsWithSlimBuild_DrawOutsideARow ($case)',
    ({ rowParts, dispose, expected }) => {
      const disposed: string[] = [];
      const logged: string[] = [];
      const parent = document.createElement('div');

      const drawn = drawSlimParts(parent, 'w1', rowParts(disposed), (line) =>
        logged.push(line),
      );
      if (dispose) {
        drawn.dispose();
      }

      expect({
        slimParts: findAll(asFake(parent), 'session-row-slim-part').map(
          (wrapper) => wrapper.textContent,
        ),
        disposed,
        failures: logged,
      }).toEqual(expected);
    },
  );

  it('sessionsParts_RowDrawnByUserLayout_KeepsClickAndSelection', () => {
    const { view, sideBar, activated } = sessionsViewSetup();
    view.setLayouts(
      withUser<Layout>(defaultLayout, {
        row: (parent, input, kit) => ({
          element: kit.el(parent, 'div', 'bare', input.label),
        }),
      }),
    );

    view.render(stateOf(['first', 'second'], 'second'));
    view.panes.load(view.panes.focusedPaneId(), 'second');
    const rows = drawnRows(sideBar);
    rowNamed(rows, 'first').click();

    expect(activated).toEqual(['first']);
    const selected = rowNamed(rows, 'second');
    expect(selected.dataset.layout).toBe('mine');
    expect(selected.classList.contains('is-selected')).toBe(true);
    expect(selected.attributes.get('aria-current')).toBe('true');
    expect(rowNamed(rows, 'first').classList.contains('is-selected')).toBe(
      false,
    );
  });

  it('sessionsParts_SectionAndGroupDrawnByUserLayout_KeepsRowsAndStar', () => {
    const { view, sideBar, activated } = sessionsViewSetup();
    view.setLayouts(
      withUser<Layout>(defaultLayout, {
        ...userGroup((kit, header) => {
          kit.favoriteToggle(header);
        }),
        section: (parent, _input, kit) => {
          const element = kit.el(parent, 'div', 'mine-section');
          return { element, groups: kit.el(element, 'div', 'mine-groups') };
        },
      }),
    );
    const projectsBySection = () =>
      findAll(sideBar, 'mine-groups').map((box) =>
        findAll(box, 'mine-name').map((name) => name.textContent),
      );

    view.render(stateOf(['first', 'second'], 'first'));
    const recentProjects = projectsBySection();
    rowNamed(findAll(sideBar, 'mine-rows')[0].children, 'second').click();
    findAll(sideBar, 'session-group-star')[0].click();

    expect(recentProjects).toEqual([[], ['project']]);
    expect(activated).toEqual(['second']);
    expect(projectsBySection()).toEqual([['project'], []]);
  });

  it('sessionsParts_Redraw_LeavesOneAnchorPerHint', () => {
    const { view, anchors } = sessionsViewSetup();
    const layout: Layout = {
      row: (parent, input, kit) => {
        const element = kit.el(parent, 'div', 'bare', input.label);
        kit.keyHint(element, 'showMode');
        return { element };
      },
    };
    view.setLayouts(withUser<Layout>(defaultLayout, layout));

    // The pane shows `first`, so its tab bar draws with every prompt and pane
    // control.
    view.panes.load(view.panes.focusedPaneId(), 'first');
    for (let draw = 0; draw < 3; draw++) {
      view.render(stateOf(['first', 'second'], 'first'));
    }
    view.setLayouts(withUser<Layout>(defaultLayout, layout));

    const live: Record<string, number> = {};
    for (const anchor of anchors.filter((made) => !made.isDisposed)) {
      live[anchor.command] = (live[anchor.command] ?? 0) + 1;
    }
    expect(live).toEqual({
      'chat.startNewSession': 1,
      'sessions.nextSession': 2,
      'sessions.prevSession': 1,
      'sessions.prevTab': 1,
      'sessions.nextTab': 1,
      'sessions.closeSession': 1,
      'sessions.splitRight': 1,
      'sessions.splitDown': 1,
      'sessions.closePane': 1,
      'sessions.showMode': 2,
    });
  });

  it('sessionsView_SetLayouts_KeepsTabElements', () => {
    const { view } = sessionsViewSetup();
    const chat = tabView('chat');
    view.tabs.add('a', chat);
    view.render(stateOf(['a'], 'a'));
    const body = (chat.element as unknown as FakeElement).parentNode;

    view.setLayouts(withUser<Layout>(defaultLayout, { tab: fail }));

    expect((chat.element as unknown as FakeElement).parentNode).toBe(body);
    expect(view.tabs.selectedTabOf('a')).toBe(chat);
  });

  it.each(SURFACES)(
    'sessionParts_DefaultLayout_BuildsEachPartInAddOrder ($surface)',
    (surface) => {
      const record: string[] = [];
      const setup = sessionsViewSetup();
      surface.store(setup).add(recordingPart('p1', record));
      surface.store(setup).add(recordingPart('p2', record));

      surface.draw(setup, ['a', 'b']);

      const roots = surface.roots(setup);
      expect(
        roots.map((root) => findAll(root, surface.holderClass).length),
      ).toEqual([1, 1]);
      expect(roots.map((root) => partIds(surface, root))).toEqual([
        ['p1', 'p2'],
        ['p1', 'p2'],
      ]);
      expect(record).toEqual([
        'build:p1:a',
        'build:p2:a',
        'build:p1:b',
        'build:p2:b',
      ]);
    },
  );

  it.each(SURFACES)(
    'sessionParts_DrawAgain_DisposesBeforeRebuilding ($surface)',
    (surface) => {
      const record: string[] = [];
      const setup = sessionsViewSetup();
      surface.store(setup).add(recordingPart('p1', record));

      surface.draw(setup, ['a']);
      surface.drawAgain(setup);

      expect(record).toEqual(['build:p1:a', 'dispose:p1:a', 'build:p1:a']);
    },
  );

  it.each(SURFACES)(
    'sessionParts_UserLayoutWithoutSlot_AppendsAtEnd ($surface)',
    (surface) => {
      const setup = sessionsViewSetup();
      surface.store(setup).add(recordingPart('p1', []));
      setup.view.setLayouts(
        withUser<Layout>(defaultLayout, surface.withoutSlot),
      );

      surface.draw(setup, ['a']);

      const [root] = surface.roots(setup);
      expect(root.dataset.layout).toBe('mine');
      expect(
        root.lastElementChild?.classList.contains(surface.holderClass),
      ).toBe(true);
    },
  );

  it.each(
    SURFACES.flatMap((surface) => [
      {
        surface,
        case: 'build throws',
        bad: { id: 'bad', build: fail } as SessionPart,
        logLine: `${surface.noun} bad failed: broken part`,
        drawnParts: ['good'],
      },
      {
        surface,
        case: 'dispose throws',
        bad: { id: 'bad', build: () => ({ dispose: fail }) } as SessionPart,
        logLine: `${surface.noun} bad dispose failed: broken part`,
        drawnParts: ['bad', 'good'],
      },
    ]),
  )(
    'sessionParts_PartThrows_LogsAndOthersRun ($surface.surface, $case)',
    ({ surface, bad, logLine, drawnParts }) => {
      const record: string[] = [];
      const setup = sessionsViewSetup();
      surface.store(setup).add(bad);
      surface.store(setup).add(recordingPart('good', record));

      surface.draw(setup, ['a']);
      surface.drawAgain(setup);

      expect(setup.logged).toContain(logLine);
      expect(record).toEqual([
        'build:good:a',
        'dispose:good:a',
        'build:good:a',
      ]);
      const roots = surface.roots(setup);
      expect(roots.map((root) => partIds(surface, root))).toEqual([drawnParts]);
      expect(roots[0].dataset.layout).toBe('default');
    },
  );

  it.each(SURFACES)(
    'sessionParts_AddAndDispose_Redraws ($surface)',
    (surface) => {
      const setup = sessionsViewSetup();
      const chat = tabView('chat');
      setup.view.tabs.add('a', chat);
      surface.draw(setup, ['a']);
      const [pane] = findAll(setup.area, 'session-pane');
      const body = (chat.element as unknown as FakeElement).parentNode;

      const drawnIds = () =>
        [setup.sideBar, setup.area].flatMap((root) => partIds(surface, root));

      const added = surface.store(setup).add(recordingPart('p1', []));
      const afterAdd = drawnIds();
      added.dispose();

      expect(afterAdd).toEqual(['p1']);
      expect(drawnIds()).toEqual([]);
      expect(findAll(setup.area, 'session-pane')[0]).toBe(pane);
      expect((chat.element as unknown as FakeElement).parentNode).toBe(body);
    },
  );
});
