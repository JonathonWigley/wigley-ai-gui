import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommandSessions } from '../../../contracts/commands';
import type { ActivityTone } from '../../../contracts/contributions';
import { fakeKitCommandsOf } from '../../../shared/page/layout-host/fake-kit-commands.test-support';
import { noLayoutState } from '../../../shared/page/layout-host/fake-layout-state.test-support';
import { createLayoutParts } from '../../../shared/page/layout-host/layout-parts';
import { recordingAnchors } from '../../../shared/page/layout-host/test-layouts';
import { NO_FENCES } from '../../../shared/page/markdown-mount.test-support';
import {
  asFake,
  type FakeElement,
  findAll,
  installFakeDom,
} from '../../../shared/page/test-dom';
import {
  type Initiative,
  type InitiativeWaits,
  UNROUTED_WAITS,
} from '../contract';
import { initiativeOf } from '../contract.test-support';
import defaultLayout from '../layouts/default/layout.js';
import type { CompleteLayout, Layout } from '../layouts/layout';
import { managersManifest } from '../manifest';
import {
  createHubSections,
  type HubFoldId,
  verdictInputOf,
} from './hub-sections';
import { nextLocalMidnightOf } from '../initiatives-model';

// The fakes' clock: 15:30 local on 2026-12-14.
const NOW = new Date(2026, 11, 14, 15, 30).getTime();
const MIDNIGHT = nextLocalMidnightOf(NOW);

// Initiative `managers/<name>`, its request `ask <name>`, with `fields` over it.
function initiative(
  name: string,
  state: Initiative['state'],
  fields: Partial<Initiative> = {},
): Initiative {
  return initiativeOf({
    id: `managers/${name}`,
    text: `ask ${name}`,
    state,
    ...fields,
  });
}

function waiting(
  kind: InitiativeWaits['kind'],
  text: string | null = null,
): { waits: InitiativeWaits[] } {
  return { waits: [{ kind, text }] };
}

// What the fakes answer: the manager sessions, each held one's waiting count, the open rows, each manager's initiatives,
// each row's tone, the manager title of each ledger, and the clock.
interface World {
  managers: Set<string>;
  held: Map<string, number>;
  openRows: { rowId: string; title: string }[];
  initiatives: Map<string, Initiative[]>;
  tones: Map<string, ActivityTone>;
  managerTitles: Map<string, string>;
  now: number;
}

// The sections over fakes, the Initiatives part built for each of `sessionIds` in its own frame. Each `drawSlimParts`
// writes `chip <row>` and is recorded in `chips`; each `runFor` is recorded in `runs`, a fold toggle passed on to the
// sections; each pending timer is in `timers` with the time it is due.
function setUp(world: World, sessionIds: readonly string[]) {
  const chips: { rowId: string; isDisposed: boolean }[] = [];
  const runs: [string, unknown, CommandSessions][] = [];
  const summaries = new Map<string, string | null>();
  const logs: string[] = [];
  const timers = new Map<number, { run: () => void; at: number }>();
  const pageShownListeners = new Set<() => void>();
  let nextHandle = 1;
  const log = () => undefined;
  const hub = createHubSections({
    kit: {
      markdown: {
        block: (text) => text,
        inline: (text) => text,
        document: async (text) => text,
        ...NO_FENCES,
      },
      keys: recordingAnchors().keys,
      commands: fakeKitCommandsOf(managersManifest),
      platform: 'macos',
      state: noLayoutState,
    },
    layoutParts: createLayoutParts<Layout, CompleteLayout>({
      owner: managersManifest.id,
      defaultLayout,
      log,
    }),
    log: (line) => logs.push(line),
    isManager: (sessionId) => world.managers.has(sessionId),
    heldOf: (managerId) => world.held.get(managerId) ?? null,
    initiativesOf: (managerId) => world.initiatives.get(managerId) ?? [],
    openRows: () => world.openRows,
    managerTitleOf: (ledger) => world.managerTitles.get(ledger) ?? null,
    toneOf: (rowId) => world.tones.get(rowId) ?? 'idle',
    titleOf: (rowId) => rowId,
    drawSlimParts(parent, rowId) {
      parent.textContent = `chip ${rowId}`;
      const chip = { rowId, isDisposed: false };
      chips.push(chip);
      return {
        dispose: () => {
          chip.isDisposed = true;
        },
      };
    },
    runFor(id, arg, sessions) {
      runs.push([id, arg, sessions]);
      const target = sessions.targetSessionId;
      if (id === 'managers.toggleHubFold' && target !== undefined) {
        hub.toggleFold(target, arg as HubFoldId);
      }
      return Promise.resolve();
    },
    now: () => world.now,
    timers: {
      set(run, ms) {
        const handle = nextHandle++;
        timers.set(handle, { run, at: world.now + ms });
        return handle;
      },
      clear(handle) {
        timers.delete(handle);
      },
    },
    pageShown(listener) {
      pageShownListeners.add(listener);
      return { dispose: () => pageShownListeners.delete(listener) };
    },
  });
  const frames = new Map(
    sessionIds.map((sessionId) => {
      const parent = document.createElement('div');
      const built = hub.initiatives.build(parent, sessionId, {
        setSummary: (text) => summaries.set(sessionId, text),
      });
      return [sessionId, { frame: asFake(parent), built }];
    }),
  );
  return {
    hub,
    world,
    frames,
    chips,
    runs,
    summaries,
    logs,
    timers,
    pageShownListeners,
  };
}

type Hub = ReturnType<typeof setUp>;

// Runs each pending timer at the time it is due.
function fireTimers(hub: Hub) {
  // A run re-arms its timer, which iterating the live map would run again.
  // oxlint-disable-next-line unicorn/no-useless-spread
  for (const [handle, { run, at }] of [...hub.timers]) {
    hub.timers.delete(handle);
    hub.world.now = at;
    run();
  }
}

// The first element of `className` in `sessionId`'s frame whose text holds `text`.
function first(
  hub: Hub,
  sessionId: string,
  className: string,
  text = '',
): FakeElement {
  const held = hub.frames.get(sessionId);
  const found = (held === undefined ? [] : findAll(held.frame, className)).find(
    (each) => each.textContent.includes(text),
  );
  if (found === undefined) {
    throw new Error(`no ${className} ${text} in ${sessionId}`);
  }
  return found;
}

// One body child as text lines: a group as `head <label> <count>` then each card; the folds as a `fold
// <chevron><text>` per row and an `item <text>` per title an open one lists; or the empty text.
function lineTexts(line: FakeElement): string[] {
  const has = (name: string) => line.classList.contains(name);
  if (has('managers-initiative-group')) {
    return line.children.flatMap(groupLineTexts);
  }
  if (has('managers-initiative-folds')) {
    return line.children.map((each) =>
      each.classList.contains('managers-initiative-fold')
        ? `fold ${each.textContent}`
        : `item ${each.textContent}`,
    );
  }
  return [line.textContent];
}

// A card as `card <title> [<tag>]… (<tooltip>)` (the hold's as `card <summary> (<tooltip>)`) over its from line, each
// `line <text>` and its `worker <dot> <title> [<chip>]`; a group's fold row as `fold <chevron><text>`.
function groupLineTexts(line: FakeElement): string[] {
  if (line.classList.contains('managers-initiative-fold')) {
    return [`fold ${line.textContent}`];
  }
  if (line.classList.contains('managers-initiative-group-head')) {
    const [label, count] = line.children;
    return [`head ${label.textContent} ${count.textContent}`];
  }
  const [head, ...rest] = line.children;
  return [
    `card ${headText(head)} (${line.title})`,
    ...rest.map((each) => {
      if (each.classList.contains('managers-initiative-from')) {
        return each.textContent;
      }
      if (each.classList.contains('managers-initiative-line')) {
        return `line ${each.textContent}`;
      }
      const [dot] = findAll(each, 'ui-dot');
      const [workerTitle] = findAll(each, 'managers-initiative-worker-title');
      const [chip] = findAll(each, 'managers-worker-chip');
      return `worker ${dot.dataset.status} ${workerTitle.textContent} [${chip.textContent}]`;
    }),
  ];
}

function headText(head: FakeElement): string {
  if (!head.classList.contains('managers-initiative-head')) {
    return head.textContent;
  }
  const [title] = findAll(head, 'managers-initiative-title');
  const tagsText = findAll(head, 'ui-tag')
    .map((tag) => ` [${tag.textContent}]`)
    .join('');
  return `${title.textContent}${tagsText}`;
}

// What each frame shows, its summary, the runs, which chips live and when each pending timer is due.
function capture(hub: Hub) {
  const sections: Record<string, { summary: string | null; body: string[] }> =
    {};
  for (const [sessionId, { frame }] of hub.frames) {
    const [root] = frame.children;
    sections[sessionId] = {
      summary: hub.summaries.get(sessionId) ?? null,
      body: root === undefined ? [] : root.children.flatMap(lineTexts),
    };
  }
  return {
    sections,
    runs: [...hub.runs],
    logs: [...hub.logs],
    liveChips: hub.chips
      .filter((chip) => !chip.isDisposed)
      .map((chip) => chip.rowId),
    disposedChips: hub.chips
      .filter((chip) => chip.isDisposed)
      .map((chip) => chip.rowId),
    timers: [...hub.timers.values()].map(({ at }) => at),
    pageShownListeners: hub.pageShownListeners.size,
  };
}

function worldOf(overrides: Partial<World>): World {
  return {
    managers: new Set(['m1']),
    held: new Map(),
    openRows: [{ rowId: 'w1', title: 'Intake Tool Plan' }],
    initiatives: new Map([
      [
        'm1',
        [
          initiative('I1', 'in progress', {
            title: 'Intake',
            ...waiting('review'),
            rows: ['w1'],
          }),
          initiative('I2', 'routed', { rows: ['w1'] }),
          initiative('I3', 'routed', { route: 'worker' }),
          initiative('I4', 'parked', { until: 'reset' }),
          initiative('I5', 'parked'),
          initiative('I6', 'done', { closed: NOW - 1 }),
        ],
      ],
    ]),
    tones: new Map([['w1', 'running']]),
    managerTitles: new Map(),
    now: NOW,
    ...overrides,
  };
}

// `worldOf`'s m1: one card waiting on review, one in progress with its worker, one that starts next and one done today.
const MANAGER_BODY = [
  'head Needs you 1',
  'card Intake [Review] (ask I1)',
  'head In progress 1',
  'card ask I2 (ask I2)',
  'worker running Intake Tool Plan [chip w1]',
  'head Next 1',
  'card ask I3 (ask I3)',
  'fold ▸Done today · 1',
];

// Six cards that start next, one more than the group shows before its fold, and one done today.
const FOLDED_CARDS = [
  ...[1, 2, 3, 4, 5, 6].map((number) =>
    initiative(`I${number}`, 'routed', { route: 'worker' }),
  ),
  initiative('I7', 'done', { closed: NOW, title: 'Done 1' }),
];

const FOLDED_HEAD = [
  'Nothing needs you',
  'head Next 6',
  ...[1, 2, 3, 4, 5].map((number) => `card ask I${number} (ask I${number})`),
];

const HOLD_LINES = [
  'head Held messages 2',
  'card 2 messages wait since your stop ()',
  'line The manager takes them up once it has dealt with what you stopped',
];

beforeEach(() => {
  installFakeDom(vi.stubGlobal);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createHubSections', () => {
  // Breaks if the section shows on a worker or after an untag, a card lands in the wrong group or none, a hidden
  // capture is drawn or counted, a reason tag, a waits line, the from line or a worker row goes or reads wrong, a card
  // waiting on two things counts twice, an ask card repeats its title in a waits line or loses the cards it is for, a
  // Next card loses its note, the hold is not first or is counted twice, the empty line goes, the fold state
  // leaks across sessions or fold ids, a click opens nothing, a change draws nothing, a chip subscription outlives its draw, or the midnight timer is left pending, is
  // never armed, fires at the wrong time or redraws nothing.
  it.each<{
    case: string;
    world: World;
    sessionIds?: string[];
    // Each step runs after the build; a capture follows the build and each step.
    steps: ((hub: Hub) => void)[];
    expected: Record<string, unknown>[];
  }>([
    {
      case: 'a manager draws Needs you, In progress, Next and Done today, with summary and log',
      world: worldOf({}),
      steps: [],
      expected: [
        {
          sections: { m1: { summary: '1 need you', body: MANAGER_BODY } },
          logs: [
            'initiatives m1: 1 need you, 1 in progress, 1 next, 1 done today',
          ],
        },
      ],
    },
    {
      case: "every reason chip's text",
      world: worldOf({
        initiatives: new Map([
          [
            'm1',
            [
              initiative('I1', 'routed', waiting('answer')),
              initiative('I2', 'routed', waiting('review')),
              initiative('I3', 'routed', waiting('input')),
              initiative('I4', 'offered', waiting('pick')),
              initiative('I5', 'routed', waiting('install')),
              initiative('I6', 'captured', {
                waits: [UNROUTED_WAITS],
                unrouted: true,
              }),
            ],
          ],
        ]),
      }),
      steps: [],
      expected: [
        {
          sections: {
            m1: {
              summary: '6 need you',
              body: [
                'head Needs you 6',
                'card ask I1 [Answer] (ask I1)',
                'card ask I2 [Review] (ask I2)',
                'card ask I3 [Input] (ask I3)',
                'card ask I4 [Pick now or backlog] (ask I4)',
                'card ask I5 [Install] (ask I5)',
                'card ask I6 [Unrouted] (ask I6)',
                'line Unrouted: your manager has not sorted this message yet',
              ],
            },
          },
        },
      ],
    },
    {
      case: 'a card waiting on two things: both tags and both texts, counted once',
      world: worldOf({
        initiatives: new Map([
          [
            'm1',
            [
              initiative('I1', 'routed', {
                waits: [
                  { kind: 'answer', text: 'which look' },
                  { kind: 'review', text: 'plan ready' },
                ],
              }),
            ],
          ],
        ]),
      }),
      steps: [],
      expected: [
        {
          sections: {
            m1: {
              summary: '1 need you',
              body: [
                'head Needs you 1',
                'card ask I1 [Answer] [Review] (ask I1)',
                'line Answer: which look',
                'line Review: plan ready',
              ],
            },
          },
        },
      ],
    },
    {
      case: 'an ask card names the cards it is for in place of its waits text, and a Next card its note',
      world: worldOf({
        initiatives: new Map([
          [
            'm1',
            [
              initiative('I1', 'routed', {
                ...waiting('owed', 'the brief'),
                ask: { kind: 'send', target: 'the brief' },
                for: [
                  { id: 'managers/I7', name: 'Shop sounds' },
                  { id: 'gone/I1', name: null },
                  { id: 'managers/I8', name: 'Shop music' },
                ],
              }),
              initiative('I2', 'routed', {
                ...waiting('install', 'Auri 1.2.3'),
                ask: { kind: 'install', target: 'Auri 1.2.3' },
                for: [{ id: 'gone/I2', name: null }],
              }),
              initiative('I3', 'routed', {
                route: 'worker',
                note: 'Stopped after the plan',
              }),
            ],
          ],
        ]),
      }),
      steps: [],
      expected: [
        {
          sections: {
            m1: {
              summary: '2 need you',
              body: [
                'head Needs you 2',
                'card ask I1 [To do] (ask I1)',
                'line For: Shop sounds, Shop music',
                'card ask I2 [Install] (ask I2)',
                'head Next 1',
                'card ask I3 (ask I3)',
                'line Stopped after the plan',
              ],
            },
          },
        },
      ],
    },
    {
      case: "the from line names the origin's manager, else its ledger, over the waits text",
      world: worldOf({
        managerTitles: new Map([['software-factory', 'Software Factory']]),
        initiatives: new Map([
          [
            'm1',
            [
              initiative('I1', 'offered', {
                ...waiting('pick', 'before the retro'),
                origin: {
                  ledger: 'software-factory',
                  id: 'software-factory/I7',
                  words: 'w',
                },
              }),
              initiative('I2', 'offered', {
                ...waiting('pick'),
                origin: { ledger: 'builds', id: 'builds/I3', words: 'w' },
              }),
            ],
          ],
        ]),
      }),
      steps: [],
      expected: [
        {
          sections: {
            m1: {
              summary: '2 need you',
              body: [
                'head Needs you 2',
                'card ask I1 [Pick now or backlog] (ask I1)',
                'from Software Factory',
                'line before the retro',
                'card ask I2 [Pick now or backlog] (ask I2)',
                'from builds',
              ],
            },
          },
        },
      ],
    },
    {
      case: 'a held manager draws the hold first and counts it once',
      world: worldOf({ held: new Map([['m1', 2]]) }),
      steps: [],
      expected: [
        {
          sections: {
            m1: {
              summary: '2 need you',
              body: [...HOLD_LINES, ...MANAGER_BODY],
            },
          },
        },
      ],
    },
    {
      case: 'nothing needs you: the empty line, then In progress',
      world: worldOf({
        initiatives: new Map([
          ['m1', [initiative('I2', 'routed', { rows: ['w1', 'w9'] })]],
        ]),
      }),
      steps: [],
      expected: [
        {
          sections: {
            m1: {
              summary: null,
              body: [
                'Nothing needs you',
                'head In progress 1',
                'card ask I2 (ask I2)',
                'worker running Intake Tool Plan [chip w1]',
              ],
            },
          },
        },
      ],
    },
    {
      case: 'a hidden capture is neither drawn nor counted',
      world: worldOf({
        initiatives: new Map([
          ['m1', [initiative('I1', 'captured', waiting('input'))]],
        ]),
      }),
      steps: [],
      expected: [
        {
          sections: { m1: { summary: null, body: ['Nothing needs you'] } },
          logs: [
            'initiatives m1: 0 need you, 0 in progress, 0 next, 0 done today',
          ],
        },
      ],
    },
    {
      case: 'no manager draws nothing',
      world: worldOf({ managers: new Set() }),
      steps: [],
      expected: [{ sections: { m1: { summary: null, body: [] } }, timers: [] }],
    },
    {
      case: 'tag then untag shows then hides',
      world: worldOf({ managers: new Set() }),
      steps: [
        (hub) => {
          hub.world.managers.add('m1');
          hub.hub.changed();
        },
        (hub) => {
          hub.world.managers.delete('m1');
          hub.hub.changed();
        },
      ],
      expected: [
        { sections: { m1: { summary: null, body: [] } } },
        { sections: { m1: { summary: '1 need you', body: MANAGER_BODY } } },
        { sections: { m1: { summary: null, body: [] } }, liveChips: [] },
      ],
    },
    {
      case: 'five cards that start next draw no fold',
      world: worldOf({
        initiatives: new Map([['m1', FOLDED_CARDS.slice(0, 5)]]),
      }),
      steps: [],
      expected: [
        {
          sections: {
            m1: {
              summary: null,
              body: [
                'Nothing needs you',
                'head Next 5',
                ...[1, 2, 3, 4, 5].map(
                  (number) => `card ask I${number} (ask I${number})`,
                ),
              ],
            },
          },
        },
      ],
    },
    ...[
      {
        text: '1 more',
        lines: ['fold ▾1 more', 'card ask I6 (ask I6)', 'fold ▸Done today · 1'],
      },
      {
        text: 'Done today',
        lines: ['fold ▸1 more', 'fold ▾Done today · 1', 'item Done 1'],
      },
    ].map(({ text, lines }) => ({
      case: `toggle opens one fold of one session (${text})`,
      world: worldOf({
        managers: new Set(['m1', 'm2']),
        openRows: [],
        initiatives: new Map([
          ['m1', FOLDED_CARDS],
          ['m2', FOLDED_CARDS],
        ]),
      }),
      sessionIds: ['m1', 'm2'],
      steps: [
        (hub: Hub) =>
          first(hub, 'm1', 'managers-initiative-fold', text).click(),
      ],
      expected: [
        {},
        {
          sections: {
            m1: { summary: null, body: [...FOLDED_HEAD, ...lines] },
            m2: {
              summary: null,
              body: [...FOLDED_HEAD, 'fold ▸1 more', 'fold ▸Done today · 1'],
            },
          },
        },
      ],
    })),
    {
      case: 'midnight: the timer fires at the next local midnight and the redraw counts zero',
      world: worldOf({}),
      steps: [fireTimers],
      expected: [
        { timers: [MIDNIGHT] },
        {
          sections: {
            m1: {
              body: MANAGER_BODY.filter(
                (line) => line !== 'fold ▸Done today · 1',
              ),
            },
          },
          logs: [
            'initiatives m1: 1 need you, 1 in progress, 1 next, 1 done today',
            'initiatives m1: 1 need you, 1 in progress, 1 next, 0 done today',
          ],
          timers: [],
        },
      ],
    },
    {
      case: 'midnight passed asleep: the page shown again redraws and clears the late timer',
      world: worldOf({}),
      steps: [
        (hub) => {
          hub.world.now = MIDNIGHT + 60_000;
          for (const listener of hub.pageShownListeners) {
            listener();
          }
        },
      ],
      expected: [
        { timers: [MIDNIGHT] },
        {
          sections: {
            m1: {
              body: MANAGER_BODY.filter(
                (line) => line !== 'fold ▸Done today · 1',
              ),
            },
          },
          timers: [],
        },
      ],
    },
    {
      case: 'rearm: armed once a card closes today, cleared when the last holder disposes',
      world: worldOf({
        initiatives: new Map([['m1', [initiative('I1', 'routed')]]]),
      }),
      steps: [
        (hub) => {
          hub.world.initiatives.set('m1', [
            initiative('I1', 'done', { closed: NOW }),
          ]);
          hub.hub.changed();
        },
        (hub) => hub.frames.get('m1')?.built.dispose?.(),
      ],
      expected: [{ timers: [] }, { timers: [MIDNIGHT] }, { timers: [] }],
    },
    {
      case: 'an initiatives change redraws',
      world: worldOf({}),
      steps: [
        (hub) => {
          hub.world.initiatives.set('m1', [
            initiative('I7', 'routed', waiting('input')),
          ]);
          hub.hub.changed();
        },
      ],
      expected: [
        {},
        {
          sections: {
            m1: {
              summary: '1 need you',
              body: ['head Needs you 1', 'card ask I7 [Input] (ask I7)'],
            },
          },
          logs: [
            'initiatives m1: 1 need you, 1 in progress, 1 next, 1 done today',
            'initiatives m1: 1 need you, 0 in progress, 0 next, 0 done today',
          ],
          timers: [],
        },
      ],
    },
    {
      case: "a worker row's click runs sessions.selectRow with the row id",
      world: worldOf({}),
      steps: [(hub) => first(hub, 'm1', 'managers-initiative-worker').click()],
      expected: [{}, { runs: [['sessions.selectRow', 'w1', {}]] }],
    },
    {
      case: 'a redraw disposes the previous drawSlimParts holders',
      world: worldOf({}),
      steps: [
        (hub) => {
          hub.world.tones.set('w1', 'attention');
          hub.hub.changed();
        },
      ],
      expected: [
        { liveChips: ['w1'], disposedChips: [] },
        { liveChips: ['w1'], disposedChips: ['w1'] },
      ],
    },
    {
      case: 'dispose disposes them, clears the timer and stops hearing the page shown',
      world: worldOf({}),
      steps: [(hub) => hub.hub.dispose()],
      expected: [
        { timers: [MIDNIGHT], pageShownListeners: 1 },
        {
          liveChips: [],
          disposedChips: ['w1'],
          timers: [],
          pageShownListeners: 0,
        },
      ],
    },
  ])(
    'hubSections_Initiatives ($case)',
    ({ world, sessionIds = ['m1'], steps, expected }) => {
      const hub = setUp(world, sessionIds);
      const captures = [capture(hub)];

      for (const step of steps) {
        step(hub);
        captures.push(capture(hub));
      }

      expect(captures).toMatchObject(expected);
    },
  );
});

describe('verdictInputOf', () => {
  // Breaks if a card with no verdict draws a line, or the line is not `<kind> <local day>: <measured>` with the source
  // kept apart for the hover.
  it.each<{ case: string; fields: Partial<Initiative>; input: unknown }>([
    { case: 'no verdict', fields: {}, input: null },
    {
      case: 'a verdict',
      fields: {
        verdict: {
          kind: 'changed',
          measured: '2.5x',
          source: 'metrics/x/report.md item 3',
          at: NOW,
        },
      },
      input: {
        kind: 'changed',
        day: '2026-12-14',
        measured: '2.5x',
        source: 'metrics/x/report.md item 3',
        text: 'changed 2026-12-14: 2.5x',
      },
    },
  ])('verdictInputOf ($case)', ({ fields, input }) => {
    expect(verdictInputOf(initiative('I1', 'routed', fields))).toEqual(input);
  });
});
