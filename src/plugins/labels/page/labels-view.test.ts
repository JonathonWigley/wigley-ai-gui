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
  type FakeElement,
  type FocusFakeElement,
  findAll,
  installFocusFakeDom,
} from '../../../shared/page/test-dom';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import type {
  LabelCounts,
  LabelsChannel,
  LabelsCriterion,
  LabelsExampleRow,
  LabelsExampleView,
  LabelsPlace,
  LabelsState,
  LabelsWriteResult,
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

function exampleView(
  criterionId: string,
  example: string,
  text = `${example} record`,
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
    },
    example: {
      id: example,
      private: false,
      split: 'test',
      dropped: null,
      task: `${example} task`,
    },
    evidence: [],
    flags: { noMoment: false, override: null },
    text,
    textSha: '',
    label: null,
  };
}

type Answer = (...args: unknown[]) => Promise<unknown>;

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
// pushed or popped; `rest` fires the read waits and lets the replies land;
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
    drop: async () => ({ ok: true }),
    undrop: async () => ({ ok: true }),
    undo: async () => ({
      ok: false,
      problem: 'Nothing to undo',
      criterion: null,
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
    commands: fakeKitCommandsOf(labelsManifest, () => undefined, [
      'panes.focusLeft',
      'panes.focusRight',
    ]),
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
    setContext: () => undefined,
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

beforeEach(() => {
  installFocusFakeDom((name, value) => vi.stubGlobal(name, value));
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
      reply: (text: string): unknown => exampleView('a-near', 'e1', text),
      drawn: (setup: Setup): unknown =>
        textOf(findAll(setup.sheet, 'labels-judge-text')[1]),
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

  it.each([
    { id: 'd', shown: ['test', 'dropped'] },
    { id: 's', shown: ['test', 'no', 'stale'] },
    { id: 'l', shown: ['test', 'yes'] },
    { id: 'n', shown: ['test', '—'] },
  ])('exampleRow_AnswerTags_$id', async ({ id, shown }) => {
    const setup = await labelsSetup({
      rows: {
        'a-near': [
          row('d', { dropped: 'broken', label: 'yes' }),
          row('s', { label: 'no', stale: true }),
          row('l', { label: 'yes' }),
          row('n'),
        ],
      },
    });
    setup.view.setStateFilter('all');

    const facts = findAll(setup.sheet, 'labels-example-facts')[
      exampleIds(setup).indexOf(id)
    ];

    expect(
      [
        ...findAll(facts, 'ui-tag'),
        ...findAll(facts, 'labels-answer-none'),
      ].map(textOf),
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
    expect(findAll(setup.sheet, 'labels-judge-item')).toEqual([]);
  });

  it('beforeTheFirstSlotValue_StatusReadsLoading', async () => {
    const setup = await labelsSetup({ state: NO_LABELS_STATE });

    expect(textOf(findAll(setup.sheet, 'labels-status-text')[0])).toBe(
      'Reading the labels…',
    );
  });

  it('judge_TextDrawnPreformatted_TaskExcerptInItsLine', async () => {
    const record = '**bold** and <b>tag</b>\n  indented';
    const setup = await labelsSetup({
      answers: {
        show: async (criterionId, example) =>
          exampleView(String(criterionId), String(example), record),
      },
    });

    const texts = findAll(setup.sheet, 'labels-judge-text');

    expect(texts.map((each) => each.tagName)).toEqual(['PRE', 'PRE']);
    expect(textOf(texts[1])).toBe(record);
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
    const [item] = findAll(setup.sheet, 'labels-judge-item');
    expect(item.dataset.layout).toBe('default');
    expect(drawn[0].prompt.map((action) => action.label)).toEqual([
      'yes',
      'no',
      'n/a',
      'skip',
      'note',
      'drop',
      'undo',
    ]);
    expect(drawn.slice(1).map((input) => input.prompt)).toEqual([[], []]);
  });
});
