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
import type { Initiative, InitiativeWaits } from '../contract';
import { intakeOpen } from '../contract.test-support';
import defaultLayout from '../layouts/default/layout.js';
import type { CompleteLayout, Layout } from '../layouts/layout';
import { managersManifest } from '../manifest';
import { createHubSections } from './hub-sections';

// Initiative `managers/<name>`, its request `ask <name>`.
function initiative(
  name: string,
  state: Initiative['state'],
  owner: string | null = null,
  waits: InitiativeWaits | null = null,
  title: string | null = null,
): Initiative {
  return {
    id: `managers/${name}`,
    text: `ask ${name}`,
    title,
    state,
    open: intakeOpen(state),
    owner,
    waits,
    updated: '2026-12-02T10:00:00Z',
    rows: [],
    until: null,
    origin: null,
    closed: null,
    unrouted: false,
  };
}

const REVIEW: InitiativeWaits = { kind: 'review', text: null };

function doneOnes(count: number): Initiative[] {
  return Array.from({ length: count }, (_, index) =>
    initiative(`d${index + 1}`, 'done'),
  );
}

function parkedOnes(count: number): Initiative[] {
  return Array.from({ length: count }, (_, index) =>
    initiative(`p${index + 1}`, 'parked'),
  );
}

// What the fakes answer: the manager sessions, each held one's waiting count, each manager's workers and initiatives,
// and each row's tone.
interface World {
  managers: Set<string>;
  held: Map<string, number>;
  workers: Map<string, { rowId: string; title: string }[]>;
  initiatives: Map<string, Initiative[]>;
  tones: Map<string, ActivityTone>;
}

// The sections over fakes, the Initiatives part built for each of `sessionIds` in its own frame. Each `drawSlimParts`
// writes `chip <row>` and is recorded in `chips`; each `runFor` is recorded in `runs`, a fold toggle passed on to the
// sections.
function setUp(world: World, sessionIds: readonly string[]) {
  const chips: { rowId: string; isDisposed: boolean }[] = [];
  const runs: [string, unknown, CommandSessions][] = [];
  const summaries = new Map<string, string | null>();
  const logs: string[] = [];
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
    workersOf: (managerId) => world.workers.get(managerId) ?? [],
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
        hub.toggleFold(target, arg as 'parked');
      }
      return Promise.resolve();
    },
  });
  const frames = new Map(
    sessionIds.map((sessionId) => {
      const parent = document.createElement('div');
      hub.initiatives.build(parent, sessionId, {
        setSummary: (text) => summaries.set(sessionId, text),
      });
      return [sessionId, asFake(parent)];
    }),
  );
  return { hub, world, frames, chips, runs, summaries, logs };
}

type Hub = ReturnType<typeof setUp>;

// The first element of `className` in `sessionId`'s frame whose text holds `text`.
function first(
  hub: Hub,
  sessionId: string,
  className: string,
  text = '',
): FakeElement {
  const frame = hub.frames.get(sessionId);
  const found = (frame === undefined ? [] : findAll(frame, className)).find(
    (each) => each.textContent.includes(text),
  );
  if (found === undefined) {
    throw new Error(`no ${className} ${text} in ${sessionId}`);
  }
  return found;
}

// One body child as text lines: a group as `head <label> <count>` then each card as `card <title> (<tooltip>)` over
// its `line <text>` or each `worker <dot> <title> [<chip>]`; the folds' foot as a `fold <chevron><text>` each;
// `item <text>`; or the empty text.
function lineTexts(line: FakeElement): string[] {
  const has = (name: string) => line.classList.contains(name);
  if (has('managers-initiative-group')) {
    return line.children.flatMap(groupLineTexts);
  }
  if (has('managers-initiative-folds')) {
    return line.children.map((fold) => `fold ${fold.textContent}`);
  }
  if (has('managers-initiative-folded')) {
    return [`item ${line.textContent}`];
  }
  return [line.textContent];
}

function groupLineTexts(line: FakeElement): string[] {
  if (line.classList.contains('managers-initiative-group-head')) {
    const [label, count] = line.children;
    return [`head ${label.textContent} ${count.textContent}`];
  }
  const [title, ...rest] = line.children;
  return [
    `card ${title.textContent} (${line.title})`,
    ...rest.map((each) => {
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

// What each frame shows, its summary, the runs and which chips live.
function capture(hub: Hub) {
  const sections: Record<string, { summary: string | null; body: string[] }> =
    {};
  for (const [sessionId, frame] of hub.frames) {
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
  };
}

function worldOf(overrides: Partial<World>): World {
  return {
    managers: new Set(['m1']),
    held: new Map(),
    workers: new Map([['m1', [{ rowId: 'w1', title: 'Intake Tool Plan' }]]]),
    initiatives: new Map([
      [
        'm1',
        [
          initiative('A', 'in progress', 'Intake Tool Plan', REVIEW, 'Intake'),
          initiative('B', 'new', null, REVIEW),
          initiative('C', 'in progress', 'Intake Tool Plan'),
          initiative('P', 'parked'),
        ],
      ],
    ]),
    tones: new Map([['w1', 'running']]),
    ...overrides,
  };
}

// `worldOf`'s m1: two open initiatives waiting on review, one under way that waits on nothing, one parked.
const MANAGER_BODY = [
  'head Needs your review 2',
  'card Intake (ask A)',
  'worker running Intake Tool Plan [chip w1]',
  'card ask B (ask B)',
  'fold ▸Parked · 1',
];

beforeEach(() => {
  installFakeDom(vi.stubGlobal);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createHubSections', () => {
  // Breaks if the section shows on a worker or after an untag, an item that waits on nothing or an under-way one is
  // counted or drawn, a group head loses its count, waits text draws beside worker rows, an untitled item or fold
  // item loses its request, the empty line goes while folds draw, the fold state leaks across sessions, a click opens
  // nothing, a change draws nothing, or a chip subscription outlives its draw.
  it.each<{
    case: string;
    world: World;
    sessionIds?: string[];
    // Each step runs after the build; a capture follows the build and each step.
    steps: ((hub: Hub) => void)[];
    expected: Record<string, unknown>[];
  }>([
    {
      case: 'a manager draws with summary and log',
      world: worldOf({}),
      steps: [],
      expected: [
        {
          sections: { m1: { summary: '2 need you', body: MANAGER_BODY } },
          logs: ['initiatives m1: 2 need you, 1 parked'],
        },
      ],
    },
    {
      case: 'waits text draws in place of the workers',
      world: worldOf({
        initiatives: new Map([
          [
            'm1',
            [
              initiative('A', 'in progress', 'Intake Tool Plan', {
                kind: 'answer',
                text: 'which retry policy',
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
                'head Needs your answer 1',
                'card ask A (ask A)',
                'line which retry policy',
              ],
            },
          },
          liveChips: [],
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
              summary: '3 need you',
              body: [
                'head Held messages 2',
                'card 2 messages wait since your stop ()',
                'line The manager moves on once it judges what you stopped it on closed',
                ...MANAGER_BODY,
              ],
            },
          },
        },
      ],
    },
    {
      case: 'a held manager with nothing else needing you draws no empty line',
      world: worldOf({
        held: new Map([['m1', 1]]),
        initiatives: new Map([['m1', []]]),
      }),
      steps: [],
      expected: [
        {
          sections: {
            m1: {
              summary: '1 need you',
              body: [
                'head Held messages 1',
                'card 1 message waits since your stop ()',
                'line The manager moves on once it judges what you stopped it on closed',
              ],
            },
          },
        },
      ],
    },
    {
      case: 'no manager draws nothing',
      world: worldOf({ managers: new Set() }),
      steps: [],
      expected: [{ sections: { m1: { summary: null, body: [] } } }],
    },
    {
      case: 'none needing you: summary null, the empty line, then the Parked fold alone',
      world: worldOf({
        initiatives: new Map([
          ['m1', [initiative('C', 'in progress'), ...parkedOnes(2)]],
        ]),
      }),
      steps: [],
      expected: [
        {
          sections: {
            m1: {
              summary: null,
              body: ['Nothing needs you', 'fold ▸Parked · 2'],
            },
          },
        },
      ],
    },
    {
      case: 'done initiatives draw no fold and no count',
      world: worldOf({
        initiatives: new Map([
          ['m1', [initiative('C', 'in progress'), ...doneOnes(2)]],
        ]),
      }),
      steps: [],
      expected: [
        {
          sections: { m1: { summary: null, body: ['Nothing needs you'] } },
          logs: ['initiatives m1: 0 need you, 0 parked'],
        },
      ],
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
        { sections: { m1: { summary: '2 need you', body: MANAGER_BODY } } },
        { sections: { m1: { summary: null, body: [] } }, liveChips: [] },
      ],
    },
    {
      case: 'toggle opens one fold of one session',
      world: worldOf({
        managers: new Set(['m1', 'm2']),
        initiatives: new Map([
          [
            'm1',
            [
              initiative('p1', 'parked', null, null, 'First parked'),
              initiative('p2', 'parked'),
            ],
          ],
          ['m2', parkedOnes(1)],
        ]),
      }),
      sessionIds: ['m1', 'm2'],
      steps: [
        (hub) => first(hub, 'm1', 'managers-initiative-fold', 'Parked').click(),
      ],
      expected: [
        {},
        {
          sections: {
            m1: {
              summary: null,
              body: [
                'Nothing needs you',
                'fold ▾Parked · 2',
                'item First parked',
                'item ask p2',
              ],
            },
            m2: {
              summary: null,
              body: ['Nothing needs you', 'fold ▸Parked · 1'],
            },
          },
        },
      ],
    },
    {
      case: 'an initiatives change redraws',
      world: worldOf({}),
      steps: [
        (hub) => {
          hub.world.initiatives.set('m1', [
            initiative('E', 'routed', null, { kind: 'input', text: null }),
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
              body: ['head Needs your input 1', 'card ask E (ask E)'],
            },
          },
          logs: [
            'initiatives m1: 2 need you, 1 parked',
            'initiatives m1: 1 need you, 0 parked',
          ],
        },
      ],
    },
    {
      case: "a worker line's click runs sessions.selectRow with the row id",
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
      case: 'dispose disposes them',
      world: worldOf({}),
      steps: [(hub) => hub.hub.dispose()],
      expected: [{}, { liveChips: [], disposedChips: ['w1'] }],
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
