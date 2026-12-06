import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommandArgShape } from '../../../contracts/commands';
import type {
  CommandDecl,
  ToastAction,
  ToastTone,
} from '../../../contracts/plugin';
import { uiStateOver } from '../../../shared/fake-ui-state.test-support';
import { noLayoutState } from '../../../shared/page/layout-host/fake-layout-state.test-support';
import { recordingAnchors } from '../../../shared/page/layout-host/test-layouts';
import { NO_FENCES } from '../../../shared/page/markdown-mount.test-support';
import {
  type FocusFakeDocument,
  type FocusFakeElement,
  installFocusFakeDom,
} from '../../../shared/page/test-dom';
import {
  BATCH_TOAST,
  type FactoryCandidate,
  type FactoryState,
  type FactoryToast,
} from '../contract';
import { memoryReview, untestedCard } from '../factory-card.test-support';
import { factoryManifest } from '../manifest';
import { createFactoryView } from './factory-view';

function candidate(
  slug: string,
  overrides: Partial<FactoryCandidate> = {},
): FactoryCandidate {
  return {
    slug,
    title: `${slug} title`,
    kind: 'skill-fix',
    severity: null,
    status: 'carded',
    queue: 'card',
    sessions: [],
    draft: 'fresh',
    commit: null,
    notice_reason: null,
    card: untestedCard(''),
    ...overrides,
  };
}

// Task t1 runs the `retro` factory, whose findings are, in order: the
// committed notice n1, the card c1, the rejected notice r1, and the Memory
// Review cards m1, with proposed wording, and m2, without.
function factoryState(decisions: FactoryState['decisions'] = {}): FactoryState {
  return {
    status: 'ready',
    error: null,
    unseen: 0,
    batchToastDay: null,
    week: {
      start: '2026-11-30',
      counts: { scheduled: 1, ran: 1, paused: 0, missed: 0 },
      notes: [],
    },
    tasks: [
      {
        taskId: 't1',
        name: 'Retro weekly',
        due: '2026-11-30T08:00:00',
        factory: 'retro',
        result: 'ran',
        runs: [{ at: '2026-11-30T08:01:00', outcome: 'done', rowId: null }],
        toDecide: 1,
      },
    ],
    report: {
      schema: 'factory.report/2',
      generated: '',
      week_start: '2026-11-30',
      watch: [],
      blockers: [],
      factories: [
        {
          name: 'retro',
          task: 'Retro weekly',
          kind: 'retro',
          report: null,
          runs: [],
          candidates: [
            candidate('n1', {
              queue: 'notice',
              status: 'committed',
              notice_reason:
                'a docs change, which this factory makes without review',
            }),
            candidate('c1'),
            candidate('r1', { queue: 'notice', status: 'rejected' }),
            candidate('m1', {
              memory_review: memoryReview({ replacement: 'New words.' }),
            }),
            candidate('m2', { memory_review: memoryReview() }),
          ],
        },
      ],
    },
    decisions,
    failures: {},
    apply: { phase: 'idle', sessionRow: null, steps: [] },
  };
}

// The manifest's arg shape for a `factory.<command>` id, as the app's
// registry answers it.
function argShapeOf(id: string): CommandArgShape | undefined {
  const commands: Record<string, CommandDecl> = factoryManifest.commands;
  return id.startsWith('factory.')
    ? commands[id.slice('factory.'.length)]?.arg
    : undefined;
}

// A shown view over `decisions`, showing the overview. `runs` records each
// command the view ran with its arg, `logs` each log line, `toasts` each
// toast with its action, `pushes` each scope the view pushed and whether it
// was popped, `toastsShown` each day the view told main its batch toast
// showed. `changeBase` runs the pushed scopes' base listeners not yet
// disposed, as a mode switch does.
function factorySetup(
  options: {
    decisions?: FactoryState['decisions'];
    isShown?: boolean;
    isWindowFocused?: boolean;
  } = {},
) {
  const runs: [string, unknown][] = [];
  const logs: string[] = [];
  const toasts: [string, ToastTone, ToastAction | undefined][] = [];
  const toastsShown: string[] = [];
  const pushes: { scope: string; popped: boolean }[] = [];
  const baseListeners = new Set<() => void>();
  const mode = { isShown: options.isShown ?? true };
  const { keys } = recordingAnchors();
  const view = createFactoryView({
    markdown: {
      block: (text) => text,
      inline: (text) => text,
      document: async (text) => text,
      ...NO_FENCES,
    },
    clock: { now: () => new Date('2026-11-30T12:00:00').getTime() },
    uiState: uiStateOver(new Map()),
    timers: { set: () => 0, clear: () => undefined },
    log: (line) => logs.push(line),
    toast: (text, tone, action) => toasts.push([text, tone, action]),
    keys,
    platform: 'macos',
    state: noLayoutState,
    commands: {
      exists: () => true,
      argShape: argShapeOf,
      run: (id, arg) => runs.push([id, arg]),
    },
    openDoc: () => undefined,
    setScope: () => undefined,
    setResizeTarget: () => undefined,
    setFocusTarget: () => undefined,
    pushScope: (scope) => {
      const push = { scope, popped: false };
      pushes.push(push);
      return {
        pop: () => {
          push.popped = true;
        },
        dispose: () => undefined,
        onBaseChanged: (listener) => {
          const heard = () => listener('sessions');
          baseListeners.add(heard);
          return { dispose: () => baseListeners.delete(heard) };
        },
      };
    },
    runKey: (key, arg) => runs.push([key.id, arg]),
    isShown: () => mode.isShown,
    isWindowFocused: () => options.isWindowFocused ?? false,
    setContext: () => undefined,
    setCount: () => undefined,
    batchToastShown: (day) => toastsShown.push(day),
  });
  view.stateChanged(factoryState(options.decisions));
  if (mode.isShown) {
    view.shown();
  }
  // Opens the walk on `key`, then forgets what getting there ran and logged.
  const walkTo = (key: string) => {
    view.reviewTask('t1');
    view.selectFinding(key);
    runs.length = 0;
    logs.length = 0;
  };
  const changeBase = () => {
    for (const heard of [...baseListeners]) {
      heard();
    }
  };
  return {
    view,
    runs,
    logs,
    toasts,
    toastsShown,
    pushes,
    baseListeners,
    walkTo,
    changeBase,
  };
}

const KEPT: FactoryState['decisions'][string] = {
  decision: 'keep',
  reason: null,
};

let fakeDocument: FocusFakeDocument;

beforeEach(() => {
  fakeDocument = installFocusFakeDom((name, value) =>
    vi.stubGlobal(name, value),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('factory view decisions', () => {
  it.each<{
    case: string;
    decisions: FactoryState['decisions'];
    at: string;
    press: 'approve' | 'reject' | 'keep' | 'replace';
    runs: [string, unknown][];
    log: string;
  }>([
    {
      case: 'x on a notice reverts it',
      decisions: {},
      at: 'retro/n1',
      press: 'reject',
      runs: [
        [
          'factory.decide',
          { factory: 'retro', slug: 'n1', decision: 'revert', reason: '' },
        ],
      ],
      log: 'decided n1 revert',
    },
    {
      case: 'x on a rejected notice does nothing',
      decisions: { 'retro/n1': KEPT },
      at: 'retro/r1',
      press: 'reject',
      runs: [],
      log: 'reject ignored: r1 has nothing to revert',
    },
    {
      case: 'a on a notice does nothing',
      decisions: {},
      at: 'retro/n1',
      press: 'approve',
      runs: [],
      log: 'approve ignored: n1 is a notice',
    },
    {
      case: 'the decision held already is cleared',
      decisions: {
        'retro/n1': KEPT,
        'retro/c1': { decision: 'approve', reason: 'why' },
      },
      at: 'retro/c1',
      press: 'approve',
      runs: [['factory.undecide', { factory: 'retro', slug: 'c1' }]],
      log: 'undecided c1',
    },
    {
      case: 'a on a memory review keeps the rule',
      decisions: {},
      at: 'retro/m2',
      press: 'approve',
      runs: [
        [
          'factory.decide',
          { factory: 'retro', slug: 'm2', decision: 'rule_keep', reason: '' },
        ],
      ],
      log: 'decided m2 rule_keep',
    },
    {
      case: 'x on a memory review discards the rule',
      decisions: {},
      at: 'retro/m2',
      press: 'reject',
      runs: [
        [
          'factory.decide',
          {
            factory: 'retro',
            slug: 'm2',
            decision: 'rule_discard',
            reason: '',
          },
        ],
      ],
      log: 'decided m2 rule_discard',
    },
    {
      case: 'w on a memory review is Later',
      decisions: {},
      at: 'retro/m2',
      press: 'keep',
      runs: [
        [
          'factory.decide',
          { factory: 'retro', slug: 'm2', decision: 'keep', reason: '' },
        ],
      ],
      log: 'decided m2 keep',
    },
    {
      case: 'r on a memory review with proposed wording replaces the rule',
      decisions: {},
      at: 'retro/m1',
      press: 'replace',
      runs: [
        [
          'factory.decide',
          {
            factory: 'retro',
            slug: 'm1',
            decision: 'rule_replace',
            reason: '',
          },
        ],
      ],
      log: 'decided m1 rule_replace',
    },
    {
      case: 'the held rule decision is cleared',
      decisions: { 'retro/m2': { decision: 'rule_discard', reason: null } },
      at: 'retro/m2',
      press: 'reject',
      runs: [['factory.undecide', { factory: 'retro', slug: 'm2' }]],
      log: 'undecided m2',
    },
    {
      case: 'r on a memory review without proposed wording does nothing',
      decisions: {},
      at: 'retro/m2',
      press: 'replace',
      runs: [],
      log: 'replace ignored: m2 has no proposed wording',
    },
    {
      case: 'r on a findings card does nothing',
      decisions: {},
      at: 'retro/c1',
      press: 'replace',
      runs: [],
      log: 'replace ignored: c1 is not a memory review',
    },
  ])('$case', ({ decisions, at, press, runs, log }) => {
    const setup = factorySetup({ decisions });
    setup.walkTo(at);

    setup.view.commands[press]();

    expect(setup.runs).toEqual(runs);
    expect(setup.logs).toContain(log);
  });

  it.each([
    { case: 'none', saved: null, draft: null, reason: '' },
    { case: 'the saved reason', saved: 'saved', draft: null, reason: 'saved' },
    {
      case: 'the draft over the saved',
      saved: 'saved',
      draft: 'draft',
      reason: 'draft',
    },
  ])('a decision carries $case', ({ saved, draft, reason }) => {
    const decisions: FactoryState['decisions'] = { 'retro/n1': KEPT };
    if (saved !== null) {
      decisions['retro/c1'] = { decision: 'keep', reason: saved };
    }
    const setup = factorySetup({ decisions });
    setup.walkTo('retro/c1');
    if (draft !== null) {
      setup.view.commands.reason();
      (fakeDocument.activeElement as FocusFakeElement).value = draft;
      setup.view.commands.boxAccept();
      setup.runs.length = 0;
    }

    setup.view.commands.approve();

    expect(setup.runs).toEqual([
      [
        'factory.decide',
        { factory: 'retro', slug: 'c1', decision: 'approve', reason },
      ],
    ]);
  });

  it('cancelling the reason box puts the saved text back in the input', () => {
    const setup = factorySetup({
      decisions: {
        'retro/n1': KEPT,
        'retro/c1': { decision: 'reject', reason: 'saved' },
      },
    });
    setup.walkTo('retro/c1');
    setup.view.commands.reason();
    const input = fakeDocument.activeElement as FocusFakeElement;
    input.value = 'discarded';

    setup.view.commands.boxCancel();

    expect(input.value).toBe('saved');
  });

  it("saving a reason saves the finding's decision again with it", () => {
    const setup = factorySetup({
      decisions: {
        'retro/n1': KEPT,
        'retro/c1': { decision: 'reject', reason: null },
      },
    });
    setup.walkTo('retro/c1');
    setup.view.commands.reason();
    (fakeDocument.activeElement as FocusFakeElement).value = '  stale  ';

    setup.view.commands.boxAccept();

    expect(setup.runs).toEqual([
      [
        'factory.decide',
        { factory: 'retro', slug: 'c1', decision: 'reject', reason: 'stale' },
      ],
    ]);
    expect(setup.logs).toContain('reason saved c1');
  });

  it('moving off an undecided notice marks it seen, then moves once', () => {
    const setup = factorySetup();
    setup.walkTo('retro/n1');

    setup.view.commands.nextFinding();

    expect(setup.runs).toEqual([
      [
        'factory.decide',
        { factory: 'retro', slug: 'n1', decision: 'keep', reason: '' },
      ],
    ]);
    expect(setup.logs).toContain('finding 2 of 5 c1 title');
  });
});

describe('factory view card', () => {
  it('the walk draws the findings card in the card pane and no evidence slot', () => {
    const setup = factorySetup({ decisions: { 'retro/n1': KEPT } });

    setup.walkTo('retro/c1');

    const { sheet } = setup.view;
    const pane = sheet.querySelector('.factory-card-pane');
    expect(
      [...(pane?.querySelectorAll('.ui-finding-card') ?? [])].map(
        (card) => card.tagName,
      ),
    ).toEqual(['ARTICLE']);
    expect(sheet.querySelectorAll('.factory-evidence-slot')).toHaveLength(0);
  });

  it.each([
    {
      case: 'with proposed wording',
      at: 'retro/m1',
      labels: ['Keep', 'Discard', 'Replace', 'Later'],
    },
    {
      case: 'without proposed wording',
      at: 'retro/m2',
      labels: ['Keep', 'Discard', 'Later'],
    },
  ])(
    'the walk draws a memory review card and its four decisions: $case',
    ({ at, labels }) => {
      const setup = factorySetup({ decisions: { 'retro/n1': KEPT } });

      setup.walkTo(at);

      const { sheet } = setup.view;
      const pane = sheet.querySelector('.factory-card-pane');
      const reviews = [
        ...(pane?.querySelectorAll('.ui-memory-review-card') ?? []),
      ];
      expect(reviews.map((card) => card.tagName)).toEqual(['ARTICLE']);
      expect(
        pane?.querySelectorAll('.ui-finding-card-headline').length,
      ).toBe(reviews[0]?.querySelectorAll('.ui-finding-card-headline').length);
      const buttons = sheet.querySelector('.factory-decision-buttons');
      expect(
        [...(buttons?.querySelectorAll('.ui-button-label') ?? [])].map(
          (label) => label.textContent,
        ),
      ).toEqual(labels);
    },
  );

  it.each([
    {
      case: "a notice draws its reason above the decision's buttons",
      at: 'retro/n1',
      reasons: ['a docs change, which this factory makes without review'],
    },
    { case: 'a card draws no reason line', at: 'retro/c1', reasons: [] },
  ])('$case', ({ at, reasons }) => {
    const setup = factorySetup({ decisions: { 'retro/n1': KEPT } });

    setup.walkTo(at);

    const area = setup.view.sheet.querySelector('.factory-decision');
    expect(area).not.toBeNull();
    expect(
      area?.querySelector('.factory-decision-buttons')?.childNodes.length,
    ).toBeGreaterThan(0);
    const children = [...(area?.childNodes ?? [])];
    const buttons = area?.querySelector('.factory-decision-buttons');
    const reasonLines = [...(area?.querySelectorAll('.factory-muted') ?? [])]
      .filter((line) => line.textContent?.includes('without review') === true)
      .filter(
        (line) =>
          buttons !== null &&
          buttons !== undefined &&
          children.indexOf(line) < children.indexOf(buttons),
      );
    expect(reasonLines.map((line) => line.textContent)).toEqual(reasons);
  });
});

describe('factory view overview', () => {
  it.each<{
    case: string;
    state: Partial<FactoryState>;
    lines: string[];
    rows: number;
  }>([
    {
      case: 'the first report running draws its line in place of the table',
      state: { status: 'loading', report: null },
      lines: ['Running the factory report…'],
      rows: 0,
    },
    {
      case: 'a week with no task draws its line in place of the table',
      state: { tasks: [] },
      lines: ['No scheduled tasks this week.'],
      rows: 0,
    },
    {
      case: 'no pick draws its problem and keeps the table',
      state: { status: 'unbound', error: 'Pick a factory.', report: null },
      lines: ['Pick a factory.'],
      rows: 1,
    },
    { case: 'a ready week draws its rows', state: {}, lines: [], rows: 1 },
  ])('$case', ({ state, lines, rows }) => {
    const setup = factorySetup();

    setup.view.stateChanged({ ...factoryState(), ...state });

    const sheet = setup.view.sheet;
    expect(
      [...sheet.querySelectorAll('.factory-empty')].map(
        (line) => line.textContent,
      ),
    ).toEqual(lines);
    expect(sheet.querySelectorAll('.factory-task-row')).toHaveLength(rows);
  });
});

describe('factory view keys and toasts', () => {
  it.each<{
    case: string;
    open: (setup: ReturnType<typeof factorySetup>) => void;
    scope: string;
  }>([
    {
      case: 'the confirm sheet',
      open: (setup) => setup.view.commands.confirmApply(),
      scope: 'confirm',
    },
    {
      case: 'the reason box',
      open: (setup) => {
        setup.walkTo('retro/c1');
        setup.view.commands.reason();
      },
      scope: 'box',
    },
  ])('a base change closes $case and pops its scope', ({ open, scope }) => {
    const setup = factorySetup({ decisions: { 'retro/n1': KEPT } });
    open(setup);

    setup.changeBase();

    expect(setup.pushes).toEqual([{ scope, popped: true }]);
    expect(setup.baseListeners.size).toBe(0);
  });

  it('a key while Factory is hidden does nothing', () => {
    const setup = factorySetup({ isShown: false });

    setup.view.commands.approve();

    expect(setup.logs).toContain('approve ignored: Factory is hidden');
    expect(setup.runs).toEqual([]);
  });

  it.each([
    {
      offersOpen: true,
      action: { label: 'Open', command: 'factory.open' },
    },
    { offersOpen: false, action: undefined },
  ])("main's toast offers Open: $offersOpen", ({ offersOpen, action }) => {
    const setup = factorySetup();
    const toast: FactoryToast = { text: 'Applied 2', tone: 'info', offersOpen };

    setup.view.toastReceived(toast);

    expect(setup.toasts).toEqual([['Applied 2', 'info', action]]);
  });

  it('shows the batch toast of a day once, with Open, and tells main it showed', () => {
    const setup = factorySetup();
    const pending = { ...factoryState(), batchToastDay: '2026-11-30' };

    setup.view.stateChanged(pending);
    setup.view.stateChanged(pending);
    setup.view.stateChanged(factoryState());
    setup.view.stateChanged({ ...factoryState(), batchToastDay: '2026-12-01' });

    expect(setup.toasts).toEqual([
      [BATCH_TOAST.text, 'info', { label: 'Open', command: 'factory.open' }],
      [BATCH_TOAST.text, 'info', { label: 'Open', command: 'factory.open' }],
    ]);
    expect(setup.toastsShown).toEqual(['2026-11-30', '2026-12-01']);
  });

  it.each([
    {
      where: 'shown in a focused window',
      isShown: true,
      isWindowFocused: true,
      toasts: 0,
    },
    {
      where: 'shown in an unfocused window',
      isShown: true,
      isWindowFocused: false,
      toasts: 1,
    },
    {
      where: 'hidden in a focused window',
      isShown: false,
      isWindowFocused: true,
      toasts: 1,
    },
  ])(
    'the batch toast while Factory is $where: $toasts shown, main told',
    ({ isShown, isWindowFocused, toasts }) => {
      const setup = factorySetup({ isShown, isWindowFocused });

      setup.view.stateChanged({
        ...factoryState(),
        batchToastDay: '2026-11-30',
      });

      expect(setup.toasts).toHaveLength(toasts);
      expect(setup.toastsShown).toEqual(['2026-11-30']);
    },
  );
});
