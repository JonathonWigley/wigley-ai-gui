import type { Disposable } from '../../contracts/disposable';
import { callEach } from '../call-each';
import { element } from './dom';

// A popup opened over a session; the sessions plugin's `SessionPopupView` fits.
export interface FormPopupView {
  id: string;
  title: string;
  // A Codicon name.
  icon: string;
  element: HTMLElement;
  closesAtOnce(): boolean;
  beforeClose(atOnce: boolean): boolean | Promise<boolean>;
  shown(): void;
}

// The sessions plugin's `SessionPopupHandle` fits.
export interface FormPopupHandle {
  setStatus(status: string): void;
  open(): void;
  isVisible(): boolean;
  dispose(): void;
}

// A row part with no content whose tooltip is the session's form status; the
// sessions plugin's `SessionPart` fits.
export interface FormStatusPart {
  id: string;
  build(): Record<string, never>;
  tooltip(sessionId: string): string | null;
}

// One form's tab in its popup's strip: `sender` is the form's label when
// another session owns it, else null.
export interface PopupTab {
  formId: string;
  heading: string;
  sender: string | null;
}

// A session's active form as its popup shows it: its status, how many open
// forms the session's popup holds, the active one included, and their tabs in
// popup order.
export interface PopupForm {
  formId: string;
  status: string;
  count: number;
  tabs: PopupTab[];
}

export interface SessionFormPopupsDeps {
  // The sessions plugin's page export `addPopup` fits.
  addPopup(
    sessionId: string,
    popup: FormPopupView,
    options: { restored: boolean },
  ): FormPopupHandle;
  popupId: string;
  title: string;
  // The popup's Codicon name.
  icon: string;
  // The popup element's class.
  className: string;
  // The id of the row part showing each session's status.
  statusPartId: string;
  // Whether the close key closes the session at once.
  closesAtOnce(sessionId: string): boolean;
  beforeClose(sessionId: string, atOnce: boolean): boolean | Promise<boolean>;
  // Runs each time one of these popups becomes the visible surface.
  shown(): void;
  // Called when whether the session's row shows a form needs the user changes:
  // its popup holds a form, or a form it owns shows in another session's popup.
  formShown(sessionId: string, shown: boolean): void;
  // Draws the session popup's tab strip into `strip`; the helper disposes the
  // draw before the next one and when the popup goes or is forgotten, and
  // calls its `reveal` each time the popup is shown, since a strip drawn while
  // the popup was hidden had no layout to scroll its active tab into view by.
  // Without it no strip shows.
  drawTabs?(sessionId: string, strip: HTMLElement, form: PopupForm): TabsDraw;
}

// One draw of a popup's tab strip.
export interface TabsDraw extends Disposable {
  reveal(): void;
}

export interface SessionFormPopups {
  // Puts form `formId`'s view root into the session's popup and opens it,
  // adding the popup first when the session has none, also when the form waits
  // behind the active one. A `restored` form, one the last page showed, opens
  // nothing: its popup comes back as the last page left it.
  mount(
    sessionId: string,
    formId: string,
    root: HTMLElement,
    restored: boolean,
  ): void;
  // For each popup: disposes it, and its strip's draw, while `formOf` is
  // null; otherwise shows only the active form's root, drops a root the view
  // removed, shows the tab strip while the popup holds two or more forms,
  // drawing it again when its tabs or active form changed, and keeps the
  // status for `statusPart`'s tooltip, sending it to the popup's hidden bar
  // entry when it changed. Then calls `formShown` for each session whose row
  // starts or stops needing the user: one holding a popup, or one in
  // `ownersElsewhere`.
  sync(
    formOf: (sessionId: string) => PopupForm | null,
    ownersElsewhere: ReadonlySet<string>,
  ): void;
  // Drops the session's popup entry once sessions dropped the popup,
  // disposing its strip's draw.
  forget(sessionId: string): void;
  // Opens the session's popup; nothing when it has none.
  open(sessionId: string): void;
  // Whether one of these popups is the visible surface now.
  isShown(): boolean;
  // The row part whose tooltip is the session's status as `sync` last kept it,
  // null for none or ''.
  statusPart: FormStatusPart;
}

// A session's popup: it holds the session's tab strip and its form views by
// form id, with the status `sync` last kept and the strip's last draw, with
// the form it drew, null while none is drawn.
interface FormPopup {
  handle: FormPopupHandle;
  element: HTMLElement;
  strip: HTMLElement;
  roots: Map<string, HTMLElement>;
  status: string;
  tabs: { form: PopupForm; draw: TabsDraw } | null;
}

// One popup per session while it holds a form, added with its first form's
// root and disposed once `formOf` says it holds none. Its first child is its
// tab strip, `div.session-form-tabs`. The helper owns the strip's and each
// mounted root's `hidden`.
export function createSessionFormPopups(
  deps: SessionFormPopupsDeps,
): SessionFormPopups {
  const popups = new Map<string, FormPopup>();
  // The sessions `formShown` was last told show a form.
  let rowsShown = new Set<string>();
  const addPopup = (
    sessionId: string,
    root: HTMLElement,
    restored: boolean,
  ): FormPopup => {
    const popupElement = element('div', deps.className);
    const strip = element('div', 'session-form-tabs');
    strip.hidden = true;
    popupElement.append(strip, root);
    const handle = deps.addPopup(
      sessionId,
      {
        id: deps.popupId,
        title: deps.title,
        icon: deps.icon,
        element: popupElement,
        closesAtOnce: () => deps.closesAtOnce(sessionId),
        beforeClose: (atOnce) => deps.beforeClose(sessionId, atOnce),
        shown: () => {
          deps.shown();
          popups.get(sessionId)?.tabs?.draw.reveal();
        },
      },
      { restored },
    );
    const popup: FormPopup = {
      handle,
      element: popupElement,
      strip,
      roots: new Map(),
      status: '',
      tabs: null,
    };
    popups.set(sessionId, popup);
    return popup;
  };

  return {
    mount(sessionId, formId, root, restored) {
      const held = popups.get(sessionId);
      if (held === undefined) {
        addPopup(sessionId, root, restored).roots.set(formId, root);
        return;
      }
      held.element.append(root);
      held.roots.set(formId, root);
      if (!restored) {
        held.handle.open();
      }
    },
    sync(formOf, ownersElsewhere) {
      for (const [sessionId, popup] of popups) {
        const form = formOf(sessionId);
        if (form === null) {
          popups.delete(sessionId);
          callEach<() => void>(
            [() => disposeTabs(popup), () => popup.handle.dispose()],
            (step) => step(),
          );
          continue;
        }
        showActiveRoot(popup, form.formId);
        syncTabStrip(popup, sessionId, form, deps.drawTabs);
        const status = popupStatus(form);
        if (popup.status !== status) {
          popup.status = status;
          popup.handle.setStatus(status);
        }
      }
      const showing = new Set([...popups.keys(), ...ownersElsewhere]);
      for (const sessionId of showing) {
        if (!rowsShown.has(sessionId)) {
          deps.formShown(sessionId, true);
        }
      }
      for (const sessionId of rowsShown) {
        if (!showing.has(sessionId)) {
          deps.formShown(sessionId, false);
        }
      }
      rowsShown = showing;
    },
    forget(sessionId) {
      const popup = popups.get(sessionId);
      popups.delete(sessionId);
      rowsShown.delete(sessionId);
      if (popup !== undefined) {
        disposeTabs(popup);
      }
    },
    open(sessionId) {
      popups.get(sessionId)?.handle.open();
    },
    isShown() {
      return [...popups.values()].some((popup) => popup.handle.isVisible());
    },
    statusPart: {
      id: deps.statusPartId,
      build: () => ({}),
      tooltip: (sessionId) => {
        const status = popups.get(sessionId)?.status ?? '';
        return status === '' ? null : status;
      },
    },
  };
}

// Shows the active form's root alone, dropping each root no longer in the
// popup, which its view removed.
function showActiveRoot(popup: FormPopup, activeFormId: string) {
  for (const [formId, root] of popup.roots) {
    if (root.parentNode !== popup.element) {
      popup.roots.delete(formId);
      continue;
    }
    root.hidden = formId !== activeFormId;
  }
}

// Shows the popup's strip while it holds two or more forms and `drawTabs` is
// given, drawing it through `drawTabs` when no draw is up or the tabs or the
// active form changed since the last, disposing that draw first; hides it
// otherwise, disposing its draw.
function syncTabStrip(
  popup: FormPopup,
  sessionId: string,
  form: PopupForm,
  drawTabs: SessionFormPopupsDeps['drawTabs'],
) {
  const showsTabs = drawTabs !== undefined && form.count >= 2;
  popup.strip.hidden = !showsTabs;
  if (!showsTabs) {
    disposeTabs(popup);
    return;
  }
  if (popup.tabs !== null && isSameTabStrip(popup.tabs.form, form)) {
    return;
  }
  disposeTabs(popup);
  popup.tabs = { form, draw: drawTabs(sessionId, popup.strip, form) };
}

function disposeTabs(popup: FormPopup) {
  const drawn = popup.tabs;
  popup.tabs = null;
  drawn?.draw.dispose();
}

// Whether `a` and `b` draw the same strip: the same active form and the same
// tabs in the same order.
function isSameTabStrip(a: PopupForm, b: PopupForm): boolean {
  return (
    a.formId === b.formId &&
    a.tabs.length === b.tabs.length &&
    a.tabs.every((tab, i) => {
      const other = b.tabs[i];
      return (
        tab.formId === other.formId &&
        tab.heading === other.heading &&
        tab.sender === other.sender
      );
    })
  );
}

// The active form's status, followed by how many forms wait behind it, as in
// `Naming decisions 0/2 · 2 more`.
function popupStatus(form: PopupForm): string {
  return form.count === 1
    ? form.status
    : `${form.status} · ${form.count - 1} more`;
}
