import type { AgentHarnessInfo } from '../../../contracts/agent';
import type { Timers } from '../../../contracts/ambient';
import { harnessLabel } from '../../../shared/agent-harness-label';
import { callEach } from '../../../shared/call-each';
import { element } from '../../../shared/page/dom';
import type { DrawnPart } from '../../../shared/page/layout-host/draw-part';
import type { PromptActionInput } from '../../../shared/page/layout-host/kit';
import {
  createDragReorder,
  type DragReorder,
  type ReorderDrop,
} from '../../../shared/page/ui/drag-reorder';
import { keepFocusOnPress, rowAction } from '../../../shared/page/ui/row';
import {
  type RowActivity,
  type RowTag,
  rowNeedsYou,
  type SessionPart,
  type SessionRow,
  type SessionsState,
  type SidebarSection,
} from '../contract';
import type {
  ActivityInput,
  SectionInput,
  SectionPane,
} from '../layouts/layout';
import type {
  DrawnGroup,
  DrawnRow,
  DrawnSideBar,
  SessionsParts,
} from './layout/sessions-parts';
import {
  type ClaimedSection,
  drawnRows,
  drawnSectionRows,
  type RowNest,
  type SidebarGroup,
  type SidebarSections,
} from './sidebar-order';
import { hasOtherSession } from './tabs';

// What a row draws beside its session: its shown title and its activity, each
// null for none, its tags, in order, its row parts' tooltips, read at each draw
// and each time the pointer enters the row, and whether its session shows in a
// pane other than the focused one.
export interface RowState {
  title: string | null;
  activity: RowActivity | null;
  tags: readonly RowTag[];
  partTooltips(): string[];
  onScreen: boolean;
}

// What the side bar's clicks and drops ask for; the view owns what they mean.
// `dropped`'s zone is `favorites` or `recent` for a project group, whose key
// is its project, or the id of a section with `reorderTopRows` for one of its
// top rows, whose key is its session id; `shown` is the zone's keys as drawn,
// the dragged one included: the Favorites section's projects for a group, the
// section's top rows for a row. `toggleFold` is a click on a row's fold
// chevron.
export interface SidebarEvents {
  activate(sessionId: string): void;
  toggleFavorite(project: string): void;
  toggleFold(sessionId: string): void;
  dropped(drop: ReorderDrop, shown: readonly string[]): void;
}

// The side bar list's cursor: the row it sits on, null for none, and whether
// the list holds the keys, which rings and prompts that row.
export interface SidebarCursor {
  sessionId: string | null;
  hasKeys: boolean;
}

export interface SidebarView {
  // The side bar's host, which the shell holds; it lays out the drawn pane as
  // its own child.
  element: HTMLElement;
  // Draws the side bar pane again with the parts' current layouts, dropping
  // its rows and ending any drag; `render` then draws them.
  redrawPane(): void;
  // Disposes the rows and the pane and ends any
  // drag; a held draw never runs.
  dispose(): void;
  // `sections` are the rows to draw, in order; `rowStateOf` reads what a
  // session's row draws; `skip` holds the sessions a session step passes over,
  // which decide whether its prompts show; while the list holds the keys,
  // `cursor`'s row ends in the cursor prompt and carries `is-cursor`, and it
  // scrolls into view when the cursor moved or the keys just arrived. The
  // selected session's row scrolls into view when the selection moves, as by
  // the next and previous session keys. While a drag runs the last call waits,
  // and draws once the drag ends.
  render(
    state: SessionsState | null,
    sections: SidebarSections<SessionRow, SidebarSection>,
    rowStateOf: (row: SessionRow) => RowState,
    skip: ReadonlySet<string>,
    cursor: SidebarCursor,
  ): void;
  // Focuses the drawn pane's rows box, which the list's keys act in.
  focus(): void;
}

// The cursor prompt's fold action on an open row with nested rows, and on a
// folded one.
const FOLD_ACTION: PromptActionInput = {
  command: 'sessions.listFold',
  label: 'fold',
};
const UNFOLD_ACTION: PromptActionInput = {
  command: 'sessions.listFold',
  label: 'unfold',
};

// The cursor prompt's actions on a favorite project's row, and on any other row.
const FAVORITE_ROW_ACTIONS: readonly PromptActionInput[] = [
  { command: 'sessions.listFavorite', label: 'unfavorite' },
  { command: 'sessions.listMoveUp', label: 'up' },
  { command: 'sessions.listMoveDown', label: 'down' },
  { command: 'sessions.listRename', label: 'rename' },
  { command: 'sessions.listClose', label: 'close' },
];
const OTHER_ROW_ACTIONS: readonly PromptActionInput[] = [
  { command: 'sessions.listFavorite', label: 'favorite' },
  { command: 'sessions.listRename', label: 'rename' },
  { command: 'sessions.listClose', label: 'close' },
];

// The kinds of the two sections that always draw.
type SectionKind = Exclude<SectionInput['kind'], 'plugin'>;

const SECTION_TEXT: Record<SectionKind, { label: string; dropHint: string }> = {
  favorites: {
    label: 'Favorites',
    dropHint: 'Drop a project here to favorite it',
  },
  recent: { label: 'Recent', dropHint: 'Drop a project here to unfavorite it' },
};

// Sessions mode's side bar, drawn through the sessions layout: the `sideBar`
// pane (a "Sessions" header holding the previous and next session prompts,
// hidden while no session a step reaches is there to move to) over a `section`
// per registered section placed at the top that claimed a row, the Favorites
// and Recent `section`s, each holding a `group` per project over its `row`s,
// then a `section` per other registered section that claimed a row. A
// registered section holds its `row`s directly, with its header part, a nested
// row after its parent and a folded parent's nested rows left out; a nested
// row of a section with a `nestedLine` draws slim, with the row parts'
// `slimBuild`s and over that line, and a top row of a section with
// `briefTopRows` draws brief, with only the row parts' `briefBuild`s under its
// title line. A top row of a section with `reorderTopRows` drags, with its
// nested rows, to another place among that section's top rows, and drops
// nowhere else. The rows box carries
// `has-favorites` while Favorites holds a group, and `is-reordering` while a
// group header drags; it takes focus by script alone (`tabIndex` -1) while the
// list holds the keys, drawing no outline of its own. The view keeps each row's
// click, which activates its session, its tooltip, the selected row's mark, the
// cursor's ring, each star's click, each fold chevron's click, which never
// activates its row, and each header's tooltip and drag. A press on a header,
// its star included, leaves focus where it was, as a press on a row does. A row
// names its harness by the label in `harnesses`, read at each draw.
export function mountSidebarView(
  events: SidebarEvents,
  parts: SessionsParts,
  timers: Timers,
  harnesses: () => ReadonlyMap<string, AgentHarnessInfo>,
): SidebarView {
  const host = element('div', 'session-side-host');
  host.style.display = 'contents';
  // Whether `session`'s row is the cursor's while the list holds the keys, and
  // the actions it prompts then: the fold action first on a row with nested
  // rows, then the favorite ones on a favorite project's row, none on a row
  // that is not the cursor's.
  const promptOf = (
    cursor: SidebarCursor,
    session: SessionRow,
    isFavorite: boolean,
    fold: RowNest['fold'],
  ): { isPrompted: boolean; prompt: readonly PromptActionInput[] } => {
    const isPrompted = cursor.hasKeys && session.sessionId === cursor.sessionId;
    if (!isPrompted) {
      return { isPrompted, prompt: [] };
    }
    const rowActions = isFavorite ? FAVORITE_ROW_ACTIONS : OTHER_ROW_ACTIONS;
    if (fold === null) {
      return { isPrompted, prompt: rowActions };
    }
    const foldAction = fold === 'folded' ? UNFOLD_ACTION : FOLD_ACTION;
    return { isPrompted, prompt: [foldAction, ...rowActions] };
  };
  const drawPane = (): DrawnPart<DrawnSideBar> => {
    host.replaceChildren();
    const drawn = parts.sideBar(host);
    drawn.built.sessionEdge?.classList.add('is-no-target');
    // The cursor's card draws the focus ring, so the rows box draws none.
    drawn.built.rows.style.outline = 'none';
    return drawn;
  };
  let pane = drawPane();
  let rows: DrawnPart<DrawnRow>[] = [];
  let groups: DrawnPart<DrawnGroup>[] = [];
  let sections: DrawnPart<SectionPane>[] = [];
  let shownFavorites: string[] = [];
  // The row last scrolled into view while the list held the keys, null while
  // it does not or since the pane was drawn again.
  let scrolledTo: string | null = null;
  // The selected session whose row was last scrolled into view, undefined
  // since the pane was drawn, so its first draw shows the selected row.
  let scrolledToSelected: string | null | undefined = undefined;
  // The draw a running drag holds back, the last asked for.
  let heldDraw: (() => void) | null = null;
  // The tick that sets `is-reordering`: a `dragstart` that changes layout can
  // cancel its drag in Chromium.
  let reorderingTimer: number | null = null;

  const drawHeld = () => {
    const draw = heldDraw;
    heldDraw = null;
    draw?.();
  };

  const dragReorder = createDragReorder({
    dropped: (drop) => events.dropped(drop, shownFavorites),
    started() {
      reorderingTimer = timers.set(() => {
        reorderingTimer = null;
        pane.built.rows.classList.add('is-reordering');
      }, 0);
    },
    ended() {
      if (reorderingTimer !== null) {
        timers.clear(reorderingTimer);
        reorderingTimer = null;
      }
      pane.built.rows.classList.remove('is-reordering');
      drawHeld();
    },
  });
  // Each section with `reorderTopRows`'s own drag, so its rows drop only
  // among its own top rows, and its top rows' ids as drawn.
  const sectionDrags = new Map<string, DragReorder>();
  let shownTopRows = new Map<string, string[]>();
  const sectionDragOf = (sectionId: string): DragReorder => {
    const known = sectionDrags.get(sectionId);
    if (known !== undefined) {
      return known;
    }
    const drag = createDragReorder({
      dropped: (drop) =>
        events.dropped(drop, shownTopRows.get(sectionId) ?? []),
      started: () => undefined,
      ended: drawHeld,
    });
    sectionDrags.set(sectionId, drag);
    return drag;
  };
  const isDragging = () =>
    dragReorder.isDragging() ||
    [...sectionDrags.values()].some((drag) => drag.isDragging());

  const disposeRows = () => {
    const drawns = [...rows, ...groups, ...sections];
    rows = [];
    groups = [];
    sections = [];
    shownTopRows = new Map();
    dragReorder.clear();
    for (const drag of sectionDrags.values()) {
      drag.clear();
    }
    callEach(drawns, (drawn) => drawn.dispose());
  };

  const drawGroup = (
    parent: HTMLElement,
    kind: SectionKind,
    group: SidebarGroup<SessionRow>,
    selectedSessionId: string | null,
    rowStateOf: (row: SessionRow) => RowState,
    cursor: SidebarCursor,
  ) => {
    const { project, isFavorite } = group;
    const drawn = parts.group(parent, {
      project,
      count: group.rows.length,
      isFavorite,
    });
    groups.push(drawn);
    drawn.built.header.title = project;
    drawn.built.favoriteToggle?.addEventListener('click', () =>
      events.toggleFavorite(project),
    );
    dragReorder.item(drawn.built.element, drawn.built.header, project, kind);
    keepFocusOnPress(drawn.built.header);
    for (const session of group.rows) {
      rows.push(
        drawRow(
          parts,
          drawn.built.rows,
          session,
          session.sessionId === selectedSessionId,
          rowStateOf(session),
          null,
          GROUP_ROW_NEST,
          null,
          false,
          false,
          [],
          events,
          promptOf(cursor, session, isFavorite, null),
          harnesses,
        ),
      );
    }
  };

  const drawSection = (
    kind: SectionKind,
    sectionGroups: readonly SidebarGroup<SessionRow>[],
    selectedSessionId: string | null,
    rowStateOf: (row: SessionRow) => RowState,
    cursor: SidebarCursor,
  ) => {
    const drawn = parts.section(
      pane.built.rows,
      {
        kind,
        id: kind,
        ...SECTION_TEXT[kind],
        isEmpty: sectionGroups.length === 0,
        placement: null,
      },
      null,
    );
    sections.push(drawn);
    dragReorder.zone(drawn.built.groups, kind, {
      ordered: kind === 'favorites',
    });
    for (const group of sectionGroups) {
      drawGroup(
        drawn.built.groups,
        kind,
        group,
        selectedSessionId,
        rowStateOf,
        cursor,
      );
    }
  };

  // A registered section: its drawn rows straight in its box, each with its
  // nest; with `reorderTopRows` its box is its drag's zone and each top row an
  // item, its nested rows following it.
  const drawPluginSection = (
    claimed: ClaimedSection<SessionRow, SidebarSection>,
    selectedSessionId: string | null,
    rowStateOf: (row: SessionRow) => RowState,
    cursor: SidebarCursor,
  ) => {
    const { section, nests } = claimed;
    const drawn = parts.section(
      pane.built.rows,
      {
        kind: 'plugin',
        id: section.id,
        label: section.label,
        dropHint: '',
        isEmpty: false,
        placement: section.placement ?? 'end',
      },
      section.header ?? null,
    );
    sections.push(drawn);
    const isReorderable = section.reorderTopRows === true;
    // Each top row as drawn, with the nested rows drawn under it.
    const topRows: {
      sessionId: string;
      element: HTMLElement;
      followers: HTMLElement[];
    }[] = [];
    for (const session of drawnSectionRows(claimed)) {
      const nest = nests.get(session.sessionId) ?? GROUP_ROW_NEST;
      // A folded row's nested rows, which the brief builds list in its place.
      const folded =
        nest.fold === 'folded'
          ? claimed.rows
              .filter(
                (row) =>
                  nests.get(row.sessionId)?.parentId === session.sessionId,
              )
              .map((row) => row.sessionId)
          : [];
      const drawnRow = drawRow(
        parts,
        drawn.built.groups,
        session,
        session.sessionId === selectedSessionId,
        rowStateOf(session),
        section.id,
        nest,
        nest.depth > 0 ? (section.nestedLine ?? null) : null,
        nest.depth === 0 && section.briefTopRows === true,
        nest.depth === 0 && isReorderable,
        folded,
        events,
        promptOf(
          cursor,
          session,
          shownFavorites.includes(session.project),
          nest.fold,
        ),
        harnesses,
      );
      rows.push(drawnRow);
      if (nest.depth === 0) {
        topRows.push({
          sessionId: session.sessionId,
          element: drawnRow.built.element,
          followers: [],
        });
      } else {
        topRows.at(-1)?.followers.push(drawnRow.built.element);
      }
    }
    if (!isReorderable) {
      return;
    }
    const drag = sectionDragOf(section.id);
    drag.zone(drawn.built.groups, section.id, { ordered: true });
    for (const top of topRows) {
      drag.item(
        top.element,
        top.element,
        top.sessionId,
        section.id,
        top.followers,
      );
    }
    shownTopRows.set(
      section.id,
      topRows.map((top) => top.sessionId),
    );
  };

  return {
    element: host,
    redrawPane() {
      heldDraw = null;
      scrolledTo = null;
      scrolledToSelected = undefined;
      disposeRows();
      pane.dispose();
      pane = drawPane();
    },
    dispose() {
      heldDraw = null;
      callEach<() => void>([disposeRows, () => pane.dispose()], (step) =>
        step(),
      );
    },
    focus: () => pane.built.rows.focus(),
    render(state, nextSections, rowStateOf, skip, cursor) {
      const draw = () => {
        const selectedSessionId = state?.selectedSessionId ?? null;
        pane.built.sessionEdge?.classList.toggle(
          'is-no-target',
          state === null ||
            !hasOtherSession({ ...state, rows: drawnRows(nextSections) }, skip),
        );
        disposeRows();
        const list = pane.built.rows;
        list.replaceChildren();
        list.classList.toggle(
          'has-favorites',
          nextSections.favorites.length > 0,
        );
        shownFavorites = nextSections.favorites.map((group) => group.project);
        for (const claimed of nextSections.top) {
          drawPluginSection(claimed, selectedSessionId, rowStateOf, cursor);
        }
        drawSection(
          'favorites',
          nextSections.favorites,
          selectedSessionId,
          rowStateOf,
          cursor,
        );
        drawSection(
          'recent',
          nextSections.recent,
          selectedSessionId,
          rowStateOf,
          cursor,
        );
        for (const claimed of nextSections.plugins) {
          drawPluginSection(claimed, selectedSessionId, rowStateOf, cursor);
        }
        if (selectedSessionId !== scrolledToSelected) {
          rows
            .find((row) => row.built.element.classList.contains('is-selected'))
            ?.built.element.scrollIntoView({ block: 'nearest' });
        }
        scrolledToSelected = selectedSessionId;
        if (cursor.hasKeys && cursor.sessionId !== scrolledTo) {
          rows
            .find((row) => row.built.element.classList.contains('is-cursor'))
            ?.built.element.scrollIntoView({ block: 'nearest' });
        }
        scrolledTo = cursor.hasKeys ? cursor.sessionId : null;
      };
      if (cursor.hasKeys) {
        pane.built.rows.tabIndex = -1;
      } else {
        pane.built.rows.removeAttribute('tabindex');
      }
      if (isDragging()) {
        heldDraw = draw;
        return;
      }
      draw();
    },
  };
}

// A session's activity as the sessions layout reads it; null for none.
export function activityInput(
  activity: RowActivity | null,
): ActivityInput | null {
  return activity === null
    ? null
    : {
        word: activity.word,
        tone: activity.tone,
        emphasis: activity.emphasis ?? null,
      };
}

// A session's harness as a row names it: the label in `harnesses`, nothing when
// the relay did not say.
export function harnessInput(
  harnesses: ReadonlyMap<string, AgentHarnessInfo>,
  harness: string | null,
): string {
  return harness === null ? '' : harnessLabel(harnesses, harness);
}

// A project group's row: a top row with no nested rows.
const GROUP_ROW_NEST: RowNest = { depth: 0, parentId: null, fold: null };

function drawRow(
  parts: SessionsParts,
  list: HTMLElement,
  session: SessionRow,
  isSelected: boolean,
  { title, activity, tags, partTooltips, onScreen }: RowState,
  section: string | null,
  { depth, fold }: RowNest,
  line: SessionPart | null,
  brief: boolean,
  reorderable: boolean,
  folded: readonly string[],
  events: Pick<SidebarEvents, 'activate' | 'toggleFold'>,
  {
    isPrompted,
    prompt,
  }: { isPrompted: boolean; prompt: readonly PromptActionInput[] },
  harnesses: () => ReadonlyMap<string, AgentHarnessInfo>,
): DrawnPart<DrawnRow> {
  const drawn = parts.row(
    list,
    {
      sessionId: session.sessionId,
      title,
      label: session.label,
      harness: harnessInput(harnesses(), session.harness),
      marked: session.marked && !isSelected,
      activity: activityInput(activity),
      needsYou: rowNeedsYou(activity, session.marked && !isSelected),
      onScreen,
      section,
      depth,
      fold,
      tags,
      isPrompted,
      prompt,
      slim: line !== null,
      brief,
      reorderable,
    },
    line,
    folded,
  );
  drawn.built.element.classList.toggle('is-cursor', isPrompted);
  const entry = drawn.built.element;
  rowAction(entry, () => events.activate(session.sessionId));
  const { foldToggle } = drawn.built;
  if (foldToggle !== null) {
    foldToggle.addEventListener('mousedown', (event) => event.preventDefault());
    foldToggle.addEventListener('click', (event) => {
      event.stopPropagation();
      events.toggleFold(session.sessionId);
    });
  }
  const setTooltip = () => {
    entry.title = [
      title,
      session.label,
      activity?.word ?? null,
      ...partTooltips(),
    ]
      .filter((part) => part !== null)
      .join(' · ');
  };
  setTooltip();
  entry.addEventListener('pointerenter', setTooltip);
  entry.classList.toggle('is-selected', isSelected);
  if (isSelected) {
    entry.setAttribute('aria-current', 'true');
  }
  return drawn;
}
