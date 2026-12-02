import type {
  AgentFormChannel,
  AgentFormListener,
  AgentFormPresenter,
  AgentFormSessions,
  PresentedAgentForm,
} from '../../contracts/agent-forms';
import type { AlertNoun, Alerts } from '../../contracts/alerts';
import type { PluginLog } from '../../contracts/log';
import type { MainChannel } from '../../contracts/plugin';

interface OpenForm<Form, Body> {
  form: PresentedAgentForm<Form, Body>;
  listener: AgentFormListener<Body>;
  // A quiet form leaves the open count.
  quiet: boolean;
}

// The presenter that counts each form open, and `quiet`, a view onto the same
// open forms whose own forms it does not count.
export interface AgentFormChannelPresenter<
  Form,
  Body,
> extends AgentFormPresenter<Form, Body> {
  quiet: AgentFormPresenter<Form, Body>;
  // The refusal for the first open form that is not quiet, in the order the
  // forms were shown, or null. It only reads.
  mayStop(): string | null;
}

// Shows forms on the page over the type's channel, each marked on the row of
// the session that shows it with `markText` of its owner's row label and
// `markAction`, unless a leading form shows there ahead of it; refuses the
// owner's close while the form is open, cancels the form when the close key
// closes the owner at once, and, as a form closes, marks the showing row again
// from the form its popup now shows first (its newest leading form, else its
// oldest), or releases it once the last one closes.
// Registers its channel handlers and close guard once, which the plugin's stop
// removes. `source` names the alert open count and `alertNoun` what it counts;
// `noun` names one form in the refusal, which a close and a switch-off read
// alike, and never reaches the alert.
export function createAgentFormChannelPresenter<Form, Body>(deps: {
  channel: Pick<MainChannel<AgentFormChannel<Form, Body>>, 'handle' | 'send'>;
  alerts: Alerts;
  source: string;
  alertNoun: AlertNoun;
  noun: string;
  markText(label: string): string;
  markAction: string;
  log: PluginLog;
  sessions: AgentFormSessions;
}): AgentFormChannelPresenter<Form, Body> {
  const { channel, alerts, source, alertNoun, noun, log, sessions } = deps;
  const open = new Map<string, OpenForm<Form, Body>>();
  const updateOpenCount = () =>
    alerts.setOpenCount(
      source,
      [...open.values()].filter((entry) => !entry.quiet).length,
      alertNoun,
    );
  const openFormsOwnedBy = (sessionId: string) =>
    [...open.values()].filter(
      (entry) => entry.form.ownerSessionId === sessionId,
    );
  const formsShownIn = (sessionId: string) =>
    [...open.values()].filter((entry) => entry.form.sessionId === sessionId);
  const newestLeadingFormIn = (sessionId: string) =>
    formsShownIn(sessionId)
      .filter((entry) => entry.form.leads === true)
      .at(-1);
  const firstFormShownIn = (sessionId: string) =>
    newestLeadingFormIn(sessionId) ?? formsShownIn(sessionId)[0];
  const markRowOf = (form: PresentedAgentForm<Form, Body>) =>
    sessions.mark(form.sessionId, {
      text: deps.markText(sessions.label(form.ownerSessionId) ?? form.label),
      action: deps.markAction,
    });

  // The form whose `finish` the page invoked, while that handler runs.
  let finishingFormId: string | null = null;

  const refusalFor = (held: OpenForm<Form, Body> | undefined) =>
    held === undefined
      ? null
      : `Finish or cancel ${held.form.ownerLabel}'s ${noun} first`;
  const refusal = (sessionId: string) =>
    refusalFor(openFormsOwnedBy(sessionId)[0]);
  // Not a finish, so the page drops each form quietly.
  const cancelHold = (sessionId: string) => {
    for (const entry of openFormsOwnedBy(sessionId)) {
      log(`closing the session cancels ${entry.form.ownerLabel}`);
      entry.listener.cancel();
      close(entry.form.formId);
    }
  };
  sessions.addCloseGuard(refusal, cancelHold);

  channel.handle('openForms', () =>
    [...open.values()].map((entry) => entry.form),
  );
  // A failed write rejects the listener's promise, which rejects the page's
  // invoke.
  channel.handle('draft', (formId, body) => {
    const entry = open.get(formId);
    if (!entry) {
      return Promise.resolve();
    }
    entry.form = { ...entry.form, draft: body };
    return entry.listener.draft(body);
  });
  // A listener that throws leaves the form open and rejects the page's invoke.
  // The close this finish makes reaches the page marked `byFinish`.
  channel.handle('finish', (formId, end) => {
    const entry = open.get(formId);
    if (!entry) {
      return;
    }
    finishingFormId = formId;
    try {
      entry.listener.finish(end);
      close(formId);
    } finally {
      finishingFormId = null;
    }
  });

  const show = (
    form: PresentedAgentForm<Form, Body>,
    listener: AgentFormListener<Body>,
    quiet: boolean,
  ) => {
    const isBehindALeadingForm =
      form.leads !== true && newestLeadingFormIn(form.sessionId) !== undefined;
    open.set(form.formId, { form, listener, quiet });
    if (!isBehindALeadingForm) {
      markRowOf(form);
    }
    channel.send('formShown', form);
    log(`form shown: ${form.label}`);
    if (!quiet) {
      updateOpenCount();
    }
  };
  const close = (formId: string) => {
    const entry = open.get(formId);
    if (!entry) {
      return;
    }
    open.delete(formId);
    channel.send('formClosed', {
      formId,
      byFinish: formId === finishingFormId,
    });
    if (!entry.quiet) {
      updateOpenCount();
    }
    const remaining = firstFormShownIn(entry.form.sessionId);
    if (remaining === undefined) {
      sessions.release(entry.form.sessionId);
    } else {
      markRowOf(remaining.form);
    }
  };

  return {
    show: (form, listener) => show(form, listener, false),
    close,
    quiet: {
      show: (form, listener) => show(form, listener, true),
      close,
    },
    mayStop: () => refusalFor([...open.values()].find((entry) => !entry.quiet)),
  };
}
