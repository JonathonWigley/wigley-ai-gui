import type { Timers } from '../../../contracts/ambient';
import type { CommandId } from '../../../contracts/commands';
import type { Disposable } from '../../../contracts/disposable';
import type { PageDrops } from '../../../contracts/drops';
import type { ContentScroll, ScrollStep } from '../../../contracts/editor';
import type { PluginLog } from '../../../contracts/log';
import type { MarkdownRenderer } from '../../../contracts/markdown';
import type { ResizeTarget } from '../../../contracts/panes';
import type { OsName } from '../../../contracts/platform';
import type {
  KeyHints,
  PluginAreas,
  PushedScope,
  ShownLayouts,
  ToastTone,
} from '../../../contracts/plugin';
import type { LayoutState } from '../../../contracts/state';
import type { UiState } from '../../../contracts/ui-state';
import { callEach } from '../../../shared/call-each';
import { createConfirmPrompt } from '../../../shared/page/confirm-prompt';
import type { DrawnPart } from '../../../shared/page/layout-host/draw-part';
import type { DialogFramePart } from '../../../shared/page/ui/dialog';
import {
  boxDropTake,
  type EditorBoxes,
} from '../../../shared/page/editor-boxes';
import {
  createSessionFormPopups,
  type PopupForm,
  type SessionFormPopups,
  type TabsDraw,
} from '../../../shared/page/session-form-popups';
import {
  activeForm,
  ownersShownElsewhere,
  popupFormOf,
  sessionPaneView,
} from '../../../shared/page/session-forms';
import {
  NEEDS_YOU_ACTIVITY,
  type SessionsPageExports,
} from '../../sessions/contract';
import type { RoundPlace } from '../contract';
import { formsCommand, formsScope } from '../ids';
import defaultLayout from '../layouts/default/layout.js';
import type { Layout } from '../layouts/layout';
import { type BoxRef, isBoxInRoundView, isBoxShown } from './boxes';
import type { FormsContributions } from './contributions';
import type { PageWidthReports } from './page-widths';
import {
  type FormsAction,
  type FormsState,
  type FormsStore,
} from './form-state';
import {
  drawFormsConfirmBody,
  drawFormsDialogFrame,
} from './layout/layout-dialog';
import { type DrawnTabStrip, drawTabStrip } from './layout/layout-panes';
import {
  isSamePick,
  type LayoutDialogPart,
  layoutChain,
  type LayoutPick,
  pickLayout,
} from './layout/layout-resolver';
import type { RoundState } from './round-model';
import type { KitCommands } from '../../../shared/page/layout-host/base-kit';
import { createRoundView, type RoundView } from './round-view';
import { sessionTitle } from './view-model';

// `closesAtOnce` says whether the close key ends the session's round with it;
// `beforeClose` answers whether the session may close. `setScope` sets the
// key scope to the forms view while a form popup is the visible surface, and
// `setResizeTarget` then sets the divider the resize keys move: the shown
// round's split, or null while idle. `pushConfirmScope` lays the cancel
// prompt's scope over it. `platform` is the OS key hints are drawn for;
// `uiState` keeps the rail's dragged width, which every round's rail opens at;
// `timers` runs each round's split resize prompt linger. `commands`,
// `contributions` and `state` reach every round view's kits and cards, and
// `commands` and `state` the cancel prompt's kits. Each round view is a drop
// target through `drops`, typing files into the round's box used last.
// `savedPlaces` holds the places the last page saved, read once
// at start: a round it holds was shown before the reload, and its popup comes
// back hidden or shown as that page left it.
export interface FormsViewDeps {
  areas: Pick<PluginAreas, 'overlay'>;
  sessions: Pick<
    SessionsPageExports,
    'addPopup' | 'addRowPart' | 'setActivity'
  >;
  closesAtOnce(sessionId: string): boolean;
  beforeClose(sessionId: string): boolean;
  setScope(view: FormsState['view']): void;
  setResizeTarget(target: ResizeTarget | null): void;
  pushConfirmScope(): PushedScope;
  store: FormsStore;
  boxes: EditorBoxes<BoxRef>;
  markdown: MarkdownRenderer;
  keys: Pick<KeyHints, 'keysFor' | 'onKeymapChanged' | 'anchor'>;
  run(command: CommandId): void;
  commands: KitCommands;
  contributions: Pick<FormsContributions, 'cardParts' | 'reviewColumns'>;
  platform: OsName;
  state: LayoutState;
  uiState: UiState;
  // Hears the widths each round draws a live page at.
  pageWidths: PageWidthReports;
  timers: Timers;
  drops: Pick<PageDrops, 'addTarget' | 'savePasted'>;
  toast(text: string, tone: ToastTone): void;
  log: PluginLog;
  savedPlaces: ReadonlyMap<string, RoundPlace>;
}

// The layouts every round view picks its cards and panes from, and the cancel
// prompt its frame and body.
interface ActiveLayouts {
  shown: ShownLayouts<Layout>;
}

// A cancel prompt part's last draw, and the pick it drew with.
interface PickedDraw<R> {
  draw: DrawnPart<R>;
  pick: LayoutPick;
}

// The cancel prompt's last frame and body draws; null until the first.
interface ConfirmDraws {
  frame: PickedDraw<DialogFramePart> | null;
  body: PickedDraw<{ element: HTMLElement }> | null;
}

// A session popup's tab strip draw, with the strip it drew into and the popup
// form it drew, kept so a layout change can draw it again.
interface TabStripDraw extends PickedDraw<DrawnTabStrip> {
  strip: HTMLElement;
  form: PopupForm;
}

// `forgetSession` drops a session's form popup entry and destroys its round
// views once sessions dropped the popup, so the next render rebuilds a round
// still open for the session in a new form popup. `setLayouts` draws the
// cancel prompt and each popup's tab strip again when `shown` picks another
// layout for them, then hands `shown` to every open round view, which draws
// again each part whose layout changed, and rounds that open later are built
// with it. A round view's throw does not skip the rest; the first is rethrown
// once all have run. `rebuild` rebuilds every open round view with the
// layouts it holds, keeping its answers, as after a card part or review column
// is added or removed.
// `scrollBy` scrolls the active round's main column by `step`, down for 1 and
// up for -1; null when no round is active or it has no view yet. `dispose`
// destroys every open round view and disposes the cancel prompt's last frame
// and body draws and each popup's tab strip draw.
export interface FormsView {
  forgetSession(sessionId: string): void;
  setLayouts(shown: ShownLayouts<Layout>): void;
  rebuild(): void;
  scrollBy(step: ScrollStep, direction: 1 | -1): ContentScroll | null;
  dispose(): void;
}

// The whole forms UI: each round drawn in its session's form popup, focused or
// not, and the cancel prompt in the overlay layer, serving the active round,
// which alone takes keys. Every store change re-renders it; editors live in
// the round views and survive every render. While a form popup is the
// visible surface the key scope follows the view; the cancel prompt pushes its
// own scope over it and is dismissed when another view sets the scope. While
// the round sends, that dismiss waits: a failed send dismisses the prompt, and
// a sent round closes it with the round. Round views, the tab strips and the
// cancel prompt start on the default layout alone.
export function mountFormsView(deps: FormsViewDeps): FormsView {
  const { areas, store, boxes } = deps;
  const tabStrips = new Map<string, TabStripDraw>();
  const popups = createSessionFormPopups({
    addPopup: (sessionId, popup, options) =>
      deps.sessions.addPopup(sessionId, popup, options),
    popupId: 'form',
    title: 'Form',
    icon: 'checklist',
    className: 'form-tab',
    statusPartId: 'forms.status',
    closesAtOnce: (sessionId) => deps.closesAtOnce(sessionId),
    beforeClose: (sessionId) => deps.beforeClose(sessionId),
    shown: () => setBaseScope(deps.store.get()),
    formShown: (sessionId, shown) =>
      deps.sessions.setActivity(
        sessionId,
        'forms',
        shown ? NEEDS_YOU_ACTIVITY : null,
      ),
    drawTabs: (sessionId, strip, form) =>
      drawSessionTabStrip(sessionId, strip, form, tabStrips, active, deps),
  });
  const statusPart = deps.sessions.addRowPart(popups.statusPart);
  const dispatch = (action: FormsAction) => store.dispatch(action);
  // The cancel prompt draws its frame and body while it is made, so these are
  // declared before it.
  const active: ActiveLayouts = {
    shown: {
      layouts: new Map<string, Layout>([['default', defaultLayout]]),
      user: 'default',
    },
  };
  const confirmDraws: ConfirmDraws = { frame: null, body: null };
  const confirm = createConfirmPrompt({
    title: 'Cancel this form?',
    body: 'The agent is told the form was cancelled. Your answers stay saved.',
    keep: { label: 'Keep answering', command: formsCommand('dismissConfirm') },
    confirm: { label: 'Cancel form', command: formsCommand('confirmCancel') },
    scope: formsScope('confirm'),
    keys: deps.keys,
    run: (command) => deps.run(command),
    pushScope: () => deps.pushConfirmScope(),
    isAsked: () => store.get().view === 'confirm',
    isSending: () => (activeForm(store.get())?.sending ?? null) !== null,
    dismiss: () => dispatch({ type: 'dismissConfirm' }),
    log: deps.log,
    drawFrame(parent, input) {
      const pick = pickConfirmPart('dialogFrame', active.shown);
      const draw = drawFormsDialogFrame(parent, input, pick, deps);
      confirmDraws.frame?.draw.dispose();
      confirmDraws.frame = { draw, pick };
      return draw.built;
    },
    drawBody(body, parts) {
      const pick = pickConfirmPart('confirmBody', active.shown);
      const draw = drawFormsConfirmBody(body, parts, pick, deps);
      confirmDraws.body?.draw.dispose();
      confirmDraws.body = { draw, pick };
    },
  });
  areas.overlay.contribute(confirm.element);
  const roundViews = new Map<string, RoundView>();
  const shownRounds: RoundViews = { views: roundViews, dropTargets: new Map() };
  // Sets the key scope to the state's view, then the resize target to the
  // shown round's split; the core drops the target on each change of the base
  // scope.
  const setBaseScope = (state: FormsState) => {
    deps.setScope(state.view);
    const round = state.view === 'idle' ? null : activeForm(state);
    const roundView = round === null ? undefined : roundViews.get(round.formId);
    deps.setResizeTarget(roundView?.resizeTarget ?? null);
  };

  const render = () => {
    if (!confirm.settleOwedDismiss()) {
      return;
    }
    const state = store.get();
    syncRoundViews(state, shownRounds, popups, active, deps);
    popups.sync(
      (sessionId) =>
        popupFormOf(
          state,
          sessionId,
          sessionTitle,
          (round) => round.round.heading,
        ),
      ownersShownElsewhere(state),
    );
    for (const round of state.forms) {
      roundViews
        .get(round.formId)
        ?.update(round, sessionPaneView(state, round.formId, 'forms'));
    }
    confirm.setBaseScope(() => {
      if (popups.isShown()) {
        setBaseScope(state);
      }
    });
    const box = boxes.active();
    if (box !== null && !isBoxShown(state, box)) {
      boxes.leave();
    }
  };
  const storeSubscription = store.subscribe(render);
  render();
  return {
    forgetSession(sessionId) {
      popups.forget(sessionId);
      destroySessionRoundViews(sessionId, store.get(), shownRounds, deps);
    },
    setLayouts(shown) {
      active.shown = shown;
      if (isConfirmPickChanged(confirmDraws, shown)) {
        confirm.redraw();
      }
      redrawChangedTabStrips(tabStrips, active, deps);
      callEach(store.get().forms, (round) =>
        roundViews.get(round.formId)?.setLayouts(shown, round),
      );
    },
    rebuild() {
      for (const round of store.get().forms) {
        roundViews.get(round.formId)?.rebuild(round);
      }
    },
    scrollBy(step, direction) {
      const round = activeForm(store.get());
      const roundView =
        round === null ? undefined : roundViews.get(round.formId);
      return roundView?.scrollBy(step, direction) ?? null;
    },
    dispose() {
      callEach<() => void>(
        [
          () => statusPart.dispose(),
          () => storeSubscription.dispose(),
          () => confirmDraws.body?.draw.dispose(),
          () => confirmDraws.frame?.draw.dispose(),
          ...[...tabStrips.values()].map(
            (kept) => () => disposeTabStripDraw(kept),
          ),
          ...[...roundViews.keys()].map(
            (roundId) => () => destroyRoundView(roundId, shownRounds, deps),
          ),
        ],
        (step) => step(),
      );
      tabStrips.clear();
    },
  };
}

// The open rounds' views, and the drop target each view's element is, by
// round.
interface RoundViews {
  views: Map<string, RoundView>;
  dropTargets: Map<string, Disposable>;
}

// A round view per open round, in its session's form popup: built when the
// round appears, opening the popup, which is added when the session has none,
// restored hidden or shown as the last page left it for a round that page
// showed, and registered as a drop target; destroyed with its editors when the
// round leaves.
function syncRoundViews(
  state: FormsState,
  roundViews: RoundViews,
  popups: SessionFormPopups,
  active: ActiveLayouts,
  deps: FormsViewDeps,
) {
  for (const roundId of roundViews.views.keys()) {
    if (!state.forms.some((round) => round.formId === roundId)) {
      destroyRoundView(roundId, roundViews, deps);
    }
  }
  for (const round of state.forms) {
    if (!roundViews.views.has(round.formId)) {
      const roundView = showRound(round, popups, active, deps);
      roundViews.views.set(round.formId, roundView);
      roundViews.dropTargets.set(
        round.formId,
        addRoundDropTarget(round.formId, roundView, deps),
      );
    }
  }
}

// Files dropped or pasted on the round view go into the round's box used
// last, else its first box mounted, whether or not its pane has focus.
function addRoundDropTarget(
  roundId: string,
  roundView: RoundView,
  deps: FormsViewDeps,
): Disposable {
  const isShown = (box: BoxRef) => isBoxInRoundView(deps.store.get(), box);
  return deps.drops.addTarget({
    element: roundView.element,
    take: boxDropTake(() => deps.boxes.fileEditor(roundId, isShown), {
      savePasted: (file) => deps.drops.savePasted(file),
      toast: (text, tone) => deps.toast(text, tone),
      log: deps.log,
    }),
  });
}

function destroySessionRoundViews(
  sessionId: string,
  state: FormsState,
  roundViews: RoundViews,
  deps: Pick<FormsViewDeps, 'boxes'>,
) {
  for (const round of state.forms) {
    if (round.sessionId === sessionId && roundViews.views.has(round.formId)) {
      destroyRoundView(round.formId, roundViews, deps);
    }
  }
}

// Destroys the round's editors and forgets its boxes, disposes its drop
// target, removes its view, and disposes its anchors and stops it following
// keymap changes.
function destroyRoundView(
  roundId: string,
  roundViews: RoundViews,
  deps: Pick<FormsViewDeps, 'boxes'>,
) {
  deps.boxes.destroyForm(roundId);
  deps.boxes.forgetForm(roundId);
  roundViews.dropTargets.get(roundId)?.dispose();
  roundViews.dropTargets.delete(roundId);
  const roundView = roundViews.views.get(roundId);
  roundView?.dispose();
  roundView?.element.remove();
  roundViews.views.delete(roundId);
}

// The pick for the cancel prompt's `part`: the `forms.layout` setting's
// layout, then `default`. One prompt serves every round, so a round's or
// item's `layout` never picks it.
function pickConfirmPart(
  part: LayoutDialogPart,
  shown: ShownLayouts<Layout>,
): LayoutPick {
  return pickLayout(
    { dialog: part },
    layoutChain(null, null, shown.user),
    shown.layouts,
  );
}

// Whether `shown` picks another layout, or another layout object, for the
// cancel prompt's frame or body than its last draw did.
function isConfirmPickChanged(
  draws: ConfirmDraws,
  shown: ShownLayouts<Layout>,
): boolean {
  const isSameAsDrawn = (
    drawn: PickedDraw<unknown> | null,
    part: LayoutDialogPart,
  ) => drawn !== null && isSamePick(drawn.pick, pickConfirmPart(part, shown));
  return (
    !isSameAsDrawn(draws.frame, 'dialogFrame') ||
    !isSameAsDrawn(draws.body, 'confirmBody')
  );
}

// The pick for the popups' tab strip: the `forms.layout` setting's layout,
// then `default`. The strip spans the session's rounds, so a round's or item's
// `layout` never picks it.
function pickTabStrip(shown: ShownLayouts<Layout>): LayoutPick {
  return pickLayout(
    { popup: 'tabStrip' },
    layoutChain(null, null, shown.user),
    shown.layouts,
  );
}

// Draws `form`'s tabs into the session popup's `strip` and keeps the draw by
// session. Disposing it disposes the session's current draw, a redraw after a
// layout change included, removes what it drew and forgets it.
function drawSessionTabStrip(
  sessionId: string,
  strip: HTMLElement,
  form: PopupForm,
  tabStrips: Map<string, TabStripDraw>,
  active: ActiveLayouts,
  deps: FormsViewDeps,
): TabsDraw {
  keepTabStripDraw(sessionId, strip, form, tabStrips, active, deps);
  return {
    reveal: () => tabStrips.get(sessionId)?.draw.built.revealActive(),
    dispose() {
      const kept = tabStrips.get(sessionId);
      tabStrips.delete(sessionId);
      if (kept !== undefined) {
        disposeTabStripDraw(kept);
      }
    },
  };
}

function keepTabStripDraw(
  sessionId: string,
  strip: HTMLElement,
  form: PopupForm,
  tabStrips: Map<string, TabStripDraw>,
  active: ActiveLayouts,
  deps: FormsViewDeps,
) {
  const pick = pickTabStrip(active.shown);
  const draw = drawTabStrip(
    pick,
    strip,
    {
      tabs: form.tabs.map((tab) => ({
        ...tab,
        active: tab.formId === form.formId,
      })),
    },
    deps,
  );
  tabStrips.set(sessionId, { draw, pick, strip, form });
}

function disposeTabStripDraw(kept: TabStripDraw) {
  kept.draw.dispose();
  kept.draw.built.element.remove();
}

// Draws again each kept tab strip whose pick `active` now changes, from the
// popup form it last drew.
function redrawChangedTabStrips(
  tabStrips: Map<string, TabStripDraw>,
  active: ActiveLayouts,
  deps: FormsViewDeps,
) {
  const pick = pickTabStrip(active.shown);
  const changed = [...tabStrips].filter(
    ([, kept]) => !isSamePick(kept.pick, pick),
  );
  callEach(changed, ([sessionId, kept]) => {
    disposeTabStripDraw(kept);
    keepTabStripDraw(sessionId, kept.strip, kept.form, tabStrips, active, deps);
  });
}

function showRound(
  round: RoundState,
  popups: SessionFormPopups,
  active: ActiveLayouts,
  deps: FormsViewDeps,
): RoundView {
  return createRoundView(
    (root) =>
      popups.mount(
        round.sessionId,
        round.formId,
        root,
        deps.savedPlaces.has(round.formId),
      ),
    round,
    active.shown,
    {
      markdown: deps.markdown,
      boxes: deps.boxes,
      keys: deps.keys,
      run: deps.run,
      commands: deps.commands,
      contributions: deps.contributions,
      platform: deps.platform,
      state: deps.state,
      uiState: deps.uiState,
      pageWidths: deps.pageWidths,
      timers: deps.timers,
      log: deps.log,
    },
  );
}
