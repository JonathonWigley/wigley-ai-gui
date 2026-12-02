import type { ModeHandle } from '../../../contracts/plugin';
import {
  NEEDS_YOU_ACTIVITY,
  type RowActivity,
  type RowTag,
  type SessionRow,
  type SessionsState,
  type SessionTitles,
  type SidebarSection,
} from '../contract';
import { shownTitle } from '../session-title';
import { type SidebarSections, sidebarSections } from './sidebar-order';
import type { RowState } from './sidebar-view';

const NO_TITLES: SessionTitles = {
  user: null,
  agent: null,
  firstMessage: null,
};

// Each sample row's titles; a row left out has none.
export const PREVIEW_TITLES: Readonly<Record<string, SessionTitles>> = {
  'preview-2': { ...NO_TITLES, agent: 'Marketplace release notes' },
  'preview-4': { ...NO_TITLES, user: 'Scratchpad' },
  'preview-5': {
    ...NO_TITLES,
    firstMessage:
      'Look into why the docs index skips symlinked folders on Windows',
  },
  'preview-6': { ...NO_TITLES, user: 'Retro of Scratchpad' },
  'preview-7': { ...NO_TITLES, user: 'Release prep' },
  'preview-8': { ...NO_TITLES, user: 'Changelog draft' },
  'preview-9': { ...NO_TITLES, user: 'Version bump' },
  'preview-10': { ...NO_TITLES, user: 'Docs audit' },
  'preview-11': { ...NO_TITLES, user: 'Link check' },
};

// Each sample row's activity, null for none.
export const PREVIEW_ACTIVITIES: Readonly<Record<string, RowActivity | null>> =
  {
    'preview-1': null,
    'preview-2': { word: 'working', tone: 'running', rank: 20 },
    'preview-3': { word: 'error', tone: 'error', rank: 30 },
    'preview-4': NEEDS_YOU_ACTIVITY,
    'preview-5': { word: 'done', tone: 'success', rank: 10 },
    'preview-6': { word: 'working', tone: 'running', rank: 20 },
    'preview-7': null,
    'preview-8': { word: 'working', tone: 'running', rank: 20 },
    'preview-9': NEEDS_YOU_ACTIVITY,
  };

const LEAD_TAG: RowTag = { text: 'Lead', tone: 'accent-outline' };

// Each sample row's tags; a row left out has none.
export const PREVIEW_TAGS: Readonly<Record<string, readonly RowTag[]>> = {
  'preview-7': [LEAD_TAG],
  'preview-10': [LEAD_TAG],
};

function sampleRow(
  sessionId: string,
  label: string,
  project: string,
  harness: SessionRow['harness'],
  marked: boolean,
): SessionRow {
  return {
    sessionId,
    label,
    project,
    harness,
    marked,
    markToast: null,
    projectDir: null,
    hostSessionId: null,
    titles: PREVIEW_TITLES[sessionId] ?? NO_TITLES,
    profileDir: null,
    owner: null,
  };
}

// The side bar rows `Space z l s` shows in place of the real ones, with no
// agent: a selected row, marked and unmarked rows, each harness and none, a
// label long enough to end in an ellipsis, user, agent and first-message
// titles and rows with none, an activity of each tone the rows use, three
// projects, two of them holding two rows from different folders, a row the
// sample plugin section claims, and five rows the sample top section claims:
// two rows each with nested rows and a tag, one open and one folded, the
// nested rows drawn slim over a sample line.
export const PREVIEW_STATE: SessionsState = {
  rows: [
    sampleRow('preview-1', 'wigley-ai-gui', 'wigley-ai-gui', 'claude', false),
    sampleRow(
      'preview-2',
      'plugin-marketplace',
      'wigley-ai-gui',
      'codex',
      true,
    ),
    sampleRow(
      'preview-3',
      'new-games-prototypes',
      'new-games-prototypes',
      'claude',
      true,
    ),
    sampleRow('preview-4', 'scratch', 'wigley-agents', null, false),
    sampleRow(
      'preview-5',
      'a-session-label-long-enough-to-end-in-an-ellipsis-in-the-side-bar',
      'wigley-agents',
      'claude',
      false,
    ),
    sampleRow('preview-6', 'wigley-agents 2', 'wigley-agents', 'claude', false),
    sampleRow('preview-7', 'wigley-ai-gui 2', 'wigley-ai-gui', 'claude', false),
    sampleRow('preview-8', 'wigley-ai-gui 3', 'wigley-ai-gui', 'claude', false),
    sampleRow('preview-9', 'wigley-agents 3', 'wigley-agents', 'codex', false),
    sampleRow(
      'preview-10',
      'wigley-agents 4',
      'wigley-agents',
      'claude',
      false,
    ),
    sampleRow(
      'preview-11',
      'wigley-agents 5',
      'wigley-agents',
      'claude',
      false,
    ),
  ],
  selectedSessionId: 'preview-1',
};

// The sample's own favorites, never the user's.
const PREVIEW_FAVORITES: readonly string[] = ['wigley-ai-gui'];

// The sample's own plugin section, claiming one sample row.
const PREVIEW_SECTION: SidebarSection = {
  id: 'preview-section',
  label: 'Plugin',
  order: 0,
  claims: (row) => row.sessionId === 'preview-6',
};

// The parent each nested sample row of the top section draws under.
const PREVIEW_PARENTS: Readonly<Record<string, string>> = {
  'preview-8': 'preview-7',
  'preview-9': 'preview-7',
  'preview-11': 'preview-10',
};

const PREVIEW_TOP_IDS: ReadonlySet<string> = new Set([
  'preview-7',
  'preview-8',
  'preview-9',
  'preview-10',
  'preview-11',
]);

// The line under each nested sample row of the top section.
export const PREVIEW_NESTED_LINE =
  'wigley-ai-gui · Opus · High · 84k · 3m 05s · $0.42';

// The sample's own section placed at the top, nesting rows under two parents,
// which draw slim over the sample line.
const PREVIEW_TOP_SECTION: SidebarSection = {
  id: 'preview-top-section',
  label: 'Nested',
  order: 0,
  placement: 'top',
  claims: (row) => PREVIEW_TOP_IDS.has(row.sessionId),
  parentOf: (row) => PREVIEW_PARENTS[row.sessionId] ?? null,
  nestedLine: {
    id: 'preview-nested-line',
    build(parent) {
      parent.textContent = PREVIEW_NESTED_LINE;
      return {};
    },
  },
};

// The sample's own folded rows, never the user's.
const PREVIEW_FOLDED: ReadonlySet<string> = new Set(['preview-10']);

// The sample rows in the order the side bar draws them.
export function previewSections(
  preview: SessionsState,
): SidebarSections<SessionRow, SidebarSection> {
  return sidebarSections(
    preview.rows,
    PREVIEW_FAVORITES,
    new Map(),
    new Map(),
    [PREVIEW_SECTION, PREVIEW_TOP_SECTION],
    PREVIEW_FOLDED,
  );
}

// Each sample row's state at the title length `titleMax`: its shown title, its
// activity and its tags, no part tooltips, and never on screen, since no pane
// shows a sample session.
export function previewRowState(row: SessionRow, titleMax: number): RowState {
  return {
    title: shownTitle(row.titles, titleMax),
    activity: PREVIEW_ACTIVITIES[row.sessionId] ?? null,
    tags: PREVIEW_TAGS[row.sessionId] ?? [],
    partTooltips: () => [],
    onScreen: false,
  };
}

// The view the preview toggle swaps the side bar's rows in.
export interface PreviewView {
  isPreviewShown(): boolean;
  showPreview(isShown: boolean): void;
}

// `Space z l s`: shows the sample rows, opening the mode and its side bar, or
// puts the real rows back, closing the side bar again when the press that
// showed them opened it.
export function previewToggle(
  mode: Pick<ModeHandle, 'show' | 'sideBarShown' | 'toggleSideBar'>,
  view: PreviewView,
  log: (message: string) => void,
): () => void {
  let hasOpenedSideBar = false;
  return () => {
    if (view.isPreviewShown()) {
      view.showPreview(false);
      if (hasOpenedSideBar && mode.sideBarShown()) {
        mode.toggleSideBar();
      }
      hasOpenedSideBar = false;
      log('preview closed');
      return;
    }
    mode.show();
    hasOpenedSideBar = !mode.sideBarShown();
    if (hasOpenedSideBar) {
      mode.toggleSideBar();
    }
    view.showPreview(true);
    log('preview shown');
  };
}
