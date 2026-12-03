import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createSessionFormPopups,
  type FormPopupHandle,
  type FormPopupView,
  type PopupForm,
  type SessionFormPopupsDeps,
} from './session-form-popups';
import { asFake, asHtml, FakeElement, installFakeDom } from './test-dom';

// One call a fake popup handle took, in call order across every popup.
type HandleCall =
  | ['add', string, string]
  | ['setStatus', string, string]
  | ['open', string]
  | ['dispose', string];

interface AddedPopup {
  sessionId: string;
  view: FormPopupView;
  restored: boolean;
  handle: FormPopupHandle & { visible: boolean };
}

// A fake sessions `addPopup` that records each popup, its handle, and every
// handle call in `calls`, each naming the popup's session and id.
function fakeAddPopup() {
  const added: AddedPopup[] = [];
  const calls: HandleCall[] = [];
  const addPopup: SessionFormPopupsDeps['addPopup'] = (
    sessionId,
    view,
    { restored },
  ) => {
    const name = `${sessionId}/${view.id}`;
    calls.push(['add', sessionId, view.id]);
    const handle: AddedPopup['handle'] = {
      visible: false,
      setStatus: (status) => calls.push(['setStatus', name, status]),
      open: () => calls.push(['open', name]),
      isVisible: () => handle.visible,
      dispose: () => calls.push(['dispose', name]),
    };
    added.push({ sessionId, view, restored, handle });
    return handle;
  };
  return { addPopup, added, calls };
}

// Form popups over `addPopup`, recording every `formShown` call, with
// `drawTabs` when given.
function popupsSetup(
  fake = fakeAddPopup(),
  popupId = 'form',
  drawTabs?: SessionFormPopupsDeps['drawTabs'],
): ReturnType<typeof fakeAddPopup> & {
  popups: ReturnType<typeof createSessionFormPopups>;
  formShown: [string, boolean][];
  beforeClose: ReturnType<typeof vi.fn>;
  shown: ReturnType<typeof vi.fn>;
} {
  const formShown: [string, boolean][] = [];
  const beforeClose = vi.fn((sessionId: string) => sessionId === 'closable');
  const closesAtOnce = vi.fn((sessionId: string) => sessionId === 'kept');
  const shown = vi.fn();
  const popups = createSessionFormPopups({
    addPopup: fake.addPopup,
    popupId,
    title: 'Form',
    icon: 'checklist',
    className: 'form-tab',
    statusPartId: 'forms.status',
    closesAtOnce,
    beforeClose,
    shown,
    formShown: (sessionId, isShown) => formShown.push([sessionId, isShown]),
    drawTabs,
  });
  return { ...fake, popups, formShown, beforeClose, shown };
}

function root(): HTMLElement {
  return asHtml(new FakeElement('div'));
}

// Form `formId` active alone in its popup, with `status`.
function single(status: string, formId = 'f1'): PopupForm {
  return {
    formId,
    status,
    count: 1,
    tabs: [{ formId, heading: `${formId} heading`, sender: null }],
  };
}

// Forms f1 and f2 in one popup, `formId` active, with `status`; f2 came from
// session w.
function pair(status: string, formId = 'f1'): PopupForm {
  return {
    formId,
    status,
    count: 2,
    tabs: [
      { formId: 'f1', heading: 'f1 heading', sender: null },
      { formId: 'f2', heading: 'f2 heading', sender: 'Form from w' },
    ],
  };
}

const NO_OWNERS: ReadonlySet<string> = new Set();

type Popups = ReturnType<typeof popupsSetup>['popups'];

describe('session form popups', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each<{
    name: string;
    before: (popups: Popups) => void;
    act: (popups: Popups) => void;
    calls: HandleCall[];
    formShown: [string, boolean][];
  }>([
    {
      name: 'a first mount adds the popup, opened by its add',
      before: () => undefined,
      act: (popups) => popups.mount('s1', 'f1', root(), false),
      calls: [['add', 's1', 'form']],
      formShown: [],
    },
    {
      name: 'a mount into a held popup opens it',
      before: (popups) => popups.mount('s1', 'f1', root(), false),
      act: (popups) => popups.mount('s1', 'f2', root(), false),
      calls: [['open', 's1/form']],
      formShown: [],
    },
    {
      name: 'a restored mount into a held popup opens nothing',
      before: (popups) => popups.mount('s1', 'f1', root(), false),
      act: (popups) => popups.mount('s1', 'f2', root(), true),
      calls: [],
      formShown: [],
    },
    {
      name: 'a first status reports the form shown',
      before: (popups) => popups.mount('s1', 'f1', root(), false),
      act: (popups) => popups.sync(() => single('Feature 0/2'), NO_OWNERS),
      calls: [['setStatus', 's1/form', 'Feature 0/2']],
      formShown: [['s1', true]],
    },
    {
      name: 'an unchanged status sends nothing',
      before: (popups) => {
        popups.mount('s1', 'f1', root(), false);
        popups.sync(() => single('Feature 0/2'), NO_OWNERS);
      },
      act: (popups) => popups.sync(() => single('Feature 0/2'), NO_OWNERS),
      calls: [],
      formShown: [],
    },
    {
      name: 'a changed status sends it and reports nothing',
      before: (popups) => {
        popups.mount('s1', 'f1', root(), false);
        popups.sync(() => single('Feature 0/2'), NO_OWNERS);
      },
      act: (popups) => popups.sync(() => single('Feature 1/2'), NO_OWNERS),
      calls: [['setStatus', 's1/form', 'Feature 1/2']],
      formShown: [],
    },
    {
      name: 'a null form disposes a shown popup and reports it gone',
      before: (popups) => {
        popups.mount('s1', 'f1', root(), false);
        popups.sync(() => single('Feature 0/2'), NO_OWNERS);
      },
      act: (popups) => popups.sync(() => null, NO_OWNERS),
      calls: [['dispose', 's1/form']],
      formShown: [['s1', false]],
    },
    {
      name: 'a null form before any status disposes and reports nothing',
      before: (popups) => popups.mount('s1', 'f1', root(), false),
      act: (popups) => popups.sync(() => null, NO_OWNERS),
      calls: [['dispose', 's1/form']],
      formShown: [],
    },
  ])('$name', ({ before, act, calls, formShown }) => {
    const setup = popupsSetup();
    before(setup.popups);
    setup.calls.length = 0;
    setup.formShown.length = 0;

    act(setup.popups);

    expect(setup.calls).toEqual(calls);
    expect(setup.formShown).toEqual(formShown);
  });

  // Breaks: two forms drawn at once in one popup, or a waiting form left out
  // of the status.
  it.each<{
    case: string;
    act: (popups: Popups, roots: Map<string, HTMLElement>) => void;
    hidden: Record<string, boolean>;
    status: string;
  }>([
    {
      case: 'the oldest form active with one waiting',
      act: (popups) => popups.sync(() => pair('Feature 0/2'), NO_OWNERS),
      hidden: { f1: false, f2: true },
      status: 'Feature 0/2 · 1 more',
    },
    {
      case: 'the waiting form active once the first left',
      act: (popups, roots) => {
        popups.sync(() => pair('Feature 0/2'), NO_OWNERS);
        roots.get('f1')?.remove();
        popups.sync(() => single('Feature 0/1', 'f2'), NO_OWNERS);
      },
      hidden: { f2: false },
      status: 'Feature 0/1',
    },
  ])(
    "shows only the active form's root and counts the rest: $case",
    ({ act, hidden, status }) => {
      const { popups, calls } = popupsSetup();
      const roots = new Map([
        ['f1', root()],
        ['f2', root()],
      ]);
      for (const [formId, formRoot] of roots) {
        popups.mount('s1', formId, formRoot, false);
      }

      act(popups, roots);

      expect(
        Object.fromEntries(
          Object.keys(hidden).map((formId) => [
            formId,
            roots.get(formId)?.hidden,
          ]),
        ),
      ).toEqual(hidden);
      expect(calls.at(-1)).toEqual(['setStatus', 's1/form', status]);
      expect(popups.statusPart.tooltip('s1')).toBe(status);
    },
  );

  // Breaks: a waiting form that never opens the popup.
  it('opens the popup for a second form that waits behind the first', () => {
    const { popups, calls } = popupsSetup();

    popups.mount('s1', 'f1', root(), false);
    popups.mount('s1', 'f2', root(), false);

    expect(calls).toEqual([
      ['add', 's1', 'form'],
      ['open', 's1/form'],
    ]);
  });

  // Breaks: a root the view removed kept and toggled.
  it('drops a root the view removed from the popup', () => {
    const { popups, added } = popupsSetup();
    const roots = { f1: root(), f2: root(), f3: root() };
    popups.mount('s1', 'f1', roots.f1, false);
    popups.mount('s1', 'f2', roots.f2, false);
    popups.sync(() => pair('Feature'), NO_OWNERS);

    roots.f1.remove();
    popups.sync(() => single('Feature', 'f2'), NO_OWNERS);
    popups.mount('s1', 'f3', roots.f3, false);
    popups.sync(() => ({ ...pair('Feature'), formId: 'f3' }), NO_OWNERS);

    expect({
      f1: roots.f1.hidden,
      f2: roots.f2.hidden,
      f3: roots.f3.hidden,
    }).toEqual({ f1: false, f2: true, f3: false });
    expect(asFake(added[0].view.element).childNodes.slice(1)).toEqual([
      asFake(roots.f2),
      asFake(roots.f3),
    ]);
  });

  // Breaks: an owner's row left without needs you while its form shows in
  // another session's popup.
  it.each<{
    case: string;
    before: (popups: Popups) => void;
    act: (popups: Popups) => void;
    formShown: [string, boolean][];
  }>([
    {
      case: 'an owner joins',
      before: () => undefined,
      act: (popups) => popups.sync(() => null, new Set(['w'])),
      formShown: [['w', true]],
    },
    {
      case: 'an owner leaves',
      before: (popups) => popups.sync(() => null, new Set(['w'])),
      act: (popups) => popups.sync(() => null, NO_OWNERS),
      formShown: [['w', false]],
    },
    {
      case: 'a popup session that is also an owner is told once',
      before: (popups) => popups.mount('s1', 'f1', root(), false),
      act: (popups) =>
        popups.sync(
          (sessionId) => (sessionId === 's1' ? single('Feature') : null),
          new Set(['s1']),
        ),
      formShown: [['s1', true]],
    },
    {
      case: 'a popup session, then an owner',
      before: (popups) => popups.mount('s1', 'f1', root(), false),
      act: (popups) =>
        popups.sync(
          (sessionId) => (sessionId === 's1' ? single('Feature') : null),
          new Set(['w']),
        ),
      formShown: [
        ['s1', true],
        ['w', true],
      ],
    },
  ])(
    'tells a row it needs the user for its popup or for a form it owns elsewhere: $case',
    ({ before, act, formShown }) => {
      const setup = popupsSetup();
      before(setup.popups);
      setup.formShown.length = 0;

      act(setup.popups);

      expect(setup.formShown).toEqual(formShown);
    },
  );

  it('mounts each root into the session popup after its tab strip, in mount order', () => {
    const { popups, added } = popupsSetup();
    const first = root();
    const second = root();

    popups.mount('s1', 'f1', first, false);
    popups.mount('s1', 'f2', second, false);

    expect(added).toHaveLength(1);
    expect(added[0].view).toMatchObject({
      id: 'form',
      title: 'Form',
      icon: 'checklist',
    });
    const [strip, ...rest] = asFake(added[0].view.element).childNodes;
    expect(strip.className).toBe('session-form-tabs');
    expect(rest).toEqual([asFake(first), asFake(second)]);
  });

  // Breaks: a strip shown over a lone form, a strip drawn again on every sync,
  // a strip left stale after the pick moved, or a draw whose anchors outlive
  // its popup.
  it.each<{
    case: string;
    drawsTabs: boolean;
    act: (popups: Popups) => void;
    tabCalls: string[];
    stripHidden: boolean;
  }>([
    {
      case: 'a lone form hides the strip and draws nothing',
      drawsTabs: true,
      act: (popups) => popups.sync(() => single('Feature'), NO_OWNERS),
      tabCalls: [],
      stripHidden: true,
    },
    {
      case: 'two forms show the strip and draw it once',
      drawsTabs: true,
      act: (popups) => popups.sync(() => pair('Feature'), NO_OWNERS),
      tabCalls: ['draw s1 f1 f1,f2'],
      stripHidden: false,
    },
    {
      case: 'an unchanged pair draws nothing again',
      drawsTabs: true,
      act: (popups) => {
        popups.sync(() => pair('Feature'), NO_OWNERS);
        popups.sync(() => pair('Feature 1/2'), NO_OWNERS);
      },
      tabCalls: ['draw s1 f1 f1,f2'],
      stripHidden: false,
    },
    {
      case: 'another active form draws again after disposing the last draw',
      drawsTabs: true,
      act: (popups) => {
        popups.sync(() => pair('Feature'), NO_OWNERS);
        popups.sync(() => pair('Feature', 'f2'), NO_OWNERS);
      },
      tabCalls: ['draw s1 f1 f1,f2', 'dispose f1', 'draw s1 f2 f1,f2'],
      stripHidden: false,
    },
    {
      case: 'a pair down to one form disposes the draw and hides the strip',
      drawsTabs: true,
      act: (popups) => {
        popups.sync(() => pair('Feature'), NO_OWNERS);
        popups.sync(() => single('Feature'), NO_OWNERS);
      },
      tabCalls: ['draw s1 f1 f1,f2', 'dispose f1'],
      stripHidden: true,
    },
    {
      case: 'a popup closing disposes its draw',
      drawsTabs: true,
      act: (popups) => {
        popups.sync(() => pair('Feature'), NO_OWNERS);
        popups.sync(() => null, NO_OWNERS);
      },
      tabCalls: ['draw s1 f1 f1,f2', 'dispose f1'],
      stripHidden: false,
    },
    {
      case: 'a popup forgotten disposes its draw',
      drawsTabs: true,
      act: (popups) => {
        popups.sync(() => pair('Feature'), NO_OWNERS);
        popups.forget('s1');
      },
      tabCalls: ['draw s1 f1 f1,f2', 'dispose f1'],
      stripHidden: false,
    },
    {
      case: 'a pair without drawTabs keeps the strip hidden',
      drawsTabs: false,
      act: (popups) => popups.sync(() => pair('Feature'), NO_OWNERS),
      tabCalls: [],
      stripHidden: true,
    },
  ])(
    'draws the tab strip for two or more forms: $case',
    ({ drawsTabs, act, tabCalls, stripHidden }) => {
      const drawn: string[] = [];
      const drawTabs: SessionFormPopupsDeps['drawTabs'] = (
        sessionId,
        strip,
        form,
      ) => {
        const tabIds = form.tabs.map((tab) => tab.formId).join(',');
        drawn.push(`draw ${sessionId} ${form.formId} ${tabIds}`);
        expect(asFake(strip).className).toBe('session-form-tabs');
        return {
          dispose: () => drawn.push(`dispose ${form.formId}`),
          reveal: () => undefined,
        };
      };
      const { popups, added } = popupsSetup(
        fakeAddPopup(),
        'form',
        drawsTabs ? drawTabs : undefined,
      );
      popups.mount('s1', 'f1', root(), false);
      popups.mount('s1', 'f2', root(), false);

      act(popups);

      expect(drawn).toEqual(tabCalls);
      expect(asFake(added[0].view.element).childNodes[0].hidden).toBe(
        stripHidden,
      );
    },
  );

  // Breaks: a strip drawn while the popup was hidden left scrolled to its
  // start when the popup shows, or a popup with no strip revealing one.
  it('revealsTheStripsActiveTab_WhenItsPopupIsShown', () => {
    const revealed: string[] = [];
    const drawTabs: SessionFormPopupsDeps['drawTabs'] = (sessionId) => ({
      dispose: () => undefined,
      reveal: () => revealed.push(sessionId),
    });
    const { popups, added } = popupsSetup(fakeAddPopup(), 'form', drawTabs);
    popups.mount('s1', 'f1', root(), false);
    popups.mount('s1', 'f2', root(), false);
    popups.mount('s2', 'g1', root(), false);
    popups.sync(
      (sessionId) => (sessionId === 's1' ? pair('Feature') : single('Feature')),
      NO_OWNERS,
    );

    added[0].view.shown();
    added[1].view.shown();

    expect(revealed).toEqual(['s1']);
  });

  it('asks beforeClose and closesAtOnce about the popup session and passes shown on', () => {
    const { popups, added, beforeClose, shown } = popupsSetup();
    popups.mount('closable', 'f1', root(), false);
    popups.mount('kept', 'f2', root(), false);

    expect(added[0].view.closesAtOnce()).toBe(false);
    expect(added[1].view.closesAtOnce()).toBe(true);
    expect(added[0].view.beforeClose(true)).toBe(true);
    expect(added[1].view.beforeClose(false)).toBe(false);
    added[1].view.shown();
    expect(beforeClose.mock.calls).toEqual([
      ['closable', true],
      ['kept', false],
    ]);
    expect(shown).toHaveBeenCalledOnce();
  });

  it.each([{ restored: true }, { restored: false }])(
    'hands its add whether the first form is restored: $restored',
    ({ restored }) => {
      const { popups, added } = popupsSetup();

      popups.mount('s1', 'f1', root(), restored);

      expect(added.map((popup) => popup.restored)).toEqual([restored]);
    },
  );

  it.each([
    { status: 'Feature 0/2', tooltip: 'Feature 0/2' },
    { status: '', tooltip: null },
    { status: null, tooltip: null },
  ])(
    'status part tooltip is the session status: $status',
    ({ status, tooltip }) => {
      const { popups } = popupsSetup();
      popups.mount('s1', 'f1', root(), false);
      popups.sync(() => single('earlier'), NO_OWNERS);

      popups.sync(
        (sessionId) =>
          sessionId === 's1' && status !== null ? single(status) : null,
        NO_OWNERS,
      );

      expect(popups.statusPart.id).toBe('forms.status');
      expect(popups.statusPart.tooltip('s1')).toBe(tooltip);
      expect(popups.statusPart.tooltip('s2')).toBeNull();
    },
  );

  it('adds a new popup for the next form once the last one left', () => {
    const { popups, calls } = popupsSetup();
    popups.mount('s1', 'f1', root(), false);
    popups.sync(() => single('Feature 0/2'), NO_OWNERS);
    popups.sync(() => null, NO_OWNERS);
    calls.length = 0;

    popups.mount('s1', 'f2', root(), false);
    popups.sync(() => single('Feature 0/1', 'f2'), NO_OWNERS);

    expect(calls).toEqual([
      ['add', 's1', 'form'],
      ['setStatus', 's1/form', 'Feature 0/1'],
    ]);
  });

  it('adds a new popup for a session it forgot, disposing nothing', () => {
    const { popups, calls } = popupsSetup();
    popups.mount('s1', 'f1', root(), false);

    popups.forget('s1');
    popups.mount('s1', 'f1', root(), false);

    expect(calls).toEqual([
      ['add', 's1', 'form'],
      ['add', 's1', 'form'],
    ]);
  });

  it('opens the session popup, and nothing for a session with none', () => {
    const { popups, calls } = popupsSetup();
    popups.mount('s1', 'f1', root(), false);
    calls.length = 0;

    popups.open('s1');
    popups.open('s2');

    expect(calls).toEqual([['open', 's1/form']]);
  });

  it('is shown while one of its popups is the visible surface', () => {
    const { popups, added } = popupsSetup();
    popups.mount('s1', 'f1', root(), false);
    popups.mount('s2', 'f2', root(), false);

    expect(popups.isShown()).toBe(false);
    added[1].handle.visible = true;
    expect(popups.isShown()).toBe(true);
  });

  it('gives forms and the primer one popup each in a session, in mount order', () => {
    const fake = fakeAddPopup();
    const forms = popupsSetup(fake, 'form').popups;
    const primer = popupsSetup(fake, 'primer').popups;

    primer.mount('s1', 'p1', root(), false);
    forms.mount('s1', 'f1', root(), false);

    expect(fake.calls).toEqual([
      ['add', 's1', 'primer'],
      ['add', 's1', 'form'],
    ]);
  });
});
