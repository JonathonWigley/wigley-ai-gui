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

// A session's active form as its popup shows it: its status, and how many
// open forms the session's popup holds, the active one included.
export interface PopupForm {
  formId: string;
  status: string;
  count: number;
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
  // For each popup: disposes it while `formOf` is null; otherwise shows only
  // the active form's root, drops a root the view removed, and keeps the
  // status for `statusPart`'s tooltip, sending it to the popup's hidden bar
  // entry when it changed. Then calls `formShown` for each session whose row
  // starts or stops needing the user: one holding a popup, or one in
  // `ownersElsewhere`.
  sync(
    formOf: (sessionId: string) => PopupForm | null,
    ownersElsewhere: ReadonlySet<string>,
  ): void;
  // Drops the session's popup entry once sessions dropped the popup.
  forget(sessionId: string): void;
  // Opens the session's popup; nothing when it has none.
  open(sessionId: string): void;
  // Whether one of these popups is the visible surface now.
  isShown(): boolean;
  // The row part whose tooltip is the session's status as `sync` last kept it,
  // null for none or ''.
  statusPart: FormStatusPart;
}

// A session's popup: it holds the session's form views by form id, with the
// status `sync` last kept.
interface FormPopup {
  handle: FormPopupHandle;
  element: HTMLElement;
  roots: Map<string, HTMLElement>;
  status: string;
}

// One popup per session while it holds a form, added with its first form's
// root and disposed once `formOf` says it holds none. The helper owns each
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
    popupElement.append(root);
    const handle = deps.addPopup(
      sessionId,
      {
        id: deps.popupId,
        title: deps.title,
        icon: deps.icon,
        element: popupElement,
        closesAtOnce: () => deps.closesAtOnce(sessionId),
        beforeClose: (atOnce) => deps.beforeClose(sessionId, atOnce),
        shown: deps.shown,
      },
      { restored },
    );
    const popup: FormPopup = {
      handle,
      element: popupElement,
      roots: new Map(),
      status: '',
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
          popup.handle.dispose();
          popups.delete(sessionId);
          continue;
        }
        showActiveRoot(popup, form.formId);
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
      popups.delete(sessionId);
      rowsShown.delete(sessionId);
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

// The active form's status, followed by how many forms wait behind it, as in
// `Naming decisions 0/2 · 2 more`.
function popupStatus(form: PopupForm): string {
  return form.count === 1
    ? form.status
    : `${form.status} · ${form.count - 1} more`;
}
