import { describe, expect, it } from 'vitest';
import { createReducerStore } from './reducer-store';
import {
  createSessionFormsReducer,
  finishActiveForm,
  formAfter,
  formClosesAtOnce,
  mayCloseSessionForm,
  ownersShownElsewhere,
  popupFormOf,
  type SessionForm,
  type SessionFormsAction,
  type SessionFormsState,
  sessionPaneView,
  startFormEvents,
} from './session-forms';

// A form with a body, so a test can tell a carried form's edits from the
// form main shows.
interface TestForm extends SessionForm {
  body: string;
}

// Form `formId` shown in and owned by `sessionId`.
function form(
  formId: string,
  sessionId = `${formId}-session`,
  overrides: Partial<TestForm> = {},
): TestForm {
  return {
    formId,
    sessionId,
    ownerSessionId: sessionId,
    label: formId,
    sending: null,
    revision: 0,
    savedRevision: 0,
    savingRevision: null,
    saveError: null,
    body: '',
    ...overrides,
  };
}

// Forms a and b open, a active in `view`, and a2 waiting behind a in a's
// session; a cancel prompt returns to the review.
function state(
  view: SessionFormsState<SessionForm, 'edit'>['view'],
  activeSessionId: string | null = 'a-session',
): SessionFormsState<SessionForm, 'edit'> {
  return {
    forms: [form('a'), form('b'), form('a2', 'a-session')],
    activeFormId: activeSessionId === 'a-session' ? 'a' : null,
    activeSessionId,
    view,
    confirmReturnView: 'review',
    closedUnsaved: [],
  };
}

// `state` with b's session focused and a2 picked in a's.
function pickedA2State(): SessionFormsState<SessionForm, 'edit'> {
  return {
    ...state('review', 'b-session'),
    activeFormId: 'b',
    forms: [form('a'), form('b'), form('a2', 'a-session', { picked: true })],
  };
}

describe('sessionPaneView', () => {
  it.each<{
    name: string;
    given: SessionFormsState<SessionForm, 'edit'>;
    formId: string;
    drawn: 'edit' | 'review' | 'idle';
  }>([
    {
      name: 'the active session in its view',
      given: state('review'),
      formId: 'a',
      drawn: 'review',
    },
    {
      name: 'the active session under the cancel prompt',
      given: state('confirm'),
      formId: 'a',
      drawn: 'review',
    },
    {
      name: 'an unfocused session in the form view',
      given: state('review'),
      formId: 'b',
      drawn: 'edit',
    },
    {
      name: 'a session open with an empty pane focused',
      given: state('idle', null),
      formId: 'b',
      drawn: 'edit',
    },
    {
      name: 'a waiting form of the active session',
      given: state('review'),
      formId: 'a2',
      drawn: 'idle',
    },
    {
      name: 'a form not open',
      given: state('review'),
      formId: 'c',
      drawn: 'idle',
    },
    {
      name: "an unfocused session's picked form",
      given: pickedA2State(),
      formId: 'a2',
      drawn: 'edit',
    },
    {
      name: "an unfocused session's form behind its pick",
      given: pickedA2State(),
      formId: 'a',
      drawn: 'idle',
    },
  ])('draws $name', ({ given, formId, drawn }) => {
    expect(sessionPaneView(given, formId, 'edit')).toBe(drawn);
  });
});

type QueueState = SessionFormsState<TestForm, 'edit'>;

const applyQueue = createSessionFormsReducer<
  TestForm,
  'edit',
  TestForm,
  { type: 'none' }
>({
  formView: 'edit',
  restore: (shown) => shown,
  sendingActions: new Set(),
  applyOwn: (given) => given,
});

function queueState(
  forms: TestForm[],
  activeFormId: string | null,
  activeSessionId: string,
  view: QueueState['view'] = 'edit',
): QueueState {
  return {
    forms,
    activeFormId,
    activeSessionId,
    view,
    confirmReturnView: 'review',
    closedUnsaved: [],
  };
}

describe('the session form queue', () => {
  const a1 = form('a1', 's');
  const a2 = form('a2', 's');
  const b1 = form('b1', 't');
  const leadingA2 = form('a2', 's', { leads: true });
  const leadingA3 = form('a3', 's', { leads: true });
  const leadingB2 = form('b2', 't', { leads: true });
  const sendingA1 = form('a1', 's', { sending: { kind: 'submitted' } });
  const a3 = form('a3', 's');
  const b2 = form('b2', 't');
  const pickedA2 = form('a2', 's', { picked: true });

  // Breaks: a second form replacing the active one, a close leaving a
  // waiting form unreachable, a leading form waiting behind an open form, a
  // form without `leads` jumping the queue, a pick ignored, kept past its
  // form, or taken while the form sends or the cancel prompt is up.
  it.each<{
    case: string;
    before: QueueState;
    actions: SessionFormsAction<TestForm>[];
    activeFormId: string | null;
    view: QueueState['view'];
    forms: string[];
  }>([
    {
      case: 'a second form waits behind the active one',
      before: queueState([a1], 'a1', 's'),
      actions: [{ type: 'formShown', form: a2 }],
      activeFormId: 'a1',
      view: 'edit',
      forms: ['a1', 'a2'],
    },
    {
      case: 'the active form closing makes the waiting one active',
      before: queueState([a1, a2], 'a1', 's'),
      actions: [{ type: 'formClosed', formId: 'a1' }],
      activeFormId: 'a2',
      view: 'edit',
      forms: ['a2'],
    },
    {
      case: 'the active form closing from its review opens the next in the form view',
      before: queueState([a1, a2], 'a1', 's', 'review'),
      actions: [{ type: 'formClosed', formId: 'a1' }],
      activeFormId: 'a2',
      view: 'edit',
      forms: ['a2'],
    },
    {
      case: 'the waiting form closing keeps the active one',
      before: queueState([a1, a2], 'a1', 's', 'review'),
      actions: [{ type: 'formClosed', formId: 'a2' }],
      activeFormId: 'a1',
      view: 'review',
      forms: ['a1'],
    },
    {
      case: 'the last form closing leaves the state idle',
      before: queueState([a1], 'a1', 's'),
      actions: [{ type: 'formClosed', formId: 'a1' }],
      activeFormId: null,
      view: 'idle',
      forms: [],
    },
    {
      case: 'activating a session makes its oldest form active',
      before: queueState([b1, a1, a2], 'b1', 't'),
      actions: [{ type: 'sessionActivated', sessionId: 's' }],
      activeFormId: 'a1',
      view: 'edit',
      forms: ['b1', 'a1', 'a2'],
    },
    {
      case: 'a leading form goes first and becomes active',
      before: queueState([a1], 'a1', 's'),
      actions: [{ type: 'formShown', form: leadingA2 }],
      activeFormId: 'a2',
      view: 'edit',
      forms: ['a2', 'a1'],
    },
    {
      case: 'a leading form takes over from the review',
      before: queueState([a1], 'a1', 's', 'review'),
      actions: [{ type: 'formShown', form: leadingA2 }],
      activeFormId: 'a2',
      view: 'edit',
      forms: ['a2', 'a1'],
    },
    {
      case: 'a leading form takes over from the cancel prompt',
      before: queueState([a1], 'a1', 's', 'confirm'),
      actions: [{ type: 'formShown', form: leadingA2 }],
      activeFormId: 'a2',
      view: 'edit',
      forms: ['a2', 'a1'],
    },
    {
      case: 'a leading form takes over from a sending form',
      before: queueState([sendingA1], 'a1', 's', 'review'),
      actions: [{ type: 'formShown', form: leadingA2 }],
      activeFormId: 'a2',
      view: 'edit',
      forms: ['a2', 'a1'],
    },
    {
      case: 'a second leading form goes ahead of the first',
      before: queueState([leadingA2, a1], 'a2', 's'),
      actions: [{ type: 'formShown', form: leadingA3 }],
      activeFormId: 'a3',
      view: 'edit',
      forms: ['a3', 'a2', 'a1'],
    },
    {
      case: 'closing the second leading form makes the first active again',
      before: queueState([leadingA2, a1], 'a2', 's'),
      actions: [
        { type: 'formShown', form: leadingA3 },
        { type: 'formClosed', formId: 'a3' },
      ],
      activeFormId: 'a2',
      view: 'edit',
      forms: ['a2', 'a1'],
    },
    {
      case: 'a leading form of an unfocused session goes first in its session only',
      before: queueState([a1, b1], 'a1', 's'),
      actions: [{ type: 'formShown', form: leadingB2 }],
      activeFormId: 'a1',
      view: 'edit',
      forms: ['a1', 'b2', 'b1'],
    },
    {
      case: 'closing the leading form makes the form behind it active again',
      before: queueState([leadingA2, a1], 'a2', 's'),
      actions: [{ type: 'formClosed', formId: 'a2' }],
      activeFormId: 'a1',
      view: 'edit',
      forms: ['a1'],
    },
    {
      case: 'closing a leading form gives the picked form back in its review',
      before: queueState([a1, pickedA2], 'a2', 's', 'review'),
      actions: [
        { type: 'formShown', form: leadingA3 },
        { type: 'formClosed', formId: 'a3' },
      ],
      activeFormId: 'a2',
      view: 'review',
      forms: ['a1', 'a2'],
    },
    {
      case: 'closing a leading form gives the cancel prompt back',
      before: queueState([a1], 'a1', 's', 'confirm'),
      actions: [
        { type: 'formShown', form: leadingA2 },
        { type: 'formClosed', formId: 'a2' },
      ],
      activeFormId: 'a1',
      view: 'confirm',
      forms: ['a1'],
    },
    {
      case: 'closing the older of two leading forms leaves the newer active',
      before: queueState([a1], 'a1', 's', 'confirm'),
      actions: [
        { type: 'formShown', form: leadingA2 },
        { type: 'formShown', form: leadingA3 },
        { type: 'formClosed', formId: 'a2' },
      ],
      activeFormId: 'a3',
      view: 'edit',
      forms: ['a3', 'a1'],
    },
    {
      case: 'closing both leading forms, older first, gives the cancel prompt back',
      before: queueState([a1], 'a1', 's', 'confirm'),
      actions: [
        { type: 'formShown', form: leadingA2 },
        { type: 'formShown', form: leadingA3 },
        { type: 'formClosed', formId: 'a2' },
        { type: 'formClosed', formId: 'a3' },
      ],
      activeFormId: 'a1',
      view: 'confirm',
      forms: ['a1'],
    },
    {
      case: 'a pick made under the leading form outlives its close',
      before: queueState([a1, a2], 'a1', 's', 'review'),
      actions: [
        { type: 'formShown', form: leadingA3 },
        { type: 'formSelected', formId: 'a2' },
        { type: 'formClosed', formId: 'a3' },
      ],
      activeFormId: 'a2',
      view: 'edit',
      forms: ['a1', 'a2'],
    },
    {
      case: 'a pick in the focused session opens that form in the form view',
      before: queueState([a1, a2], 'a1', 's', 'review'),
      actions: [{ type: 'formSelected', formId: 'a2' }],
      activeFormId: 'a2',
      view: 'edit',
      forms: ['a1', 'a2'],
    },
    {
      case: 'a pick in an unfocused session is the form its activation opens',
      before: queueState([a1, b1, b2], 'a1', 's'),
      actions: [
        { type: 'formSelected', formId: 'b2' },
        { type: 'sessionActivated', sessionId: 't' },
      ],
      activeFormId: 'b2',
      view: 'edit',
      forms: ['a1', 'b1', 'b2'],
    },
    {
      case: 'picking the active form keeps its view',
      before: queueState([a1, a2], 'a1', 's', 'review'),
      actions: [{ type: 'formSelected', formId: 'a1' }],
      activeFormId: 'a1',
      view: 'review',
      forms: ['a1', 'a2'],
    },
    {
      case: 'a pick under the cancel prompt is refused',
      before: queueState([a1, a2], 'a1', 's', 'confirm'),
      actions: [{ type: 'formSelected', formId: 'a2' }],
      activeFormId: 'a1',
      view: 'confirm',
      forms: ['a1', 'a2'],
    },
    {
      case: 'a pick while the active form sends is refused',
      before: queueState([sendingA1, a2], 'a1', 's', 'review'),
      actions: [{ type: 'formSelected', formId: 'a2' }],
      activeFormId: 'a1',
      view: 'review',
      forms: ['a1', 'a2'],
    },
    {
      case: 'a pick of a form not open changes nothing',
      before: queueState([a1, a2], 'a1', 's'),
      actions: [{ type: 'formSelected', formId: 'gone' }],
      activeFormId: 'a1',
      view: 'edit',
      forms: ['a1', 'a2'],
    },
    {
      case: 'the picked form closing makes the first form active',
      before: queueState([a1, pickedA2, a3], 'a2', 's'),
      actions: [{ type: 'formClosed', formId: 'a2' }],
      activeFormId: 'a1',
      view: 'edit',
      forms: ['a1', 'a3'],
    },
    {
      case: 'another form closing keeps the pick',
      before: queueState([a1, pickedA2, a3], 'a2', 's'),
      actions: [{ type: 'formClosed', formId: 'a1' }],
      activeFormId: 'a2',
      view: 'edit',
      forms: ['a2', 'a3'],
    },
    {
      case: 'a leading form takes over from a pick',
      before: queueState([a1, pickedA2], 'a2', 's'),
      actions: [{ type: 'formShown', form: leadingA3 }],
      activeFormId: 'a3',
      view: 'edit',
      forms: ['a3', 'a1', 'a2'],
    },
    {
      case: 'closing a leading form that took over from a pick gives the pick back',
      before: queueState([a1, pickedA2], 'a2', 's'),
      actions: [
        { type: 'formShown', form: leadingA3 },
        { type: 'formClosed', formId: 'a3' },
      ],
      activeFormId: 'a2',
      view: 'edit',
      forms: ['a1', 'a2'],
    },
  ])('$case', ({ before, actions, activeFormId, view, forms }) => {
    const after = actions.reduce(applyQueue, before);

    expect({
      activeFormId: after.activeFormId,
      view: after.view,
      forms: after.forms.map((each) => each.formId),
    }).toEqual({ activeFormId, view, forms });
  });

  const unsaved = form('a1', 's', {
    revision: 3,
    savedRevision: 2,
    body: 'typed',
  });
  const saved = form('a1', 's', {
    revision: 2,
    savedRevision: 2,
    body: 'saved',
  });
  const movedA1 = form('a1', 't', { body: 'saved' });

  // Breaks: a moved form dropping what the user typed inside the autosave
  // delay, or a form closed for good coming back with stale edits.
  it.each<{
    case: string;
    before: TestForm;
    actions: SessionFormsAction<TestForm>[];
    forms: TestForm[];
    closedUnsaved: TestForm[];
  }>([
    {
      case: 'unsaved edits move with the form',
      before: unsaved,
      actions: [
        { type: 'formClosed', formId: 'a1' },
        { type: 'formShown', form: movedA1 },
      ],
      forms: [{ ...unsaved, sessionId: 't', ownerSessionId: 't' }],
      closedUnsaved: [],
    },
    {
      case: 'a save in flight stays with the closed form',
      before: { ...unsaved, savingRevision: 3 },
      actions: [
        { type: 'formClosed', formId: 'a1' },
        { type: 'formShown', form: movedA1 },
      ],
      forms: [{ ...unsaved, sessionId: 't', ownerSessionId: 't' }],
      closedUnsaved: [],
    },
    {
      case: 'a saved form comes back as shown',
      before: saved,
      actions: [
        { type: 'formClosed', formId: 'a1' },
        { type: 'formShown', form: movedA1 },
      ],
      forms: [movedA1],
      closedUnsaved: [],
    },
    {
      case: "another form's show drops the closed form",
      before: unsaved,
      actions: [
        { type: 'formClosed', formId: 'a1' },
        { type: 'formShown', form: b1 },
      ],
      forms: [b1],
      closedUnsaved: [],
    },
    {
      case: 'a pick does not come back with the edits',
      before: { ...unsaved, picked: true },
      actions: [
        { type: 'formClosed', formId: 'a1' },
        { type: 'formShown', form: movedA1 },
      ],
      forms: [{ ...unsaved, sessionId: 't', ownerSessionId: 't' }],
      closedUnsaved: [],
    },
    {
      case: 'a close alone keeps the unsaved form',
      before: unsaved,
      actions: [{ type: 'formClosed', formId: 'a1' }],
      forms: [],
      closedUnsaved: [unsaved],
    },
    {
      case: 'a form closed by its own finish does not carry its edits',
      before: unsaved,
      actions: [
        { type: 'sendStarted', formId: 'a1', kind: 'submitted' },
        { type: 'formClosed', formId: 'a1' },
        { type: 'formShown', form: movedA1 },
      ],
      forms: [movedA1],
      closedUnsaved: [],
    },
  ])(
    "a form main closes and shows again keeps the page's unsaved edits: $case",
    ({ before, actions, forms, closedUnsaved }) => {
      const after = actions.reduce(applyQueue, queueState([before], 'a1', 's'));

      expect({
        forms: after.forms,
        closedUnsaved: after.closedUnsaved,
      }).toEqual({ forms, closedUnsaved });
    },
  );
});

// Breaks: a popup naming the first form active over a pick, a tab for
// another session's form, a sender on an own form, or a lost tab order.
describe('popupFormOf', () => {
  const own = form('a1', 's');
  const routed = form('r1', 's', { ownerSessionId: 'w', label: 'Form from w' });
  const other = form('b1', 't');
  const tabs = [
    { formId: 'a1', heading: 'a1 heading', sender: null },
    { formId: 'r1', heading: 'r1 heading', sender: 'Form from w' },
  ];

  it.each([
    {
      case: 'no pick makes the first form active',
      forms: [own, routed, other],
      sessionId: 's',
      popup: { formId: 'a1', status: 'a1 status', count: 2, tabs },
    },
    {
      case: 'a pick makes its form active',
      forms: [own, { ...routed, picked: true as const }, other],
      sessionId: 's',
      popup: { formId: 'r1', status: 'r1 status', count: 2, tabs },
    },
    {
      case: 'a leading form is first and active, tabs in popup order',
      forms: [{ ...form('c1', 's'), leads: true as const }, own, routed],
      sessionId: 's',
      popup: {
        formId: 'c1',
        status: 'c1 status',
        count: 3,
        tabs: [{ formId: 'c1', heading: 'c1 heading', sender: null }, ...tabs],
      },
    },
    {
      case: 'a session with no form has no popup',
      forms: [own, routed],
      sessionId: 't',
      popup: null,
    },
  ])('popupFormOf: $case', ({ forms, sessionId, popup }) => {
    expect(
      popupFormOf(
        queueState(forms, null, 's'),
        sessionId,
        (each) => `${each.formId} status`,
        (each) => `${each.formId} heading`,
      ),
    ).toEqual(popup);
  });
});

// Breaks: no wrap at either end, a step counted from the first form rather
// than the pick, or another session's forms in the ring.
describe('formAfter', () => {
  const a1 = form('a1', 's');
  const a2 = form('a2', 's');
  const a3 = form('a3', 's');
  const b1 = form('b1', 't');

  it.each<{
    case: string;
    forms: TestForm[];
    sessionId: string;
    step: 1 | -1;
    after: string | null;
  }>([
    {
      case: 'the next form',
      forms: [a1, b1, a2, a3],
      sessionId: 's',
      step: 1,
      after: 'a2',
    },
    {
      case: 'the previous form wraps to the last',
      forms: [a1, b1, a2, a3],
      sessionId: 's',
      step: -1,
      after: 'a3',
    },
    {
      case: 'the next form after a pick on the last wraps to the first',
      forms: [a1, b1, a2, { ...a3, picked: true }],
      sessionId: 's',
      step: 1,
      after: 'a1',
    },
    {
      case: 'the previous form before a pick',
      forms: [a1, b1, { ...a2, picked: true }, a3],
      sessionId: 's',
      step: -1,
      after: 'a1',
    },
    {
      case: 'none in a session with one form',
      forms: [a1, b1, a2],
      sessionId: 't',
      step: 1,
      after: null,
    },
    {
      case: 'none in a session with no form',
      forms: [a1, a2],
      sessionId: 'u',
      step: -1,
      after: null,
    },
  ])('formAfter: $case', ({ forms, sessionId, step, after }) => {
    expect(
      formAfter(queueState(forms, null, 's'), sessionId, step)?.formId ?? null,
    ).toBe(after);
  });
});

// Breaks: the owner of a form shown in its own popup marked as shown
// elsewhere.
describe('ownersShownElsewhere', () => {
  const own = form('f1', 's');
  const elsewhere = form('f2', 's', { ownerSessionId: 'w' });

  it.each([
    { case: 'a form in its owner popup', forms: [own], owners: [] },
    { case: 'a form in another popup', forms: [elsewhere], owners: ['w'] },
    { case: 'both forms', forms: [own, elsewhere], owners: ['w'] },
  ])('ownersShownElsewhere: $case', ({ forms, owners }) => {
    expect(ownersShownElsewhere(queueState(forms, null, 's'))).toEqual(
      new Set(owners),
    );
  });
});

// Breaks: a reviewer's close kept or cancelled by another session's form.
describe('the close rules', () => {
  it.each([
    {
      case: 'a form not sending',
      sending: false,
      closesAtOnce: { s: false, w: true },
      mayClose: { s: true, w: true },
      logs: [],
      toasts: [],
    },
    {
      case: 'a form sending',
      sending: true,
      closesAtOnce: { s: false, w: false },
      mayClose: { s: true, w: false },
      logs: ['session close kept: proj · F is sending'],
      toasts: [["Sending proj · F's form…", 'info']],
    },
  ])(
    'the close rules look at the forms a session owns: $case',
    ({ sending, closesAtOnce, mayClose, logs, toasts }) => {
      const f = form('f', 's', {
        ownerSessionId: 'w',
        label: 'proj · F',
        sending: sending ? { kind: 'submitted' } : null,
      });
      const store = {
        get: () => queueState([f], 'f', 's'),
        dispatch: () => undefined,
      };
      const lines: string[] = [];
      const toasted: [string, string][] = [];
      const deps = {
        store,
        words: { noun: 'form', sent: 'Answers sent' },
        toast: (text: string, tone: string) => toasted.push([text, tone]),
        log: (line: string) => lines.push(line),
      };

      expect({
        closesAtOnce: {
          s: formClosesAtOnce(store, 's'),
          w: formClosesAtOnce(store, 'w'),
        },
        mayClose: {
          s: mayCloseSessionForm(deps, 's'),
          w: mayCloseSessionForm(deps, 'w'),
        },
        logs: lines,
        toasts: toasted,
      }).toEqual({ closesAtOnce, mayClose, logs, toasts });
    },
  );
});

describe('startFormEvents', () => {
  it('emits nothing for a store change once disposed', () => {
    const store = createReducerStore(0, (_count, next: number) => next);
    const emitted: number[] = [];
    const events = startFormEvents(
      store,
      (previous, next) => [next - previous],
      (event) => emitted.push(event),
    );
    store.dispatch(2);

    events.dispose();
    store.dispatch(5);

    expect(emitted).toEqual([2]);
  });
});

describe('finishActiveForm', () => {
  it('dispatches, logs and toasts nothing when the finish rejects after the part stopped', async () => {
    let rejectFinish = (_error: Error) => undefined as void;
    const dispatched: SessionFormsAction<never>['type'][] = [];
    const lines: string[] = [];
    let isStopped = false;

    finishActiveForm(
      {
        store: {
          get: () => state('review'),
          dispatch: (action) => dispatched.push(action.type),
        },
        words: { noun: 'round', sent: 'Answers sent' },
        toast: (text) => lines.push(text),
        log: (line) => lines.push(line),
        finish: () =>
          new Promise<void>((_resolve, reject) => {
            rejectFinish = reject;
          }),
        bodyOf: () => ({}),
        isStopped: () => isStopped,
      },
      'review',
      'submitted',
    );
    isStopped = true;
    rejectFinish(new Error('main kept the round'));
    await Promise.resolve();
    await Promise.resolve();

    expect(dispatched).toEqual(['sendStarted']);
    expect(lines).toEqual([]);
  });
});
