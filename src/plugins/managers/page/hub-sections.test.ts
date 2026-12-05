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
import type {
  Initiative,
  InitiativeWaits,
  ManagerNotification,
} from '../contract';
import { intakeOpen } from '../initiative.test-support';
import defaultLayout from '../layouts/default/layout.js';
import type { CompleteLayout, Layout } from '../layouts/layout';
import { managersManifest } from '../manifest';
import { createHubSections } from './hub-sections';

// Initiative `id`, its request `ask <id>`.
function initiative(
  id: string,
  state: Initiative['state'],
  owner: string | null = null,
  waits: InitiativeWaits | null = null,
  title: string | null = null,
): Initiative {
  return {
    id,
    text: `ask ${id}`,
    title,
    state,
    open: intakeOpen(state),
    owner,
    waits,
    updated: '2026-12-02T10:00:00Z',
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

// What the fakes answer: the manager sessions, each manager's workers, initiatives and notifications (newest first),
// and each row's tone.
interface World {
  managers: Set<string>;
  workers: Map<string, { rowId: string; title: string }[]>;
  initiatives: Map<string, Initiative[]>;
  notifications?: Map<string, ManagerNotification[]>;
  tones: Map<string, ActivityTone>;
}

// Local times, so the clock text reads the same in any time zone.
const NOW = new Date(2026, 11, 2, 15, 0).getTime();

// The sections over fakes, `part` built for each of `sessionIds` in its own frame. Each `drawSlimParts` writes
// `chip <row>` and is recorded in `chips`; each `runFor` is recorded in `runs`, a fold toggle and a show-all passed on
// to the sections.
function setUp(
  world: World,
  sessionIds: readonly string[],
  part: 'initiatives' | 'workerChat' = 'initiatives',
) {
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
    initiativesOf: (managerId) => world.initiatives.get(managerId) ?? [],
    notificationsOf: (managerId) => world.notifications?.get(managerId) ?? [],
    workersOf: (managerId) => world.workers.get(managerId) ?? [],
    toneOf: (rowId) => world.tones.get(rowId) ?? 'idle',
    titleOf: (rowId) => rowId,
    now: () => NOW,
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
      if (id === 'managers.showAllWorkerChat' && target !== undefined) {
        hub.showAllWorkerChat(target);
      }
      return Promise.resolve();
    },
  });
  const frames = new Map(
    sessionIds.map((sessionId) => {
      const parent = document.createElement('div');
      hub[part].build(parent, sessionId, {
        setSummary: (text, tone) =>
          summaries.set(
            sessionId,
            text === null || tone === undefined ? text : `${text} (${tone})`,
          ),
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

// One Worker chat line as text: `earlier <text>`, `day <text>`, `divider`, `seen`, or
// `message <from> <kind>[ warn] <time>[ new] | <bubble>`.
function chatLineText(line: FakeElement): string {
  const has = (name: string) => line.classList.contains(name);
  if (has('managers-worker-chat-earlier')) {
    return `earlier ${line.textContent}`;
  }
  if (has('managers-worker-chat-day')) {
    return `day ${line.textContent}`;
  }
  if (has('managers-worker-chat-divider')) {
    return 'divider';
  }
  if (has('managers-worker-chat-seen')) {
    return 'seen';
  }
  const [from] = findAll(line, 'managers-worker-chat-from');
  const [kind] = findAll(line, 'managers-worker-chat-kind');
  const [time] = findAll(line, 'managers-worker-chat-time');
  const [bubble] = findAll(line, 'managers-worker-chat-bubble');
  const warn = kind.classList.contains('is-warn') ? ' warn' : '';
  const isNew = has('is-new') ? ' new' : '';
  return `message ${from.textContent} ${kind.textContent}${warn} ${time.textContent}${isNew} | ${bubble.textContent}`;
}

// What each frame shows, its summary, the runs and which chips live.
function capture(hub: Hub) {
  const sections: Record<string, { summary: string | null; body: string[] }> =
    {};
  for (const [sessionId, frame] of hub.frames) {
    const [root] = frame.children;
    const isChat =
      root !== undefined && root.classList.contains('managers-worker-chat');
    sections[sessionId] = {
      summary: hub.summaries.get(sessionId) ?? null,
      body:
        root === undefined
          ? []
          : isChat
            ? root.children.map(chatLineText)
            : root.children.flatMap(lineTexts),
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

// A notification `id` at `hour`:00 today, a `result` from `Intake Tool Plan` taken in unless `overrides` says
// otherwise.
function chatNote(
  id: string,
  hour: number,
  overrides: Partial<ManagerNotification> = {},
): ManagerNotification {
  return {
    id,
    at: new Date(2026, 11, 2, hour, 0).getTime(),
    from: 'Intake Tool Plan',
    kind: 'result',
    summary: `summary ${id}`,
    takenIn: true,
    ...overrides,
  };
}

// Seven notifications `s1`… at 01:00 to 07:00, newest first, all taken in.
function sevenNotes(): ManagerNotification[] {
  return Array.from({ length: 7 }, (_, index) =>
    chatNote(`s${index + 1}`, index + 1),
  ).reverse();
}

// The message lines of `sevenNotes` from `s<from>` on, with the seen mark under the last.
function sevenLines(from: number): string[] {
  const lines = Array.from(
    { length: 8 - from },
    (_, index) =>
      `message Intake Tool Plan result 0${from + index}:00 | summary s${from + index}`,
  );
  return [...lines, 'seen'];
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

  // Breaks if the summary counts taken-in items, shows at 0 or out of the accent, the section draws on a session that
  // is no manager or for a manager with nothing held, a show-all reaches another manager's chat, or a sender opens no
  // row, another than the first worker with its title, or a row for a sender no worker is.
  it.each<{
    case: string;
    world: World;
    sessionIds?: string[];
    steps: ((hub: Hub) => void)[];
    expected: Record<string, unknown>[];
  }>([
    {
      case: 'summary counts not taken in',
      world: worldOf({
        notifications: new Map([
          [
            'm1',
            [
              chatNote('c', 10, { kind: 'question', takenIn: false }),
              chatNote('b', 9, { takenIn: false }),
              chatNote('a', 8),
            ],
          ],
        ]),
      }),
      steps: [],
      expected: [
        {
          sections: {
            m1: {
              summary: '2 not taken in (accent)',
              body: [
                'day Today',
                'message Intake Tool Plan result 08:00 | summary a',
                'seen',
                'divider',
                'message Intake Tool Plan result 09:00 new | summary b',
                'message Intake Tool Plan question warn 10:00 new | summary c',
              ],
            },
          },
        },
      ],
    },
    {
      case: 'all taken in: no summary and no divider',
      world: worldOf({
        notifications: new Map([['m1', [chatNote('a', 8)]]]),
      }),
      steps: [],
      expected: [
        {
          sections: {
            m1: {
              summary: null,
              body: [
                'day Today',
                'message Intake Tool Plan result 08:00 | summary a',
                'seen',
              ],
            },
          },
        },
      ],
    },
    {
      case: 'no notifications draws nothing',
      world: worldOf({ notifications: new Map() }),
      steps: [],
      expected: [{ sections: { m1: { summary: null, body: [] } } }],
    },
    {
      case: 'a no-manager session draws nothing',
      world: worldOf({
        managers: new Set(),
        notifications: new Map([
          ['m1', [chatNote('a', 8, { takenIn: false })]],
        ]),
      }),
      steps: [],
      expected: [{ sections: { m1: { summary: null, body: [] } } }],
    },
    {
      case: 'show all for one session',
      world: worldOf({
        managers: new Set(['m1', 'm2']),
        notifications: new Map([
          ['m1', sevenNotes()],
          ['m2', sevenNotes()],
        ]),
      }),
      sessionIds: ['m1', 'm2'],
      steps: [
        (hub) =>
          first(hub, 'm1', 'managers-worker-chat-earlier', 'Show 2').click(),
      ],
      expected: [
        {},
        {
          sections: {
            m1: { body: ['day Today', ...sevenLines(1)] },
            m2: {
              body: ['earlier Show 2 earlier', 'day Today', ...sevenLines(3)],
            },
          },
          runs: [
            [
              'managers.showAllWorkerChat',
              undefined,
              { targetSessionId: 'm1' },
            ],
          ],
        },
      ],
    },
    {
      case: "a sender that is a worker's title opens the first such worker",
      world: worldOf({
        workers: new Map([
          [
            'm1',
            [
              { rowId: 'w1', title: 'Intake Tool Plan' },
              { rowId: 'w2', title: 'Intake Tool Plan' },
            ],
          ],
        ]),
        notifications: new Map([['m1', [chatNote('a', 8)]]]),
      }),
      steps: [(hub) => first(hub, 'm1', 'managers-worker-chat-from').click()],
      expected: [{}, { runs: [['sessions.selectRow', 'w1', {}]] }],
    },
    {
      case: 'a sender matching no worker takes no click',
      world: worldOf({
        notifications: new Map([
          ['m1', [chatNote('a', 8, { from: 'chatroom' })]],
        ]),
      }),
      steps: [(hub) => first(hub, 'm1', 'managers-worker-chat-from').click()],
      expected: [{}, { runs: [] }],
    },
  ])(
    'hubSections_WorkerChat ($case)',
    ({ world, sessionIds = ['m1'], steps, expected }) => {
      const hub = setUp(world, sessionIds, 'workerChat');
      const captures = [capture(hub)];

      for (const step of steps) {
        step(hub);
        captures.push(capture(hub));
      }

      expect(captures).toMatchObject(expected);
    },
  );
});
