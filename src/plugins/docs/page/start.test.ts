import { afterEach, describe, expect, it, vi } from 'vitest';
import { coreModeSlot } from '../../../contracts/core-state';
import type { Registrations } from '../../../contracts/disposable';
import { fakeFuzzyMatcher } from '../../../shared/fake-fuzzy-matcher.test-support';
import { NO_FENCES } from '../../../shared/page/markdown-mount.test-support';
import {
  asFake,
  type FakeElement,
  findAll,
  type FocusFakeElement,
  installFocusFakeDom,
} from '../../../shared/page/test-dom';
import {
  dataEmitted,
  noCounts,
  startPagePart,
} from '../../../shared/plugin-part-harness.test-support';
import { createRegistrations } from '../../../shared/registrations';
import { sessionsRowsSlot } from '../../sessions/contract';
import { sessionRow } from '../../sessions/contract.test-support';
import {
  docsBindingSlot,
  type DocsEdits,
  type DocsPageExports,
  type DocsPlace,
  docsPlaceSlot,
  MACHINE_SOURCE_ID,
  NO_DOCS_BINDING,
  sessionSourceId,
} from '../contract';
import { NO_WIKI_PAGE_TEXT } from './docs-state';
import type {
  DocumentEditorEvents,
  EditorHost,
} from '../../../contracts/editor';
import { docsPagePart } from './start';
import { fakeListPickerService } from '../../../shared/page/fake-list-picker-service.test-support';
import type { DocsView } from './docs-view';

// Each click method a docs view ran, by its view id: a click's command must
// reach the view its arg names.
const viewCalls = vi.hoisted(() => [] as [string, string, unknown][]);

vi.mock('./docs-view', async (importOriginal) => {
  const original = await importOriginal<typeof import('./docs-view')>();
  const clickMethods = [
    'openNode',
    'followLink',
    'openDocAt',
    'openRecentPage',
    'answerConfirm',
    'switchTreeView',
    'openListRow',
    'createMain',
    'editSectionAt',
  ] as const;
  return {
    ...original,
    createDocsView: (deps: Parameters<typeof original.createDocsView>[0]) => {
      const view: DocsView = original.createDocsView(deps);
      for (const method of clickMethods) {
        const real = view[method] as (arg: never) => void;
        view[method] = ((arg: never) => {
          viewCalls.push([deps.viewId, method, arg]);
          real(arg);
        }) as never;
      }
      return view;
    },
  };
});

const projectRow = (sessionId: string) =>
  sessionRow(sessionId, { label: sessionId, projectDir: '/p' });

// A document editor host whose editors hold the text set or typed last;
// `type` types `text` into the newest editor, as the user would, and `text`
// reads it.
function documentEditors() {
  let newest: { text(): string; type(text: string): void } | null = null;
  const opened = () => {
    if (newest === null) {
      throw new Error('no editor open');
    }
    return newest;
  };
  const host = {
    createDocument(
      _parent: HTMLElement,
      text: string,
      _options: unknown,
      events: DocumentEditorEvents,
    ) {
      let current = text;
      newest = {
        text: () => current,
        type: (next) => {
          current = next;
          events.changed(next);
        },
      };
      return {
        text: () => current,
        setText: (next: string) => {
          current = next;
        },
        focus: () => undefined,
        blur: () => undefined,
        destroy: () => undefined,
      };
    },
  } as unknown as EditorHost;
  return {
    host,
    type: (text: string) => opened().type(text),
    text: () => opened().text(),
  };
}

// An index entry for the doc at `path`.
function entryAt(path: string) {
  return {
    id: path,
    kind: 'instructions',
    source: 'global',
    owner: 'mine',
    repo: null,
    root: null,
    plugin: null,
    path,
    line: null,
    title: path,
    meta: {},
    walked: [],
    lastLoaded: null,
    headings: [],
    links: [],
  };
}

// Main's side over an index listing `paths` for every source, each doc reading
// `# Doc` but `/p/gone.md`, which throws; each read path goes to `readDocs`.
function servingIndexOf(paths: readonly string[], readDocs: unknown[]) {
  return async (method: string, ...args: unknown[]): Promise<unknown> => {
    if (method === 'loadIndex') {
      return {
        document: {
          schemaVersion: 5,
          generatedAt: '2026-11-05T00:00:00Z',
          entries: paths.map(entryAt),
          contexts: [],
        },
        message: null,
        title: 'index',
        canRebuild: false,
      };
    }
    if (method === 'wikiMainPath') {
      return '/p/wiki/Main.md';
    }
    if (method === 'readDocIfPresent') {
      return null;
    }
    if (method !== 'readDoc') {
      return { clones: [] };
    }
    readDocs.push(args[0]);
    if (args[0] === '/p/gone.md') {
      throw new Error('no such file');
    }
    return '# Doc';
  };
}

const placeAt = (
  openPath: string | null,
  edits: DocsEdits | null = null,
): DocsPlace => ({
  openPath,
  trees: { wiki: null, all: null },
  edits,
});

function startDocsPage(
  invoke?: (method: string, ...args: unknown[]) => Promise<unknown>,
  anchorDispose?: () => void,
  holdsRestores = false,
) {
  installFocusFakeDom(vi.stubGlobal);
  const picker = fakeListPickerService();
  const editors = documentEditors();
  const harness = startPagePart(docsPagePart, {
    services: {
      picker,
      fuzzy: fakeFuzzyMatcher,
      editor: editors.host,
      markdown: {
        block: (text) => text,
        inline: (text) => text,
        document: async (text) => text,
        ...NO_FENCES,
      },
    },
    anchorDispose,
    firstModeTaken: true,
    invoke,
    holdsRestores,
  });
  const exportsTo = (consumer: Registrations) =>
    harness.started().exports?.(consumer) as DocsPageExports;
  return { harness, exportsTo, picker, editors };
}

type DocsPage = ReturnType<typeof startDocsPage>;

// Stops the page, leaves `places` in the docs place slot as the last page's,
// and holds the rows of `sessionIds`, each `rowOf` its id, before the page
// starts again; resolves to the rows' writer.
async function reloadWith(
  { harness }: DocsPage,
  places: Record<string, DocsPlace>,
  sessionIds: readonly string[],
  rowOf = projectRow,
) {
  await harness.stop();
  const seed = harness.state.publish(docsPlaceSlot);
  for (const [sourceId, place] of Object.entries(places)) {
    seed.set(sourceId, place);
  }
  seed.dispose();
  const rows = harness.state.publish(sessionsRowsSlot);
  for (const sessionId of sessionIds) {
    rows.set(sessionId, rowOf(sessionId));
  }
  await harness.restart();
  return rows;
}

// The docs view a session's Docs tab adds over that session's source.
const sessionView = ({ exportsTo }: DocsPage, sessionId: string) =>
  exportsTo(createRegistrations()).addView(sessionSourceId(sessionId), {
    isVisible: () => true,
  });

const openedPaths = ({ harness }: DocsPage) =>
  dataEmitted(harness, 'docs.docOpened').map(
    (data) => (data as { path: string }).path,
  );

// Opens `path` through Docs mode's `openDoc` message.
function openByMessage({ harness }: DocsPage, path: string) {
  harness.send('openDoc', { path, line: null });
}

// Shows an added view, then steps its tree down to the only leaf and opens it:
// `treeOpen` expands or enters a group until it reaches the leaf, which reads
// its doc.
async function openFromTree(
  { harness, exportsTo }: DocsPage,
  _path: string,
  readDocs: readonly unknown[],
) {
  exportsTo(createRegistrations())
    .addView('source', { isVisible: () => true })
    .shown();
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const { commands } = harness.started();
  await settle();
  commands.treeDown({ arg: undefined });
  for (let press = 0; press < 8 && readDocs.length === 0; press += 1) {
    commands.treeOpen({ arg: undefined });
    await settle();
  }
}

describe('docs page part lifecycle', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('start_ModeSlotChanges_TracksDocsModeShown', async () => {
    const { harness } = startDocsPage();
    const shownMode = harness.state.publish(coreModeSlot);
    // The fake mode's side bar is hidden, so with Docs mode shown a tree command
    // reports its tree out of sight, and with it not shown no view acts at all.
    const treeDownActed = () => {
      const before = harness.logs.length;
      harness.started().commands.treeDown({ arg: undefined });
      return harness.logs.length > before;
    };
    expect(treeDownActed()).toBe(false);

    shownMode.set('docs.docs');
    expect(treeDownActed()).toBe(true);

    shownMode.set('other.mode');
    expect(treeDownActed()).toBe(false);
    await harness.stop();
  });

  it.each([
    {
      case: 'a message opening a doc that reads',
      open: openByMessage,
      path: '/p/kept.md',
      opened: ['/p/kept.md'],
    },
    {
      case: 'a message opening a missing doc',
      open: openByMessage,
      path: '/p/gone.md',
      opened: [],
    },
    {
      case: 'the tree opening a doc that reads',
      open: openFromTree,
      path: '/p/kept.md',
      opened: ['/p/kept.md'],
    },
    {
      case: 'the tree opening a missing doc',
      open: openFromTree,
      path: '/p/gone.md',
      opened: [],
    },
  ])(
    'docOpened_DocOpens_FiresOnlyThen ($case)',
    async ({ open, path, opened }) => {
      const readDocs: unknown[] = [];
      const page = startDocsPage(servingIndexOf([path], readDocs));
      const { harness } = page;

      await open(page, path, readDocs);
      const hasSettled = () =>
        dataEmitted(harness, 'docs.docOpened').length > 0 ||
        harness.logs.some(({ message }) => message.includes('Could not open'));
      await vi.waitFor(() => expect(hasSettled()).toBe(true));

      expect(dataEmitted(harness, 'docs.docOpened')).toEqual(
        opened.map((each) => ({ path: each })),
      );
      await harness.stop();
    },
  );

  it('stop_FreshStart_LeavesNoLiveRegistration', async () => {
    const { harness } = startDocsPage();

    await harness.stop();

    expect(harness.counts()).toEqual(noCounts);
  });

  it.each([
    {
      command: 'openNode' as const,
      arg: { nodeId: 'entry:x' },
      reached: 'entry:x',
    },
    {
      command: 'followLink' as const,
      arg: { href: 'a.md', title: 'A' },
      reached: { href: 'a.md', title: 'A' },
    },
    {
      command: 'openDocAt' as const,
      arg: { path: '/p/a.md', line: 4 },
      reached: { path: '/p/a.md', line: 4 },
    },
    {
      command: 'openRecentPage' as const,
      arg: { path: '/p/a.md' },
      reached: '/p/a.md',
    },
    {
      command: 'answerConfirm' as const,
      arg: { answer: 'yes' },
      reached: 'yes',
    },
    { command: 'switchTreeView' as const, arg: {}, reached: undefined },
    {
      command: 'openListRow' as const,
      arg: { entryId: 'entry:y' },
      reached: 'entry:y',
    },
    { command: 'createMain' as const, arg: {}, reached: undefined },
    {
      command: 'editSectionAt' as const,
      arg: { anchor: 'intro' },
      reached: 'intro',
    },
  ])(
    'clickCommand_ViewIdOfAnAddedView_ActsOnThatView ($command)',
    async ({ command, arg, reached }) => {
      const { harness, exportsTo } = startDocsPage();
      exportsTo(createRegistrations()).addView('extra', {
        isVisible: () => false,
      });
      harness.state.publish(coreModeSlot).set('docs.docs');
      viewCalls.length = 0;
      const run = harness.started().commands[command] as (context: {
        arg: unknown;
      }) => void;

      run({ arg: { viewId: 'view:1', ...arg } });

      expect(viewCalls).toEqual([['view:1', command, reached]]);
      await harness.stop();
    },
  );

  it('clickCommand_UnknownView_LogsAndActsOnNoView', async () => {
    const { harness } = startDocsPage();
    viewCalls.length = 0;

    harness.started().commands.openNode({
      arg: { viewId: 'view:9', nodeId: 'entry:x' },
    });

    expect({
      calls: viewCalls,
      logged: harness.logs.some(
        ({ message }) => message === 'openNode for unknown view view:9 ignored',
      ),
    }).toEqual({ calls: [], logged: true });
    await harness.stop();
  });

  it('answerConfirm_UnknownAnswer_LogsAndAnswersNothing', async () => {
    const { harness } = startDocsPage();

    harness.started().commands.answerConfirm({
      arg: { viewId: 'machine', answer: 'maybe' },
    });

    expect(
      harness.logs.filter(({ message }) => message.includes('trash answer')),
    ).toEqual([expect.objectContaining({ message: 'no trash answer maybe' })]);
    await harness.stop();
  });

  it('reload_reopens_the_doc_per_view', async () => {
    const page = startDocsPage(
      servingIndexOf(['/p/machine.md', '/p/session.md'], []),
    );
    const { harness } = page;
    openByMessage(page, '/p/machine.md');
    await vi.waitFor(() => expect(openedPaths(page)).toHaveLength(1));
    const openedBefore = openedPaths(page).length;

    await reloadWith(
      page,
      { [sessionSourceId('s1')]: placeAt('/p/session.md') },
      ['s1'],
    );
    harness.started().commands.showMode({ arg: undefined });
    sessionView(page, 's1').shown();

    await vi.waitFor(() =>
      expect(openedPaths(page).slice(openedBefore).toSorted()).toEqual([
        '/p/machine.md',
        '/p/session.md',
      ]),
    );
    await harness.stop();
  });

  it.each([
    { case: 'gone while no page ran', rowsAtReload: ['kept'] },
    { case: 'removed while the page runs', rowsAtReload: ['gone', 'kept'] },
  ])(
    'rowGone_DeletesItsPlace_KeepsTheOthers ($case)',
    async ({ rowsAtReload }) => {
      const page = startDocsPage();
      const { harness } = page;

      const rows = await reloadWith(
        page,
        {
          [MACHINE_SOURCE_ID]: placeAt('/p/machine.md'),
          [sessionSourceId('gone')]: placeAt('/p/gone.md'),
          [sessionSourceId('kept')]: placeAt('/p/kept.md'),
        },
        rowsAtReload,
      );
      rows.delete('gone');

      expect(
        [...harness.state.read(docsPlaceSlot, 'test').all().keys()].toSorted(),
      ).toEqual([MACHINE_SOURCE_ID, sessionSourceId('kept')].toSorted());
      await harness.stop();
    },
  );

  // A row chat's restore reopens after the restart keeps its place: the prune
  // runs only once the restore window settles.
  it('rowGone_PruneWaitsForTheRestoresToSettle', async () => {
    const page = startDocsPage(undefined, undefined, true);
    const { harness } = page;

    const rows = await reloadWith(
      page,
      { [sessionSourceId('r')]: placeAt('/p/r.md') },
      [],
    );
    rows.set('r', projectRow('r'));
    harness.settleRestores();

    expect([...harness.state.read(docsPlaceSlot, 'test').all().keys()]).toEqual(
      [sessionSourceId('r')],
    );
    await harness.stop();
  });

  // The tab's view outlives the row for a moment: docs and the tab each follow
  // the rows, in either order.
  it('rowGone_ItsViewDisposedAfter_WritesThePlaceNoMore', async () => {
    const page = startDocsPage(servingIndexOf(['/p/open.md'], []));
    const { harness } = page;
    const rows = await reloadWith(
      page,
      { [sessionSourceId('gone')]: placeAt('/p/open.md') },
      ['gone'],
    );
    const view = sessionView(page, 'gone');
    view.shown();
    await vi.waitFor(() => expect(openedPaths(page)).toEqual(['/p/open.md']));

    rows.delete('gone');
    view.dispose();

    expect([...harness.state.read(docsPlaceSlot, 'test').all().keys()]).toEqual(
      [],
    );
    await harness.stop();
  });

  const restoredEdits = {
    path: '/p/kept.md',
    text: '# Doc\nedited',
    baseText: '# Doc',
  };

  it.each([
    { case: 'view shown, edits back in the editor', isShown: true },
    { case: 'view never shown, restore waiting', isShown: false },
  ])('restoredEdits_CountAsUnsaved ($case)', async ({ isShown }) => {
    const page = startDocsPage(servingIndexOf(['/p/kept.md'], []));
    const { harness } = page;

    await reloadWith(
      page,
      { [sessionSourceId('s1')]: placeAt('/p/kept.md', restoredEdits) },
      ['s1'],
    );
    const view = sessionView(page, 's1');
    if (isShown) {
      view.shown();
      await vi.waitFor(() =>
        expect(
          harness.logs.some(({ message }) =>
            message.startsWith('restored edits on'),
          ),
        ).toBe(true),
      );
    }

    expect(view.hasUnsavedEdits()).toBe(true);
    await harness.stop();
  });

  const planEdits = { path: '/w/plan.md', text: 'new', baseText: 'old' };

  it.each([
    { case: 'NoEdits_Null', sourceId: null, expected: null },
    {
      case: 'DocsModeEdits_NamesDocsMode',
      sourceId: MACHINE_SOURCE_ID,
      expected: 'Save or discard the edits to plan.md in Docs mode first',
    },
    {
      case: 'SessionTabEdits_NamesTheSession',
      sourceId: sessionSourceId('s1'),
      expected:
        "Save or discard the edits to plan.md in gamma 2's Docs tab first",
    },
    // The restore waits for the tab to show, so its edits are still pending.
    {
      case: 'SessionTabEditsRestorePending_NamesTheSession',
      sourceId: sessionSourceId('s1'),
      showsTab: false,
      expected:
        "Save or discard the edits to plan.md in gamma 2's Docs tab first",
    },
  ])('mayStop_$case', async ({ sourceId, showsTab = true, expected }) => {
    const page = startDocsPage(servingIndexOf(['/w/plan.md'], []));
    const { harness } = page;

    await reloadWith(
      page,
      sourceId === null ? {} : { [sourceId]: placeAt('/w/plan.md', planEdits) },
      ['s1'],
      (sessionId) =>
        sessionRow(sessionId, { label: 'gamma 2', projectDir: '/p' }),
    );
    harness.started().commands.showMode({ arg: undefined });
    const view = sessionView(page, 's1');
    if (showsTab) {
      view.shown();
    }
    if (sourceId !== null && showsTab) {
      await vi.waitFor(() =>
        expect(
          harness.logs.some(({ message }) =>
            message.startsWith('restored edits on'),
          ),
        ).toBe(true),
      );
    }

    expect(harness.started().mayStop?.()).toBe(expected);
    await harness.stop();
  });

  // `/p/gone.md`'s read throws; `/p/unlisted.md` is no indexed doc.
  it.each([
    { case: 'read failed', path: '/p/gone.md' },
    { case: 'not indexed', path: '/p/unlisted.md' },
  ])(
    'restoredEdits_OpenFails_ToastsTheDroppedEdits ($case)',
    async ({ path }) => {
      const page = startDocsPage(servingIndexOf(['/p/gone.md'], []));
      const { harness } = page;

      await reloadWith(
        page,
        {
          [sessionSourceId('s1')]: placeAt(path, { ...restoredEdits, path }),
        },
        ['s1'],
      );
      sessionView(page, 's1').shown();

      await vi.waitFor(() =>
        expect(
          harness.logs.filter(({ message }) =>
            message.includes('edits not restored'),
          ),
        ).toEqual([
          expect.objectContaining({
            message: `toast error: Unsaved edits not restored: ${path}`,
          }),
        ]),
      );
      await harness.stop();
    },
  );

  it('restorePending_TreeDraws_KeepsTheLastPagesPlace', async () => {
    const readDocs: unknown[] = [];
    const serve = servingIndexOf(['/p/kept.md'], readDocs);
    // The restore's doc read never settles, so the restore stays pending.
    const page = startDocsPage((method, ...args) => {
      if (method === 'readDoc') {
        readDocs.push(args[0]);
        return new Promise(() => undefined);
      }
      return serve(method, ...args);
    });
    const { harness } = page;
    const saved = {
      ...placeAt('/p/kept.md', restoredEdits),
      trees: {
        wiki: null,
        all: { expanded: ['shelf:x'], selectedId: null, filter: '' },
      },
    };

    await reloadWith(page, { [sessionSourceId('s1')]: saved }, ['s1']);
    sessionView(page, 's1').shown();
    await vi.waitFor(() => expect(readDocs).toEqual(['/p/kept.md']));

    expect(
      harness.state
        .read(docsPlaceSlot, 'test')
        .all()
        .get(sessionSourceId('s1')),
    ).toEqual(saved);
    await harness.stop();
  });

  // The open doc's row is not where the place left the tree: the restored open
  // must not reveal it over the place.
  it('a restored open keeps the tree place the reload put back', async () => {
    const page = startDocsPage(servingIndexOf(['/p/kept.md'], []));
    const { harness } = page;
    const trackedBefore = harness.restores.length;
    const saved = {
      ...placeAt('/p/kept.md'),
      trees: {
        wiki: null,
        all: { expanded: [], selectedId: 'owner:mine', filter: '' },
      },
    };

    await reloadWith(page, { [sessionSourceId('s1')]: saved }, ['s1']);
    const view = sessionView(page, 's1');
    view.shown();
    await Promise.all(harness.restores.slice(trackedBefore));

    expect(selectedTreeRow(view.element)).toEqual({
      label: 'Mine',
      isUsualRow: true,
    });
    await harness.stop();
  });

  it.each([
    { case: 'view shown', isShown: true, tracked: 1 },
    { case: 'view never shown', isShown: false, tracked: 0 },
  ])(
    'restoredOpen_TrackedUntilItsDocReadSettles ($case)',
    async ({ isShown, tracked }) => {
      const serve = servingIndexOf(['/p/kept.md'], []);
      const read = Promise.withResolvers<string>();
      const page = startDocsPage((method, ...args) =>
        method === 'readDoc' ? read.promise : serve(method, ...args),
      );
      const { harness } = page;
      const trackedBefore = harness.restores.length;

      await reloadWith(
        page,
        { [sessionSourceId('s1')]: placeAt('/p/kept.md') },
        ['s1'],
      );
      const view = sessionView(page, 's1');
      if (isShown) {
        view.shown();
      }
      const restores = harness.restores.slice(trackedBefore);
      let settled = 0;
      for (const restore of restores) {
        void restore.then(() => {
          settled += 1;
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
      const settledBeforeRead = settled;
      read.resolve('# Doc');
      await Promise.all(restores);

      expect([restores.length, settledBeforeRead, settled]).toEqual([
        tracked,
        0,
        tracked,
      ]);
      await harness.stop();
    },
  );

  it.each([
    { state: 'before its first show', isShown: false, rebuilt: [] },
    { state: 'after its first show', isShown: true, rebuilt: ['source'] },
  ])(
    'sourceReplaced_AddedView_RebuildsOnlyOnceShown ($state)',
    async ({ isShown, rebuilt }) => {
      const invoked: unknown[][] = [];
      const { harness, exportsTo } = startDocsPage(async (method, ...args) => {
        invoked.push([method, ...args]);
        return method === 'pluginStatus'
          ? { clones: [] }
          : {
              document: null,
              message: null,
              title: 'index',
              canRebuild: false,
            };
      });
      const view = exportsTo(createRegistrations()).addView('source', {
        isVisible: () => true,
      });
      if (isShown) {
        view.shown();
        await vi.waitFor(() =>
          expect(invoked).toContainEqual(['loadIndex', 'source']),
        );
      }

      view.sourceReplaced();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(
        invoked
          .filter(([method]) => method === 'rebuildIndex')
          .map(([, sourceId]) => sourceId),
      ).toEqual(rebuilt);
      await harness.stop();
    },
  );

  it('stopThenStart_StartsAgain', async () => {
    const { harness } = startDocsPage();

    await harness.restart();

    expect(harness.started().exports).toBeDefined();
  });

  it('stop_PendingResizeFrame_CancelsIt', async () => {
    const { harness } = startDocsPage();
    harness.fireWindow('resize');
    expect(harness.counts().frames).toBe(1);

    await harness.stop();

    expect(harness.counts().frames).toBe(0);
  });

  it('stop_TwoResizesBeforeTheFrame_CancelsEveryFrame', async () => {
    const { harness } = startDocsPage();
    harness.fireWindow('resize');
    harness.fireWindow('resize');

    await harness.stop();

    expect(harness.counts().frames).toBe(0);
  });

  it('start_TwoViews_CreatesOnePicker', () => {
    const { exportsTo, picker } = startDocsPage();

    exportsTo(createRegistrations()).addView('extra', {
      isVisible: () => false,
    });

    expect(picker.created).toHaveLength(1);
  });

  it.each([
    { state: 'no dispose throws', error: null },
    { state: 'one anchor dispose throws', error: 'anchor gone' },
  ])(
    'exports_ConsumerDisposed_DisposesEveryView ($state)',
    async ({ error }) => {
      let isAnchorThrowOwed = false;
      const { harness, exportsTo } = startDocsPage(undefined, () => {
        if (isAnchorThrowOwed) {
          isAnchorThrowOwed = false;
          throw new Error('anchor gone');
        }
      });
      const consumer = createRegistrations();
      const observersBefore = harness.counts().observers;
      for (const sourceId of ['s1', 's2']) {
        exportsTo(consumer).addView(sourceId, { isVisible: () => false });
      }
      expect(harness.counts().observers).toBeGreaterThan(observersBefore);
      isAnchorThrowOwed = error !== null;

      const disposing = () => consumer.dispose();

      if (error === null) {
        expect(disposing).not.toThrow();
      } else {
        expect(disposing).toThrow(error);
      }
      expect(harness.counts().observers).toBe(observersBefore);
      await harness.stop();
      expect(harness.counts()).toEqual(noCounts);
    },
  );
});

// A whole doc of the user's at `path`, titled `title`, linking to each of
// `linksTo`.
function ownDoc(path: string, title: string, linksTo: string[] = []) {
  return {
    id: path,
    kind: 'instructions',
    source: 'global',
    owner: 'mine',
    repo: null,
    root: null,
    plugin: null,
    path,
    line: null,
    title,
    meta: {},
    walked: [],
    lastLoaded: null,
    headings: [],
    links: linksTo.map((target) => ({
      form: 'markdown' as const,
      raw: `[${target}](${target})`,
      target,
      line: 1,
      targetLine: null,
    })),
  };
}

const SECTIONED = '/p/sectioned.md';
const PLAIN = '/p/plain.md';
const GUIDE = '/p/guide.md';
const TARGET = '/p/target.md';

const TEXTS: Record<string, string> = {
  [SECTIONED]: '# Sectioned\n\n## Alpha\n\nOne.\n\n## Beta\n\nTwo.\n',
  [PLAIN]: 'No headings.\n',
  [GUIDE]: 'Links [target](target.md).\n',
  [TARGET]: 'No headings either.\n',
};

// Docs mode's machine view over an index of the docs in `TEXTS`, guide.md
// linking `guideLinks` (target.md), its right column laid out wide enough to
// be in sight. A path in `heldReads` reads as its promise settles.
function startMachineView() {
  const heldReads = new Map<string, Promise<string>>();
  const guideLinks = [TARGET];
  const page = startDocsPage(async (method, ...args) => {
    if (method === 'loadIndex' || method === 'rebuildIndex') {
      return {
        document: {
          schemaVersion: 5,
          generatedAt: '2026-11-05T00:00:00Z',
          entries: [
            ownDoc(SECTIONED, 'Sectioned'),
            ownDoc(PLAIN, 'Plain'),
            ownDoc(GUIDE, 'Guide', guideLinks),
            ownDoc(TARGET, 'Target'),
          ],
          contexts: [],
        },
        message: null,
        title: 'index',
        canRebuild: false,
      };
    }
    if (method === 'wikiMainPath') {
      return '/p/wiki/Main.md';
    }
    if (method === 'readDocIfPresent') {
      return null;
    }
    if (method === 'readDoc') {
      const path = args[0] as string;
      return heldReads.get(path) ?? TEXTS[path];
    }
    return { clones: [] };
  });
  const { harness } = page;
  const mode = harness.mode('docs.docs');
  const sheet = asFake(mode.element);
  const [aside] = findAll(sheet, 'docs-aside');
  Object.assign(aside, { offsetWidth: 200 });
  // Opens `path` by message and resolves once it shows.
  const open = async (path: string) => {
    const before = dataEmitted(harness, 'docs.docOpened').length;
    harness.send('openDoc', { path, line: null });
    await vi.waitFor(() =>
      expect(dataEmitted(harness, 'docs.docOpened').length).toBe(before + 1),
    );
  };
  const active = () =>
    (document as unknown as { activeElement: FakeElement | null })
      .activeElement;
  const isDocFocused = () => {
    const held = active();
    return held !== null && sheet.contains(held) && !aside.contains(held);
  };
  const docFocusedLogs = () =>
    harness.logs.filter(({ message }) => message.endsWith('doc focused'))
      .length;
  const ringedRows = () =>
    findAll(aside, 'is-cursor').map((row) => row.textContent);
  return {
    ...page,
    mode,
    aside,
    heldReads,
    guideLinks,
    open,
    active,
    isDocFocused,
    docFocusedLogs,
    ringedRows,
  };
}

// Focuses `target` as a click or a key does, its `focusin` reaching it and
// each element over it.
function focusIn(target: FakeElement) {
  (target as unknown as { focus(): void }).focus();
  for (let node: FakeElement | null = target; node; node = node.parentNode) {
    node.fire('focusin', { target });
  }
}

describe('docs view focus', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Breaks: `focusin` in the column not taking the column's scope, or not
  // drawing the ring on its cursor row.
  it('focusin_InsideTheColumn_TakesItsScopeAndRing', async () => {
    const view = startMachineView();
    await view.open(SECTIONED);

    focusIn(view.aside);

    expect({
      scope: view.harness.scope(),
      ringed: view.ringedRows(),
    }).toEqual({ scope: 'docs.aside', ringed: ['Sectioned'] });
    await view.harness.stop();
  });

  // Breaks: a shown view whose scope comes back as the column's leaving the
  // DOM focus nowhere, so the keys move a cursor that draws no ring.
  it('shown_ScopeComesBackAsTheColumns_FocusesTheColumn', async () => {
    const view = startMachineView();
    await view.open(SECTIONED);
    focusIn(view.aside);
    (view.aside as unknown as { blur(): void }).blur();
    view.aside.fire('focusout', { relatedTarget: null });

    view.mode.shown();

    expect({
      isColumnFocused: view.active() === view.aside,
      ringed: view.ringedRows(),
    }).toEqual({ isColumnFocused: true, ringed: ['Sectioned'] });
    await view.harness.stop();
  });

  // The column leaves sight (a doc with no column opens, or the window
  // narrows) while it holds the keys. Breaks: the doc taking DOM focus from
  // the right bar, or while the view is not active; or not taking it
  // otherwise, as when a Linked from row's open that would have focused it
  // fails or a later open replaces it, leaving focus on the body. The
  // `failedOpen*` rows move the focus after the column hides and before the
  // open fails, so the owed focus is paid against where it went: they break
  // when the pay calls `focusDocAndLog` in place of `focusDocWhereFree`
  // (right bar, inactive), drops its `focused === 'doc'` check (tree), or a
  // focus placed in the doc leaves the debt owed (click).
  it.each([
    { name: 'focus in the column', where: 'column', isDocFocused: true },
    { name: 'focus in the right bar', where: 'outside', isDocFocused: false },
    { name: 'the view not active', where: 'inactive', isDocFocused: false },
    {
      name: 'while a landing open fails',
      where: 'failedOpen',
      isDocFocused: true,
    },
    {
      name: 'while a later open replaces a landing open',
      where: 'supersededOpen',
      isDocFocused: true,
    },
    {
      name: 'failed open after focus moved to the right bar',
      where: 'failedOpenRightBar',
      isDocFocused: false,
    },
    {
      // The tree's focused row is redrawn away, its DOM focus falling to
      // the body while the tree keeps the keys.
      name: 'failed open after focus moved to the tree',
      where: 'failedOpenTree',
      isDocFocused: false,
    },
    {
      name: 'failed open after the view went inactive',
      where: 'failedOpenInactive',
      isDocFocused: false,
    },
    {
      name: 'failed open after a click inside the doc keeps the clicked element focused',
      where: 'failedOpenClick',
      isDocFocused: true,
    },
  ])(
    'asideSightLost_ColumnLeavesSight $name',
    async ({ where, isDocFocused }) => {
      const view = startMachineView();
      const isFailed = where.startsWith('failedOpen');
      const isLanding = isFailed || where === 'supersededOpen';
      await view.open(isLanding ? TARGET : SECTIONED);
      focusIn(view.aside);
      const rightBar = document.createElement('div') as unknown as FakeElement;
      const [docPane] = findAll(asFake(view.mode.element), 'docs-doc');
      const clicked = document.createElement('a') as unknown as FakeElement;
      docPane.append(clicked);
      // The element that must still hold the focus at the end, if any.
      const kept = {
        outside: rightBar,
        failedOpenRightBar: rightBar,
        failedOpenClick: clicked,
      }[where];
      const moveFocus = () => {
        if (where === 'outside' || where === 'failedOpenRightBar') {
          (rightBar as unknown as { focus(): void }).focus();
        }
        if (where === 'inactive' || where === 'failedOpenInactive') {
          view.harness.state.publish(coreModeSlot).set('other.mode');
        }
        if (where === 'failedOpenTree') {
          // The machine view's tree is the mode's side bar.
          const treePane = asFake(view.mode.sideBar as HTMLElement);
          focusIn(treePane);
          (treePane as unknown as { blur(): void }).blur();
        }
        if (where === 'failedOpenClick') {
          focusIn(clicked);
        }
      };
      if (!isLanding) {
        moveFocus();
      }
      const logsBefore = view.docFocusedLogs();

      if (isLanding) {
        const guideRead = Promise.withResolvers<string>();
        view.heldReads.set(GUIDE, guideRead.promise);
        // Enter on Target's Linked from row opens Guide.
        view.harness.started().commands.asideOpen({ arg: undefined });
        if (isFailed) {
          // A rebuilt index with Guide's link gone empties the column.
          view.guideLinks.length = 0;
          view.harness.setSideBarShown(true);
          view.harness.started().commands.rescan({ arg: undefined });
          await vi.waitFor(() => expect(view.aside.hidden).toBe(true));
          moveFocus();
          guideRead.reject(new Error('gone'));
        } else {
          await view.open(PLAIN);
          guideRead.resolve(TEXTS[GUIDE]);
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      } else {
        await view.open(PLAIN);
      }

      expect({
        isDocFocused: view.isDocFocused(),
        docFocusedLogs: view.docFocusedLogs() - logsBefore,
        isFocusKept: kept === undefined || view.active() === kept,
      }).toEqual({
        isDocFocused,
        docFocusedLogs: isDocFocused && kept === undefined ? 1 : 0,
        isFocusKept: true,
      });
      await view.harness.stop();
    },
  );

  // Main takes the keys back from the right bar. Breaks: the column's branch
  // landing on the doc, or the side bar's overlay left open over main.
  it.each([
    { name: 'from the column', fromColumn: true, isColumnFocused: true },
    { name: 'from the doc', fromColumn: false, isColumnFocused: false },
  ])(
    'focusMain_ReturnsToMainsLastPane $name',
    async ({ fromColumn, isColumnFocused }) => {
      const view = startMachineView();
      await view.open(SECTIONED);
      if (fromColumn) {
        focusIn(view.aside);
      }
      (document.createElement('div') as unknown as { focus(): void }).focus();

      view.mode.focusMain();

      expect({
        isColumnFocused: view.active() === view.aside,
        isDocFocused: view.isDocFocused(),
        picks: view.harness.picked,
      }).toEqual({
        isColumnFocused,
        isDocFocused: !isColumnFocused,
        picks: ['docs.docs'],
      });
      await view.harness.stop();
    },
  );

  // Enter on the column's cursor row. Breaks: a section row leaving focus in
  // the column, or the doc focused twice as a linking doc with no column lands.
  it.each([
    { name: 'a section row', opened: SECTIONED },
    { name: 'a Linked from row', opened: TARGET },
  ])('asideOpen_FocusesTheDocOnce $name', async ({ opened }) => {
    const view = startMachineView();
    await view.open(opened);
    focusIn(view.aside);
    const logsBefore = view.docFocusedLogs();

    view.harness.started().commands.asideOpen({ arg: undefined });
    await vi.waitFor(() =>
      expect(view.docFocusedLogs() - logsBefore).toBeGreaterThan(0),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect({
      isDocFocused: view.isDocFocused(),
      docFocusedLogs: view.docFocusedLogs() - logsBefore,
    }).toEqual({ isDocFocused: true, docFocusedLogs: 1 });
    await view.harness.stop();
  });
});

const W_DOC = '/p/w.md';
const X_DOC = '/p/x.md';
const Y_DOC = '/p/y.md';
const Z_DOC = '/p/z.md';

// Main's side over an index of w.md, x.md (with a `Gamma` heading on line 3)
// and z.md, each titled by its base name, which `renameDoc` (to y.md) and
// `trashDoc` change as the disk would.
function changingIndex() {
  let entries = [
    ownDoc(W_DOC, 'w.md'),
    {
      ...ownDoc(X_DOC, 'x.md'),
      headings: [{ level: 2, text: 'Gamma', line: 3 }],
    },
    ownDoc(Z_DOC, 'z.md'),
  ];
  return async (method: string, ...args: unknown[]): Promise<unknown> => {
    switch (method) {
      case 'loadIndex':
      case 'rebuildIndex':
        return {
          document: {
            schemaVersion: 5,
            generatedAt: '2026-11-05T00:00:00Z',
            entries,
            contexts: [],
          },
          message: null,
          title: 'index',
          canRebuild: false,
        };
      case 'renameDoc':
        entries = entries.map((entry) =>
          entry.path === args[0]
            ? { ...entry, id: Y_DOC, path: Y_DOC, title: 'y.md' }
            : entry,
        );
        return Y_DOC;
      case 'trashTargets':
        return [args[0]];
      case 'trashDoc':
        entries = entries.filter((entry) => entry.path !== args[0]);
        return { trashed: [args[0]], error: null };
      case 'readDoc':
        return '# Doc\n\n## Gamma\n';
      case 'wikiMainPath':
        return '/p/wiki/Main.md';
      case 'readDocIfPresent':
        return null;
      default:
        return { clones: [] };
    }
  };
}

// The label of the selected row in the tree under `element`, and whether it is
// the last row with that label, as a doc's usual row is below its Starred row;
// null with no row selected.
function selectedTreeRow(element: HTMLElement) {
  const rows = findAll(asFake(element), 'docs-rows').flatMap((list) =>
    findAll(list, 'ui-row'),
  );
  const labels = rows.map((row) => findAll(row, 'ui-row-label')[0].textContent);
  const at = rows.findIndex((row) => row.classList.contains('is-selected'));
  return at === -1
    ? null
    : { label: labels[at], isUsualRow: labels.lastIndexOf(labels[at]) === at };
}

describe('docs view state', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Breaks: the narrowing not closing the box, leaving its scope pushed, or
  // moving focus as `sideBarHidden` does.
  it('a narrowing closes the filter box and keeps focus', async () => {
    const { harness } = startDocsPage(servingIndexOf([], []));
    const { commands } = harness.started();
    commands.showMode({ arg: undefined });
    harness.setSideBarShown(true);
    commands.filter({ arg: undefined });
    const mode = harness.mode('docs.docs');
    const [filterFrame] = findAll(
      asFake(mode.sideBar as HTMLElement),
      'docs-filter',
    );
    const focusedBefore = document.activeElement;

    mode.sideBarNarrowed!();

    const narrowed = {
      isBoxHidden: filterFrame.hidden,
      isFocusKept: document.activeElement === focusedBefore,
    };
    commands.filter({ arg: undefined });
    expect({ ...narrowed, isBoxHiddenOnFilter: filterFrame.hidden }).toEqual({
      isBoxHidden: true,
      isFocusKept: true,
      isBoxHiddenOnFilter: false,
    });
    await harness.stop();
  });

  // The change is made in `view:1` while `view:2` shows the selected row
  // `picked`. Breaks: the other view keeping a selection that names a row gone,
  // or a rename selecting the Starred row in place of the usual one.
  it.each([
    {
      change: 'rename',
      action: 'rename',
      picked: `entry:${X_DOC}`,
      stars: false,
      filter: null,
      changed: X_DOC,
      expected: 'y.md',
    },
    {
      change: 'rename from Starred',
      action: 'rename',
      picked: `owner:starred/entry:${X_DOC}`,
      stars: true,
      filter: null,
      changed: X_DOC,
      expected: 'y.md',
    },
    {
      change: 'rename from a heading match',
      action: 'rename',
      picked: `entry:${X_DOC}/heading:3`,
      stars: false,
      filter: 'Gamma',
      changed: X_DOC,
      expected: 'y.md',
    },
    {
      change: 'trash with a row after',
      action: 'trash',
      picked: `entry:${X_DOC}`,
      stars: false,
      filter: null,
      changed: X_DOC,
      expected: 'z.md',
    },
    {
      change: 'trash of the last row',
      action: 'trash',
      picked: `entry:${Z_DOC}`,
      stars: false,
      filter: null,
      changed: Z_DOC,
      expected: 'x.md',
    },
  ])(
    'an outside $change reselects the doc in the other view',
    async ({ action, picked, stars, filter, changed, expected }) => {
      const { harness, exportsTo } = startDocsPage(changingIndex());
      const { commands } = harness.started();
      let activeViewId = '';
      const addView = (viewId: string) =>
        exportsTo(createRegistrations()).addView(`source:${viewId}`, {
          isVisible: () => activeViewId === viewId,
        });
      const changing = addView('view:1');
      const other = addView('view:2');
      changing.shown();
      other.shown();
      const click = (viewId: string, nodeId: string) =>
        commands.openNode({ arg: { viewId, nodeId } });
      await vi.waitFor(() =>
        expect(
          [changing, other].map((handle) => selectedTreeRow(handle.element)),
        ).not.toContain(null),
      );
      click('view:1', 'global/instructions');
      click('view:2', 'global/instructions');

      activeViewId = 'view:2';
      if (stars) {
        click('view:2', `entry:${X_DOC}`);
        commands.toggleStar({ arg: undefined });
      }
      if (filter !== null) {
        commands.filter({ arg: undefined });
        const [box] = findAll(asFake(other.element), 'docs-box');
        (box as FocusFakeElement).value = filter;
        box.fire('input');
        commands.boxAccept({ arg: undefined });
      }
      click('view:2', picked);
      activeViewId = 'view:1';
      click('view:1', `entry:${changed}`);
      if (action === 'rename') {
        commands.rename({ arg: undefined });
        commands.boxAccept({ arg: undefined });
      } else {
        commands.trash({ arg: undefined });
        await vi.waitFor(() =>
          expect(
            harness.logs.some(({ message }) =>
              message.startsWith('asked to move'),
            ),
          ).toBe(true),
        );
        commands.confirmYes({ arg: undefined });
      }

      await vi.waitFor(() =>
        expect(selectedTreeRow(other.element)).toEqual({
          label: expected,
          isUsualRow: true,
        }),
      );
      await harness.stop();
    },
  );

  // Breaks: a tree open taking no open number, or the waiting open checking
  // its number before the rebuild wait ends.
  it('a tree open while an openDoc waits on the rebuild wins', async () => {
    const rebuilt = Promise.withResolvers<unknown>();
    let isRebuildAsked = false;
    const page = startDocsPage(
      rebuildingMain(rebuilt.promise, () => {
        isRebuildAsked = true;
      }),
    );
    const { harness } = page;
    const { commands } = harness.started();
    openByMessage(page, TARGET);
    await vi.waitFor(() => expect(isRebuildAsked).toBe(true));
    commands.switchTreeView({ arg: { viewId: 'machine' } });
    commands.openNode({
      arg: { viewId: 'machine', nodeId: 'global/instructions' },
    });

    commands.openNode({ arg: { viewId: 'machine', nodeId: `entry:${PLAIN}` } });
    await vi.waitFor(() => expect(openedPaths(page)).toContain(PLAIN));
    rebuilt.resolve(listingOf([PLAIN, TARGET]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));

    const opened = openedPaths(page);
    expect({
      last: opened.at(-1),
      hasTarget: opened.includes(TARGET),
    }).toEqual({ last: PLAIN, hasTarget: false });
    await harness.stop();
  });

  // Breaks: a restore a newer open beat dropping its unsaved edits from the
  // next place written, toasting them as not restored, or not putting them
  // back once their doc opens.
  it('a restore a tree open beat keeps its edits until the user opens their doc', async () => {
    const rebuilt = Promise.withResolvers<unknown>();
    let isRebuildAsked = false;
    const edits = {
      path: TARGET,
      text: 'Edited.\n',
      baseText: TEXTS[TARGET],
    };
    const page = startDocsPage(
      rebuildingMain(rebuilt.promise, () => {
        isRebuildAsked = true;
      }),
    );
    const { harness } = page;
    await reloadWith(page, { [MACHINE_SOURCE_ID]: placeAt(TARGET, edits) }, []);
    const { commands } = harness.started();
    commands.showMode({ arg: undefined });
    await vi.waitFor(() => expect(isRebuildAsked).toBe(true));
    commands.switchTreeView({ arg: { viewId: 'machine' } });
    commands.openNode({
      arg: { viewId: 'machine', nodeId: 'global/instructions' },
    });
    commands.openNode({ arg: { viewId: 'machine', nodeId: `entry:${PLAIN}` } });
    await vi.waitFor(() => expect(openedPaths(page)).toContain(PLAIN));
    rebuilt.resolve(listingOf([PLAIN, TARGET]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    // A tree draw writes the place again.
    commands.openNode({
      arg: { viewId: 'machine', nodeId: 'global/instructions' },
    });
    const place = harness.state
      .read(docsPlaceSlot, 'test')
      .all()
      .get(MACHINE_SOURCE_ID);

    expect({
      openPath: place?.openPath,
      edits: place?.edits,
      mayStop: harness.started().mayStop?.(),
      toasted: harness.logs.filter(({ message }) =>
        message.includes('edits not restored'),
      ),
    }).toEqual({
      openPath: PLAIN,
      edits,
      mayStop: 'Save or discard the edits to target.md in Docs mode first',
      toasted: [],
    });
    openByMessage(page, TARGET);
    await vi.waitFor(() =>
      expect(harness.logs.map(({ message }) => message)).toContain(
        'restored edits on target.md',
      ),
    );
    await harness.stop();
  });

  // Breaks: a beaten restore's edits held for a doc the rebuilt index no
  // longer lists, which no open reaches, so `mayStop` refuses for good.
  it("a beaten restore's edits for a doc the index does not list are toasted and let the page stop", async () => {
    const rebuilt = Promise.withResolvers<unknown>();
    let isRebuildAsked = false;
    const edits = { path: TARGET, text: 'Edited.\n', baseText: TEXTS[TARGET] };
    const page = startDocsPage(
      rebuildingMain(rebuilt.promise, () => {
        isRebuildAsked = true;
      }),
    );
    const { harness } = page;
    await reloadWith(page, { [MACHINE_SOURCE_ID]: placeAt(TARGET, edits) }, []);
    harness.started().commands.showMode({ arg: undefined });
    await vi.waitFor(() => expect(isRebuildAsked).toBe(true));
    openByMessage(page, PLAIN);
    await vi.waitFor(() => expect(openedPaths(page)).toContain(PLAIN));
    rebuilt.resolve(listingOf([PLAIN]));
    await vi.waitFor(() =>
      expect(
        harness.logs.filter(({ message }) =>
          message.includes('edits not restored'),
        ),
      ).toEqual([
        expect.objectContaining({
          message: `toast error: Unsaved edits not restored: ${TARGET}`,
        }),
      ]),
    );

    expect(harness.started().mayStop?.()).toBeNull();
    await harness.stop();
  });

  // Breaks: a beaten restore's edits going over the edits the user typed in
  // their doc meanwhile, or dropped with no toast.
  it("a beaten restore's edits are toasted and dropped when the user already typed in their doc", async () => {
    const restoreRead = Promise.withResolvers<string>();
    let targetReads = 0;
    const serve = servingIndexOf([PLAIN, TARGET], []);
    const page = startDocsPage(async (method, ...args) => {
      if (method === 'readDoc' && args[0] === TARGET && targetReads++ === 0) {
        return restoreRead.promise;
      }
      return serve(method, ...args);
    });
    const { harness, editors } = page;
    const edits = { path: TARGET, text: 'Restored.\n', baseText: '# Doc' };
    await reloadWith(page, { [MACHINE_SOURCE_ID]: placeAt(TARGET, edits) }, []);
    const { commands } = harness.started();
    commands.showMode({ arg: undefined });
    await vi.waitFor(() => expect(targetReads).toBe(1));
    openByMessage(page, TARGET);
    await vi.waitFor(() => expect(openedPaths(page)).toContain(TARGET));
    commands.edit({ arg: undefined });
    editors.type('Typed.\n');
    restoreRead.resolve('# Doc');
    await vi.waitFor(() =>
      expect(
        harness.logs.filter(({ message }) =>
          message.includes('edits not restored'),
        ),
      ).toEqual([
        expect.objectContaining({
          message: `toast error: Unsaved edits not restored: ${TARGET}`,
        }),
      ]),
    );
    // A keystroke writes the place again.
    editors.type('Typed more.\n');
    const place = harness.state
      .read(docsPlaceSlot, 'test')
      .all()
      .get(MACHINE_SOURCE_ID);

    expect({ editor: editors.text(), edits: place?.edits?.text }).toEqual({
      editor: 'Typed more.\n',
      edits: 'Typed more.\n',
    });
    await harness.stop();
  });

  // Breaks: a held draft left out of its doc's editor when the doc opens by
  // a followed link, so it counts as unsaved until another open reaches it.
  it('a held draft goes back in its doc editor when the doc opens by a link', async () => {
    const rebuilt = Promise.withResolvers<unknown>();
    let isRebuildAsked = false;
    const edits = { path: TARGET, text: 'Edited.\n', baseText: TEXTS[TARGET] };
    const page = startDocsPage(
      rebuildingMain(rebuilt.promise, () => {
        isRebuildAsked = true;
      }),
    );
    const { harness, editors } = page;
    await reloadWith(page, { [MACHINE_SOURCE_ID]: placeAt(TARGET, edits) }, []);
    const { commands } = harness.started();
    commands.showMode({ arg: undefined });
    await vi.waitFor(() => expect(isRebuildAsked).toBe(true));
    openByMessage(page, PLAIN);
    await vi.waitFor(() => expect(openedPaths(page)).toContain(PLAIN));
    rebuilt.resolve(listingOf([PLAIN, GUIDE, TARGET]));
    openByMessage(page, GUIDE);
    await vi.waitFor(() => expect(openedPaths(page)).toContain(GUIDE));
    expect(openedPaths(page)).not.toContain(TARGET);

    commands.followLink({
      arg: { viewId: 'machine', href: 'target.md', title: '' },
    });

    await vi.waitFor(() =>
      expect(harness.logs.map(({ message }) => message)).toContain(
        'restored edits on target.md',
      ),
    );
    expect({
      opened: openedPaths(page).at(-1),
      editor: editors.text(),
      toasted: harness.logs.filter(({ message }) =>
        message.includes('edits not restored'),
      ),
    }).toEqual({ opened: TARGET, editor: 'Edited.\n', toasted: [] });
    await harness.stop();
  });

  // Breaks: a page reloaded under a running main throwing on a place an
  // older page wrote, before docs places held `trees`.
  it('a saved place of the older shape is dropped and the page starts', async () => {
    const readDocs: unknown[] = [];
    const page = startDocsPage(servingIndexOf([PLAIN], readDocs));
    const oldShape = {
      openPath: PLAIN,
      expanded: [],
      selectedId: null,
      filter: '',
      edits: null,
    } as unknown as DocsPlace;

    await reloadWith(page, { [MACHINE_SOURCE_ID]: oldShape }, []);
    page.harness.started().commands.showMode({ arg: undefined });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(readDocs).toEqual([]);
    await page.harness.stop();
  });
});

// An index read listing `paths`, each titled by its path, that can rebuild.
const listingOf = (paths: readonly string[]) => ({
  document: {
    schemaVersion: 5,
    generatedAt: '2026-11-05T00:00:00Z',
    entries: paths.map((path) => ownDoc(path, path)),
    contexts: [],
  },
  message: null,
  title: 'index',
  canRebuild: true,
});

// Main's side over an index listing `PLAIN`, `Main.md` missing, each doc
// reading its `TEXTS`, whose rebuild calls `asked` and answers `rebuilt`.
function rebuildingMain(rebuilt: Promise<unknown>, asked: () => void) {
  return async (method: string, ...args: unknown[]): Promise<unknown> => {
    switch (method) {
      case 'loadIndex':
        return listingOf([PLAIN]);
      case 'rebuildIndex':
        asked();
        return rebuilt;
      case 'wikiMainPath':
        return '/p/wiki/Main.md';
      case 'readDocIfPresent':
        return null;
      case 'readDoc':
        return TEXTS[args[0] as string];
      default:
        return { clones: [] };
    }
  };
}

// Main's side over an index listing `PLAIN` that can rebuild, `Main.md`
// missing, whose `held` method, or the `createDoc` reply's `writeDoc`, answers
// only through `answer`; `invoked` holds each method asked.
function heldMain(held: string) {
  const answer = Promise.withResolvers<unknown>();
  const invoked: string[] = [];
  const invoke = async (method: string, ...args: unknown[]) => {
    invoked.push(method);
    if (method === held) {
      return answer.promise;
    }
    switch (method) {
      case 'loadIndex':
      case 'rebuildIndex':
        return {
          document: {
            schemaVersion: 5,
            generatedAt: '2026-11-05T00:00:00Z',
            entries: [ownDoc(PLAIN, PLAIN)],
            contexts: [],
          },
          message: null,
          title: 'index',
          canRebuild: true,
        };
      case 'wikiMainPath':
        return '/p/wiki/Main.md';
      case 'readDocIfPresent':
        return null;
      case 'readDoc':
        return TEXTS[args[0] as string];
      case 'createDoc':
        return { path: '/p/wiki/Main.md', line: 1 };
      default:
        return { clones: [] };
    }
  };
  return { answer, invoked, invoke };
}

const INDEX_READ = {
  document: null,
  message: null,
  title: 'index',
  canRebuild: false,
};

const showDocsMode = (page: DocsPage) => {
  page.harness.started().commands.showMode({ arg: undefined });
};

describe('docs view after the page stops', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Breaks: a continuation of a call begun before the stop drawing, logging,
  // toasting, telling `docOpened` or asking main again once it lands.
  it.each<{
    case: string;
    held: string;
    isRejected?: boolean;
    reply?: unknown;
    // `invoked` holds each method main was asked.
    act(page: DocsPage, invoked: readonly string[]): Promise<void> | void;
  }>([
    {
      case: 'the first index read answered',
      held: 'loadIndex',
      reply: INDEX_READ,
      act: showDocsMode,
    },
    {
      case: 'the first index read failed',
      held: 'loadIndex',
      isRejected: true,
      act: showDocsMode,
    },
    {
      case: 'the first rebuild answered',
      held: 'rebuildIndex',
      reply: INDEX_READ,
      act: showDocsMode,
    },
    {
      case: 'a status read answered',
      held: 'pluginStatus',
      reply: { clones: [] },
      act: showDocsMode,
    },
    {
      case: 'a status read failed',
      held: 'pluginStatus',
      isRejected: true,
      act: showDocsMode,
    },
    {
      case: "an asked doc's read answered",
      held: 'readDoc',
      reply: TEXTS[PLAIN],
      act: (page) => openByMessage(page, PLAIN),
    },
    {
      case: "an asked doc's read failed",
      held: 'readDoc',
      isRejected: true,
      act: (page) => openByMessage(page, PLAIN),
    },
    {
      case: "a restore's read answered",
      held: 'readDoc',
      reply: TEXTS[PLAIN],
      act: async (page) => {
        await reloadWith(
          page,
          {
            [MACHINE_SOURCE_ID]: placeAt(PLAIN, {
              path: PLAIN,
              text: 'Edited.\n',
              baseText: TEXTS[PLAIN],
            }),
          },
          [],
        );
        showDocsMode(page);
      },
    },
    {
      case: "creating Main.md's write answered",
      held: 'writeDoc',
      act: createMainOnceRead,
    },
    {
      case: "creating Main.md's write failed",
      held: 'writeDoc',
      isRejected: true,
      act: createMainOnceRead,
    },
  ])(
    'a call landing after the stop does nothing ($case)',
    async ({ held, isRejected = false, reply, act }) => {
      const main = heldMain(held);
      const page = startDocsPage(main.invoke);
      const { harness } = page;
      await act(page, main.invoked);
      await vi.waitFor(() => expect(main.invoked).toContain(held));

      await harness.stop();
      const logged = harness.logs.length;
      const asked = main.invoked.length;
      const opened = openedPaths(page).length;
      if (isRejected) {
        main.answer.reject(new Error('main stopped'));
      } else {
        main.answer.resolve(reply);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect({
        logs: harness.logs.slice(logged).map(({ message }) => message),
        asked: main.invoked.slice(asked),
        opened: openedPaths(page).slice(opened),
      }).toEqual({ logs: [], asked: [], opened: [] });
    },
  );
});

// Shows Docs mode, waits for `Main.md`'s read, and creates it.
async function createMainOnceRead(page: DocsPage, invoked: readonly string[]) {
  showDocsMode(page);
  await vi.waitFor(() => expect(invoked).toContain('readDocIfPresent'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  page.harness.started().commands.createMain({ arg: { viewId: 'machine' } });
}

// Main's side over an empty index whose `wikiMainPath` answers `mainPath`;
// `invoked` holds each method asked.
function wikiMainServing(mainPath: string | null) {
  const invoked: string[] = [];
  const serving = servingIndexOf([], []);
  const invoke = async (method: string, ...args: unknown[]) => {
    invoked.push(method);
    return method === 'wikiMainPath' ? mainPath : serving(method, ...args);
  };
  return { invoked, invoke };
}

describe('docs binding on the page', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Breaks: a folders or homes change asking main for the Main page again, or
  // a wiki page or link prefixes change not asking.
  it.each([
    {
      given: 'folders and features homes only',
      next: {
        ...NO_DOCS_BINDING,
        globalFolders: [
          { path: '~/notes', referenceFiles: [], subfolders: [], skip: [] },
        ],
        features: {
          homes: ['{repo}/docs/features'],
          file: 'f.md',
          areaFolder: null,
        },
      },
      asks: 1,
    },
    {
      given: 'its wiki page',
      next: { ...NO_DOCS_BINDING, wikiMain: '~/wiki/Main.md' },
      asks: 2,
    },
    {
      given: 'its link prefixes',
      next: { ...NO_DOCS_BINDING, linkPrefixes: { 'w:': 'w@market' } },
      asks: 2,
    },
  ])(
    'bindingChanged_$given: AsksForTheMainPage$asks',
    async ({ next, asks }) => {
      const main = wikiMainServing('/p/wiki/Main.md');
      const page = startDocsPage(main.invoke);
      showDocsMode(page);
      await vi.waitFor(() =>
        expect(main.invoked).toContain('readDocIfPresent'),
      );
      const writer = page.harness.state.publish(docsBindingSlot);

      writer.set(next);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(
        main.invoked.filter((method) => method === 'wikiMainPath'),
      ).toHaveLength(asks);
      writer.dispose();
      await page.harness.stop();
    },
  );

  // Breaks: the Main key opening nothing in silence, or the wiki tree showing
  // its no-pages line, while no installed plugin names a wiki page.
  it('openMain_NoPageNamed_ToastsAndTheTreeLineSaysSo', async () => {
    const main = wikiMainServing(null);
    const page = startDocsPage(main.invoke);
    const { harness } = page;
    showDocsMode(page);
    await vi.waitFor(() => expect(main.invoked).toContain('wikiMainPath'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    harness.started().commands.openMain({ arg: undefined });
    await vi.waitFor(() =>
      expect(harness.logs.map(({ message }) => message)).toContain(
        `toast info: ${NO_WIKI_PAGE_TEXT}`,
      ),
    );

    const { sideBar } = harness.mode('docs.docs');
    const [line] = findAll(asFake(sideBar as HTMLElement), 'docs-line-slot');
    expect(line.textContent).toContain(NO_WIKI_PAGE_TEXT);
    await harness.stop();
  });
});
