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
import type { Initiative, ManagerNotification } from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import type { CompleteLayout, Layout } from '../layouts/layout';
import { managersManifest } from '../manifest';
import { createHubSections } from './hub-sections';

function initiative(
  id: string,
  state: Initiative['state'],
  owner: string | null = null,
): Initiative {
  return {
    id,
    text: `ask ${id}`,
    state,
    owner,
    updated: '2026-12-02T10:00:00Z',
  };
}

function doneOnes(count: number): Initiative[] {
  return Array.from({ length: count }, (_, index) =>
    initiative(`d${index + 1}`, 'done'),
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
    log,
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
        hub.toggleFold(target, arg as 'parked' | 'done');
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
  return { hub, world, frames, chips, runs, summaries };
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

// One body line as text: `label <text>`, `worker <dot> <title> [<chip>]`, `not started`, `fold <chevron> <text>`,
// `item <text>` or the empty text.
function lineText(line: FakeElement): string {
  const has = (name: string) => line.classList.contains(name);
  if (has('managers-initiative-label')) {
    return `label ${line.textContent}`;
  }
  if (has('managers-initiative-worker') && has('is-dim')) {
    return line.textContent;
  }
  if (has('managers-initiative-worker')) {
    const [dot] = findAll(line, 'ui-dot');
    const [title] = findAll(line, 'managers-initiative-worker-title');
    const [chip] = findAll(line, 'managers-worker-chip');
    return `worker ${dot.dataset.status} ${title.textContent} [${chip.textContent}]`;
  }
  if (has('managers-initiative-fold')) {
    return `fold ${line.textContent}`;
  }
  if (has('managers-initiative-folded')) {
    return `item ${line.textContent}`;
  }
  return line.textContent;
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
          : root.children.map(isChat ? chatLineText : lineText),
    };
  }
  return {
    sections,
    runs: [...hub.runs],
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
          initiative('A', 'in progress', 'Intake Tool Plan'),
          initiative('B', 'new'),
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

const MANAGER_BODY = [
  'label ask A',
  'worker running Intake Tool Plan [chip w1]',
  'label ask B',
  'not started',
];

beforeEach(() => {
  installFakeDom(vi.stubGlobal);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createHubSections', () => {
  // Breaks if the section shows on a worker or after an untag, the fold state leaks across sessions, a click opens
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
      case: 'a manager draws with summary',
      world: worldOf({}),
      steps: [],
      expected: [
        { sections: { m1: { summary: '2 open', body: MANAGER_BODY } } },
      ],
    },
    {
      case: 'no manager draws nothing',
      world: worldOf({ managers: new Set() }),
      steps: [],
      expected: [{ sections: { m1: { summary: null, body: [] } } }],
    },
    {
      case: 'zero open: summary null',
      world: worldOf({
        initiatives: new Map([['m1', [initiative('C', 'parked')]]]),
      }),
      steps: [],
      expected: [
        {
          sections: { m1: { summary: null, body: ['fold ▸Parked · 1'] } },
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
        { sections: { m1: { summary: '2 open', body: MANAGER_BODY } } },
        { sections: { m1: { summary: null, body: [] } }, liveChips: [] },
      ],
    },
    {
      case: 'toggle opens one fold of one session',
      world: worldOf({
        managers: new Set(['m1', 'm2']),
        initiatives: new Map([
          ['m1', [initiative('P', 'parked'), ...doneOnes(2)]],
          ['m2', doneOnes(1)],
        ]),
      }),
      sessionIds: ['m1', 'm2'],
      steps: [
        (hub) => first(hub, 'm1', 'managers-initiative-fold', 'Done').click(),
      ],
      expected: [
        {},
        {
          sections: {
            m1: {
              summary: null,
              body: [
                'fold ▸Parked · 1',
                'fold ▾Done · 2',
                'item ask d1',
                'item ask d2',
              ],
            },
            m2: { summary: null, body: ['fold ▸Done · 1'] },
          },
        },
      ],
    },
    {
      case: 'an initiatives change redraws',
      world: worldOf({}),
      steps: [
        (hub) => {
          hub.world.initiatives.set('m1', [initiative('E', 'routed')]);
          hub.hub.changed();
        },
      ],
      expected: [
        {},
        {
          sections: {
            m1: { summary: '1 open', body: ['label ask E', 'not started'] },
          },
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
