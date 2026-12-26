import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DroppedFile, DropTarget } from '../../../contracts/drops';
import type { EditorHost, TextEditor } from '../../../contracts/editor';
import type { KeyHints } from '../../../contracts/plugin';
import { uiStateOver } from '../../../shared/fake-ui-state.test-support';
import { createEditorBoxes } from '../../../shared/page/editor-boxes';
import { insertionText } from '../../../shared/page/file-drop/file-chips';
import { createReducerStore } from '../../../shared/page/reducer-store';
import {
  asFake,
  type FakeElement,
  findAll,
  installFakeDom,
} from '../../../shared/page/test-dom';
import { FORMS_BOX_IDENTITY } from './boxes';
import { createFormsContributions } from './contributions';
import type { FormsAction } from './form-state';
import { fakeKitCommandsOf } from '../../../shared/page/layout-host/fake-kit-commands.test-support';
import { formsManifest } from '../manifest';
import { mountFormsView } from './forms-view';
import { apply, initialState, presentedRound, roundOf } from './test-rounds';
import defaultLayout from '../layouts/default/layout.js';
import type { Layout } from '../layouts/layout';
import {
  type RecordedAnchor,
  recordingAnchors,
  USER_LAYOUT,
  withUser,
} from '../../../shared/page/layout-host/test-layouts';
import { NO_FENCES } from '../../../shared/page/markdown-mount.test-support';
import { NEEDS_YOU_ACTIVITY, type RowActivity } from '../../sessions/contract';
import type { RoundPlace } from '../contract';
import { noLayoutState } from '../../../shared/page/layout-host/fake-layout-state.test-support';

// One `insert` call on an editor the host made.
interface Inserted {
  editor: TextEditor;
  text: string;
}

// An editor host whose editors record each insert into `inserted`; every
// cursor sits after an `x`.
function fakeHost(inserted: Inserted[]): EditorHost {
  return {
    create: (_parent, doc, events) => {
      const editor: TextEditor = {
        text: () => doc,
        setText: () => undefined,
        insert: (text) => {
          inserted.push({ editor, text });
        },
        charBeforeCursor: () => 'x',
        focus: () => events.focused(),
        blur: () => events.blurred(),
        destroy: () => undefined,
      };
      return editor;
    },
    createDocument: () => {
      throw new Error('not used by forms');
    },
    contains: () => false,
    takesChordKey: () => false,
    typeInto: () => {},
    onPendingKeys: () => ({ dispose: () => {} }),
    cancelPendingKeys: () => {},
    defineEx: () => ({ dispose() {} }),
    setKeymap: () => {},
  };
}

// A drop target the view registered, and whether its registration was
// disposed.
interface RegisteredTarget {
  target: DropTarget;
  isDisposed: boolean;
}

// One call to the view's `setScope` or `setResizeTarget`; a target is
// `'target'` when one was set, else null.
type ScopeCall = ['setScope', string] | ['setResizeTarget', 'target' | null];

// Round r1 open and active in its session's form popup, the visible surface,
// and each of `others` open in its own session's popup; `popup` is r1's popup
// element, `popups` every popup element by session, `added` each popup's
// session and id in add order, and `calls` logs every `setScope` and
// `setResizeTarget` call, in call order. The fake `addPopup` runs the popup's
// `shown` inside the call and reports it visible for r1's session alone, as
// sessions does for the focused session; `hidePopup` hides r1's popup.
// `targets` holds every drop target the view registered, `inserted` every
// insert into a box's editor, and `activities` every row activity the view
// set. `savedPlaces` stands for the places the last page saved; `restoredAdds`
// holds each added popup's session and whether it was added restored.
// `presented` is r1 as main presented it; `overlays` holds each element the
// view contributed to the overlay area, the cancel prompt's scrim, and `view`
// is the mounted view; `confirmScopes` logs each push and pop of the cancel
// prompt's key scope, and `keys` is what the kits anchor through.
function formPopupSetup(
  others: string[] = [],
  savedPlaces: ReadonlyMap<string, RoundPlace> = new Map(),
  presented = presentedRound('r1'),
  keys: Pick<KeyHints, 'keysFor' | 'onKeymapChanged' | 'anchor'> = {
    keysFor: () => null,
    onKeymapChanged: () => ({ dispose: () => undefined }),
    anchor: () => ({ dispose: () => undefined }),
  },
) {
  const calls: ScopeCall[] = [];
  const confirmScopes: string[] = [];
  const restoredAdds: [string, boolean][] = [];
  const activities: [string, string, RowActivity | null][] = [];
  const targets: RegisteredTarget[] = [];
  const inserted: Inserted[] = [];
  const overlays: FakeElement[] = [];
  const store = createReducerStore(
    initialState(
      [presented, ...others.map((roundId) => presentedRound(roundId))],
      presented.sessionId,
    ),
    apply,
  );
  const boxes = createEditorBoxes(
    fakeHost(inserted),
    { changed: () => undefined, activated: () => undefined },
    () => undefined,
    FORMS_BOX_IDENTITY,
  );
  const popups = new Map<string, FakeElement>();
  const added: [string, string][] = [];
  let isPopupHidden = false;
  const view = mountFormsView({
    areas: {
      overlay: {
        contribute: (element) => {
          overlays.push(asFake(element));
          return { dispose: () => undefined };
        },
      },
    },
    sessions: {
      addPopup: (sessionId, popupView, options) => {
        popups.set(sessionId, asFake(popupView.element));
        added.push([sessionId, popupView.id]);
        restoredAdds.push([sessionId, options?.restored === true]);
        const isPresented = sessionId === presented.sessionId;
        if (isPresented) {
          popupView.shown();
        }
        return {
          setStatus: () => undefined,
          open: () => undefined,
          hide: () => undefined,
          isVisible: () => isPresented && !isPopupHidden,
          dispose: () => undefined,
        };
      },
      setActivity: (sessionId, sourceId, activity) =>
        activities.push([sessionId, sourceId, activity]),
      addRowPart: () => ({ dispose: () => undefined }),
    },
    closesAtOnce: () => false,
    beforeClose: () => true,
    setScope: (scopeView) => calls.push(['setScope', scopeView]),
    setResizeTarget: (target) =>
      calls.push(['setResizeTarget', target === null ? null : 'target']),
    pushConfirmScope: () => {
      confirmScopes.push('push');
      return {
        pop: () => confirmScopes.push('pop'),
        dispose: () => undefined,
        onBaseChanged: () => ({ dispose: () => undefined }),
      };
    },
    store,
    boxes,
    markdown: {
      block: (text) => text,
      inline: (text) => text,
      document: async (text) => text,
      ...NO_FENCES,
    },
    keys,
    run: () => undefined,
    commands: fakeKitCommandsOf(formsManifest),
    contributions: createFormsContributions(),
    platform: 'macos',
    state: noLayoutState,
    uiState: uiStateOver(new Map()),
    pageWidths: { watch: () => ({ dispose: () => undefined }) },
    timers: { set: () => 0, clear: () => undefined },
    drops: {
      addTarget: (target) => {
        const registered = { target, isDisposed: false };
        targets.push(registered);
        return {
          dispose: () => {
            registered.isDisposed = true;
          },
        };
      },
      savePasted: () => Promise.reject(new Error('not used by forms')),
    },
    toast: () => undefined,
    log: () => undefined,
    savedPlaces,
  });
  const popup = popups.get(presented.sessionId);
  if (popup === undefined) {
    throw new Error('forms mounted no popup for r1');
  }
  return {
    store,
    boxes,
    sessionId: presented.sessionId,
    popup,
    popups,
    added,
    calls,
    targets,
    inserted,
    activities,
    hidePopup: () => {
      isPopupHidden = true;
    },
    restoredAdds,
    overlays,
    view,
    confirmScopes,
  };
}

// The round's items pane, which holds its cards.
function itemsPane(popup: FakeElement): FakeElement {
  const [items] = findAll(popup, 'items');
  return items;
}

// Whether the popup draws its round.
function roundShown(popup: FakeElement): boolean {
  const [round] = findAll(popup, 'round');
  return round.hidden !== true;
}

// The round's review pane.
function reviewPane(popup: FakeElement): FakeElement {
  const [review] = findAll(popup, 'review-pane');
  return review;
}

describe('form popup under the cancel prompt', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the review behind a cancel prompt asked from the review', () => {
    const { store, popup } = formPopupSetup();
    store.dispatch({ type: 'openReview' });

    store.dispatch({ type: 'askCancel' });

    expect(store.get().view).toBe('confirm');
    expect(itemsPane(popup).hidden).toBe(true);
    expect(reviewPane(popup).hidden).toBe(false);
  });
});

// A user layout drawing the cancel prompt's frame and body, the frame's body
// classed as `default`'s is.
const USER_CONFIRM: Layout = {
  dialogFrame(parent, input, kit) {
    const panel = kit.el(parent, 'section', 'user-frame');
    const body = kit.el(panel, 'div', 'ui-dialog-body');
    const actions = input.hasActions
      ? kit.el(panel, 'div', 'user-frame-actions')
      : null;
    return { element: panel, body, actions };
  },
  confirmBody: (parent, input, kit) =>
    kit.el(parent, 'p', 'user-confirm-body', input.body),
};

// The `data-layout` and `data-layout-owner` of the cancel prompt's frame root,
// the scrim's one child, and of its body root, the frame body's first child.
function confirmRootMarks(scrim: FakeElement) {
  expect(scrim.childNodes).toHaveLength(1);
  const [frame] = scrim.childNodes;
  const [body] = findAll(frame, 'ui-dialog-body');
  const [bodyRoot] = body.childNodes;
  return {
    frame: [frame.dataset.layout, frame.dataset.layoutOwner],
    body: [bodyRoot.dataset.layout, bodyRoot.dataset.layoutOwner],
  };
}

describe('form cancel prompt layout', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    {
      row: 'the setting names it',
      user: USER_LAYOUT,
      roundLayout: null,
      drawnBy: USER_LAYOUT,
    },
    {
      row: 'only the round names it',
      user: 'default',
      roundLayout: USER_LAYOUT,
      drawnBy: 'default',
    },
  ])(
    'cancelPrompt_Layout_FollowsTheSettingNotTheRound: $row',
    ({ user, roundLayout, drawnBy }) => {
      const presented = {
        ...presentedRound('r1'),
        round: { ...roundOf('r1'), layout: roundLayout },
      };
      const { store, view, overlays } = formPopupSetup(
        [],
        new Map(),
        presented,
      );
      view.setLayouts({
        ...withUser<Layout>(defaultLayout, USER_CONFIRM),
        user,
      });

      store.dispatch({ type: 'openReview' });
      store.dispatch({ type: 'askCancel' });

      expect(store.get().view).toBe('confirm');
      expect(confirmRootMarks(overlays[0])).toEqual({
        frame: [drawnBy, 'forms'],
        body: [drawnBy, 'forms'],
      });
    },
  );

  it('cancelPrompt_SetLayoutsSamePicks_DrawsNothingAgain', () => {
    let bodyDraws = 0;
    const counting: Layout = {
      confirmBody(parent, input, kit) {
        bodyDraws += 1;
        return kit.el(parent, 'p', '', input.body);
      },
    };
    const { view } = formPopupSetup();
    view.setLayouts(withUser<Layout>(defaultLayout, counting));
    expect(bodyDraws).toBe(1);

    view.setLayouts(withUser<Layout>(defaultLayout, counting));

    expect(bodyDraws).toBe(1);
  });
});

// A user layout whose frame and body each anchor a key, and whose frame draws
// its actions row as `user-frame-actions`.
const ANCHORING_CONFIRM: Layout = {
  dialogFrame(parent, input, kit) {
    const panel = kit.el(parent, 'section', 'user-frame');
    kit.keyHint(panel, 'forms.dismissConfirm', { label: 'user-frame' });
    const body = kit.el(panel, 'div', 'ui-dialog-body');
    const actions = input.hasActions
      ? kit.el(panel, 'div', 'user-frame-actions')
      : null;
    return { element: panel, body, actions };
  },
  confirmBody(parent, input, kit) {
    const root = kit.el(parent, 'p', 'user-confirm-body', input.body);
    kit.keyHint(root, 'forms.dismissConfirm', { label: 'user-body' });
    return root;
  },
};

// The anchors `ANCHORING_CONFIRM`'s frame and body drew, in draw order.
function layoutAnchors(anchors: RecordedAnchor[]): RecordedAnchor[] {
  return anchors.filter(
    (anchor) => anchor.label === 'user-frame' || anchor.label === 'user-body',
  );
}

describe('form cancel prompt redraw while asked', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('cancelPrompt_SetLayoutsWhileAsked_KeepsScrimAndScopeRedrawsFrame', () => {
    const { anchors, keys } = recordingAnchors();
    const { store, view, overlays, confirmScopes } = formPopupSetup(
      [],
      new Map(),
      presentedRound('r1'),
      keys,
    );
    store.dispatch({ type: 'openReview' });
    store.dispatch({ type: 'askCancel' });
    view.setLayouts(withUser<Layout>(defaultLayout, ANCHORING_CONFIRM));
    const drawn = layoutAnchors(anchors);
    expect(drawn).toHaveLength(2);

    view.setLayouts(withUser<Layout>(defaultLayout, { ...ANCHORING_CONFIRM }));

    const scrim = overlays[0];
    expect(scrim.hidden).not.toBe(true);
    expect(scrim.childNodes).toHaveLength(1);
    const [actions] = findAll(scrim.childNodes[0], 'user-frame-actions');
    expect(actions.childNodes).toHaveLength(2);
    expect(confirmScopes).toEqual(['push']);
    expect(drawn.every((anchor) => anchor.isDisposed)).toBe(true);
    const redrawn = layoutAnchors(anchors).slice(2);
    expect(redrawn).toHaveLength(2);
    expect(redrawn.every((anchor) => !anchor.isDisposed)).toBe(true);
  });

  it('dispose_DisposesThePromptsLastFrameAndBodyAnchors', () => {
    const { anchors, keys } = recordingAnchors();
    const { view } = formPopupSetup([], new Map(), presentedRound('r1'), keys);
    view.setLayouts(withUser<Layout>(defaultLayout, ANCHORING_CONFIRM));
    const drawn = layoutAnchors(anchors);
    expect(drawn).toHaveLength(2);
    expect(drawn.some((anchor) => anchor.isDisposed)).toBe(false);

    view.dispose();

    expect(drawn.every((anchor) => anchor.isDisposed)).toBe(true);
  });
});

describe('form popups of several sessions', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("draws an unfocused session's round in its popup while the focused round takes the keys", () => {
    const { store, popups, calls } = formPopupSetup(['r2']);
    const unfocused = popups.get('r2-session') as FakeElement;

    store.dispatch({ type: 'openReview' });

    expect(roundShown(unfocused)).toBe(true);
    expect(itemsPane(unfocused).hidden).toBe(false);
    expect(calls.at(-2)).toEqual(['setScope', 'review']);
    expect(store.get().activeFormId).toBe('r1');
  });

  it('restoredRound_AddsItsPopupRestored_NewRoundDoesNot', () => {
    const saved: RoundPlace = {
      focus: 0,
      reviewRow: 0,
      view: 'forms',
      confirmReturnView: 'review',
    };
    const { store, restoredAdds } = formPopupSetup(
      ['r2'],
      new Map([['r1', saved]]),
    );

    store.dispatch({ type: 'formShown', form: presentedRound('r3') });

    expect(restoredAdds).toEqual([
      ['r1-session', true],
      ['r2-session', false],
      ['r3-session', false],
    ]);
  });

  it('draws a round that arrives for an unfocused session', () => {
    const { store, popups } = formPopupSetup();

    store.dispatch({ type: 'formShown', form: presentedRound('r2') });

    const unfocused = popups.get('r2-session') as FakeElement;
    expect(roundShown(unfocused)).toBe(true);
    expect(itemsPane(unfocused).hidden).toBe(false);
  });

  // Breaks: both rounds drawn in one popup, or the second never shown.
  it('queues a second round in one popup and shows it once the first closes', () => {
    const { store, popup } = formPopupSetup();

    store.dispatch({
      type: 'formShown',
      form: { ...presentedRound('r2'), sessionId: 'r1-session' },
    });

    const [strip, r1Root, r2Root] = popup.childNodes;
    expect({
      children: popup.childNodes.length,
      stripHidden: strip.hidden,
      r1Hidden: r1Root.hidden,
      r2Hidden: r2Root.hidden,
      activeFormId: store.get().activeFormId,
    }).toEqual({
      children: 3,
      stripHidden: false,
      r1Hidden: false,
      r2Hidden: true,
      activeFormId: 'r1',
    });

    store.dispatch({ type: 'formClosed', formId: 'r1' });

    expect({
      children: popup.childNodes,
      stripHidden: strip.hidden,
      r2Hidden: r2Root.hidden,
      activeFormId: store.get().activeFormId,
      view: store.get().view,
    }).toEqual({
      children: [strip, r2Root],
      stripHidden: true,
      r2Hidden: false,
      activeFormId: 'r2',
      view: 'forms',
    });
  });
});

// A user layout drawing the popup's tab strip with one edge key.
const USER_STRIP: Layout = {
  tabStrip(parent, input, kit) {
    const row = kit.el(parent, 'nav', 'user-strip');
    kit.formEdge(row, 'start');
    for (const tab of input.tabs) {
      kit.tab(row, tab);
    }
    return { element: row };
  },
};

// Breaks: a layout change that leaves the popup's strip drawn by the old
// layout, a strip whose anchors outlive its close, or a view disposed with its
// strip's anchors and elements still held.
describe('form popup tab strip', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Two rounds in r1's popup, so its strip shows, with the anchors the strip
  // made for the previous-form key.
  function twoFormPopup() {
    const { anchors, keys } = recordingAnchors();
    const setup = formPopupSetup([], new Map(), presentedRound('r1'), keys);
    setup.store.dispatch({
      type: 'formShown',
      form: { ...presentedRound('r2'), sessionId: 'r1-session' },
    });
    const strip = setup.popup.childNodes[0];
    const prevAnchors = () =>
      anchors.filter((anchor) => anchor.command === 'forms.prevForm');
    return { ...setup, strip, prevAnchors };
  }

  it('setLayouts_UserTabStrip_RedrawsTheStripWithThatLayout', () => {
    const { view, strip, prevAnchors } = twoFormPopup();
    expect(findAll(strip, 'form-tabs')).toHaveLength(1);
    const drawnByDefault = prevAnchors();
    expect(drawnByDefault).toHaveLength(2);

    view.setLayouts(withUser<Layout>(defaultLayout, USER_STRIP));

    expect(findAll(strip, 'form-tabs')).toHaveLength(0);
    expect(findAll(strip, 'user-strip')).toHaveLength(1);
    expect(findAll(strip, 'form-tab-button')).toHaveLength(2);
    expect(drawnByDefault.every((anchor) => anchor.isDisposed)).toBe(true);
    const redrawn = prevAnchors().slice(2);
    expect(redrawn).toHaveLength(2);
    expect(redrawn.some((anchor) => anchor.isDisposed)).toBe(false);
  });

  it('formClosed_AfterARedraw_DisposesTheRedrawnStrip', () => {
    const { store, view, strip, prevAnchors } = twoFormPopup();
    view.setLayouts(withUser<Layout>(defaultLayout, USER_STRIP));

    store.dispatch({ type: 'formClosed', formId: 'r2' });

    expect(strip.hidden).toBe(true);
    expect(findAll(strip, 'user-strip')).toHaveLength(0);
    expect(prevAnchors().every((anchor) => anchor.isDisposed)).toBe(true);
  });

  it('dispose_RemovesTheTabStripAndDisposesItsAnchors', () => {
    const { view, strip, prevAnchors } = twoFormPopup();
    view.setLayouts(withUser<Layout>(defaultLayout, USER_STRIP));
    expect(findAll(strip, 'user-strip')).toHaveLength(1);

    view.dispose();

    expect(findAll(strip, 'user-strip')).toHaveLength(0);
    expect(prevAnchors().every((anchor) => anchor.isDisposed)).toBe(true);
  });
});

describe('form popup opening', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("a session's first round opens its popup, and the resize target is that round's split", () => {
    const { added, calls } = formPopupSetup();

    expect(added).toEqual([['r1-session', 'form']]);
    expect(calls.at(-1)).toEqual(['setResizeTarget', 'target']);
  });
});

describe('form popup row activity', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sets the session's row to needs you while its round shows, and clears it when the round closes", () => {
    const { store, sessionId, activities } = formPopupSetup();

    store.dispatch({ type: 'formClosed', formId: 'r1' });

    expect(activities).toEqual([
      [sessionId, 'forms', NEEDS_YOU_ACTIVITY],
      [sessionId, 'forms', null],
    ]);
  });

  // Breaks: the owner's row left quiet while its round shows elsewhere.
  it("marks the owner's row needs you while its round shows in another session's popup", () => {
    const { store, activities } = formPopupSetup();

    store.dispatch({
      type: 'formShown',
      form: { ...presentedRound('r2'), sessionId: 'r1-session' },
    });
    store.dispatch({ type: 'formClosed', formId: 'r2' });

    expect(activities).toEqual([
      ['r1-session', 'forms', NEEDS_YOU_ACTIVITY],
      ['r2-session', 'forms', NEEDS_YOU_ACTIVITY],
      ['r2-session', 'forms', null],
    ]);
  });
});

describe('form popup resize target', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each<{
    action: string;
    isHidden: boolean;
    actions: FormsAction[];
    last: ScopeCall[];
  }>([
    {
      action: 'none, the round shows',
      isHidden: false,
      actions: [],
      last: [
        ['setScope', 'forms'],
        ['setResizeTarget', 'target'],
      ],
    },
    {
      // The cancel prompt is asked from the review.
      action: 'askCancel',
      isHidden: false,
      actions: [{ type: 'openReview' }, { type: 'askCancel' }],
      last: [
        ['setScope', 'confirm'],
        ['setResizeTarget', 'target'],
      ],
    },
    {
      // A hidden popup sets no scope, so the round's from its first show stays
      // last.
      action: 'openReview with the popup hidden',
      isHidden: true,
      actions: [{ type: 'openReview' }],
      last: [
        ['setScope', 'forms'],
        ['setResizeTarget', 'target'],
      ],
    },
  ])(
    '$action sets the scope, then the resize target',
    ({ isHidden, actions, last }) => {
      const { store, calls, hidePopup } = formPopupSetup();
      if (isHidden) {
        hidePopup();
      }

      for (const action of actions) {
        store.dispatch(action);
      }

      expect(calls.slice(-2)).toEqual(last);
    },
  );

  it('a closed last round leaves the scope to the surface under its popup', () => {
    const { store, calls } = formPopupSetup();
    const before = calls.length;

    store.dispatch({ type: 'formClosed', formId: 'r1' });

    expect(calls.slice(before)).toEqual([]);
  });
});

describe('form popup drop target', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const file: DroppedFile = {
    name: 'a.md',
    mediaType: 'text/markdown',
    path: '/d/a.md',
    bytes: async () => new Uint8Array(),
  };

  it.each<{ name: string; actions: FormsAction[] }>([
    { name: 'its pane focused', actions: [] },
    {
      name: 'its pane unfocused by a Chat pane',
      actions: [{ type: 'sessionActivated', sessionId: 'chat-session' }],
    },
  ])('roundView_DropTarget_FollowsTheRound with $name', async ({ actions }) => {
    const { store, boxes, popup, targets, inserted } = formPopupSetup(['r2']);
    for (const action of actions) {
      store.dispatch(action);
    }
    const [roundRoot] = findAll(popup, 'round');
    const r1Targets = targets.filter(
      ({ target }) => asFake(target.element) === roundRoot,
    );
    expect(r1Targets).toHaveLength(1);
    const [r1Target] = r1Targets;

    r1Target.target.take([file]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(inserted.map(({ text }) => text)).toEqual([
      insertionText(['/d/a.md'], 'x'),
    ]);
    expect(boxes.boxOf(inserted[0].editor)?.roundId).toBe('r1');

    store.dispatch({ type: 'formClosed', formId: 'r1' });

    expect(targets.map(({ isDisposed }) => isDisposed)).toEqual(
      targets.map((registered) => registered === r1Target),
    );
  });
});
