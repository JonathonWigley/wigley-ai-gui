import { describe, expect, it } from 'vitest';
import {
  type ClaimedSection,
  cursorAfterDraw,
  type CursorMove,
  drawnRows,
  movedCursor,
  onlySection,
  type OrderedRow,
  type RowClaim,
  type SidebarGroup,
  sidebarSections,
} from './sidebar-order';

function drawnGroup(group: SidebarGroup<OrderedRow>): string {
  const ids = group.rows.map((row) => row.sessionId).join(' ');
  return `${group.project}${group.isFavorite ? '*' : ''}: ${ids}`;
}

function drawnSection(
  claimed: ClaimedSection<OrderedRow, RowClaim<OrderedRow>>,
): string {
  const ids = claimed.rows.map((row) => row.sessionId).join(' ');
  return `${claimed.section.id}: ${ids}`;
}

// Each claimed row's nest as `<id>:<depth>:<fold or ->`, in the section's order.
function drawnNests(
  claimed: ClaimedSection<OrderedRow, RowClaim<OrderedRow>>,
): string[] {
  return claimed.rows.map((row) => {
    const nest = claimed.nests.get(row.sessionId);
    return `${row.sessionId}:${nest?.depth}:${nest?.fold ?? '-'}`;
  });
}

// A section entry's placement, the parent each of its rows names, and
// whether the user orders its top rows.
interface SectionShape {
  placement?: 'top' | 'end';
  parents?: Record<string, string>;
  reorder?: true;
}

// Rows p1 p2 c1 c2 c3, c1 and c2 naming p1 and c3 naming p2, all claimed by
// `mgr`, stamped so the children are newer than their parents.
const NESTING = {
  rows: [
    ['p1', 'alpha'],
    ['p2', 'alpha'],
    ['c1', 'alpha'],
    ['c2', 'alpha'],
    ['c3', 'alpha'],
  ] satisfies [string, string][],
  favorites: [],
  stamps: { p1: 1, p2: 2, c1: 3, c2: 4, c3: 5 },
  sections: [
    [
      'mgr',
      0,
      ['p1', 'p2', 'c1', 'c2', 'c3'],
      { parents: { c1: 'p1', c2: 'p1', c3: 'p2' } },
    ],
  ] satisfies [string, number, string[], SectionShape][],
  expectedFavorites: [],
  expectedRecent: [],
  expectedPlugins: ['mgr: p2 c3 p1 c2 c1'],
};

describe('sidebarSections', () => {
  it.each<{
    case: string;
    rows: [sessionId: string, project: string][];
    favorites: string[];
    stamps: Record<string, number>;
    projectStamps?: Record<string, number>;
    sections?: [
      id: string,
      order: number,
      claimed: string[],
      shape?: SectionShape,
    ][];
    folded?: string[];
    orders?: Record<string, string[]>;
    expectedTop?: string[];
    expectedFavorites: string[];
    expectedRecent: string[];
    expectedPlugins?: string[];
    expectedNests?: string[];
    expectedDrawn: string[];
  }>([
    {
      case: 'splits favorites from recent and sorts both levels',
      rows: [
        ['a1', 'alpha'],
        ['b1', 'beta'],
        ['a2', 'alpha'],
        ['c1', 'gamma'],
      ],
      favorites: ['gamma'],
      stamps: { a1: 1, b1: 4, a2: 3, c1: 2 },
      projectStamps: { alpha: 3, beta: 4, gamma: 2 },
      expectedFavorites: ['gamma*: c1'],
      expectedRecent: ['beta: b1', 'alpha: a2 a1'],
      expectedDrawn: ['c1', 'b1', 'a2', 'a1'],
    },
    {
      case: 'favorites keep their order and one with no rows draws nothing',
      rows: [
        ['a1', 'alpha'],
        ['g1', 'gamma'],
        ['b1', 'beta'],
      ],
      favorites: ['beta', 'gone', 'alpha'],
      stamps: { a1: 9, g1: 2, b1: 1 },
      expectedFavorites: ['beta*: b1', 'alpha*: a1'],
      expectedRecent: ['gamma: g1'],
      expectedDrawn: ['b1', 'a1', 'g1'],
    },
    {
      case: 'unstamped rows keep the order of rows',
      rows: [
        ['z1', 'alpha'],
        ['m1', 'alpha'],
      ],
      favorites: [],
      stamps: {},
      expectedFavorites: [],
      expectedRecent: ['alpha: z1 m1'],
      expectedDrawn: ['z1', 'm1'],
    },
    {
      case: 'rows tied on a stamp keep the order of rows',
      rows: [
        ['z1', 'alpha'],
        ['m1', 'alpha'],
      ],
      favorites: [],
      stamps: { z1: 3, m1: 3 },
      expectedFavorites: [],
      expectedRecent: ['alpha: z1 m1'],
      expectedDrawn: ['z1', 'm1'],
    },
    {
      case: 'an unstamped row is older than a stamped one',
      rows: [
        ['u1', 'alpha'],
        ['s1', 'alpha'],
      ],
      favorites: [],
      stamps: { s1: 1 },
      expectedFavorites: [],
      expectedRecent: ['alpha: s1 u1'],
      expectedDrawn: ['s1', 'u1'],
    },
    {
      case: 'groups tied on a stamp keep the order of their first rows',
      rows: [
        ['x1', 'xray'],
        ['y1', 'yank'],
      ],
      favorites: [],
      stamps: { x1: 6, y1: 6 },
      projectStamps: { xray: 6, yank: 6 },
      expectedFavorites: [],
      expectedRecent: ['xray: x1', 'yank: y1'],
      expectedDrawn: ['x1', 'y1'],
    },
    {
      case: 'a group sorts by its project stamp, not its newest row',
      rows: [
        ['a1', 'alpha'],
        ['b1', 'beta'],
        ['a2', 'alpha'],
      ],
      favorites: [],
      stamps: { a1: 1, b1: 3, a2: 5 },
      projectStamps: { alpha: 1, beta: 3 },
      expectedFavorites: [],
      expectedRecent: ['beta: b1', 'alpha: a2 a1'],
      expectedDrawn: ['b1', 'a2', 'a1'],
    },
    {
      case: 'an unstamped group sorts after a stamped one',
      rows: [
        ['u1', 'unstamped'],
        ['s1', 'stamped'],
      ],
      favorites: [],
      stamps: { s1: 1 },
      projectStamps: { stamped: 1 },
      expectedFavorites: [],
      expectedRecent: ['stamped: s1', 'unstamped: u1'],
      expectedDrawn: ['s1', 'u1'],
    },
    {
      case: 'rows sort newest first inside a favorite too',
      rows: [
        ['f1', 'fav'],
        ['f2', 'fav'],
      ],
      favorites: ['fav'],
      stamps: { f1: 1, f2: 2 },
      expectedFavorites: ['fav*: f2 f1'],
      expectedRecent: [],
      expectedDrawn: ['f2', 'f1'],
    },
    {
      case: 'a claimed row leaves its group and draws after recent',
      rows: [
        ['a1', 'alpha'],
        ['a2', 'alpha'],
        ['b1', 'beta'],
      ],
      favorites: [],
      stamps: { a1: 1, a2: 2, b1: 3 },
      projectStamps: { alpha: 2, beta: 3 },
      sections: [['retro', 0, ['a2']]],
      expectedFavorites: [],
      expectedRecent: ['beta: b1', 'alpha: a1'],
      expectedPlugins: ['retro: a2'],
      expectedDrawn: ['b1', 'a1', 'a2'],
    },
    {
      case: 'plugin sections sort by order, a tie by registration',
      rows: [
        ['x1', 'alpha'],
        ['y1', 'alpha'],
        ['z1', 'alpha'],
      ],
      favorites: [],
      stamps: {},
      sections: [
        ['late', 5, ['x1']],
        ['first', 1, ['y1']],
        ['tied', 5, ['z1']],
      ],
      expectedFavorites: [],
      expectedRecent: [],
      expectedPlugins: ['first: y1', 'late: x1', 'tied: z1'],
      expectedDrawn: ['y1', 'x1', 'z1'],
    },
    {
      case: 'a section that claims no row is left out',
      rows: [['a1', 'alpha']],
      favorites: [],
      stamps: {},
      sections: [['empty', 0, []]],
      expectedFavorites: [],
      expectedRecent: ['alpha: a1'],
      expectedPlugins: [],
      expectedDrawn: ['a1'],
    },
    {
      case: 'a row two sections claim goes to the lower order',
      rows: [['a1', 'alpha']],
      favorites: [],
      stamps: {},
      sections: [
        ['high', 9, ['a1']],
        ['low', 2, ['a1']],
      ],
      expectedFavorites: [],
      expectedRecent: [],
      expectedPlugins: ['low: a1'],
      expectedDrawn: ['a1'],
    },
    {
      case: 'a row two sections at one order claim goes to the first registered',
      rows: [['a1', 'alpha']],
      favorites: [],
      stamps: {},
      sections: [
        ['first', 3, ['a1']],
        ['second', 3, ['a1']],
      ],
      expectedFavorites: [],
      expectedRecent: [],
      expectedPlugins: ['first: a1'],
      expectedDrawn: ['a1'],
    },
    {
      case: 'rows in a plugin section run newest first',
      rows: [
        ['a1', 'alpha'],
        ['a2', 'alpha'],
      ],
      favorites: [],
      stamps: { a1: 1, a2: 2 },
      sections: [['retro', 0, ['a1', 'a2']]],
      expectedFavorites: [],
      expectedRecent: [],
      expectedPlugins: ['retro: a2 a1'],
      expectedDrawn: ['a2', 'a1'],
    },
    {
      case: "a favorite's claimed row leaves Favorites",
      rows: [
        ['f1', 'fav'],
        ['f2', 'fav'],
      ],
      favorites: ['fav'],
      stamps: {},
      sections: [['retro', 0, ['f1']]],
      expectedFavorites: ['fav*: f2'],
      expectedRecent: [],
      expectedPlugins: ['retro: f1'],
      expectedDrawn: ['f2', 'f1'],
    },
    {
      case: 'a top section draws before favorites',
      rows: [
        ['t1', 'alpha'],
        ['f1', 'fav'],
        ['r1', 'alpha'],
        ['e1', 'alpha'],
      ],
      favorites: ['fav'],
      stamps: {},
      sections: [
        ['top', 0, ['t1'], { placement: 'top' }],
        ['end', 0, ['e1']],
      ],
      expectedTop: ['top: t1'],
      expectedFavorites: ['fav*: f1'],
      expectedRecent: ['alpha: r1'],
      expectedPlugins: ['end: e1'],
      expectedDrawn: ['t1', 'f1', 'r1', 'e1'],
    },
    {
      case: 'children draw newest first under their parent',
      ...NESTING,
      expectedNests: ['p2:0:open', 'c3:1:-', 'p1:0:open', 'c2:1:-', 'c1:1:-'],
      expectedDrawn: ['p2', 'c3', 'p1', 'c2', 'c1'],
    },
    {
      case: 'a parent the section does not claim makes a top row',
      rows: [
        ['c1', 'alpha'],
        ['x', 'alpha'],
      ],
      favorites: [],
      stamps: {},
      sections: [['mgr', 0, ['c1'], { parents: { c1: 'x' } }]],
      expectedFavorites: [],
      expectedRecent: ['alpha: x'],
      expectedPlugins: ['mgr: c1'],
      expectedNests: ['c1:0:-'],
      expectedDrawn: ['x', 'c1'],
    },
    {
      case: 'a chain nests one level',
      rows: [
        ['a', 'alpha'],
        ['b', 'alpha'],
        ['c', 'alpha'],
      ],
      favorites: [],
      stamps: { a: 1, b: 2, c: 3 },
      sections: [['mgr', 0, ['a', 'b', 'c'], { parents: { b: 'a', c: 'b' } }]],
      expectedFavorites: [],
      expectedRecent: [],
      expectedPlugins: ['mgr: c a b'],
      expectedNests: ['c:0:-', 'a:0:open', 'b:1:-'],
      expectedDrawn: ['c', 'a', 'b'],
    },
    {
      case: 'a cycle draws both as top rows',
      rows: [
        ['a', 'alpha'],
        ['b', 'alpha'],
      ],
      favorites: [],
      stamps: {},
      sections: [['mgr', 0, ['a', 'b'], { parents: { a: 'b', b: 'a' } }]],
      expectedFavorites: [],
      expectedRecent: [],
      expectedPlugins: ['mgr: a b'],
      expectedNests: ['a:0:-', 'b:0:-'],
      expectedDrawn: ['a', 'b'],
    },
    {
      case: 'a folded parent hides its children from the drawn order',
      ...NESTING,
      folded: ['p1'],
      expectedNests: ['p2:0:open', 'c3:1:-', 'p1:0:folded', 'c2:1:-', 'c1:1:-'],
      expectedDrawn: ['p2', 'c3', 'p1'],
    },
    {
      case: 'a folded id on a row with no children folds nothing',
      ...NESTING,
      folded: ['c3'],
      expectedNests: ['p2:0:open', 'c3:1:-', 'p1:0:open', 'c2:1:-', 'c1:1:-'],
      expectedDrawn: ['p2', 'c3', 'p1', 'c2', 'c1'],
    },
    {
      case: 'top sections order by order, a tie in registration order',
      rows: [
        ['a1', 'alpha'],
        ['b1', 'alpha'],
        ['c1', 'alpha'],
      ],
      favorites: [],
      stamps: {},
      sections: [
        ['tb', 1, ['b1'], { placement: 'top' }],
        ['ta', 0, ['a1'], { placement: 'top' }],
        ['tc', 0, ['c1'], { placement: 'top' }],
      ],
      expectedTop: ['ta: a1', 'tc: c1', 'tb: b1'],
      expectedFavorites: [],
      expectedRecent: [],
      expectedDrawn: ['a1', 'c1', 'b1'],
    },
    {
      case: 'a reordered section draws its placed top rows in order, each with its nested rows, then the rest newest first',
      rows: [
        ['p1', 'alpha'],
        ['p2', 'alpha'],
        ['p3', 'alpha'],
        ['p4', 'alpha'],
        ['c1', 'alpha'],
      ],
      favorites: [],
      stamps: { p1: 1, p2: 2, p3: 3, p4: 4, c1: 5 },
      sections: [
        [
          'mgr',
          0,
          ['p1', 'p2', 'p3', 'p4', 'c1'],
          { placement: 'top', parents: { c1: 'p1' }, reorder: true },
        ],
      ],
      orders: { mgr: ['p2', 'gone', 'p1', 'c1'], other: ['p3'] },
      expectedTop: ['mgr: p2 p1 c1 p4 p3'],
      expectedFavorites: [],
      expectedRecent: [],
      expectedDrawn: ['p2', 'p1', 'c1', 'p4', 'p3'],
    },
    {
      case: 'a section that does not reorder draws newest first over a saved order',
      rows: [
        ['p1', 'alpha'],
        ['p2', 'alpha'],
      ],
      favorites: [],
      stamps: { p1: 1, p2: 2 },
      sections: [['mgr', 0, ['p1', 'p2'], { placement: 'top' }]],
      orders: { mgr: ['p1', 'p2'] },
      expectedTop: ['mgr: p2 p1'],
      expectedFavorites: [],
      expectedRecent: [],
      expectedDrawn: ['p2', 'p1'],
    },
  ])(
    'sidebarSections_ordersSectionsGroupsAndRows: $case',
    ({
      rows,
      favorites,
      stamps,
      projectStamps = {},
      sections: claims = [],
      folded = [],
      orders = {},
      expectedTop = [],
      expectedFavorites,
      expectedRecent,
      expectedPlugins = [],
      expectedNests,
      expectedDrawn,
    }) => {
      const sections = sidebarSections(
        rows.map(([sessionId, project]) => ({ sessionId, project })),
        favorites,
        new Map(Object.entries(stamps)),
        new Map(Object.entries(projectStamps)),
        claims.map(
          ([
            id,
            order,
            ids,
            { placement, parents = {}, reorder } = {},
          ]): RowClaim<OrderedRow> => ({
            id,
            order,
            placement,
            claims: (row) => ids.includes(row.sessionId),
            parentOf: (row) => parents[row.sessionId] ?? null,
            reorderTopRows: reorder,
          }),
        ),
        new Set(folded),
        (sectionId) => orders[sectionId] ?? [],
      );
      expect(sections.top.map(drawnSection)).toEqual(expectedTop);
      expect(sections.favorites.map(drawnGroup)).toEqual(expectedFavorites);
      expect(sections.recent.map(drawnGroup)).toEqual(expectedRecent);
      expect(sections.plugins.map(drawnSection)).toEqual(expectedPlugins);
      if (expectedNests !== undefined) {
        expect(
          [...sections.top, ...sections.plugins].flatMap(drawnNests),
        ).toEqual(expectedNests);
      }
      expect(drawnRows(sections).map((row) => row.sessionId)).toEqual(
        expectedDrawn,
      );
    },
  );
});

describe('onlySection', () => {
  // Rows f1 in the favorite fav, r1 and r2 in recent proj, d1 and d2 claimed
  // by demo; demo, retro and the top section pinned registered, retro and
  // pinned claiming nothing.
  const registered: RowClaim<OrderedRow>[] = [
    { id: 'demo', order: 0, claims: (row) => row.sessionId.startsWith('d') },
    { id: 'retro', order: 1000, claims: () => false },
    { id: 'pinned', order: 0, placement: 'top', claims: () => false },
  ];
  const sections = sidebarSections(
    [
      { sessionId: 'f1', project: 'fav' },
      { sessionId: 'r1', project: 'proj' },
      { sessionId: 'd1', project: 'proj' },
      { sessionId: 'r2', project: 'proj' },
      { sessionId: 'd2', project: 'fav' },
    ],
    ['fav'],
    new Map([
      ['f1', 5],
      ['r1', 4],
      ['d1', 3],
      ['r2', 2],
      ['d2', 1],
    ]),
    new Map(),
    registered,
    new Set(),
  );

  it.each<{
    case: string;
    sectionId: string;
    expectedTop?: string[];
    expectedPlugins: string[];
  }>([
    {
      case: 'a held section with rows keeps them',
      sectionId: 'demo',
      expectedPlugins: ['demo: d1 d2'],
    },
    {
      case: 'a held section registered with no rows draws over none',
      sectionId: 'retro',
      expectedPlugins: ['retro: '],
    },
    {
      case: 'an unregistered id gives no section',
      sectionId: 'missing',
      expectedPlugins: [],
    },
    {
      case: 'a held top section returns in top',
      sectionId: 'pinned',
      expectedTop: ['pinned: '],
      expectedPlugins: [],
    },
  ])(
    'onlySection_EmptiesFavoritesAndRecent: $case',
    ({ sectionId, expectedTop = [], expectedPlugins }) => {
      const only = onlySection(sections, registered, sectionId);

      expect({
        before: [...sections.favorites, ...sections.recent].map(drawnGroup),
        favorites: only.favorites.map(drawnGroup),
        top: only.top.map(drawnSection),
        recent: only.recent.map(drawnGroup),
        plugins: only.plugins.map(drawnSection),
      }).toEqual({
        before: ['fav*: f1', 'proj: r1 r2'],
        favorites: [],
        top: expectedTop,
        recent: [],
        plugins: expectedPlugins,
      });
    },
  );
});

describe('the list cursor', () => {
  it.each<{
    cursor: string | null;
    order: string[];
    move: CursorMove;
    expected: string | null;
  }>([
    { cursor: 'b', order: ['a', 'b', 'c'], move: 1, expected: 'c' },
    { cursor: 'c', order: ['a', 'b', 'c'], move: 1, expected: 'c' },
    { cursor: 'a', order: ['a', 'b', 'c'], move: -1, expected: 'a' },
    { cursor: 'b', order: ['a', 'b', 'c'], move: 'first', expected: 'a' },
    { cursor: 'a', order: ['a', 'b', 'c'], move: 'last', expected: 'c' },
    { cursor: null, order: ['a', 'b', 'c'], move: 1, expected: 'a' },
    { cursor: 'x', order: ['a', 'b', 'c'], move: -1, expected: 'a' },
    { cursor: 'a', order: [], move: 1, expected: null },
  ])(
    'movedCursor_StepsAndClampsInDrawnOrder: $cursor $move over $order',
    ({ cursor, order, move, expected }) => {
      expect(movedCursor(order, cursor, move)).toBe(expected);
    },
  );

  it.each<{
    cursor: string | null;
    before: string[];
    after: string[];
    expected: string | null;
  }>([
    {
      cursor: 'b',
      before: ['a', 'b', 'c'],
      after: ['c', 'b', 'a'],
      expected: 'b',
    },
    { cursor: 'b', before: ['a', 'b', 'c'], after: ['a', 'c'], expected: 'c' },
    { cursor: 'c', before: ['a', 'b', 'c'], after: ['a', 'b'], expected: 'b' },
    { cursor: 'a', before: ['a', 'b'], after: [], expected: null },
    { cursor: null, before: [], after: ['a', 'b'], expected: 'a' },
    { cursor: 'x', before: ['a', 'b'], after: ['b', 'a'], expected: 'b' },
  ])(
    'cursorAfterDraw_KeepsOrReplacesTheCursorRow: $cursor, $before to $after',
    ({ cursor, before, after, expected }) => {
      expect(cursorAfterDraw(before, after, cursor)).toBe(expected);
    },
  );
});
