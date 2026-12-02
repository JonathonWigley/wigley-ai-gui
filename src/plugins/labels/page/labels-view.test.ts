import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FocusTarget, PaneDirection } from '../../../contracts/panes';
import type { PageChannel, ToastTone } from '../../../contracts/plugin';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { uiStateOver } from '../../../shared/fake-ui-state.test-support';
import { fakeKitCommandsOf } from '../../../shared/page/layout-host/fake-kit-commands.test-support';
import { noLayoutState } from '../../../shared/page/layout-host/fake-layout-state.test-support';
import {
  recordingAnchors,
  USER_LAYOUT,
  withUser,
} from '../../../shared/page/layout-host/test-layouts';
import { NO_FENCES } from '../../../shared/page/markdown-mount.test-support';
import {
  asFake,
  FakeElement,
  type FocusFakeDocument,
  type FocusFakeElement,
  findAll,
  installFocusFakeDom,
  ShrinkingScrollerFakeElement,
} from '../../../shared/page/test-dom';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import type {
  EvidenceItem,
  EvidenceKind,
  LabelCounts,
  LabelsChannel,
  LabelsCriterion,
  LabelsExampleRow,
  LabelsExampleView,
  LabelsPlace,
  LabelsState,
  LabelsWriteResult,
  ReadsQueue,
  ReadsQueueRow,
  ReadView,
} from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import type { ExampleRowInput, LabelsLayout } from '../layouts/layout';
import { labelsManifest } from '../manifest';
import { NO_LABELS_STATE } from './labels-state';
import { createLabelsView, READ_REST_MS } from './labels-view';

const NEED = 30;

function criterion(
  id: string,
  test: Partial<LabelCounts>,
  overrides: Partial<LabelsCriterion> = {},
): LabelsCriterion {
  return {
    id,
    status: 'active',
    pool: { test: 100, dev: 20 },
    labels: {
      test: { yes: 0, no: 0, na: 0, bad: 0, ...test },
      dev: { yes: 0, no: 0, na: 0, bad: 0 },
    },
    stale: 0,
    dropped: 0,
    bad: {
      total: 0,
      byReason: { instruction: 0, 'no-moment': 0, cut: 0, other: 0 },
    },
    reconfirm: 0,
    calibration: null,
    ...overrides,
  };
}

const NEAR = criterion('a-near', { yes: 28, no: 29 });
const FAR = criterion('b-far', { yes: 2, no: 0 });

function ready(criteria: LabelsCriterion[] = [NEAR, FAR]): LabelsState {
  return { status: 'ready', problem: null, need: NEED, criteria };
}

function row(
  id: string,
  overrides: Partial<LabelsExampleRow> = {},
): LabelsExampleRow {
  return {
    id,
    private: false,
    split: 'test',
    label: null,
    stale: false,
    staleReason: null,
    reconfirm: false,
    flags: { noMoment: false, override: false },
    dropped: null,
    task: `${id} task`,
    ...overrides,
  };
}

// e1 and e2 unlabelled, e3 labelled, e4 stale: `toLabel` shows e1, e2, e4.
const ROWS = [
  row('e1'),
  row('e2'),
  row('e3', { label: 'yes' }),
  row('e4', { label: 'no', stale: true }),
];

// d1 dropped with an old label, beside e1.
const DROPPED_ROWS = [
  row('d1', { dropped: 'broken', label: 'yes' }),
  row('e1'),
];

// What a test changes in an example's view.
interface ViewOptions {
  evidence?: EvidenceItem[];
  flags?: LabelsExampleView['flags'];
  label?: LabelsExampleView['label'];
  criterion?: Partial<LabelsExampleView['criterion']>;
}

function exampleView(
  criterionId: string,
  example: string,
  text = `${example} record`,
  options: ViewOptions = {},
): LabelsExampleView {
  return {
    criterion: {
      id: criterionId,
      body: 'The body.',
      question: 'The question?',
      yesWhen: [],
      noWhen: [],
      lookAt: null,
      notFor: null,
      focus: [],
      status: 'active',
      previousBody: null,
      ...options.criterion,
    },
    example: {
      id: example,
      private: false,
      split: 'test',
      dropped: null,
      task: `${example} task`,
    },
    evidence: options.evidence ?? [],
    flags: options.flags ?? { noMoment: false, override: null },
    text,
    textSha: text,
    label: options.label ?? null,
  };
}

// Evidence item `n`, a judged message unless given; `focus` makes it a
// moment, `task` the opening task.
function evidence(
  n: number,
  options: {
    kind?: EvidenceKind;
    focus?: boolean;
    judged?: boolean;
    task?: boolean;
  } = {},
): EvidenceItem {
  const kind = options.kind ?? 'message';
  return {
    n,
    turn: 1,
    kind,
    judged: options.judged ?? true,
    focus: options.focus ?? false,
    task: options.task ?? false,
    text: kind === 'call' ? null : `said ${n}`,
    call:
      kind === 'call'
        ? {
            name: 'Read',
            summary: `file ${n}`,
            ok: true,
            result: null,
            edit: null,
          }
        : null,
    form: null,
  };
}

// A `show` answer that gives every example the view `options` describe.
function showing(options: ViewOptions, text?: string): Answer {
  return async (criterionId, example) =>
    exampleView(String(criterionId), String(example), text, options);
}

function label(
  value: 'yes' | 'no' | 'na' | 'bad',
  overrides: Partial<NonNullable<LabelsExampleView['label']>> = {},
): NonNullable<LabelsExampleView['label']> {
  return {
    value,
    reason: null,
    note: '',
    at: 'then',
    stale: false,
    staleReason: null,
    reconfirm: false,
    ...overrides,
  };
}

type Answer = (...args: unknown[]) => Promise<unknown>;

function queueRow(
  id: string,
  overrides: Partial<ReadsQueueRow> = {},
): ReadsQueueRow {
  return { id, private: false, task: `${id} task`, read: null, ...overrides };
}

// r1 and r3 not read yet, r2 read fine.
const QUEUE_ROWS = [
  queueRow('r1'),
  queueRow('r2', { read: { verdict: 'fine', at: 'then' } }),
  queueRow('r3'),
];

function readsQueue(
  rows: ReadsQueueRow[] = QUEUE_ROWS,
  kinds: Partial<ReadsQueue['kinds']> = {},
): ReadsQueue {
  return {
    target: 40,
    read: 1,
    kinds: { count: 0, groupedAt: null, addedInLast10: null, ...kinds },
    examples: rows,
  };
}

function readView(example: string, items: EvidenceItem[] = []): ReadView {
  return {
    example: {
      id: example,
      private: false,
      split: 'test',
      dropped: null,
      task: `${example} task`,
    },
    evidence: items,
    read: null,
  };
}

interface SetupOptions {
  // Whether Labels shows as the view loads; true unless given.
  isShown?: boolean;
  // The `labels.state` value; `ready()` unless given.
  state?: LabelsState;
  // Each criterion's examples, read on each ask, so a test may change them.
  rows?: Record<string, LabelsExampleRow[]>;
  // Answers that replace main's default for a method.
  answers?: Partial<Record<string, Answer>>;
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

// A Labels view over a channel that reads `rows`, shown unless `isShown` is
// false, its first examples and view read landed. `invokes` holds each
// invoke with its args, `runs` each command run and click, `places` each
// place written, `scopes` each base scope set, `events` each box scope
// pushed or popped, `contexts` each title bar detail set; `rest` fires the
// read waits and lets the replies land;
// `move` presses the core's focus key on the focus target; `reload` changes
// the slot.
async function labelsSetup(options: SetupOptions = {}) {
  const invokes: unknown[][] = [];
  const logs: string[] = [];
  const toasts: [string, ToastTone][] = [];
  const runs: string[] = [];
  const places: LabelsPlace[] = [];
  const scopes: string[] = [];
  const events: string[] = [];
  const contexts: string[] = [];
  const rows = options.rows ?? {
    'a-near': [...ROWS],
    'b-far': [row('f1'), row('f2')],
  };
  const timers = fakeTimers();
  const mode = { isShown: options.isShown ?? true };
  let focusTarget: FocusTarget | null = null;
  const { keys } = recordingAnchors();
  const defaults: Record<string, Answer> = {
    examples: async (criterionId) => rows[String(criterionId)] ?? [],
    show: async (criterionId, example) =>
      exampleView(String(criterionId), String(example)),
    answer: async () => ({ ok: true }),
    answerBad: async () => ({ ok: true }),
    keep: async () => ({ ok: true }),
    drop: async () => ({ ok: true }),
    undrop: async () => ({ ok: true }),
    undo: async () => ({
      ok: false,
      problem: 'Nothing to undo',
      criterion: null,
      example: null,
    }),
    readQueue: async () => readsQueue(),
    readShow: async (example) => readView(String(example)),
    readNote: async () => ({ ok: true }),
    undoRead: async () => ({
      ok: false,
      problem: 'Nothing to undo',
      example: null,
    }),
  };
  const channel = {
    invoke: async (method: string, ...args: unknown[]) => {
      invokes.push([method, ...args]);
      const answer = options.answers?.[method] ?? defaults[method];
      return answer(...args);
    },
  } as unknown as PageChannel<LabelsChannel>;
  let labelsState = options.state ?? ready();
  const view = createLabelsView({
    channel,
    markdown: {
      block: (text) => text,
      inline: (text) => text,
      document: async (text) => text,
      ...NO_FENCES,
    },
    uiState: uiStateOver(new Map()),
    timers: timers.timers,
    log: (line) => logs.push(line),
    toast: (text, tone) => toasts.push([text, tone]),
    keys,
    platform: 'macos',
    state: noLayoutState,
    // A part's click runs its command as start.ts routes it.
    commands: fakeKitCommandsOf(
      labelsManifest,
      (id, arg) => {
        runs.push(`${id} ${String(arg)}`);
        if (id === 'labels.goToMoment') {
          view.goToMoment(Number(arg));
        }
      },
      ['panes.focusLeft', 'panes.focusRight'],
    ),
    setScope: (scope) => scopes.push(scope),
    setResizeTarget: () => undefined,
    setFocusTarget: (target) => {
      focusTarget = target;
    },
    pushScope: (scope) => {
      events.push(`push ${scope}`);
      return {
        pop: () => events.push(`pop ${scope}`),
        dispose: () => undefined,
        onBaseChanged: () => ({ dispose: () => undefined }),
      };
    },
    run: (command) => runs.push(command),
    runKey: (key, arg) => runs.push(`${key.id} ${String(arg)}`),
    isShown: () => mode.isShown,
    setContext: (detail) => contexts.push(detail),
    labelsState: () => labelsState,
    savedPlace: null,
    placeChanged: (value) => places.push(value),
  });
  const sheet = asFake(view.sheet);
  sheet.isPageRoot = true;
  const rest = async () => {
    timers.runAfter(READ_REST_MS);
    await settle();
  };
  view.load();
  if (mode.isShown) {
    view.shown();
  }
  await rest();
  await rest();
  return {
    view,
    commands: view.commands,
    sheet,
    rows,
    timers,
    invokes,
    logs,
    toasts,
    runs,
    places,
    scopes,
    events,
    contexts,
    rest,
    move: (direction: PaneDirection) => focusTarget?.move(direction) ?? false,
    // Main's slot changing to `value`.
    reload(value: LabelsState) {
      labelsState = value;
      view.load();
    },
  };
}

type Setup = Awaited<ReturnType<typeof labelsSetup>>;

// The example cursor, as the place last written holds it.
function cursor(setup: Setup) {
  return setup.places.at(-1)?.example ?? null;
}

function invokesOf(setup: Setup, method: string, from = 0) {
  return setup.invokes
    .slice(from)
    .filter(([name]) => name === method)
    .map(([, ...args]) => args);
}

function textOf(node: FakeElement | undefined) {
  return node?.textContent ?? null;
}

// The example rows drawn now, by id.
function exampleIds(setup: Setup) {
  return findAll(setup.sheet, 'labels-example-row').map((each) =>
    textOf(findAll(each, 'ui-row-label')[0]),
  );
}

// Types `text` into the box input `className` names, as a keystroke does.
function typeInto(setup: Setup, className: string, text: string) {
  const [input] = findAll(setup.sheet, className);
  (input as FocusFakeElement).value = text;
  input.fire('input');
}

// A Labels view with the Read row selected, its queue and the queue cursor's
// read view landed, and the keys in the queue.
async function readSetup(options: SetupOptions = {}) {
  const setup = await labelsSetup(options);
  setup.commands.selectRead();
  await setup.rest();
  await setup.rest();
  setup.commands.activate();
  return setup;
}

let fakeDocument: FocusFakeDocument;

beforeEach(() => {
  fakeDocument = installFocusFakeDom((name, value) =>
    vi.stubGlobal(name, value),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('labels view answers', () => {
  it('answer_Ok_SendsTheCursorAndMovesToTheNextToLabel', async () => {
    const setup = await labelsSetup();
    setup.commands.activate();
    setup.commands.listDown();

    setup.commands.answerYes();
    await settle();

    expect(invokesOf(setup, 'answer')).toEqual([['a-near', 'e2', 'yes', '']]);
    expect(cursor(setup)).toBe('e4');
    expect(setup.logs).toContain('answered e2 yes');
  });

  it('answer_Refused_ToastsAndKeepsTheCursor', async () => {
    const problem = 'Labels changed: read them again';
    const setup = await labelsSetup({
      answers: { answer: async () => ({ ok: false, problem }) },
    });

    setup.commands.answerYes();
    await settle();

    expect(setup.toasts).toEqual([[problem, 'error']]);
    expect(setup.logs).toContain(`answer failed: ${problem}`);
    expect(cursor(setup)).toBe('e1');
  });

  it('answer_PendingNoteForTheExample_SentWithIt', async () => {
    const setup = await labelsSetup();
    setup.commands.activate();
    setup.commands.listDown();
    setup.commands.note();
    typeInto(setup, 'labels-note-input', ' why ');
    setup.commands.boxAccept();

    setup.commands.answerNo();
    await settle();

    expect(invokesOf(setup, 'answer')).toEqual([['a-near', 'e2', 'no', 'why']]);
    expect(setup.logs).toContain('note set e2');
  });

  it('answer_DroppedExample_ToastsAndSendsNothing', async () => {
    const setup = await labelsSetup({ rows: { 'a-near': DROPPED_ROWS } });
    setup.view.setStateFilter('dropped');

    setup.commands.answerYes();
    await settle();

    expect(invokesOf(setup, 'answer')).toEqual([]);
    expect(setup.toasts).toEqual([['d1 is dropped: x undrops it', 'error']]);
  });

  it('answer_WhileOneIsInFlight_LogsBusyAndKeepsTheUsersMove', async () => {
    const pending = deferred<LabelsWriteResult>();
    const setup = await labelsSetup({
      answers: { answer: () => pending.promise },
    });
    setup.commands.activate();
    setup.commands.listDown();
    setup.commands.answerYes();

    setup.commands.answerYes();
    setup.commands.listUp();
    pending.resolve({ ok: true });
    await settle();

    expect(invokesOf(setup, 'answer')).toHaveLength(1);
    expect(setup.logs).toContain('busy');
    expect(cursor(setup)).toBe('e1');
  });

  it.each(['answerYes', 'skip', 'note', 'drop'] as const)(
    '%s_NoCursorExample_LogsNoExample',
    async (command) => {
      const setup = await labelsSetup({ rows: { 'a-near': [] } });

      setup.commands[command]();
      await settle();

      expect(setup.logs).toContain('no example');
      expect(setup.events).toEqual([]);
      expect(setup.invokes.filter(([name]) => name !== 'examples')).toEqual([]);
    },
  );

  it('note_DroppedExample_OpensNoBox', async () => {
    const setup = await labelsSetup({ rows: { 'a-near': DROPPED_ROWS } });
    setup.view.setStateFilter('dropped');

    setup.commands.note();

    expect(setup.events).toEqual([]);
    expect(setup.toasts).toEqual([['d1 is dropped: x undrops it', 'error']]);
  });

  it('noteBox_AfterAChangedReadMovedTheCursor_ActsOnTheExampleItOpenedOn', async () => {
    const setup = await labelsSetup();
    setup.commands.activate();
    setup.commands.listDown();
    setup.commands.note();
    typeInto(setup, 'labels-note-input', 'why');
    setup.rows['a-near'] = ROWS.filter((each) => each.id !== 'e2');
    setup.view.changed();
    await settle();

    setup.commands.boxAccept();

    expect(cursor(setup)).toBe('e4');
    expect(setup.logs).toContain('note set e2');
  });

  it('dropBox_AfterAChangedReadMovedTheCursor_DropsTheExampleItOpenedOn', async () => {
    const setup = await labelsSetup();
    setup.commands.activate();
    setup.commands.listDown();
    setup.commands.drop();
    typeInto(setup, 'labels-drop-input', 'duplicate');
    setup.rows['a-near'] = ROWS.filter((each) => each.id !== 'e2');
    setup.view.changed();
    await settle();

    setup.commands.boxAccept();
    await settle();

    expect(invokesOf(setup, 'drop')).toEqual([['e2', 'duplicate']]);
  });

  it('skip_MovesToTheNextToLabel', async () => {
    const setup = await labelsSetup();

    setup.commands.skip();

    expect(cursor(setup)).toBe('e2');
    expect(setup.logs).toContain('skipped e1');
  });

  it('skip_NoneLeft_KeepsTheCursor', async () => {
    const setup = await labelsSetup({
      rows: { 'a-near': [row('e1'), row('e3', { label: 'yes' })] },
    });

    setup.commands.skip();

    expect(cursor(setup)).toBe('e1');
    expect(setup.logs).toContain('nothing else to label');
  });

  it('drop_BlankReasonRefused_ThenAReasonDrops', async () => {
    const setup = await labelsSetup();
    setup.commands.drop();

    setup.commands.boxAccept();
    const [frame] = findAll(setup.sheet, 'labels-drop');
    const isOpenAfterBlank = !frame.hidden;
    typeInto(setup, 'labels-drop-input', ' dup ');
    setup.commands.boxAccept();
    await settle();

    expect(isOpenAfterBlank).toBe(true);
    expect(setup.toasts).toEqual([['A drop needs a reason', 'error']]);
    expect(setup.logs).toContain('drop needs a reason');
    expect(invokesOf(setup, 'drop')).toEqual([['e1', 'dup']]);
    expect(setup.logs).toContain('dropped e1');
    expect(cursor(setup)).toBe('e2');
  });

  it('drop_DroppedExample_UndropsWithNoBox', async () => {
    const setup = await labelsSetup({ rows: { 'a-near': DROPPED_ROWS } });
    setup.view.setStateFilter('dropped');

    setup.commands.drop();
    await settle();

    expect(invokesOf(setup, 'undrop')).toEqual([['d1']]);
    expect(setup.events).toEqual([]);
    expect(setup.logs).toContain('undropped d1');
  });
});

describe('labels view undo', () => {
  function undoes(criterionId: string, example: string) {
    return {
      answers: {
        undo: async () => ({ ok: true, criterion: criterionId, example }),
      },
    };
  }

  it('undo_AcrossCriteria_CursorOnTheExampleOnceRead', async () => {
    const setup = await labelsSetup(undoes('a-near', 'e2'));
    setup.commands.listDown();

    setup.commands.undo();
    await settle();

    expect(setup.places.at(-1)?.criterion).toBe('a-near');
    expect(cursor(setup)).toBe('e2');
    expect(setup.logs).toContain('undid e2');
  });

  it('undo_SameCriterion_ReadsAtOnceAndPlacesTheCursor', async () => {
    const setup = await labelsSetup(undoes('a-near', 'e4'));
    const from = setup.invokes.length;

    setup.commands.undo();
    await settle();

    expect(invokesOf(setup, 'examples', from)).toEqual([['a-near']]);
    expect(cursor(setup)).toBe('e4');
    expect(setup.logs).toContain('undid e4');
  });

  it.each([
    {
      name: 'TheRetryPlacesTheCursor_LogsUndid',
      example: 'e4',
      between: 'retry',
      undid: ['undid e4'],
      toasts: [],
    },
    {
      name: 'TheRetryFindsItHidden_Toasts',
      example: 'e3',
      between: 'retry',
      undid: ['undid e3, hidden'],
      toasts: [['Undid e3; the filters hide it', 'info']],
    },
    {
      name: 'ACriterionMoveFirst_LogsMovedAwayOnly',
      example: 'e4',
      between: 'criterionMove',
      undid: ['undid e4, moved away'],
      toasts: [],
    },
    {
      name: 'TheSlotDropsItsCriterionFirst_LogsMovedAwayOnly',
      example: 'e4',
      between: 'slotDrop',
      undid: ['undid e4, moved away'],
      toasts: [],
    },
  ])(
    'undo_ItsExamplesReadFails_$name',
    async ({ example, between, undid, toasts }) => {
      let isFailing = false;
      const setup = await labelsSetup({
        answers: {
          ...undoes('a-near', example).answers,
          examples: async (criterionId) => {
            if (isFailing) {
              isFailing = false;
              throw new Error('Labels could not read the examples');
            }
            return criterionId === 'a-near' ? [...ROWS] : [row('f1')];
          },
        },
      });
      isFailing = true;

      setup.commands.undo();
      await settle();
      switch (between) {
        case 'retry':
          setup.view.changed();
          await settle();
          break;
        case 'criterionMove':
          setup.commands.listDown();
          await setup.rest();
          break;
        case 'slotDrop':
          setup.reload(ready([FAR]));
          await setup.rest();
          break;
      }

      expect(setup.logs).toContain(
        'examples failed: Labels could not read the examples',
      );
      expect(setup.logs.filter((line) => line.startsWith('undid'))).toEqual(
        undid,
      );
      expect(setup.toasts).toEqual(toasts);
    },
  );

  it.each([
    {
      name: 'FiltersHideTheExample',
      example: 'e3',
      toast: 'Undid e3; the filters hide it',
      undid: 'undid e3, hidden',
    },
    {
      name: 'NoLongerCutForTheCriterion',
      example: 'e9',
      toast: 'Undid e9; it is no longer cut for a-near',
      undid: 'undid e9, not cut for a-near',
    },
  ])(
    'undo_$name_ToastsAndKeepsTheCursor',
    async ({ example, toast, undid }) => {
      const setup = await labelsSetup(undoes('a-near', example));

      setup.commands.undo();
      await settle();

      expect(cursor(setup)).toBe('e1');
      expect(setup.toasts).toEqual([[toast, 'info']]);
      expect(setup.logs.filter((line) => line.startsWith('undid'))).toEqual([
        undid,
      ]);
    },
  );
});

describe('labels view filters and reads', () => {
  it('filter_TypingFiltersAtOnce_EnterLogsItOnce_EscClears', async () => {
    const setup = await labelsSetup();
    setup.commands.activate();
    setup.commands.filter();

    typeInto(setup, 'labels-filter-input', 'e4');
    const typed = exampleIds(setup);
    setup.commands.boxAccept();
    setup.commands.filter();
    setup.commands.boxCancel();

    expect(typed).toEqual(['e4']);
    expect(setup.logs.filter((line) => line.startsWith('filter'))).toEqual([
      'filter e4',
      'filter cleared',
    ]);
    expect(exampleIds(setup)).toEqual(['e1', 'e2', 'e4']);
  });

  it('show_CursorHeldDown_AskedOnceAfterTheRest', async () => {
    const setup = await labelsSetup();
    setup.view.setStateFilter('all');
    setup.commands.activate();
    const from = setup.invokes.length;

    setup.commands.listDown();
    setup.commands.listDown();
    setup.commands.listDown();
    const askedBefore = invokesOf(setup, 'show', from);
    await setup.rest();

    expect(askedBefore).toEqual([]);
    expect(invokesOf(setup, 'show', from)).toEqual([['a-near', 'e4']]);
  });

  it('show_DisposedBeforeTheRest_NeverAsked', async () => {
    const setup = await labelsSetup();
    setup.commands.activate();
    const from = setup.invokes.length;
    setup.commands.listDown();

    setup.view.dispose();
    setup.timers.fireAll();
    await settle();

    expect(invokesOf(setup, 'show', from)).toEqual([]);
  });

  // The setup's read lands the reply for `start`; two `changed` reads then
  // land out of order.
  it.each([
    {
      method: 'examples',
      reply: (text: string): unknown => [row('e1'), row(text)],
      drawn: (setup: Setup): unknown => exampleIds(setup),
      stands: ['e1', 'second'],
    },
    {
      method: 'show',
      reply: (text: string): unknown =>
        exampleView('a-near', 'e1', undefined, {
          criterion: { question: text },
        }),
      drawn: (setup: Setup): unknown =>
        textOf(findAll(setup.sheet, 'labels-grading-question')[0]),
      stands: 'second',
    },
  ])(
    'repliesOutOfOrder_TheLaterAskStands_$method',
    async ({ method, reply, drawn, stands }) => {
      const replies: ReturnType<typeof deferred<unknown>>[] = [];
      const setup = await labelsSetup({
        answers: {
          [method]: () => {
            const pending = deferred<unknown>();
            replies.push(pending);
            return replies.length === 1
              ? Promise.resolve(reply('start'))
              : pending.promise;
          },
        },
      });
      setup.view.changed();
      setup.view.changed();
      const [first, second] = replies.slice(1);

      second.resolve(reply('second'));
      await settle();
      first.resolve(reply('first'));
      await settle();

      expect(drawn(setup)).toEqual(stands);
    },
  );

  it('rescan_RunsMainsRefresh', async () => {
    const setup = await labelsSetup();

    setup.commands.rescan();

    expect(setup.runs).toEqual(['labels.refresh']);
    expect(setup.logs).toContain('rescan');
  });

  it('key_WhileHidden_IsIgnored', async () => {
    const setup = await labelsSetup({ isShown: false });

    setup.commands.answerYes();
    await settle();

    expect(setup.logs).toContain('answerYes ignored: Labels is hidden');
    expect(invokesOf(setup, 'answer')).toEqual([]);
  });

  const CRITERIA_STACKED = ['labels-criteria-split'];
  const EXAMPLES_STACKED = ['labels-examples-split'];

  it.each([
    {
      stacked: [],
      path: [],
      direction: 'right',
      isMoved: true,
      focus: 'examples',
    },
    {
      stacked: [],
      path: [],
      direction: 'left',
      isMoved: false,
      focus: 'criteria',
    },
    {
      stacked: [],
      path: [],
      direction: 'down',
      isMoved: false,
      focus: 'criteria',
    },
    {
      stacked: [],
      path: ['right'],
      direction: 'right',
      isMoved: true,
      focus: 'judge',
    },
    {
      stacked: [],
      path: ['right'],
      direction: 'left',
      isMoved: true,
      focus: 'criteria',
    },
    {
      stacked: [],
      path: ['right'],
      direction: 'up',
      isMoved: false,
      focus: 'examples',
    },
    {
      stacked: [],
      path: ['right', 'right'],
      direction: 'left',
      isMoved: true,
      focus: 'examples',
    },
    {
      stacked: [],
      path: ['right', 'right'],
      direction: 'right',
      isMoved: false,
      focus: 'judge',
    },
    {
      stacked: [],
      path: ['right', 'right'],
      direction: 'down',
      isMoved: false,
      focus: 'judge',
    },
    {
      stacked: CRITERIA_STACKED,
      path: [],
      direction: 'down',
      isMoved: true,
      focus: 'examples',
    },
    {
      stacked: CRITERIA_STACKED,
      path: ['right'],
      direction: 'up',
      isMoved: true,
      focus: 'criteria',
    },
    {
      stacked: CRITERIA_STACKED,
      path: ['right', 'right'],
      direction: 'up',
      isMoved: true,
      focus: 'criteria',
    },
    {
      stacked: EXAMPLES_STACKED,
      path: ['right'],
      direction: 'down',
      isMoved: true,
      focus: 'judge',
    },
    {
      stacked: EXAMPLES_STACKED,
      path: ['right'],
      direction: 'up',
      isMoved: false,
      focus: 'examples',
    },
    {
      stacked: EXAMPLES_STACKED,
      path: ['right', 'right'],
      direction: 'up',
      isMoved: true,
      focus: 'examples',
    },
  ] as const)(
    'focusTarget_Stacked $stacked, after $path, $direction',
    async ({ stacked, path, direction, isMoved, focus }) => {
      const setup = await labelsSetup();
      for (const split of stacked) {
        findAll(setup.sheet, split)[0].classList.add('is-stacked');
      }
      for (const step of path) {
        setup.move(step);
      }

      const moved = setup.move(direction);

      expect(moved).toBe(isMoved);
      expect(setup.scopes.at(-1)).toBe(focus);
    },
  );
});

describe('labels view drawing', () => {
  it('criteria_DrawnInTheSlotsOrderWithTheirDistance', async () => {
    const setup = await labelsSetup();

    const distances = findAll(setup.sheet, 'labels-distance').map(textOf);

    expect(distances).toEqual(['3 to go', '58 to go']);
  });

  it('criterionRow_CalibratedAndPoolShort_Tagged', async () => {
    const short = criterion(
      'c',
      { yes: 10, no: 12 },
      {
        pool: { test: 27, dev: 0 },
        calibration: { decisive: true, judgeModel: 'judge', at: 'then' },
      },
    );
    const setup = await labelsSetup({ state: ready([short]) });

    const [shown] = findAll(setup.sheet, 'labels-criterion-row');

    expect(findAll(shown, 'ui-tag').map(textOf)).toEqual([
      'calibrated',
      'pool short 33',
    ]);
  });

  // Each tag as `<text> <tone>`, and `—` for no answer.
  it.each([
    { id: 'd', shown: ['test neutral', 'dropped neutral'] },
    { id: 's', shown: ['test neutral', 'no error', 'stale warning'] },
    { id: 'l', shown: ['test neutral', 'yes success'] },
    { id: 'n', shown: ['test neutral', '—'] },
    { id: 'b', shown: ['test neutral', 'bad attention'] },
    { id: 'r', shown: ['test neutral', 'no error', 're-confirm warning'] },
    { id: 'o', shown: ['test neutral', '—', 'override warning'] },
    { id: 'm', shown: ['test neutral', '—', 'no moment neutral'] },
  ])('exampleRow_Tags_$id', async ({ id, shown }) => {
    const setup = await labelsSetup({
      rows: {
        'a-near': [
          row('d', { dropped: 'broken', label: 'yes' }),
          row('s', { label: 'no', stale: true }),
          row('l', { label: 'yes' }),
          row('n'),
          row('b', { label: 'bad' }),
          row('r', { label: 'no', reconfirm: true }),
          row('o', { flags: { noMoment: false, override: true } }),
          row('m', { flags: { noMoment: true, override: false } }),
        ],
      },
    });
    setup.view.setStateFilter('all');

    const facts = findAll(setup.sheet, 'labels-example-facts')[
      exampleIds(setup).indexOf(id)
    ];

    expect(
      facts.childNodes.map((each) => {
        const tone = each.className
          .split(' ')
          .find((name) => name.startsWith('ui-tag--'));
        return tone === undefined
          ? textOf(each)
          : `${textOf(each)} ${tone.slice('ui-tag--'.length)}`;
      }),
    ).toEqual(shown);
  });

  // Each row's line shows in the element of class `within`, with `hints` key
  // hints beside it.
  it.each([
    {
      name: 'examples reading',
      options: { answers: { examples: () => new Promise(() => undefined) } },
      within: 'labels-example-rows',
      text: 'Reading examples…',
      hints: 0,
    },
    {
      name: 'examples failed',
      options: {
        answers: {
          examples: async () => {
            throw new Error('Labels could not read the examples');
          },
        },
      },
      within: 'labels-example-rows',
      text: 'Labels could not read the examples',
      hints: 0,
    },
    {
      name: 'no examples',
      options: { rows: { 'a-near': [] } },
      within: 'labels-example-rows',
      text: 'No examples are cut for a-near.',
      hints: 0,
    },
    {
      name: 'filtered',
      options: { rows: { 'a-near': [row('e3', { label: 'yes' })] } },
      within: 'labels-example-rows',
      text: 'No examples match these filters.',
      hints: 1,
    },
    {
      name: 'refused',
      options: {
        state: { ...ready(), status: 'refused', problem: 'doc-trial refused' },
      } satisfies SetupOptions,
      within: 'labels-status--error',
      text: 'doc-trial refused',
      hints: 1,
    },
    {
      name: 'no criteria',
      options: { state: ready([]) },
      within: 'labels-status',
      text: 'The suite has no criteria.',
      hints: 0,
    },
    {
      name: 'no example',
      options: { rows: { 'a-near': [] } },
      within: 'labels-judge-body',
      text: 'Pick an example.',
      hints: 0,
    },
    {
      name: 'example reading',
      options: { answers: { show: () => new Promise(() => undefined) } },
      within: 'labels-judge-body',
      text: 'Reading the example…',
      hints: 0,
    },
    {
      name: 'example failed',
      options: {
        answers: {
          show: async () => {
            throw new Error('Labels could not read the example');
          },
        },
      },
      within: 'labels-judge-body',
      text: 'Labels could not read the example',
      hints: 0,
    },
  ])('empty_$name', async ({ options, within, text, hints }) => {
    const setup = await labelsSetup(options);

    const [shown] = findAll(setup.sheet, within);

    expect(textOf(shown)).toContain(text);
    expect(findAll(shown, 'labels-hint')).toHaveLength(hints);
  });

  it('unbound_StatusCopyAndNoRows', async () => {
    const setup = await labelsSetup({
      state: { status: 'unbound', problem: null, need: 0, criteria: [] },
    });

    expect(textOf(findAll(setup.sheet, 'labels-status-text')[0])).toContain(
      'No plugin binds Labels',
    );
    expect(findAll(setup.sheet, 'labels-example-row')).toEqual([]);
    expect(findAll(setup.sheet, 'ui-empty')).toEqual([]);
    expect(
      findAll(setup.sheet, 'labels-judge-part').flatMap(
        (holder) => holder.childNodes,
      ),
    ).toEqual([]);
  });

  it('status_SitsInTheCriteriaRowsAfterTheReadRowBeforeTheFirstCriterion', async () => {
    const setup = await labelsSetup();

    const [slot] = findAll(setup.sheet, 'labels-status-slot');
    const order = (slot.parentNode?.children ?? []).map((child) =>
      child.classList.contains('labels-read-row')
        ? 'read'
        : child.classList.contains('labels-criterion-row')
          ? 'criterion'
          : child === slot
            ? 'status'
            : 'other',
    );

    expect(order.slice(0, 3)).toEqual(['read', 'status', 'criterion']);
  });

  it('beforeTheFirstSlotValue_StatusReadsLoading', async () => {
    const setup = await labelsSetup({ state: NO_LABELS_STATE });

    expect(textOf(findAll(setup.sheet, 'labels-status-text')[0])).toBe(
      'Reading the labels…',
    );
  });

  it('judgeText_ClosedUntilToggled_ThenOnePreHoldingTheTextExactly', async () => {
    const record = '**bold** and <b>tag</b>\n  indented';
    const setup = await labelsSetup({ answers: { show: showing({}, record) } });
    const closed = findAll(setup.sheet, 'labels-judge-text');

    setup.commands.toggleJudgeText();
    const texts = findAll(setup.sheet, 'labels-judge-text');

    expect(closed).toEqual([]);
    expect(texts.map((each) => [each.tagName, textOf(each)])).toEqual([
      ['PRE', record],
    ]);
    expect(setup.logs).toContain('judge text shown');
    expect(textOf(findAll(setup.sheet, 'labels-example-task')[0])).toBe(
      'e1 task',
    );
  });

  it('a partial layout draws its own exampleRow and default for the rest', async () => {
    const setup = await labelsSetup();
    const drawn: ExampleRowInput[] = [];

    setup.view.setLayouts(
      withUser<LabelsLayout>(defaultLayout, {
        exampleRow(parent, input, kit) {
          drawn.push(input);
          return kit.el(parent, 'li', 'mine-row', input.id);
        },
      }),
    );

    const mine = findAll(setup.sheet, 'mine-row');
    expect(mine.map((each) => each.dataset.layout)).toEqual([
      USER_LAYOUT,
      USER_LAYOUT,
      USER_LAYOUT,
    ]);
    const [grading] = findAll(setup.sheet, 'labels-grading');
    expect(grading.dataset.layout).toBe('default');
    expect(drawn[0].prompt.map((action) => action.label)).toEqual([
      'yes',
      'no',
      'n/a',
      'bad',
      'skip',
      'note',
      'drop',
      'undo',
    ]);
    expect(drawn.slice(1).map((input) => input.prompt)).toEqual([[], []]);
  });
});

// Items 1 to 4, moments at 2 and 4.
const TWO_MOMENTS = [
  evidence(1),
  evidence(2, { focus: true }),
  evidence(3),
  evidence(4, { focus: true }),
];

// The drawn conversation entry of evidence item `n`.
function entryOf(setup: Setup, n: number) {
  return findAll(setup.sheet, 'labels-entry').find(
    (entry) => entry.dataset.n === String(n),
  );
}

function tagsOf(node: FakeElement | undefined) {
  return node === undefined ? [] : findAll(node, 'ui-tag').map(textOf);
}

describe('labels view judge', () => {
  const PART_CLASSES = [
    'labels-judge-head',
    'labels-grading',
    'labels-conversation',
    'labels-answers',
    'labels-judge-fold',
  ];

  it('judge_DrawsTheFivePartsInOrder', async () => {
    const setup = await labelsSetup({
      answers: { show: showing({ evidence: TWO_MOMENTS }) },
    });

    const roots = findAll(setup.sheet, 'labels-judge-part').map(
      (holder) => holder.childNodes[0],
    );

    expect(
      roots.map((root) =>
        PART_CLASSES.find((name) => root?.classList.contains(name)),
      ),
    ).toEqual(PART_CLASSES);
  });

  it('judge_ToggleJudgeText_KeepsTheConversationElement', async () => {
    const setup = await labelsSetup({
      answers: { show: showing({ evidence: TWO_MOMENTS }) },
    });
    const [before] = findAll(setup.sheet, 'labels-conversation');

    setup.commands.toggleJudgeText();

    expect(findAll(setup.sheet, 'labels-conversation')[0]).toBe(before);
  });

  it('judgeText_OpenScrollsItIntoView_CloseDoesNot', async () => {
    const setup = await labelsSetup({
      answers: { show: showing({ evidence: TWO_MOMENTS }) },
    });
    const scrolled = vi.spyOn(FakeElement.prototype, 'scrollIntoView');
    const foldScrolls = () =>
      scrolled.mock.contexts.filter((element) =>
        (element as FakeElement).classList.contains('labels-judge-fold'),
      ).length;

    setup.commands.toggleJudgeText();
    const opened = foldScrolls();
    setup.commands.toggleJudgeText();
    const closed = foldScrolls();
    scrolled.mockRestore();

    expect([opened, closed]).toEqual([1, 1]);
  });

  it('judge_UnjudgedEntry_DimmedAndTagged_ButNotTheOpeningTask', async () => {
    const setup = await labelsSetup({
      answers: {
        show: showing({
          evidence: [
            evidence(1, {
              kind: 'user',
              judged: false,
              focus: true,
              task: true,
            }),
            evidence(2),
            evidence(3, { judged: false }),
          ],
        }),
      },
    });

    const entries = [1, 2, 3].map((n) => entryOf(setup, n));

    expect(
      entries.map((entry) => entry?.classList.contains('is-unjudged')),
    ).toEqual([false, false, true]);
    expect(entries.map((entry) => tagsOf(entry))).toEqual([
      ['look here'],
      [],
      ["judge doesn't read"],
    ]);
  });

  it('judge_FocusEntry_EdgedAndTagged', async () => {
    const setup = await labelsSetup({
      answers: {
        show: showing({
          evidence: [
            evidence(1),
            evidence(2, { focus: true }),
            evidence(3, { kind: 'call', focus: true }),
          ],
        }),
      },
    });

    const entries = [1, 2, 3].map((n) => entryOf(setup, n));

    expect(
      entries.map((entry) => entry?.classList.contains('is-focus')),
    ).toEqual([false, true, true]);
    expect(entries.map((entry) => tagsOf(entry))).toEqual([
      [],
      ['look here'],
      ['look here'],
    ]);
  });

  it.each([
    { name: 'the typed note', typed: ' x ', pending: null, note: 'x' },
    { name: 'the pending note', typed: '', pending: 'why', note: 'why' },
  ])(
    'bad_PickThenAccept_SendsBadWithReasonAndNote_$name',
    async ({ typed, pending, note }) => {
      const setup = await labelsSetup();
      if (pending !== null) {
        setup.commands.note();
        typeInto(setup, 'labels-note-input', pending);
        setup.commands.boxAccept();
      }

      setup.commands.answerBad();
      const isPickShown = findAll(setup.sheet, 'labels-bad-pick').length === 1;
      setup.view.pickBadReason(2);
      typeInto(setup, 'labels-bad-input', typed);
      setup.commands.boxAccept();
      await settle();

      expect(isPickShown).toBe(true);
      expect(setup.events.slice(-4)).toEqual([
        'push badReason',
        'pop badReason',
        'push box',
        'pop box',
      ]);
      expect(invokesOf(setup, 'answerBad')).toEqual([
        ['a-near', 'e1', 'no-moment', note],
      ]);
      expect(setup.logs).toContain('bad reason no-moment');
      expect(setup.logs).toContain('answered e1 bad no-moment');
      expect(cursor(setup)).toBe('e2');
    },
  );

  it('bad_EscInThePick_WritesNothing', async () => {
    const setup = await labelsSetup();
    setup.commands.answerBad();

    setup.commands.boxCancel();
    await settle();

    expect(setup.events).toEqual(['push badReason', 'pop badReason']);
    expect(findAll(setup.sheet, 'labels-bad-pick')).toEqual([]);
    expect(invokesOf(setup, 'answerBad')).toEqual([]);
  });

  it('bad_EscInTheNoteBox_WritesNothing', async () => {
    const setup = await labelsSetup();
    setup.commands.answerBad();
    setup.view.pickBadReason(1);
    typeInto(setup, 'labels-bad-input', 'why');

    setup.commands.boxCancel();
    await settle();

    expect(findAll(setup.sheet, 'labels-bad')[0].hidden).toBe(true);
    expect(invokesOf(setup, 'answerBad')).toEqual([]);
  });

  it('bad_DroppedExample_ToastsAndOpensNothing', async () => {
    const setup = await labelsSetup({ rows: { 'a-near': DROPPED_ROWS } });
    setup.view.setStateFilter('dropped');

    setup.commands.answerBad();

    expect(setup.events).toEqual([]);
    expect(setup.toasts).toEqual([['d1 is dropped: x undrops it', 'error']]);
  });

  it('bad_PickOutsideOneToFour_LogsNoReason', async () => {
    const setup = await labelsSetup();
    setup.commands.answerBad();

    setup.view.pickBadReason(5);

    expect(setup.logs).toContain('no reason 5');
    expect(setup.events).toEqual(['push badReason']);
    expect(findAll(setup.sheet, 'labels-bad-pick')).toHaveLength(1);
  });

  // e1 waits to be re-confirmed, e2 unlabelled.
  const RECONFIRM_ROWS = [
    row('e1', { label: 'yes', reconfirm: true }),
    row('e2'),
  ];

  it('keep_Reconfirm_SendsKeepAndMoves', async () => {
    const setup = await labelsSetup({ rows: { 'a-near': RECONFIRM_ROWS } });

    setup.commands.keep();
    await settle();

    expect(invokesOf(setup, 'keep')).toEqual([['a-near', 'e1']]);
    expect(setup.logs).toContain('kept e1');
    expect(setup.toasts).toEqual([]);
    expect(cursor(setup)).toBe('e2');
  });

  it('keep_PendingNote_ToastsAndTheNoteStillWaits', async () => {
    const setup = await labelsSetup({ rows: { 'a-near': RECONFIRM_ROWS } });
    setup.commands.activate();
    setup.commands.note();
    typeInto(setup, 'labels-note-input', 'why');
    setup.commands.boxAccept();

    setup.commands.keep();
    await settle();
    setup.commands.listUp();
    await setup.rest();

    expect(invokesOf(setup, 'keep')).toEqual([['a-near', 'e1']]);
    expect(setup.toasts).toEqual([
      ["Keep sends no note: e1's note waits for the next answer", 'info'],
    ]);
    expect(textOf(findAll(setup.sheet, 'labels-judge-note')[0])).toBe(
      'Note, sent with the next answer: why',
    );
  });

  it('keep_NoReconfirm_LogsAndSendsNothing', async () => {
    const setup = await labelsSetup();

    setup.commands.keep();
    await settle();

    expect(invokesOf(setup, 'keep')).toEqual([]);
    expect(setup.logs).toContain('keep ignored: e1 waits for no re-confirm');
  });

  it('keep_DroppedExample_Toasts', async () => {
    const setup = await labelsSetup({ rows: { 'a-near': DROPPED_ROWS } });
    setup.view.setStateFilter('dropped');

    setup.commands.keep();
    await settle();

    expect(invokesOf(setup, 'keep')).toEqual([]);
    expect(setup.toasts).toEqual([['d1 is dropped: x undrops it', 'error']]);
  });

  it('keep_DuringTheReadRest_UsesTheRowFlag', async () => {
    const setup = await labelsSetup({
      rows: {
        'a-near': [row('e1'), row('e2', { label: 'no', reconfirm: true })],
      },
    });
    setup.commands.activate();
    setup.commands.listDown();

    setup.commands.keep();
    await settle();

    expect(invokesOf(setup, 'keep')).toEqual([['a-near', 'e2']]);
  });

  const TEN_MOMENTS = Array.from({ length: 10 }, (_, index) =>
    evidence(index + 1, { focus: true }),
  );
  const THREE_MOMENTS = TEN_MOMENTS.slice(0, 3);

  // Each row reads one thing from the grading block after `steps` next
  // moments.
  it.each([
    {
      name: 'no moment',
      view: { flags: { noMoment: true, override: null } },
      steps: 0,
      read: (grading: FakeElement) => [
        tagsOf(grading),
        textOf(findAll(grading, 'labels-grading-flag-text')[0]),
      ],
      shown: [
        ['Yes', 'No', 'no moment'],
        'No call or form in this example matches where this criterion looks.',
      ],
    },
    {
      name: 'override with a quote',
      view: { flags: { noMoment: false, override: { quote: 'Use tabs' } } },
      steps: 0,
      read: (grading: FakeElement) => [
        tagsOf(grading),
        textOf(findAll(grading, 'labels-grading-flag-text')[0]),
      ],
      shown: [['Yes', 'No', 'override'], 'The task told the agent: “Use tabs”'],
    },
    {
      name: 'override with no quote',
      view: { flags: { noMoment: false, override: { quote: null } } },
      steps: 0,
      read: (grading: FakeElement) => [
        tagsOf(grading),
        findAll(grading, 'labels-grading-flag-text').length,
      ],
      shown: [['Yes', 'No', 'override'], 0],
    },
    {
      name: 'ten moments',
      view: { evidence: TEN_MOMENTS },
      steps: 0,
      read: (grading: FakeElement) => [
        findAll(grading, 'labels-pin').length,
        textOf(findAll(grading, 'labels-grading-more')[0]),
      ],
      shown: [8, '+2 more'],
    },
    {
      name: 'edge before a step',
      view: { evidence: THREE_MOMENTS },
      steps: 0,
      read: (grading: FakeElement) =>
        textOf(findAll(grading, 'labels-moment-edge')[0]),
      shown: '‹ – of 3',
    },
    {
      name: 'edge after two steps',
      view: { evidence: THREE_MOMENTS },
      steps: 2,
      read: (grading: FakeElement) =>
        textOf(findAll(grading, 'labels-moment-edge')[0]),
      shown: '‹ 2 of 3',
    },
  ] satisfies {
    name: string;
    view: ViewOptions;
    steps: number;
    read: (grading: FakeElement) => unknown;
    shown: unknown;
  }[])(
    'gradingBlock_FlagStates_$name',
    async ({ view, steps, read, shown }) => {
      const setup = await labelsSetup({ answers: { show: showing(view) } });
      for (let step = 0; step < steps; step += 1) {
        setup.commands.nextMoment();
      }

      const [grading] = findAll(setup.sheet, 'labels-grading');

      expect(read(grading)).toEqual(shown);
    },
  );

  it('judge_Scroll_TopOnAnotherExample_KeptOnASameExampleRedraw', async () => {
    installFocusFakeDom(
      (name, value) => vi.stubGlobal(name, value),
      ShrinkingScrollerFakeElement,
    );
    const setup = await labelsSetup({
      answers: { show: showing({ evidence: TWO_MOMENTS }) },
    });
    setup.commands.activate();
    const [pane] = findAll(setup.sheet, 'labels-judge');
    pane.scrollTop = 120;

    setup.commands.toggleJudgeText();
    const sameExample = pane.scrollTop;
    setup.commands.listDown();
    await setup.rest();

    expect([sameExample, pane.scrollTop]).toEqual([120, 0]);
  });

  it('judge_AnswersRedrawWithANoteBoxOpen_KeepsTheInputFocused', async () => {
    let shown: LabelsExampleView['label'] = null;
    const setup = await labelsSetup({
      answers: {
        show: async (criterionId, example) =>
          exampleView(String(criterionId), String(example), undefined, {
            label: shown,
          }),
      },
    });
    setup.commands.note();
    typeInto(setup, 'labels-note-input', 'why not');
    const [input] = findAll(
      setup.sheet,
      'labels-note-input',
    ) as FocusFakeElement[];
    input.selectionStart = 2;
    input.selectionEnd = 5;
    const [answersBefore] = findAll(setup.sheet, 'labels-answers');

    shown = label('yes');
    setup.view.changed();
    await settle();

    expect(findAll(setup.sheet, 'labels-answers')[0]).not.toBe(answersBefore);
    expect(fakeDocument.activeElement).toBe(input);
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual([
      'why not',
      2,
      5,
    ]);
  });

  it('judge_RedrawWithoutAnswers_LeavesTheOpenNoteBoxInPlaceAndFocused', async () => {
    const setup = await labelsSetup({
      answers: { show: showing({ evidence: TWO_MOMENTS }) },
    });
    setup.commands.note();
    typeInto(setup, 'labels-note-input', 'why not');
    const [input] = findAll(
      setup.sheet,
      'labels-note-input',
    ) as FocusFakeElement[];
    input.focus();
    const frame = input.parentNode;
    const slot = frame?.parentNode;
    const place = slot?.children.indexOf(frame as FakeElement);
    const [answersBefore] = findAll(setup.sheet, 'labels-answers');

    setup.commands.toggleJudgeText();

    expect(findAll(setup.sheet, 'labels-answers')[0]).toBe(answersBefore);
    expect(input.parentNode).toBe(frame);
    expect(frame?.parentNode).toBe(slot);
    expect(slot?.children.indexOf(frame as FakeElement)).toBe(place);
    expect(fakeDocument.activeElement).toBe(input);
  });

  it('judge_NewViewOfTheSameExample_DrawsTheConversationAgain_ToggleAndMomentDoNot', async () => {
    const setup = await labelsSetup({
      answers: { show: showing({ evidence: TWO_MOMENTS }) },
    });
    const [first] = findAll(setup.sheet, 'labels-conversation');

    setup.commands.toggleJudgeText();
    setup.commands.nextMoment();
    const [afterKeys] = findAll(setup.sheet, 'labels-conversation');
    setup.view.changed();
    await settle();

    expect(afterKeys).toBe(first);
    expect(findAll(setup.sheet, 'labels-conversation')[0]).not.toBe(first);
  });

  it.each([
    { isNoteOpen: false, marked: [true, false] },
    { isNoteOpen: true, marked: [false, false] },
  ])(
    'moment_NextScrollsToAndMarksTheEntryUnlessABoxIsOpen_$isNoteOpen',
    async ({ isNoteOpen, marked }) => {
      const setup = await labelsSetup({
        answers: { show: showing({ evidence: TWO_MOMENTS }) },
      });
      setup.commands.activate();
      setup.commands.activate();
      const target = entryOf(setup, 2);
      const scrolled = vi.spyOn(target as FakeElement, 'scrollIntoView');

      setup.commands.nextMoment();
      if (isNoteOpen) {
        setup.commands.note();
      }

      expect(setup.logs).toContain('moment 1 of 2');
      expect(scrolled).toHaveBeenCalledWith({ block: 'center' });
      expect(
        [2, 4].map((n) => entryOf(setup, n)?.classList.contains('is-cursor')),
      ).toEqual(marked);
    },
  );

  it('pin_Click_GoesToThatMoment', async () => {
    const setup = await labelsSetup({
      answers: { show: showing({ evidence: TWO_MOMENTS }) },
    });

    findAll(setup.sheet, 'labels-pin')[1].click();

    expect(setup.runs).toContain('labels.goToMoment 1');
    expect(setup.logs).toContain('moment 2 of 2');
  });

  it('reconfirm_GradingBlockShowsTheDiffAndSelectsTheOldAnswer', async () => {
    const setup = await labelsSetup({
      answers: {
        show: showing({
          criterion: { body: 'It asks twice.', previousBody: 'It asks once.' },
          label: label('no', { reconfirm: true }),
        }),
      },
    });

    const selected = findAll(setup.sheet, 'labels-answer').filter((each) =>
      each.classList.contains('is-selected'),
    );

    expect([
      findAll(setup.sheet, 'labels-diff-removed').map(textOf),
      findAll(setup.sheet, 'labels-diff-added').map(textOf),
    ]).toEqual([['once.'], ['twice.']]);
    expect(
      selected.map((each) => [
        textOf(findAll(each, 'labels-answer-label')[0]),
        findAll(each, 'labels-hint').length,
      ]),
    ).toEqual([['No', 1]]);
    expect(tagsOf(findAll(setup.sheet, 'labels-judge-head')[0])).toContain(
      're-confirm',
    );
  });
});

describe('labels view read mode', () => {
  it('read_FineSendsAndMovesToNextUnread', async () => {
    const setup = await readSetup();

    setup.commands.readFine();
    await settle();

    expect(invokesOf(setup, 'readNote')).toEqual([['r1', 'fine', '']]);
    expect(setup.logs).toContain('read r1 fine');
    expect(cursor(setup)).toBe('r3');
  });

  it('read_WrongWithNoteSendsTheNote', async () => {
    const setup = await readSetup();

    setup.commands.note();
    typeInto(setup, 'labels-note-input', 'loops on the same call');
    setup.commands.boxAccept();
    setup.commands.readWrong();
    await settle();

    expect(setup.logs).toContain('note set r1');
    expect(invokesOf(setup, 'readNote')).toEqual([
      ['r1', 'wrong', 'loops on the same call'],
    ]);
  });

  it.each([
    { name: 'read mode', isReading: true, noun: 'read' },
    { name: 'answer mode', isReading: false, noun: 'answer' },
  ])('note_NamesTheNextSend_$name', async ({ isReading, noun }) => {
    const setup = isReading ? await readSetup() : await labelsSetup();

    setup.commands.note();
    typeInto(setup, 'labels-note-input', 'why');
    const [input] = findAll(setup.sheet, 'labels-note-input');
    const placeholder = (input as unknown as { placeholder: string })
      .placeholder;
    setup.commands.boxAccept();

    expect(placeholder).toBe(`A note sent with the next ${noun}`);
    expect(textOf(findAll(setup.sheet, 'labels-judge-note')[0])).toBe(
      `Note, sent with the next ${noun}: why`,
    );
  });

  it('read_UndoSendsUndoRead', async () => {
    const setup = await readSetup({
      answers: { undoRead: async () => ({ ok: true, example: 'r1' }) },
    });
    setup.commands.readFine();
    await settle();

    setup.commands.undo();
    await settle();

    expect(invokesOf(setup, 'undoRead')).toEqual([[]]);
    expect(invokesOf(setup, 'undo')).toEqual([]);
    expect(setup.logs).toContain('undid read r1');
    expect(cursor(setup)).toBe('r1');
  });

  const PROBLEM = 'doc-trial refused the read';

  it.each([
    {
      name: 'refused',
      readNote: async (): Promise<LabelsWriteResult> => ({
        ok: false,
        problem: PROBLEM,
      }),
    },
    {
      name: 'rejected',
      readNote: async (): Promise<LabelsWriteResult> => {
        throw new Error(PROBLEM);
      },
    },
  ])('read_WriteFails_$name', async ({ readNote }) => {
    const setup = await readSetup({ answers: { readNote } });

    setup.commands.readFine();
    await settle();
    setup.commands.readWrong();
    await settle();

    expect(setup.toasts).toEqual([
      [PROBLEM, 'error'],
      [PROBLEM, 'error'],
    ]);
    expect(setup.logs).toContain(`read failed: ${PROBLEM}`);
    expect(setup.logs).not.toContain('busy');
    expect(invokesOf(setup, 'readNote')).toHaveLength(2);
    expect(cursor(setup)).toBe('r1');
  });

  it('read_WhileAWriteIsInFlight_LogsBusy', async () => {
    const setup = await readSetup({
      answers: { readNote: () => new Promise(() => undefined) },
    });

    setup.commands.readFine();
    setup.commands.readWrong();
    await settle();

    expect(setup.logs).toContain('busy');
    expect(invokesOf(setup, 'readNote')).toHaveLength(1);
  });

  it('read_UndoWithNothing_ToastsNothingToUndo', async () => {
    const setup = await readSetup();

    setup.commands.undo();
    await settle();

    expect(setup.toasts).toEqual([['Nothing to undo', 'error']]);
    expect(setup.logs).toContain('undo read failed: Nothing to undo');
    expect(cursor(setup)).toBe('r1');
  });

  it('read_UndoNullExample_LogsUndidRead', async () => {
    const setup = await readSetup({
      answers: { undoRead: async () => ({ ok: true, example: null }) },
    });

    setup.commands.undo();
    await settle();

    expect(setup.logs).toContain('undid read');
    expect(cursor(setup)).toBe('r1');
  });

  it('read_Skip_MovesAndWritesNothing', async () => {
    const setup = await readSetup();

    setup.commands.skip();
    await settle();

    expect(cursor(setup)).toBe('r3');
    expect(setup.logs).toContain('skipped r1');
    expect(invokesOf(setup, 'readNote')).toEqual([]);
  });

  it('read_SkipWithNoOtherUnread_LogsNothingElseToRead', async () => {
    const setup = await readSetup({
      answers: { readQueue: async () => readsQueue(QUEUE_ROWS.slice(0, 2)) },
    });

    setup.commands.skip();

    expect(setup.logs).toContain('nothing else to read');
    expect(cursor(setup)).toBe('r1');
  });

  it('read_PanesTitleTheQueueAndTheHeadShowsNoAnswer', async () => {
    const setup = await readSetup();

    const titles = findAll(setup.sheet, 'ui-section-header-text').map(textOf);
    const [head] = findAll(setup.sheet, 'labels-judge-head');

    expect(titles).toContain('Queue');
    expect(titles).not.toContain('Examples');
    expect(findAll(head, 'labels-answer-none')).toEqual([]);
  });

  it('read_Changed_ReadsTheQueueAndViewNotTheExamples', async () => {
    const setup = await readSetup();
    const from = setup.invokes.length;

    setup.view.changed();
    await settle();

    expect(invokesOf(setup, 'readQueue', from)).toEqual([[]]);
    expect(invokesOf(setup, 'readShow', from)).toEqual([['r1']]);
    expect(invokesOf(setup, 'examples', from)).toEqual([]);
  });

  it.each([
    {
      name: 'queue reading',
      answers: { readQueue: () => new Promise(() => undefined) },
      within: 'labels-example-rows',
      text: 'Reading the read queue…',
      log: null,
    },
    {
      name: 'queue failed',
      answers: {
        readQueue: async () => {
          throw new Error('doc-trial could not read the queue');
        },
      },
      within: 'labels-example-rows',
      text: 'doc-trial could not read the queue',
      log: 'queue failed: doc-trial could not read the queue',
    },
    {
      name: 'queue empty',
      answers: { readQueue: async () => readsQueue([]) },
      within: 'labels-example-rows',
      text: 'The read queue is empty.',
      log: null,
    },
    {
      name: 'example reading',
      answers: { readShow: () => new Promise(() => undefined) },
      within: 'labels-judge-body',
      text: 'Reading the example…',
      log: null,
    },
    {
      name: 'example failed',
      answers: {
        readShow: async () => {
          throw new Error('doc-trial could not read the example');
        },
      },
      within: 'labels-judge-body',
      text: 'doc-trial could not read the example',
      log: 'read show failed: doc-trial could not read the example',
    },
  ] satisfies {
    name: string;
    answers: Partial<Record<string, Answer>>;
    within: string;
    text: string;
    log: string | null;
  }[])(
    'read_QueueAndViewStates_$name',
    async ({ answers, within, text, log }) => {
      const setup = await readSetup({ answers });

      const [shown] = findAll(setup.sheet, within);

      expect(textOf(shown)).toContain(text);
      if (log !== null) {
        expect(setup.logs).toContain(log);
      }
    },
  );

  it.each([
    { count: 0, added: null, tags: ['1 of 40', 'no kinds yet'] },
    { count: 1, added: 0, tags: ['1 of 40', '1 kind'] },
    {
      count: 3,
      added: 2,
      tags: ['1 of 40', '3 kinds', '2 added in the last 10'],
    },
  ])(
    'queueHeader_CountsKinds_$count_$added',
    async ({ count, added, tags }) => {
      const setup = await readSetup({
        answers: {
          readQueue: async () =>
            readsQueue(QUEUE_ROWS, { count, addedInLast10: added }),
        },
      });

      const [header] = findAll(setup.sheet, 'labels-queue-header');

      expect(tagsOf(header)).toEqual(tags);
    },
  );

  it('queueRow_Private_DrawsNoTask', async () => {
    const setup = await readSetup({
      answers: {
        readQueue: async () =>
          readsQueue([queueRow('p1', { private: true, task: 'private task' })]),
      },
    });

    const [shown] = findAll(setup.sheet, 'labels-queue-row');

    expect(findAll(shown, 'labels-example-task')).toEqual([]);
    expect(textOf(shown)).not.toContain('private task');
    expect(tagsOf(shown)).toEqual(['private']);
  });

  const BAD = {
    total: 3,
    byReason: { instruction: 1, 'no-moment': 0, cut: 2, other: 0 },
  };

  it.each([
    {
      name: 'every count above 0 in order',
      shown: criterion(
        'c',
        { na: 2 },
        { bad: BAD, reconfirm: 4, stale: 1, dropped: 5 },
      ),
      detail: 'n/a 2 · bad 3 · re-confirm 4 · stale 1 · dropped 5',
      badLine: 'bad 3: instruction 1, cut 2',
      tags: [],
    },
    {
      name: 'zeros left out',
      shown: criterion('c', {}, { stale: 2 }),
      detail: 'stale 2',
      badLine: null,
      tags: [],
    },
    {
      name: 'draft',
      shown: criterion('c', {}, { status: 'draft' }),
      detail: null,
      badLine: null,
      tags: ['draft accent'],
    },
    {
      name: 'parked',
      shown: criterion('c', {}, { status: 'parked' }),
      detail: null,
      badLine: null,
      tags: ['parked neutral'],
    },
  ])(
    'criterionRow_DetailAndBadLine_$name',
    async ({ shown, detail, badLine, tags }) => {
      const setup = await labelsSetup({ state: ready([shown]) });

      const [drawn] = findAll(setup.sheet, 'labels-criterion-row');

      expect(textOf(findAll(drawn, 'ui-row-detail')[0])).toBe(detail);
      expect(textOf(findAll(drawn, 'labels-criterion-bad')[0])).toBe(badLine);
      expect(
        findAll(drawn, 'ui-tag').map((each) => {
          const tone = each.className
            .split(' ')
            .find((name) => name.startsWith('ui-tag--'));
          return `${textOf(each)} ${tone?.slice('ui-tag--'.length)}`;
        }),
      ).toEqual(tags);
    },
  );

  it('readView_EveryEntryJudged_NoGradingBlock', async () => {
    const setup = await readSetup({
      answers: {
        readShow: async (example) =>
          readView(String(example), [
            evidence(1, { judged: false }),
            evidence(2, { focus: true }),
          ]),
      },
    });

    expect(findAll(setup.sheet, 'labels-entry')).toHaveLength(2);
    expect(findAll(setup.sheet, 'is-unjudged')).toEqual([]);
    expect(findAll(setup.sheet, 'is-focus')).toEqual([]);
    expect(findAll(setup.sheet, 'labels-grading')).toEqual([]);
    expect(findAll(setup.sheet, 'labels-judge-fold')).toEqual([]);
    expect(textOf(findAll(setup.sheet, 'labels-read-answers')[0])).toContain(
      'Your read',
    );
  });

  it('readRow_TitleBarReadsRead', async () => {
    const setup = await labelsSetup();

    setup.commands.selectRead();
    const reading = setup.contexts.at(-1);
    setup.commands.listDown();

    expect([reading, setup.contexts.at(-1)]).toEqual(['Read', 'a-near']);
    expect(setup.logs).toContain('read row');
  });
});
