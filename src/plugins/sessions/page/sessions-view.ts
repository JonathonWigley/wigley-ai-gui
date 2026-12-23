import type { AgentHarnessInfo } from '../../../contracts/agent';
import type { Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import {
  PANE_DIRECTIONS,
  type OuterPanes,
  type PaneDirection,
} from '../../../contracts/panes';
import type { PluginLog } from '../../../contracts/log';
import type { KeyHints, ShownLayouts } from '../../../contracts/plugin';
import type { KeyedSlotWriter, SlotWriter } from '../../../contracts/state';
import type { UiState } from '../../../contracts/ui-state';
import { callEach } from '../../../shared/call-each';
import { errorText } from '../../../shared/error-text';
import type { PartStore } from '../../../shared/page/contributed-parts';
import { element } from '../../../shared/page/dom';
import {
  leafIds,
  type PaneTree,
  paneToward,
  type SplitAxis,
} from '../../../shared/page/pane-tree/pane-tree';
import { createPaneTreeView } from '../../../shared/page/pane-tree/pane-tree-view';
import { createSessionTags } from '../../../shared/page/session-tags';
import {
  type RowActivity,
  type RowActivitySource,
  type RowTag,
  type SessionPart,
  type SessionPopupView,
  type SessionRow,
  type SessionsPlace,
  type SessionsState,
  type SidebarSection,
} from '../contract';
import type { Layout, PickerItemInput } from '../layouts/layout';
import { shownTitle, titleLimit } from '../session-title';
import {
  createSessionsParts,
  type SessionsParts,
  type SessionsPartsDeps,
} from './layout/sessions-parts';
import { type PaneSessions, shownElsewhere } from './pane-sessions';
import { PREVIEW_STATE, previewRowState, previewSections } from './preview';
import type { ProjectFavorites } from './project-favorites';
import type { SectionOrders } from './section-order';
import { createRowActivities } from './row-activities';
import type { RowFolds } from './row-folds';
import type { SessionRecency } from './session-recency';
import {
  mountSessionTabsView,
  type SessionTabsView,
} from './session-tabs-view';
import {
  cursorAfterDraw,
  type CursorMove,
  drawnRows,
  foldedParentOf,
  movedCursor,
  onlySection,
  type RowNest,
  type SidebarSections,
  sidebarSections,
} from './sidebar-order';
import {
  activityInput,
  harnessInput,
  mountSidebarView,
  type RowState,
} from './sidebar-view';
import { rowChanges, stepSession } from './tabs';

// `activate` runs on a row click and `runFavorite` on a star's click, neither
// while the preview shows; `runFoldRowAt` runs on a fold chevron's click,
// except while the preview shows; `selectTab` runs on a tab's click; `isModeShown`
// reads whether Sessions mode shows; `tabsChanged` runs after any change to a
// session's tabs or their selection, or to its popups; `popupOpenedFromBar`
// runs after a click on a hidden popup's bar entry opened it; `keys` draws the
// session, tab and pane
// prompts; `timers` runs a pane divider's prompt linger; `panesChanged` runs
// after the pane tree or a pane's session changed, and `paneFocused` after
// focus moved to another pane, a press's release or outer pane key included,
// `panePressed` with the pane's slot after `paneFocused` when a release
// moved it, and `paneKeyFocused` after `paneFocused` when an outer pane key
// moved it; `cursorMoved` runs with the list cursor's new row (null for none)
// when a side bar draw moved the cursor off a row that left, or a row click
// moved it while the list holds the keys;
// `rowParts` are the parts each row draws, and adding or removing one draws
// the rows again; `barParts` are the parts each tab bar draws, and adding or
// removing one draws the tab bars again; `sections` are the side bar sections
// other plugins registered, and adding or removing one draws the side bar
// again; `claimed` holds the rows main's post-close selection skips at the
// last draw of main's rows;
// `titleMaxLength` reads the setting
// each row draw cuts a first-message title to; `recency` and `favorites` order
// the side bar's rows, `folds` holds the rows the user folded, and
// `sectionOrders` the user's order of each reordering section's top rows;
// `uiState` holds the one drawer height; `drawerLeft`
// hands the keys from a session's drawer holding focus to the focused pane's
// selected tab; the rest is what the sessions layout's kits read.
export interface SessionsViewDeps extends Omit<
  SessionsPartsDeps,
  'keys' | 'rowParts' | 'barParts'
> {
  activate(sessionId: string): void;
  runFavorite(project: string): void;
  runFoldRowAt(sessionId: string): void;
  selectTab(sessionId: string, tabId: string): void;
  isModeShown(): boolean;
  tabsChanged(): void;
  popupOpenedFromBar(sessionId: string, popup: SessionPopupView): void;
  keys: Pick<KeyHints, 'anchor' | 'keysFor'>;
  timers: Timers;
  panesChanged(): void;
  paneFocused(paneId: string): void;
  panePressed(pane: HTMLElement): void;
  paneKeyFocused(): void;
  cursorMoved(row: SessionRow | null): void;
  rowParts: PartStore<SessionPart>;
  barParts: PartStore<SessionPart>;
  sections: PartStore<SidebarSection>;
  titleMaxLength(): number;
  recency: SessionRecency;
  favorites: ProjectFavorites;
  folds: RowFolds;
  sectionOrders: SectionOrders;
  uiState: UiState;
  drawerLeft(): void;
  // Writes `sessionsActivitySlot`, which holds the rows' activities.
  activities: KeyedSlotWriter<RowActivitySource[]>;
  // Holds `sessionsPlaceSlot`, each session's place.
  places: KeyedSlotWriter<SessionsPlace>;
  // Holds `sessionsClaimedSlot`: each draw of main's rows writes the rows main's
  // post-close selection skips, as `SessionsView.showOnly` says, when they
  // differ from the value it holds.
  claimed: SlotWriter<readonly string[]>;
  // Each registered harness's info by id, which a row's harness label reads.
  harnesses(): ReadonlyMap<string, AgentHarnessInfo>;
}

// The Sessions list: the side bar's rows as a keyboard pane, its cursor a
// session row apart from the selected one. `enter` gives the list the keys,
// the cursor on the selected row, else on its folded parent when a fold hides
// it, else on the first drawn row, the rows box
// focused, and returns the cursor's row; `leave` takes the cursor's ring and
// prompt off, the cursor reading the selected row again, and returns whether
// the list held the keys;
// `move` steps the cursor in drawn order (`movedCursor`) and returns its row;
// `cursorSessionId` reads the cursor's session, the selected one while the
// list does not hold the keys; `refocus` focuses the rows box again while the
// list holds the keys. Rows are null for none, and walk the preview's sample
// while it shows.
export interface SessionList {
  enter(): SessionRow | null;
  leave(): boolean;
  holdsKeys(): boolean;
  move(move: CursorMove): SessionRow | null;
  cursorSessionId(): string | null;
  refocus(): void;
}

// The chat panes and the session each shows. Each change draws the panes and
// the side bar again: the side bar's selected row is the focused pane's
// session, and a row shown in another pane carries its on-screen mark.
export interface SessionPanes {
  tree(): PaneTree;
  sessions(): PaneSessions;
  focusedPaneId(): string;
  // The pane whose slot, which holds its tab area, holds `node`; null when
  // no pane's does.
  paneHolding(node: Node | null): string | null;
  // The focused pane's session; null for an empty pane.
  focusedSessionId(): string | null;
  // Shows `sessionId` in pane `paneId`, null emptying it; the frame it showed
  // waits in the holder.
  load(paneId: string, sessionId: string | null): void;
  focus(paneId: string): void;
  // Splits the focused pane, the new pane empty and focused; returns its id,
  // or null when the pane is too small to split.
  split(axis: SplitAxis): string | null;
  // Closes pane `paneId`; false for the last pane.
  close(paneId: string): boolean;
  // Swaps the focused pane with the pane toward `direction`, each keeping its
  // session; false at the edge.
  swap(direction: PaneDirection): boolean;
  // Draws `tree`, each leaf showing its session in `sessions` (none when left
  // out); runs no `paneFocused`.
  restore(tree: PaneTree, sessions: PaneSessions): void;
  // The pane tree's outer panes, with the focused pane's session's drawer
  // first: Alt+j and Alt+k move focus into and out of it, and the resize keys
  // move its divider while it holds focus.
  outer: OuterPanes;
}

// `element` is the mode's root, the chat panes; `sideBar` is the mode's side
// bar, the session list's header over its rows; `list` is that list as a
// keyboard pane.
// `setLayouts` draws the side bar, panes and tab bars again with `shown`, then
// the rows, tabs and text from the state the view holds. `showPreview(true)`
// swaps the side bar's rows for the preview sample, whose selection a row
// click or `stepPreview` moves without activating anything; `false` draws the
// real rows again. `setActivity` sets a source's activity for a session, as
// `SessionsPageExports.setActivity` says, drawing the side bar again only when
// the row's shown activity changed; `render` drops the activities of the rows
// that left, their tags and their folds, and hands the rows' changes to
// recency. `setRowTag` sets a source's tag on a session's row, as
// `SessionsPageExports.setRowTag` says, drawing the side bar again only when
// the row's tags changed; `orderRowTags` places sources as
// `SessionsPageExports.orderRowTags` says, drawing it again when that moved
// any. `redrawRows` draws the side
// bar's rows again, for a changed title length. `orderedRows` lists main's rows
// the side bar draws, in its order, the preview's sample never among them, and
// the focused pane's session at its place in its section while a fold hides it.
// `toggleFold` folds or unfolds a row with nested rows and does nothing on any
// other row; `listFold` does the same on a row with nested rows, folds a nested
// row's parent, and logs `<label> has no nested rows` on any other row. A fold
// logs `folded <label>` or `unfolded <label>`; one that hides the list
// cursor's row moves the cursor to the folded row; one that hides the focused
// pane's session leaves the pane on it. While the preview shows,
// each logs `fold ignored: the layout preview shows` and does nothing.
// `showOnly` holds the side bar to one registered section, as
// `SessionsPageExports.showOnly` says: while held, the list and `orderedRows`
// walk that section's rows, and `claimed` holds main's rows the side bar does
// not draw, in state order; with none held it holds the rows the sections
// claim, in drawn order. The preview still draws over it while it shows.
// `toggleFavorite` and `moveFavorite` change the user's favorites, draw the
// side bar again and log the outcome; a drop does the same, and a star's click
// runs `runFavorite`.
// The preview never changes the favorites: while it shows, a star and a drop do
// nothing, and the two methods log `projects ignored` and do nothing. `parts`
// draws through the sessions layout the view's `setLayouts` sets, for the
// mode's dialogs and the split picker's rows. `pickerItem` reads a session's
// split picker item: what its side-bar row shows now. `dispose` stops following
// the row, bar and section parts, ends a side bar drag and drops its rows, stops
// the pane tree watching its size and pointer and drops every frame.
export interface SessionsView {
  element: HTMLElement;
  sideBar: HTMLElement;
  parts: Pick<SessionsParts, 'renameDialog' | 'pickerRow' | 'dialogFrame'>;
  pickerItem(row: SessionRow): PickerItemInput;
  tabs: SessionTabsView;
  panes: SessionPanes;
  list: SessionList;
  render(state: SessionsState): void;
  setLayouts(shown: ShownLayouts<Layout>): void;
  showPreview(isShown: boolean): void;
  isPreviewShown(): boolean;
  stepPreview(by: 1 | -1): void;
  setActivity(
    sessionId: string,
    sourceId: string,
    activity: RowActivity | null,
  ): void;
  setRowTag(sessionId: string, sourceId: string, tag: RowTag | null): void;
  orderRowTags(sourceIds: readonly string[]): void;
  redrawRows(): void;
  dispose(): void;
  orderedRows(): SessionRow[];
  showOnly(sectionId: string): Disposable;
  toggleFavorite(project: string): void;
  moveFavorite(project: string, by: 1 | -1): void;
  toggleFold(sessionId: string): void;
  listFold(sessionId: string): void;
}

// Sessions mode's two parts: the side bar of session rows, which the shell
// draws in its side bar, and the root holding the chat panes. Each row's
// tooltip ends with its row parts' tooltips, and the list cursor's row ends in
// the cursor prompt. Both draw with `default` until the first `setLayouts`.
export function mountSessionsView(deps: SessionsViewDeps): SessionsView {
  const root = element('div', 'sessions');
  const parts = createSessionsParts(deps);
  // The preview sample while it shows, else null.
  let preview: SessionsState | null = null;
  const { favorites, recency, sectionOrders } = deps;

  const toggleFavorite = (project: string) => {
    const isFavorite = favorites.toggle(project);
    drawSidebar();
    deps.log(`${isFavorite ? 'favorited' : 'unfavorited'} ${project}`);
  };

  // Whether the preview shows, logging that a project key did nothing.
  const isKeyIgnoredByPreview = () => {
    if (preview === null) {
      return false;
    }
    deps.log('projects ignored: the layout preview shows');
    return true;
  };

  const sidebar = mountSidebarView(
    {
      activate(sessionId) {
        if (cursor.hasKeys && cursor.sessionId !== sessionId) {
          cursor = { sessionId, hasKeys: true };
          drawSidebar();
          deps.cursorMoved(drawnRowOf(sessionId));
        }
        if (preview === null) {
          deps.activate(sessionId);
          return;
        }
        preview = { ...preview, selectedSessionId: sessionId };
        drawSidebar();
      },
      toggleFavorite(project) {
        if (preview === null) {
          deps.runFavorite(project);
        }
      },
      toggleFold(sessionId) {
        if (preview === null) {
          deps.runFoldRowAt(sessionId);
        }
      },
      dropped({ key, zone, index }, shown) {
        if (preview !== null) {
          return;
        }
        if (zone === 'favorites') {
          favorites.place(key, index, shown);
          drawSidebar();
          deps.log(`moved ${key} to favorites ${index}`);
        } else if (zone === 'recent') {
          if (favorites.isFavorite(key)) {
            favorites.remove(key);
            drawSidebar();
            deps.log(`unfavorited ${key}`);
          }
        } else {
          sectionOrders.place(zone, key, index, shown);
          drawSidebar();
          deps.log(
            `moved ${stateRowOf(key)?.label ?? key} to ${zone} ${index}`,
          );
        }
      },
    },
    parts,
    deps.timers,
    deps.harnesses,
  );
  let state: SessionsState | null = null;
  // The list cursor while the list holds the keys; out of the list it has no
  // row, and `cursorSessionId` reads the selected row.
  let cursor: { sessionId: string | null; hasKeys: boolean } = {
    sessionId: null,
    hasKeys: false,
  };
  // The session ids the last side bar draw drew, in order.
  let drawnOrder: string[] = [];
  const activities = createRowActivities(deps.activities);
  const rowTags = createSessionTags();
  const assigned = new Map<string, string | null>();
  let paneCount = 1;

  // The `showOnly` holders, the latest last: the last one decides.
  const holders: { sectionId: string }[] = [];

  // Main's rows in sections, `registered` the only sections that claim.
  const sectionsOf = (registered: readonly SidebarSection[]) => {
    const rows = state?.rows ?? [];
    return sidebarSections(
      rows,
      favorites.list(),
      recency.stampsOf(rows),
      recency.projectStamps(),
      registered,
      deps.folds.folded(),
      sectionOrders.orderOf,
    );
  };

  // The real rows' order with every registered section, each section's
  // `claims` and `parentOf` guarded so one that throws claims nothing or names
  // no parent and logs once per call.
  const allSections = () =>
    sectionsOf(guardedSections(deps.sections.parts(), deps.log));

  // The real rows' order as the side bar shows them: every section while no
  // holder is held, else only the top holder's section, which alone claims.
  const shownSections = () => {
    const held = holders.at(-1);
    if (held === undefined) {
      return allSections();
    }
    const registered = guardedSections(
      deps.sections.parts().filter((section) => section.id === held.sectionId),
      deps.log,
    );
    return onlySection(sectionsOf(registered), registered, held.sectionId);
  };

  // Each row part's tooltip for the session, in part order; a part that
  // throws is logged and adds nothing.
  const partTooltips = (sessionId: string): string[] =>
    deps.rowParts.parts().flatMap((part) => {
      try {
        return part.tooltip?.(sessionId) ?? [];
      } catch (error) {
        deps.log(`row part ${part.id} tooltip failed: ${errorText(error)}`);
        return [];
      }
    });

  // What the side bar draws now: the preview's sample while it shows, else
  // main's rows with the focused pane's session selected.
  const sidebarDraw = (): {
    state: SessionsState | null;
    sections: SidebarSections<SessionRow, SidebarSection>;
    rowStateOf: (row: SessionRow) => RowState;
    skip: ReadonlySet<string>;
  } => {
    const titleMax = titleLimit(deps.titleMaxLength());
    if (preview !== null) {
      return {
        state: preview,
        sections: previewSections(preview),
        rowStateOf: (row) => previewRowState(row, titleMax),
        skip: new Set(),
      };
    }
    const tree = treeView.tree();
    const elsewhere = shownElsewhere(assigned, tree.focusedId);
    return {
      state:
        state === null
          ? null
          : {
              ...state,
              selectedSessionId: assigned.get(tree.focusedId) ?? null,
            },
      sections: shownSections(),
      rowStateOf: (row) => ({
        title: shownTitle(row.titles, titleMax),
        activity: activities.top(row.sessionId),
        tags: rowTags.tagsOf(row.sessionId),
        partTooltips: () => partTooltips(row.sessionId),
        onScreen: elsewhere.has(row.sessionId),
      }),
      skip: elsewhere,
    };
  };

  // The row the side bar draws for `sessionId`, null for none.
  const drawnRowOf = (sessionId: string | null) =>
    drawnRows(sidebarDraw().sections).find(
      (row) => row.sessionId === sessionId,
    ) ?? null;

  // The rows main's post-close selection skips: with no holder, the rows the
  // sections claim, in draw order; while one is held, main's rows `sections`
  // does not draw, in state order.
  const claimedIds = (
    sections: SidebarSections<SessionRow, SidebarSection>,
  ): string[] => {
    if (holders.length === 0) {
      return [...sections.top, ...sections.plugins].flatMap((claimed) =>
        claimed.rows.map((row) => row.sessionId),
      );
    }
    const drawn = new Set(drawnRows(sections).map((row) => row.sessionId));
    return (state?.rows ?? [])
      .map((row) => row.sessionId)
      .filter((sessionId) => !drawn.has(sessionId));
  };

  // Writes `claimedIds`, unless `claimed` already holds that list.
  const publishClaimed = (
    sections: SidebarSections<SessionRow, SidebarSection>,
  ) => {
    const ids = claimedIds(sections);
    const held = deps.claimed.get() ?? [];
    const isHeld =
      ids.length === held.length &&
      ids.every((sessionId, index) => sessionId === held[index]);
    if (!isHeld) {
      deps.claimed.set(ids);
    }
  };

  // Draws the side bar, publishing the rows main's post-close selection skips
  // unless the preview shows; while the list holds the keys, a cursor whose row left
  // moves by `cursorAfterDraw` and reports its new row.
  const drawSidebar = () => {
    const drawn = sidebarDraw();
    if (preview === null) {
      publishClaimed(drawn.sections);
    }
    const rows = drawnRows(drawn.sections);
    const order = rows.map((row) => row.sessionId);
    let movedTo: SessionRow | null | undefined;
    if (cursor.hasKeys) {
      const next = cursorAfterDraw(drawnOrder, order, cursor.sessionId);
      if (next !== cursor.sessionId) {
        cursor = { sessionId: next, hasKeys: true };
        movedTo = rows.find((row) => row.sessionId === next) ?? null;
      }
    }
    drawnOrder = order;
    sidebar.render(
      drawn.state,
      drawn.sections,
      drawn.rowStateOf,
      drawn.skip,
      cursor,
    );
    if (movedTo !== undefined) {
      deps.cursorMoved(movedTo);
    }
  };

  // The nest of main's row `sessionId` in a shown section; null for a row no
  // shown section holds.
  const nestOf = (sessionId: string): RowNest | null => {
    const sections = shownSections();
    for (const claimed of [...sections.top, ...sections.plugins]) {
      const nest = claimed.nests.get(sessionId);
      if (nest !== undefined) {
        return nest;
      }
    }
    return null;
  };

  // Main's row `sessionId`, null for none.
  const stateRowOf = (sessionId: string) =>
    state?.rows.find((row) => row.sessionId === sessionId) ?? null;

  // Whether the preview shows, logging that a fold did nothing.
  const isFoldIgnoredByPreview = () => {
    if (preview === null) {
      return false;
    }
    deps.log('fold ignored: the layout preview shows');
    return true;
  };

  // Folds or unfolds `sessionId`, a row with nested rows. A fold that hides
  // the cursor's row moves the cursor to it. One that hides the focused pane's
  // session leaves the pane on it: the row stays in the step order.
  const toggleFold = (sessionId: string) => {
    const isFolded = deps.folds.toggle(sessionId);
    const isHiddenByThisFold = (id: string | null) =>
      isFolded && id !== null && nestOf(id)?.parentId === sessionId;
    const hidesCursor = cursor.hasKeys && isHiddenByThisFold(cursor.sessionId);
    if (hidesCursor) {
      cursor = { sessionId, hasKeys: true };
    }
    drawSidebar();
    const row = stateRowOf(sessionId);
    deps.log(`${isFolded ? 'folded' : 'unfolded'} ${row?.label ?? sessionId}`);
    if (hidesCursor) {
      deps.cursorMoved(drawnRowOf(sessionId));
    }
  };

  const list: SessionList = {
    enter() {
      const drawn = sidebarDraw();
      const rows = drawnRows(drawn.sections);
      const selectedId = drawn.state?.selectedSessionId ?? null;
      const hiddenBy =
        selectedId === null ? null : foldedParentOf(drawn.sections, selectedId);
      const entry =
        rows.find((row) => row.sessionId === selectedId) ??
        rows.find((row) => row.sessionId === hiddenBy) ??
        rows[0] ??
        null;
      cursor = { sessionId: entry?.sessionId ?? null, hasKeys: true };
      drawSidebar();
      sidebar.focus();
      return entry;
    },
    leave() {
      if (!cursor.hasKeys) {
        return false;
      }
      cursor = { sessionId: null, hasKeys: false };
      drawSidebar();
      return true;
    },
    holdsKeys: () => cursor.hasKeys,
    move(by) {
      const sessionId = movedCursor(drawnOrder, cursor.sessionId, by);
      cursor = { ...cursor, sessionId };
      drawSidebar();
      return drawnRowOf(sessionId);
    },
    cursorSessionId: () =>
      cursor.hasKeys
        ? cursor.sessionId
        : (sidebarDraw().state?.selectedSessionId ?? null),
    refocus() {
      if (cursor.hasKeys) {
        sidebar.focus();
      }
    },
  };

  const drawPanes = () => {
    const tree = treeView.tree();
    tabs.place(
      leafIds(tree).map((id) => ({
        id,
        slot: treeView.slot(id),
        sessionId: assigned.get(id) ?? null,
      })),
      tree.focusedId,
      PANE_DIRECTIONS.filter(
        (direction) => paneToward(tree, tree.focusedId, direction) !== null,
      ),
    );
    drawSidebar();
  };

  const tabs = mountSessionTabsView({
    isModeShown: deps.isModeShown,
    keys: deps.keys,
    parts,
    selectTab: deps.selectTab,
    places: deps.places,
    changed() {
      drawSidebar();
      deps.tabsChanged();
    },
    popupOpenedFromBar: deps.popupOpenedFromBar,
    uiState: deps.uiState,
    timers: deps.timers,
    log: deps.log,
    drawerLeft: deps.drawerLeft,
  });
  const treeView = createPaneTreeView({
    initialId: 'pane-1',
    anchor: (node, command) => deps.keys.anchor(node, command),
    timers: deps.timers,
    changed() {
      drawPanes();
      deps.panesChanged();
    },
    focused: (paneId) => deps.paneFocused(paneId),
    pressFocused: (paneId) => deps.panePressed(treeView.slot(paneId)),
    keyFocused: () => deps.paneKeyFocused(),
    leaving: (paneIds) => tabs.vacate(paneIds),
  });
  assigned.set('pane-1', null);
  root.append(treeView.element, tabs.holder);
  // Built once, so the core's outer panes stay this one object.
  const outer: OuterPanes = {
    focus: {
      move: (direction) =>
        tabs.moveDrawerFocus(direction) || treeView.outer.focus.move(direction),
    },
    resize: {
      nudge: (direction) =>
        tabs.nudgeDrawer(direction) || treeView.outer.resize.nudge(direction),
    },
  };

  // A pane id no leaf holds.
  const newPaneId = () => {
    const taken = new Set(leafIds(treeView.tree()));
    let id = `pane-${++paneCount}`;
    while (taken.has(id)) {
      id = `pane-${++paneCount}`;
    }
    return id;
  };

  const panes: SessionPanes = {
    tree: () => treeView.tree(),
    sessions: () => assigned,
    focusedPaneId: () => treeView.tree().focusedId,
    paneHolding: (node) => treeView.leafHolding(node),
    focusedSessionId: () => assigned.get(treeView.tree().focusedId) ?? null,
    load(paneId, sessionId) {
      assigned.set(paneId, sessionId);
      drawPanes();
      deps.panesChanged();
    },
    focus: (paneId) => treeView.focus(paneId),
    split(axis) {
      const id = newPaneId();
      assigned.set(id, null);
      if (!treeView.split(axis, id)) {
        assigned.delete(id);
        return null;
      }
      return id;
    },
    close(paneId) {
      if (leafIds(treeView.tree()).length < 2) {
        return false;
      }
      assigned.delete(paneId);
      return treeView.close(paneId);
    },
    swap: (direction) => treeView.swap(direction),
    restore(tree, sessions) {
      assigned.clear();
      for (const id of leafIds(tree)) {
        assigned.set(id, sessions.get(id) ?? null);
      }
      treeView.restore(tree);
      drawPanes();
      deps.panesChanged();
    },
    outer,
  };
  drawPanes();
  const partChanges = [
    deps.rowParts.onChanged(() => drawSidebar()),
    deps.sections.onChanged(() => drawSidebar()),
    deps.barParts.onChanged(() => tabs.redrawBars()),
  ];

  return {
    element: root,
    sideBar: sidebar.element,
    parts,
    pickerItem: (row) => ({
      kind: 'session',
      sessionId: row.sessionId,
      title: shownTitle(row.titles, titleLimit(deps.titleMaxLength())),
      label: row.label,
      project: row.project,
      harness: harnessInput(deps.harnesses(), row.harness),
      activity: activityInput(activities.top(row.sessionId)),
    }),
    tabs,
    panes,
    list,
    render(next) {
      const before = state?.rows ?? null;
      const { removed } = rowChanges(before ?? [], next.rows);
      for (const sessionId of removed) {
        activities.forget(sessionId);
        rowTags.forget(sessionId);
      }
      deps.folds.forget(removed);
      recency.rowsChanged(before, next.rows);
      state = next;
      drawSidebar();
      tabs.render(next);
    },
    setLayouts(shown) {
      parts.setLayouts(shown);
      sidebar.redrawPane();
      drawSidebar();
      list.refocus();
      tabs.redrawPane();
    },
    showPreview(isShown) {
      preview = isShown ? PREVIEW_STATE : null;
      drawSidebar();
    },
    isPreviewShown: () => preview !== null,
    stepPreview(by) {
      if (preview === null) {
        return;
      }
      const sessionId = stepSession(
        { ...preview, rows: drawnRows(previewSections(preview)) },
        by,
        new Set(),
      );
      if (sessionId !== null) {
        preview = { ...preview, selectedSessionId: sessionId };
        drawSidebar();
      }
    },
    setActivity(sessionId, sourceId, activity) {
      if (activities.set(sessionId, sourceId, activity)) {
        drawSidebar();
      }
    },
    setRowTag(sessionId, sourceId, tag) {
      if (rowTags.set(sessionId, sourceId, tag)) {
        drawSidebar();
      }
    },
    orderRowTags(sourceIds) {
      if (rowTags.order(sourceIds)) {
        drawSidebar();
      }
    },
    redrawRows: () => drawSidebar(),
    dispose() {
      callEach<() => void>(
        [
          ...partChanges.map((changes) => () => changes.dispose()),
          () => sidebar.dispose(),
          () => treeView.dispose(),
          () => tabs.dropAll(),
        ],
        (step) => step(),
      );
    },
    orderedRows: () => drawnRows(shownSections(), panes.focusedSessionId()),
    showOnly(sectionId) {
      const holder = { sectionId };
      holders.push(holder);
      deps.log(`side bar shows only ${sectionId}`);
      drawSidebar();
      return {
        dispose() {
          const index = holders.indexOf(holder);
          if (index === -1) {
            return;
          }
          const wasTop = index === holders.length - 1;
          holders.splice(index, 1);
          if (!wasTop) {
            return;
          }
          const next = holders.at(-1);
          deps.log(
            next === undefined
              ? 'side bar shows every section'
              : `side bar shows only ${next.sectionId}`,
          );
          drawSidebar();
        },
      };
    },
    toggleFavorite(project) {
      if (!isKeyIgnoredByPreview()) {
        toggleFavorite(project);
      }
    },
    moveFavorite(project, by) {
      if (isKeyIgnoredByPreview()) {
        return;
      }
      const direction = by === -1 ? 'up' : 'down';
      if (!favorites.isFavorite(project)) {
        deps.log(`${project} is not a favorite`);
        return;
      }
      const shown = allSections().favorites.map((group) => group.project);
      if (!favorites.move(project, by, shown)) {
        deps.log(`${project} cannot move ${direction}`);
        return;
      }
      drawSidebar();
      deps.log(`moved ${project} ${direction}`);
    },
    toggleFold(sessionId) {
      if (!isFoldIgnoredByPreview() && nestOf(sessionId)?.fold != null) {
        toggleFold(sessionId);
      }
    },
    listFold(sessionId) {
      if (isFoldIgnoredByPreview()) {
        return;
      }
      const nest = nestOf(sessionId);
      if (nest?.fold != null) {
        toggleFold(sessionId);
        return;
      }
      if (nest?.parentId != null) {
        toggleFold(nest.parentId);
        return;
      }
      deps.log(
        `${stateRowOf(sessionId)?.label ?? sessionId} has no nested rows`,
      );
    },
  };
}

// `sections` with each `claims` and `parentOf` wrapped: a throw counts as
// false or null for that row, and the first throw of each of the two per
// section is logged.
function guardedSections(
  sections: readonly SidebarSection[],
  log: PluginLog,
): SidebarSection[] {
  return sections.map((section) => {
    let hasLoggedClaims = false;
    let hasLoggedParentOf = false;
    return {
      ...section,
      claims(row) {
        try {
          return section.claims(row);
        } catch (error) {
          if (!hasLoggedClaims) {
            hasLoggedClaims = true;
            log(`section ${section.id} claims failed: ${errorText(error)}`);
          }
          return false;
        }
      },
      parentOf(row) {
        try {
          return section.parentOf?.(row) ?? null;
        } catch (error) {
          if (!hasLoggedParentOf) {
            hasLoggedParentOf = true;
            log(`section ${section.id} parentOf failed: ${errorText(error)}`);
          }
          return null;
        }
      },
    };
  });
}
