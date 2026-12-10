import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coreScopeSlot } from '../../../contracts/core-state';
import {
  type ChatEntry,
  type ChatImage,
  MAIN_AGENT_ID,
} from '../../../contracts/agent';
import type { EditorEvents, EditorHost } from '../../../contracts/editor';
import type { KeyedSlotWriter } from '../../../contracts/state';
import { NO_FENCES } from '../../../shared/page/markdown-mount.test-support';
import { asFake, findAll, installFakeDom } from '../../../shared/page/test-dom';
import {
  fakeDependency,
  noCounts,
  startPagePart,
} from '../../../shared/plugin-part-harness.test-support';
import { createRegistrations } from '../../../shared/registrations';
import {
  sessionsActiveSlot,
  sessionsPlaceSlot,
  type SessionRow,
  sessionsRowsSlot,
  type SessionsPageExports,
  sessionsPageKey,
} from '../../sessions/contract';
import { sessionRow } from '../../sessions/contract.test-support';
import {
  chatCommandsSlot,
  chatControlsSlot,
  chatDraftImagesSlot,
  chatEntriesSlot,
  chatFocusSlot,
  type ChatPlace,
  chatPlaceSlot,
  type ChatPageExports,
  chatQueuedSlot,
  chatReturnedSlot,
  type ChatSessionInfo,
  type ChatSessionState,
  chatSessionSlot,
} from '../contract';
import { chatPagePart } from './start';
import { fakeListPickerService } from '../../../shared/page/fake-list-picker-service.test-support';

const ROW = sessionRow('s1', { label: 'row', hostSessionId: 'host-1' });

const SESSION: ChatSessionState = {
  sessionId: 's1',
  projectDir: '/p',
  harness: 'fake',
  profile: 'work',
  entries: [],
  controls: [],
  activity: 'idle',
  background: 0,
  activeTime: { totalMs: 0, since: null },
  commands: [],
  running: false,
  pid: null,
  queued: [],
  compaction: null,
  returned: [],
  repo: 'p',
  branch: null,
  worktrees: [],
  headless: false,
  userStopped: false,
  blocked: null,
  chatOnly: false,
};

const notice = (id: string): ChatEntry => ({
  kind: 'notice',
  id,
  at: 1000,
  text: 'hi',
  tone: 'info',
  raw: [],
});

const TELL_USER: ChatEntry = {
  kind: 'tool',
  id: 't1',
  at: 1000,
  agentId: MAIN_AGENT_ID,
  toolUseId: 'use-t1',
  name: 'tell_user',
  input: { text: 'Done' },
  summary: 'Done',
  result: null,
  raw: [],
};

const PNG: ChatImage = { mediaType: 'image/png', data: 'cG5n' };

// One box an editor made: `type` changes its text as the user does.
interface FakeBox {
  text: string;
  type(text: string): void;
}

// Chat's page part on the part harness, over a sessions fake that files each tab
// with `consumer.track`, as its view does, and runs a tab's `shown` inside
// `addTab` when `isTabVisible` reads true then. `destroyEditor` is
// each editor's `destroy`, `setActivity` the fake's row activity call, and
// `tabAdded` hears each added tab's element. `boxes` gets each box made, in
// order, `invoked` each call to main, and `selected` the session id of each tab
// selected. `answers` answers the main methods it names in place of resolving.
function startChatPage(
  destroyEditor: () => void = () => undefined,
  isTabVisible: () => boolean = () => false,
  setActivity: SessionsPageExports['setActivity'] = () => undefined,
  tabAdded: (element: HTMLElement) => void = () => undefined,
  {
    boxes = [],
    invoked = [],
    restored = Promise.resolve(),
    holdsRestores = false,
    selected = [],
    answers = {},
  }: {
    boxes?: FakeBox[];
    invoked?: unknown[][];
    restored?: Promise<void>;
    holdsRestores?: boolean;
    selected?: string[];
    answers?: Record<string, Promise<unknown>>;
  } = {},
) {
  return startPagePart(chatPagePart, {
    invoke: (...args: unknown[]) => {
      invoked.push(args);
      const answer = answers[args[0] as string];
      if (answer !== undefined) {
        return answer;
      }
      return args[0] === 'restored' ? restored : Promise.resolve();
    },
    holdsRestores,
    services: {
      picker: fakeListPickerService(),
      editor: {
        create: (_parent: HTMLElement, text: string, events: EditorEvents) => {
          const box: FakeBox = {
            text,
            type(next) {
              box.text = next;
              events.changed(next);
            },
          };
          boxes.push(box);
          return {
            text: () => box.text,
            setText(next: string) {
              box.text = next;
            },
            destroy: destroyEditor,
            focus() {},
          };
        },
      } as unknown as EditorHost,
      markdown: {
        block: (text: string) => text,
        inline: (text: string) => text,
        document: (text: string) => Promise.resolve(text),
        ...NO_FENCES,
      },
    },
    dependencies: [
      fakeDependency(
        sessionsPageKey,
        (consumer) =>
          ({
            addTab: (
              sessionId: string,
              tab: { element: HTMLElement; shown(): void },
            ) => {
              tabAdded(tab.element);
              if (isTabVisible()) {
                tab.shown();
              }
              return consumer.track({
                dispose() {},
                select() {
                  selected.push(sessionId);
                },
                isVisible: isTabVisible,
              });
            },
            addRowPart: () => consumer.track({ dispose() {} }),
            activate() {},
            setActivity,
          }) as unknown as SessionsPageExports,
      ),
    ],
  });
}

// Writes each of `states` an unowned row and chat's slots, as main holds them,
// then tells the part the page is ready, so it draws a Sessions tab for each.
// Returns the writers of `chat.session` and `sessions.rows`.
function loadSessions(
  harness: ReturnType<typeof startChatPage>,
  states: ChatSessionState[],
) {
  const rows = harness.state.publish(sessionsRowsSlot);
  const session = harness.state.publish(chatSessionSlot);
  const entriesSlot = harness.state.publish(chatEntriesSlot);
  const controlsSlot = harness.state.publish(chatControlsSlot);
  const commandsSlot = harness.state.publish(chatCommandsSlot);
  const queuedSlot = harness.state.publish(chatQueuedSlot);
  const returnedSlot = harness.state.publish(chatReturnedSlot);
  for (const state of states) {
    const { entries, controls, commands, queued, returned, ...info } = state;
    rows.set(state.sessionId, { ...ROW, sessionId: state.sessionId });
    entriesSlot.replace(state.sessionId, entries);
    controlsSlot.set(state.sessionId, controls);
    commandsSlot.set(state.sessionId, commands);
    queuedSlot.set(state.sessionId, queued);
    returnedSlot.set(state.sessionId, returned);
    session.set(state.sessionId, info);
  }
  harness.ready();
  return { session, rows };
}

// Stops the page, leaves `places` and `images` in chat's place slots as the last
// page's, and starts it again.
async function reloadWith(
  harness: ReturnType<typeof startChatPage>,
  places: Record<string, ChatPlace>,
  images: Record<string, readonly ChatImage[]>,
) {
  await harness.stop();
  const placeSeed = harness.state.publish(chatPlaceSlot);
  for (const [sessionId, place] of Object.entries(places)) {
    placeSeed.set(sessionId, place);
  }
  placeSeed.dispose();
  const imagesSeed = harness.state.publish(chatDraftImagesSlot);
  for (const [sessionId, held] of Object.entries(images)) {
    imagesSeed.set(sessionId, held);
  }
  imagesSeed.dispose();
  await harness.restart();
}

const placeWith = (draft: string): ChatPlace => ({
  draft,
  focus: { stopId: null, following: true, anchorId: null },
  openRuns: [],
  openExpanders: {},
});

// The session ids each place slot holds keys for.
const placeKeys = (harness: ReturnType<typeof startChatPage>) => ({
  places: [...harness.state.read(chatPlaceSlot, 'test').all().keys()],
  images: [...harness.state.read(chatDraftImagesSlot, 'test').all().keys()],
});

// Lets a command run's settling handlers go.
async function flushRuns() {
  for (let turn = 0; turn < 5; turn++) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  installFakeDom(vi.stubGlobal);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('chat page part', () => {
  it.each(['fresh start', 'one tab held'])(
    'stop_LeavesNoLiveRegistration: %s',
    async (row) => {
      const harness = startChatPage();
      if (row === 'one tab held') {
        loadSessions(harness, [SESSION]);
        expect(harness.counts().observers).toBeGreaterThan(0);
      }

      await harness.stop();

      expect(harness.counts()).toEqual(noCounts);
    },
  );

  // Chat reads which sessions hold a saved place once, at its page start.
  it.each([
    { written: 'before chat page start', selects: [] },
    { written: 'after chat page start', selects: ['s1'] },
  ])(
    'newTab_SelectsOnlyWithNoSessionsPlaceAtStart: written $written',
    async ({ written, selects }) => {
      const selected: string[] = [];
      const harness = startChatPage(
        undefined,
        undefined,
        undefined,
        undefined,
        { selected },
      );
      const sessionsPlace = harness.state.publish(sessionsPlaceSlot);
      sessionsPlace.set('s1', {
        selectedTabId: 'chat',
        selections: 1,
        hiddenPopupIds: [],
      });
      if (written === 'before chat page start') {
        await harness.restart();
      }

      loadSessions(harness, [SESSION]);

      expect(selected).toEqual(selects);
    },
  );

  it('chatFocus_Start_WritesNull', async () => {
    const harness = startChatPage();

    expect(harness.state.read(chatFocusSlot, 'test').get()).toBeNull();
    await harness.stop();
  });

  it('stop_OneTabsDestroyThrows_TearsDownEveryTab', async () => {
    // A tab whose entries hold a stop settles its cursor on its first draw,
    // which reads the list's scroll padding.
    vi.stubGlobal('getComputedStyle', () => ({ scrollPaddingBottom: '0px' }));
    const destroyEditor = vi.fn<() => void>();
    destroyEditor.mockImplementationOnce(() => {
      throw new Error('box gone');
    });
    const harness = startChatPage(destroyEditor);
    const withImage: ChatEntry = {
      id: 'entry-1',
      at: 1000,
      kind: 'user',
      text: 'hi',
      images: [PNG],
      delivery: null,
      raw: [],
    };
    loadSessions(harness, [
      { ...SESSION, entries: [withImage] },
      { ...SESSION, sessionId: 's2' },
    ]);
    harness.started().commands.openImage({
      arg: { sessionId: 's1', entryId: 'entry-1', index: 0 },
    });
    expect(harness.counts().observers).toBeGreaterThan(0);

    await expect(harness.stop()).rejects.toThrow('box gone');

    expect(harness.counts()).toEqual(noCounts);
    expect(harness.logs).toContainEqual({
      source: 'chat',
      message: 'image viewer closed',
    });
  });

  it.each<{
    method: string;
    act(harness: ReturnType<typeof startChatPage>): void;
  }>([
    { method: 'loaded', act: () => undefined },
    {
      method: 'stopAll',
      act: (harness) => harness.started().commands.stopAll({ arg: undefined }),
    },
    {
      method: 'recentFolders',
      act: (harness) =>
        harness.started().commands.newSession({ arg: undefined }),
    },
  ])(
    'logs and toasts nothing for a $method failure landing after the part stopped',
    async ({ method, act }) => {
      let refuse: (error: Error) => void = () => undefined;
      const answer = new Promise<unknown>((_resolve, reject) => {
        refuse = reject;
      });
      const harness = startChatPage(
        undefined,
        undefined,
        undefined,
        undefined,
        { answers: { [method]: answer } },
      );
      act(harness);
      await harness.stop();
      const logsAtStop = harness.logs.length;

      refuse(new Error('main gone'));
      await flushRuns();

      expect(harness.logs.slice(logsAtStop)).toEqual([]);
    },
  );

  it('sessionRemoved_HeldTab_DestroysItsBoxOnce', async () => {
    const destroyEditor = vi.fn<() => void>();
    const harness = startChatPage(destroyEditor);
    const { rows } = loadSessions(harness, [SESSION]);

    rows.delete(SESSION.sessionId);

    expect(destroyEditor).toHaveBeenCalledOnce();
    await harness.stop();
  });

  it.each<{
    case: string;
    act(
      harness: ReturnType<typeof startChatPage>,
      rows: KeyedSlotWriter<SessionRow>,
    ): void;
  }>([
    {
      case: 'the session becomes active',
      act: (harness) => harness.state.publish(sessionsActiveSlot).set('s1'),
    },
    {
      case: 'the row changes host id',
      act: (_harness, rows) =>
        rows.set('s1', { ...ROW, hostSessionId: 'host-2' }),
    },
  ])('unseenTurn_ClearsRowActivity: $case', async ({ act }) => {
    const words: (string | undefined)[] = [];
    const harness = startChatPage(
      () => undefined,
      () => false,
      (_sessionId, _source, activity) => words.push(activity?.word),
    );
    const { session, rows } = loadSessions(harness, [
      { ...SESSION, running: true },
    ]);
    const info = session.get('s1') as ChatSessionInfo;
    session.set('s1', { ...info, activity: 'working' });
    session.set('s1', { ...info, activity: 'idle' });
    expect(words.at(-1)).toBe('done');

    act(harness, rows);

    expect(words.at(-1)).toBeUndefined();
    await harness.stop();
  });

  it('start_ScopeSlotChanges_TellsTabStops', async () => {
    let isTabVisible = true;
    const harness = startChatPage(
      () => undefined,
      () => isTabVisible,
    );
    const leave = vi.fn<() => void>();
    const view = harness
      .started()
      .exports?.(createRegistrations()) as ChatPageExports;
    view.addComposerPart({
      id: 'part',
      order: 10,
      build: () => ({}),
      stop: { enter: () => true, leave },
    });
    loadSessions(harness, [SESSION]);
    harness.started().commands.nextEntry({ arg: undefined });
    const scope = harness.state.publish(coreScopeSlot);

    scope.set('other.view');
    expect(leave).not.toHaveBeenCalled();

    isTabVisible = false;
    scope.set('another.view');
    expect(leave).toHaveBeenCalledOnce();
    await harness.stop();
  });

  it('start_ComposerStops_OfferedInPartOrderNotAddOrder', async () => {
    const harness = startChatPage(
      () => undefined,
      () => true,
    );
    const entered: string[] = [];
    const view = harness
      .started()
      .exports?.(createRegistrations()) as ChatPageExports;
    for (const [id, order] of [
      ['strip', 20],
      ['offer', 10],
    ] as const) {
      view.addComposerPart({
        id,
        order,
        build: () => ({}),
        stop: {
          enter: () => {
            entered.push(id);
            return true;
          },
          leave: () => undefined,
        },
      });
    }
    loadSessions(harness, [SESSION]);

    harness.started().commands.nextEntry({ arg: undefined });

    expect(entered).toEqual(['offer']);
    await harness.stop();
  });

  it('sectionHead_Click_RunsToggleSectionAndCollapsesThePart', async () => {
    const tabs: HTMLElement[] = [];
    const harness = startChatPage(
      () => undefined,
      () => false,
      () => undefined,
      (element) => tabs.push(element),
    );
    loadSessions(harness, [SESSION]);
    const [head] = findAll(asFake(tabs[0]), 'chat-side-section-head');

    head.click();
    await flushRuns();

    expect(harness.logs).toContainEqual({
      source: 'chat',
      message: 'section Main agent collapsed',
    });
    await harness.stop();
  });

  it('reload_restores_draft_images_and_place', async () => {
    vi.stubGlobal('getComputedStyle', () => ({ scrollPaddingBottom: '0px' }));
    const boxes: FakeBox[] = [];
    const invoked: unknown[][] = [];
    const harness = startChatPage(
      () => undefined,
      () => true,
      () => undefined,
      () => undefined,
      { boxes, invoked },
    );
    const { session } = loadSessions(harness, [
      { ...SESSION, entries: [notice('n1'), notice('n2')] },
    ]);
    // The tab's box is the last made: the dialogs make theirs at start.
    boxes.at(-1)?.type('typed before the reload');
    harness.started().commands.prevEntry({ arg: undefined });

    await reloadWith(harness, {}, { s1: [PNG] });
    const info = session.get('s1') as ChatSessionInfo;
    session.set('s1', { ...info, running: true });

    expect(
      harness.state.read(chatPlaceSlot, 'test').get('s1')?.focus.stopId,
    ).toBe('n1');
    invoked.length = 0;
    harness.started().commands.send({ arg: undefined });
    expect(invoked).toContainEqual([
      'send',
      's1',
      { text: 'typed before the reload', images: [PNG] },
      true,
    ]);
    await harness.stop();
  });

  it('row_removed_clears_the_place', async () => {
    const harness = startChatPage();
    const { rows } = loadSessions(harness, [SESSION]);
    await reloadWith(harness, { s1: placeWith('draft') }, { s1: [PNG] });
    expect(placeKeys(harness)).toEqual({ places: ['s1'], images: ['s1'] });

    rows.delete('s1');

    expect(placeKeys(harness)).toEqual({ places: [], images: [] });
    await harness.stop();
  });

  it('row_gone_during_reload_is_pruned', async () => {
    const harness = startChatPage();
    harness.state.publish(sessionsRowsSlot).set('s1', ROW);

    await reloadWith(
      harness,
      { s1: placeWith('kept'), gone: placeWith('gone') },
      { s1: [PNG], gone: [PNG] },
    );

    expect(placeKeys(harness)).toEqual({ places: ['s1'], images: ['s1'] });
    await harness.stop();
  });

  // The view owns the rule; this proves the part hands it the rows.
  it('restoredInvoke_IsTracked', async () => {
    const restored = Promise.withResolvers<void>();
    const harness = startChatPage(undefined, undefined, undefined, undefined, {
      restored: restored.promise,
    });

    expect(harness.restores).toContain(restored.promise);
    await harness.stop();
  });

  // A row chat's restore reopens after the restart keeps its keys: the prune
  // runs only once the restore window settles.
  it('prune_WaitsForTheRestoresToSettle', async () => {
    const harness = startChatPage(undefined, undefined, undefined, undefined, {
      holdsRestores: true,
    });
    const rows = harness.state.publish(sessionsRowsSlot);

    await reloadWith(harness, { r: placeWith('kept') }, { r: [PNG] });
    const afterRestart = placeKeys(harness);
    rows.set('r', sessionRow('r', { hostSessionId: 'host-r' }));
    harness.settleRestores();

    expect([afterRestart, placeKeys(harness)]).toEqual([
      { places: ['r'], images: ['r'] },
      { places: ['r'], images: ['r'] },
    ]);
    await harness.stop();
  });

  it('mayStop_TypedDraft_NamesTheRowsChat', async () => {
    const boxes: FakeBox[] = [];
    const harness = startChatPage(
      () => undefined,
      () => false,
      () => undefined,
      () => undefined,
      { boxes },
    );
    loadSessions(harness, [SESSION]);
    // The tab's box is the last made: the dialogs make theirs at start.
    boxes.at(-1)?.type('not sent yet');

    expect(harness.started().mayStop?.()).toBe(
      "Send or clear the draft in row's chat first",
    );
    await harness.stop();
  });

  it('stopThenStart_StartsAgain', async () => {
    const harness = startChatPage();

    await harness.restart();

    expect(harness.started().exports).toBeTypeOf('function');
  });

  it.each([
    {
      member: 'addSlashCommand',
      add: (view: ChatPageExports) =>
        view.addSlashCommand({ name: 'same', run: () => undefined } as never),
    },
    {
      member: 'addComposerPart',
      add: (view: ChatPageExports) =>
        view.addComposerPart({ id: 'same', order: 10, build: () => ({}) }),
    },
    {
      member: 'addStatusPart',
      add: (view: ChatPageExports) =>
        view.addStatusPart({ id: 'same', build: () => ({}) }),
    },
  ])('exports_ConsumerDisposed_FreesTheName: $member', ({ add }) => {
    const harness = startChatPage();
    const viewOf = (consumer: ReturnType<typeof createRegistrations>) =>
      harness.started().exports?.(consumer) as ChatPageExports;
    const first = createRegistrations();
    add(viewOf(first));

    first.dispose();

    expect(() => add(viewOf(createRegistrations()))).not.toThrow();
  });

  // Breaks if one consumer's dispose drops a message tool another still holds,
  // or the last dispose leaves its calls drawn as messages.
  it('exports_MessageToolAddedTwice_DrawsUntilTheLastDispose', async () => {
    // A drawn assistant message reads the list's scroll padding.
    vi.stubGlobal('getComputedStyle', () => ({ scrollPaddingBottom: '0px' }));
    const tabs: HTMLElement[] = [];
    const harness = startChatPage(
      () => undefined,
      () => false,
      () => undefined,
      (element) => tabs.push(element),
    );
    const viewOf = (consumer: ReturnType<typeof createRegistrations>) =>
      harness.started().exports?.(consumer) as ChatPageExports;
    const first = createRegistrations();
    const second = createRegistrations();
    viewOf(first).addMessageTool('tell_user');
    viewOf(second).addMessageTool('tell_user');
    loadSessions(harness, [{ ...SESSION, entries: [TELL_USER] }]);
    const messages = () => findAll(asFake(tabs[0]), 'chat-assistant').length;
    const counts = [messages()];

    first.dispose();
    counts.push(messages());
    second.dispose();
    counts.push(messages());

    expect(counts).toEqual([1, 1, 0]);
    await harness.stop();
  });
});
