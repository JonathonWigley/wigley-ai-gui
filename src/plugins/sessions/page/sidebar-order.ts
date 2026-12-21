// The order the Sessions side bar draws its rows in: the registered sections
// placed at the top that claim a row, two sections of project groups, Favorites
// and Recent, then the other registered sections that claim a row. A
// registered section's rows nest one level under a parent row it also claims,
// and a folded parent's nested rows leave the drawn order. Pure, over the
// smallest row the order needs.

export interface OrderedRow {
  sessionId: string;
  project: string;
}

// A registered section as the order reads it: its id, its place among the
// registered sections of its placement (`'end'` when left out), which rows it
// takes out of the project groups, the row id each claimed row nests under,
// and whether the user orders its top rows.
export interface RowClaim<R extends OrderedRow> {
  id: string;
  order: number;
  placement?: 'top' | 'end';
  claims(row: R): boolean;
  parentOf?(row: R): string | null;
  reorderTopRows?: true;
}

export interface SidebarGroup<R extends OrderedRow> {
  project: string;
  isFavorite: boolean;
  rows: R[];
}

// Where a section's row draws: its depth (0 for a top row, 1 for a nested
// one), the row it nests under, and whether its nested rows show (`'open'`),
// are hidden (`'folded'`), or it has none (null).
export interface RowNest {
  depth: number;
  parentId: string | null;
  fold: 'open' | 'folded' | null;
}

// A registered section and every row it claimed in draw order, a folded
// parent's nested rows included, with one nest per row, by its session id.
export interface ClaimedSection<R extends OrderedRow, S extends RowClaim<R>> {
  section: S;
  rows: R[];
  nests: ReadonlyMap<string, RowNest>;
}

// `top` holds the sections placed at the top, `plugins` the others.
export interface SidebarSections<
  R extends OrderedRow,
  S extends RowClaim<R> = RowClaim<R>,
> {
  top: ClaimedSection<R, S>[];
  favorites: SidebarGroup<R>[];
  recent: SidebarGroup<R>[];
  plugins: ClaimedSection<R, S>[];
}

const NO_STAMP = -Infinity;

// `rows` grouped by project, less the rows a section in `sections` claims.
// Favorites holds the favorited projects that have rows, in `favorites` order;
// Recent every other group, most recent first by its project's stamp, a project
// with no stamp older than every stamped one. Every section's `claims` is asked
// of every row; a row two sections claim goes to the lower `order`, a tie to
// the one earlier in `sections`. `top` holds the sections placed at the top
// that claimed a row and `plugins` the others, each by `order`, a tie in
// `sections` order. Rows run newest first inside every group, a row with no
// stamp older than every stamped row. A section's claimed row nests under the
// row its `parentOf` names when the section claims that parent and the parent
// is a top row of the section (its own `parentOf` null, or naming a row the
// section does not claim); every other claimed row is a top row. A section
// draws its top rows newest first, each followed by its nested rows, newest
// first; a section that sets `reorderTopRows` draws first the top rows
// `topRowOrders` holds for its id, in that order, then the rest newest first.
// A row with nested rows is `'folded'` when `folded` holds its id, else
// `'open'`. Tied rows keep the order of `rows`, and tied groups the order their
// first row appears in it.
export function sidebarSections<R extends OrderedRow, S extends RowClaim<R>>(
  rows: readonly R[],
  favorites: readonly string[],
  stamps: ReadonlyMap<string, number>,
  projectStamps: ReadonlyMap<string, number>,
  sections: readonly S[],
  folded: ReadonlySet<string>,
  topRowOrders: (sectionId: string) => readonly string[] = () => [],
): SidebarSections<R, S> {
  const stampOf = (row: R) => stamps.get(row.sessionId) ?? NO_STAMP;
  const byNewest = (left: R, right: R) =>
    newestFirst(stampOf(left), stampOf(right));
  // A stable sort, so a tie keeps registration order.
  const byOrder = [...sections].toSorted(
    (left, right) => left.order - right.order,
  );
  const claimedRows = new Map<S, R[]>(byOrder.map((section) => [section, []]));
  const rowsByProject = new Map<string, R[]>();
  for (const row of rows) {
    const claimant = claimantOf(byOrder, row);
    if (claimant !== undefined) {
      claimedRows.get(claimant)?.push(row);
      continue;
    }
    const projectRows = rowsByProject.get(row.project) ?? [];
    projectRows.push(row);
    rowsByProject.set(row.project, projectRows);
  }
  for (const projectRows of rowsByProject.values()) {
    projectRows.sort(byNewest);
  }

  const favorited = new Set(favorites);
  const favoriteGroups: SidebarGroup<R>[] = [];
  for (const project of favorited) {
    const projectRows = rowsByProject.get(project);
    if (projectRows !== undefined) {
      favoriteGroups.push({ project, isFavorite: true, rows: projectRows });
    }
  }
  const recentGroups: SidebarGroup<R>[] = [];
  for (const [project, projectRows] of rowsByProject) {
    if (!favorited.has(project)) {
      recentGroups.push({ project, isFavorite: false, rows: projectRows });
    }
  }
  const projectStampOf = (group: SidebarGroup<R>) =>
    projectStamps.get(group.project) ?? NO_STAMP;
  recentGroups.sort((left, right) =>
    newestFirst(projectStampOf(left), projectStampOf(right)),
  );
  const top: ClaimedSection<R, S>[] = [];
  const plugins: ClaimedSection<R, S>[] = [];
  for (const [section, sectionRows] of claimedRows) {
    if (sectionRows.length === 0) {
      continue;
    }
    const savedOrder =
      section.reorderTopRows === true ? topRowOrders(section.id) : [];
    const claimed = nestedSection(
      section,
      sectionRows.toSorted(byNewest),
      folded,
      savedOrder,
    );
    (section.placement === 'top' ? top : plugins).push(claimed);
  }
  return {
    top,
    favorites: favoriteGroups,
    recent: recentGroups,
    plugins,
  };
}

// `section` over `sorted`, its claimed rows newest first, put in nest order:
// each top row followed by its nested rows, each row given its nest; the top
// rows `savedOrder` holds come first, in its order.
function nestedSection<R extends OrderedRow, S extends RowClaim<R>>(
  section: S,
  sorted: readonly R[],
  folded: ReadonlySet<string>,
  savedOrder: readonly string[],
): ClaimedSection<R, S> {
  const claimedIds = new Set(sorted.map((row) => row.sessionId));
  // Each row's parent when `parentOf` names another row the section claims.
  const claimedParents = new Map<string, string | null>();
  for (const row of sorted) {
    const named = section.parentOf?.(row) ?? null;
    const isClaimedParent =
      named !== null && named !== row.sessionId && claimedIds.has(named);
    claimedParents.set(row.sessionId, isClaimedParent ? named : null);
  }
  const isTopRow = (sessionId: string) =>
    (claimedParents.get(sessionId) ?? null) === null;
  const childrenOf = new Map<string, R[]>();
  const topRows: R[] = [];
  for (const row of sorted) {
    const parentId = claimedParents.get(row.sessionId) ?? null;
    if (parentId === null || !isTopRow(parentId)) {
      topRows.push(row);
      continue;
    }
    const children = childrenOf.get(parentId) ?? [];
    children.push(row);
    childrenOf.set(parentId, children);
  }
  const ordered: R[] = [];
  const nests = new Map<string, RowNest>();
  for (const row of placedFirst(topRows, savedOrder)) {
    const children = childrenOf.get(row.sessionId) ?? [];
    const fold = foldOf(children.length, folded.has(row.sessionId));
    ordered.push(row);
    nests.set(row.sessionId, { depth: 0, parentId: null, fold });
    for (const child of children) {
      ordered.push(child);
      nests.set(child.sessionId, {
        depth: 1,
        parentId: row.sessionId,
        fold: null,
      });
    }
  }
  return { section, rows: ordered, nests };
}

// `rows` with those `savedOrder` places first, in its order, then the rest in
// their own order.
function placedFirst<R extends OrderedRow>(
  rows: readonly R[],
  savedOrder: readonly string[],
): R[] {
  const placeOf = new Map(savedOrder.map((id, place) => [id, place]));
  const placed = rows
    .filter((row) => placeOf.has(row.sessionId))
    .toSorted(
      (left, right) =>
        (placeOf.get(left.sessionId) ?? 0) -
        (placeOf.get(right.sessionId) ?? 0),
    );
  return [...placed, ...rows.filter((row) => !placeOf.has(row.sessionId))];
}

function foldOf(
  childCount: number,
  isFolded: boolean,
): 'open' | 'folded' | null {
  if (childCount === 0) {
    return null;
  }
  return isFolded ? 'folded' : 'open';
}

// `sections` narrowed to the one registered section `sectionId`: no Favorites
// or Recent groups, and that section with the rows it claimed and their nests,
// in `top` when it is placed at the top, else in `plugins`, its header over no
// rows when it claimed none; no section when none in `registered` holds that
// id.
export function onlySection<R extends OrderedRow, S extends RowClaim<R>>(
  sections: SidebarSections<R, S>,
  registered: readonly S[],
  sectionId: string,
): SidebarSections<R, S> {
  const section = registered.find((each) => each.id === sectionId);
  if (section === undefined) {
    return { top: [], favorites: [], recent: [], plugins: [] };
  }
  const claimed = [...sections.top, ...sections.plugins].find(
    (each) => each.section.id === sectionId,
  );
  const held: ClaimedSection<R, S> = {
    section,
    rows: claimed?.rows ?? [],
    nests: claimed?.nests ?? new Map(),
  };
  const isTop = section.placement === 'top';
  return {
    top: isTop ? [held] : [],
    favorites: [],
    recent: [],
    plugins: isTop ? [] : [held],
  };
}

// Every drawn row in drawn order: the top sections' rows, then favorites'
// groups, then recent's, then each other registered section's rows. A row a
// folded parent hides is left out, unless its id is `keptHidden`, which stays
// at its place in its section.
export function drawnRows<R extends OrderedRow>(
  sections: SidebarSections<R, RowClaim<R>>,
  keptHidden: string | null = null,
): R[] {
  const sectionRows = (claimed: ClaimedSection<R, RowClaim<R>>) =>
    drawnSectionRows(claimed, keptHidden);
  return [
    ...sections.top.flatMap(sectionRows),
    ...[...sections.favorites, ...sections.recent].flatMap(
      (group) => group.rows,
    ),
    ...sections.plugins.flatMap(sectionRows),
  ];
}

// A registered section's drawn rows in drawn order: every row it claimed but
// the rows a folded parent hides, except `keptHidden`.
export function drawnSectionRows<R extends OrderedRow>(
  claimed: ClaimedSection<R, RowClaim<R>>,
  keptHidden: string | null = null,
): R[] {
  return claimed.rows.filter(
    (row) =>
      row.sessionId === keptHidden ||
      foldedParentIn(claimed, row.sessionId) === null,
  );
}

// The folded parent that hides row `sessionId` from the drawn rows; null for
// a row no fold hides.
export function foldedParentOf<R extends OrderedRow>(
  sections: SidebarSections<R, RowClaim<R>>,
  sessionId: string,
): string | null {
  for (const claimed of [...sections.top, ...sections.plugins]) {
    const parentId = foldedParentIn(claimed, sessionId);
    if (parentId !== null) {
      return parentId;
    }
  }
  return null;
}

function foldedParentIn<R extends OrderedRow>(
  claimed: ClaimedSection<R, RowClaim<R>>,
  sessionId: string,
): string | null {
  const parentId = claimed.nests.get(sessionId)?.parentId ?? null;
  const isFolded =
    parentId !== null && claimed.nests.get(parentId)?.fold === 'folded';
  return isFolded ? parentId : null;
}

// The first of `byOrder` that claims `row`, every section asked.
function claimantOf<R extends OrderedRow, S extends RowClaim<R>>(
  byOrder: readonly S[],
  row: R,
): S | undefined {
  const claimants = byOrder.filter((section) => section.claims(row));
  return claimants[0];
}

// A move of the side bar list's cursor: one row down or up, or to an end.
export type CursorMove = 1 | -1 | 'first' | 'last';

// The session id the cursor lands on after `move` over `order`, the drawn row
// ids: a step clamps at the ends; a cursor that is null or not in `order`
// lands on the first row; null for no rows.
export function movedCursor(
  order: readonly string[],
  cursorId: string | null,
  move: CursorMove,
): string | null {
  if (order.length === 0) {
    return null;
  }
  const index = cursorId === null ? -1 : order.indexOf(cursorId);
  if (index === -1 || move === 'first') {
    return order[0] ?? null;
  }
  if (move === 'last') {
    return order.at(-1) ?? null;
  }
  const next = Math.min(Math.max(index + move, 0), order.length - 1);
  return order[next] ?? null;
}

// The cursor once the drawn rows change from `before` to `after`: it stays on
// its row while that row is drawn; a row that left gives the row now at the
// index it held, clamped to the last row; a cursor that is null or was not in
// `before` takes the first row; null for no rows.
export function cursorAfterDraw(
  before: readonly string[],
  after: readonly string[],
  cursorId: string | null,
): string | null {
  if (cursorId !== null && after.includes(cursorId)) {
    return cursorId;
  }
  const index = cursorId === null ? -1 : before.indexOf(cursorId);
  if (index === -1) {
    return after[0] ?? null;
  }
  return after[Math.min(index, after.length - 1)] ?? null;
}

function newestFirst(left: number, right: number): number {
  // -Infinity minus itself is NaN.
  return left === right ? 0 : right - left;
}
