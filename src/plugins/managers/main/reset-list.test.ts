import { describe, expect, it } from 'vitest';
import type { PlanRow } from '../../../contracts/agent';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { createSlotStore } from '../../../shared/state/slot-store';
import type { EventData, SendResult } from '../../mailbox/contract';
import { type ProfilePlan, usageSnapshotSlot } from '../../usage/contract';
import type { CardId, Initiative } from '../contract';
import type { ResetsRecord } from './managers-store';
import { createResetList, resetListText } from './reset-list';

const flush = () => new Promise<void>((settle) => setImmediate(settle));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// 4:00 AM local time, so the body's clock text reads the same in every time zone.
const T = new Date(2026, 11, 14, 4, 0).getTime();

const TITLES: Record<string, string> = { m: 'Boss', n: 'Docs' };

function card(id: CardId, fields: Partial<Initiative> = {}): Initiative {
  return {
    id,
    text: `Request ${id}`,
    title: `Title ${id}`,
    state: 'parked',
    open: false,
    owner: 'Boss',
    waits: [],
    updated: '2026-12-13T09:00:00.000Z',
    rows: [],
    decisions: [],
    until: 'reset',
    origin: null,
    closed: null,
    unrouted: false,
    route: null,
    rank: null,
    when: null,
    due: null,
    verdict: null,
    note: null,
    ask: null,
    for: [],
    ...fields,
  };
}

const I3 = card('managers/I3', { title: 'Retro digest' });
const I5 = card('managers/I5', { until: null });
const I7 = card('managers/I7', { title: 'Docs sweep' });

function row(kind: string, resetsAt: number | null): PlanRow {
  return {
    kind,
    group: 'plan',
    label: kind,
    percent: 100,
    resetsAt,
    severity: 'critical',
    isActive: true,
  };
}

// The plan of profile `name` with `rows`; null rows for a plan with no usage yet.
function plan(name: string, rows: readonly PlanRow[] | null): ProfilePlan {
  return {
    name,
    profileDir: null,
    isDefault: name === 'main',
    usage: rows === null ? null : { rows, extraUsage: null, at: 0 },
    lastGoodAt: null,
    error: null,
    stale: false,
  };
}

interface Manager {
  profile: string;
  cards: readonly Initiative[];
}

interface Setup {
  now: number;
  plans: readonly ProfilePlan[];
  stored?: ResetsRecord;
  managers?: Record<string, Manager>;
  // The mailbox's answer to every send: taken, refused with this text, or rejected.
  mailbox?: 'ok' | 'reject' | { refusal: string };
  saveRejects?: boolean;
  // The fresh read; by default each manager's `cards`, resolved at once.
  cardsOf?: (managerId: string) => Promise<readonly Initiative[]>;
  // The cards of the watch's listed snapshot; none by default.
  listed?: readonly Initiative[];
}

// The list over a real slot store's `usage.snapshot`, each manager's cards, a fake store and mailbox that record each
// save and send, and a clock and timers the test moves. Manager `m` on `main` holds I3, I5 and I7 by default.
function startList(setup: Setup) {
  const slots = createSlotStore(() => undefined);
  const usage = slots.publish(usageSnapshotSlot);
  const managers: Record<string, Manager> = setup.managers ?? {
    m: { profile: 'main', cards: [I3, I5, I7] },
  };
  usage.set({ plans: setup.plans, spendLines: [], sessions: [] });
  let held = setup.stored ?? {};
  const saves: ResetsRecord[] = [];
  const sends: { to: readonly string[]; body: string; data: EventData }[] = [];
  const lines: string[] = [];
  const timers = fakeTimers();
  let now = setup.now;
  const list = createResetList({
    store: {
      loadedResets: () => held,
      saveResets: (next) => {
        held = next;
        saves.push(next);
        return setup.saveRejects === true
          ? Promise.reject(new Error('disk full'))
          : Promise.resolve();
      },
    },
    usage: slots.read(usageSnapshotSlot, 'test'),
    cardsOf:
      setup.cardsOf ??
      ((managerId) => Promise.resolve(managers[managerId]?.cards ?? [])),
    listedCardsOf: () => setup.listed ?? [],
    managers: () => Object.keys(managers),
    profileOf: (rowId) => managers[rowId]?.profile ?? null,
    mailbox: {
      send: async (request): Promise<SendResult> => {
        if (request.data === null) {
          throw new Error('a plain mail, not a reset list');
        }
        sends.push({ to: request.to, body: request.body, data: request.data });
        const answer = setup.mailbox ?? 'ok';
        if (answer === 'reject') {
          throw new Error('mailbox down');
        }
        return answer === 'ok'
          ? { ok: true, id: sends.length, receipts: Promise.resolve([]) }
          : { ok: false, refusal: answer.refusal };
      },
    },
    title: (rowId) => TITLES[rowId] ?? rowId,
    now: () => now,
    timers: timers.timers,
    log: (line) => lines.push(line),
  });
  return {
    list,
    managers,
    sends,
    saves,
    lines,
    timers,
    // The epoch ms of each list sent, in send order.
    sentResets: () =>
      sends.map(({ data }) => (data.kind === 'reset-list' ? data.resetAt : 0)),
    // The delay of each armed timer.
    armedDelays: () => [...timers.armed.values()].map(({ ms }) => ms),
    setNow: (at: number) => {
      now = at;
    },
    // Moves the clock to `at` and fires every armed timer.
    reach: async (at: number) => {
      now = at;
      timers.fireAll();
      await flush();
    },
    show: async (plans: readonly ProfilePlan[]) => {
      usage.set({ plans, spendLines: [], sessions: [] });
      await flush();
    },
  };
}

type List = ReturnType<typeof startList>;

describe('createResetList', () => {
  // Breaks if the timer is armed for the wrong delay, the list is sent before the fresh read lands, a card's until or
  // state is not checked, the cards lose read order, or the list goes to the wrong row.
  it('reset_ParkedUntilReset_SendsOneListToTheManager', async () => {
    const read = deferred<readonly Initiative[]>();
    const list = startList({
      now: T - HOUR,
      plans: [plan('main', [row('five_hour', T)])],
      cardsOf: () => read.promise,
    });
    const armedBefore = list.armedDelays();

    await list.reach(T);
    const sentBeforeRead = list.sends.length;
    read.resolve([I3, I5, I7]);
    await flush();

    expect({
      armedBefore,
      sentBeforeRead,
      sends: list.sends,
      lines: list.lines,
    }).toEqual({
      armedBefore: [HOUR],
      sentBeforeRead: 0,
      sends: [
        {
          to: ['m'],
          body: [
            'Plan usage reset at 4:00 AM. These cards were parked until the reset:',
            '- managers/I3 Retro digest',
            '- managers/I7 Docs sweep',
            'Go over them with the user before starting any, unless the user said to start one as soon as tokens reset (managers/D44).',
          ].join('\n'),
          data: {
            kind: 'reset-list',
            resetAt: T,
            cards: ['managers/I3', 'managers/I7'],
          },
        },
      ],
      lines: ['reset list: 2 cards → Boss'],
    });
  });

  // Breaks if a handled reset is not marked, so a repeat snapshot or a second firing sends the list again.
  it.each<{ given: string; act: (list: List) => Promise<void> }>([
    {
      given: 'a snapshot change after handling',
      act: async (list) => {
        await list.reach(T);
        await list.show([plan('main', [row('five_hour', T)])]);
      },
    },
    {
      given: 'the timer firing twice',
      act: async (list) => {
        const [timer] = [...list.timers.armed.values()];
        list.setNow(T);
        timer.run();
        timer.run();
        await flush();
      },
    },
  ])('reset_SameResetSeenAgain_SendsOnce ($given)', async ({ act }) => {
    const list = startList({
      now: T - HOUR,
      plans: [plan('main', [row('five_hour', T)])],
    });

    await act(list);

    expect(list.sentResets()).toEqual([T]);
  });

  // Breaks if the filter drops its until check or its state check, or an empty list is sent.
  it.each<{ given: string; cards: readonly Initiative[] }>([
    { given: 'no cards', cards: [] },
    { given: 'parked with until null', cards: [I5] },
    {
      given: 'an open card',
      cards: [card('managers/I9', { state: 'in progress', open: true })],
    },
  ])(
    'reset_NothingParkedUntilReset_SendsNothing ($given)',
    async ({ cards }) => {
      const list = startList({
        now: T - HOUR,
        plans: [plan('main', [row('five_hour', T)])],
        managers: { m: { profile: 'main', cards } },
      });

      await list.reach(T);

      expect(list.sends).toEqual([]);
    },
  );

  // Breaks if a reset handled before a restart sends again, a missed one is never sent, an older missed one is sent
  // beside the later, `sent` is not saved, or a stored reset still ahead is handled early or left unarmed.
  it.each<{
    case: string;
    stored: ResetsRecord;
    shown: number | null;
    now: number;
    sent: number[];
    saved: ResetsRecord | null;
    armed: number[];
  }>([
    {
      case: 'stored sent is the passed T',
      stored: { main: { five_hour: { ahead: T, sent: T } } },
      shown: T,
      now: T + HOUR,
      sent: [],
      saved: null,
      armed: [],
    },
    {
      case: 'stored ahead T passed while closed, sent older',
      stored: { main: { five_hour: { ahead: T, sent: T - DAY } } },
      shown: T + 5 * HOUR,
      now: T + HOUR,
      sent: [T],
      saved: { main: { five_hour: { ahead: T + 5 * HOUR, sent: T } } },
      armed: [4 * HOUR],
    },
    {
      case: 'no record, the snapshot shows a passed T',
      stored: {},
      shown: T,
      now: T + HOUR,
      sent: [T],
      saved: { main: { five_hour: { ahead: T, sent: T } } },
      armed: [],
    },
    {
      case: 'two passed resets missed',
      stored: { main: { five_hour: { ahead: T, sent: T - DAY } } },
      shown: T + 5 * HOUR,
      now: T + 6 * HOUR,
      sent: [T + 5 * HOUR],
      saved: {
        main: { five_hour: { ahead: T + 5 * HOUR, sent: T + 5 * HOUR } },
      },
      armed: [],
    },
    {
      case: 'stored ahead still ahead',
      stored: { main: { five_hour: { ahead: T, sent: T - 5 * HOUR } } },
      shown: T,
      now: T - HOUR,
      sent: [],
      saved: null,
      armed: [HOUR],
    },
  ])('start_MissedReset ($case)', async (testCase) => {
    const list = startList({
      now: testCase.now,
      plans: [plan('main', [row('five_hour', testCase.shown)])],
      stored: testCase.stored,
    });
    await flush();

    expect({
      sent: list.sentResets(),
      saved: list.saves.at(-1) ?? null,
      armed: list.armedDelays(),
    }).toEqual({
      sent: testCase.sent,
      saved: testCase.saved,
      armed: testCase.armed,
    });
  });

  // Breaks if a later resetsAt is not kept as ahead, or an unchanged one writes the file.
  it.each<{ given: string; shown: number; saves: ResetsRecord[] }>([
    {
      given: 'a later resetsAt',
      shown: T + 5 * HOUR,
      saves: [{ main: { five_hour: { ahead: T + 5 * HOUR, sent: null } } }],
    },
    { given: 'an equal resetsAt', shown: T, saves: [] },
  ])('snapshot_LaterResetsAt_SavesAhead ($given)', async ({ shown, saves }) => {
    const list = startList({
      now: T - 2 * HOUR,
      plans: [plan('main', [row('five_hour', T)])],
      stored: { main: { five_hour: { ahead: T, sent: null } } },
    });

    await list.show([plan('main', [row('five_hour', shown)])]);

    expect(list.saves).toEqual(saves);
  });

  // Breaks if the profile match is dropped, so every manager gets every profile's reset.
  it('reset_OtherProfile_SendsNothing', async () => {
    const list = startList({
      now: T - HOUR,
      plans: [
        plan('main', [row('five_hour', T)]),
        plan('work', [row('five_hour', T + 3 * HOUR)]),
      ],
      managers: {
        m: { profile: 'main', cards: [I3] },
        n: { profile: 'work', cards: [I7] },
      },
    });

    await list.reach(T);

    expect(list.sends.map(({ to }) => to)).toEqual([['m']]);
  });

  // Breaks if a snapshot showing the next resetsAt overwrites a passed one unhandled, a reset seen again while its read
  // is in flight sends again, or the timer is not re-armed.
  it('snapshot_LateTimer_HandlesThePassedResetOnce', async () => {
    const read = deferred<readonly Initiative[]>();
    const list = startList({
      now: T - HOUR,
      plans: [plan('main', [row('five_hour', T)])],
      cardsOf: () => read.promise,
    });
    list.setNow(T + 2 * HOUR);

    await list.show([plan('main', [row('five_hour', T + 5 * HOUR)])]);
    await list.show([plan('main', [row('five_hour', T + 5 * HOUR)])]);
    read.resolve([I3]);
    await flush();

    expect({ sent: list.sentResets(), armed: list.armedDelays() }).toEqual({
      sent: [T],
      armed: [3 * HOUR],
    });
  });

  // Breaks if a failed or slow fresh read sends nothing or goes unlogged, a later fresh read loses to the last one, a
  // manager with no earlier read gets other than the listed snapshot's cards, or a list goes out after dispose or to a
  // manager gone during the read.
  it.each<{
    case: string;
    // The second reset's read: fresh cards, a rejection, or one that never settles.
    second: readonly Initiative[] | 'reject' | 'hang';
    firstRead: boolean;
    listed?: readonly Initiative[];
    during?: (list: List) => void;
    sends: (readonly string[])[];
    lines: string[];
  }>([
    {
      case: 'a rejecting read after an earlier one',
      second: 'reject',
      firstRead: true,
      sends: [['managers/I3'], ['managers/I3']],
      lines: ['reset list: cards of m not read fresh: intake exited 1'],
    },
    {
      case: 'a read past 2 s after an earlier one',
      second: 'hang',
      firstRead: true,
      sends: [['managers/I3'], ['managers/I3']],
      lines: ['reset list: cards of m not read fresh: timed out'],
    },
    {
      case: 'a fresh read after an earlier one',
      second: [I7],
      firstRead: true,
      sends: [['managers/I3'], ['managers/I7']],
      lines: [],
    },
    {
      case: 'a rejecting read with no earlier one',
      second: 'reject',
      firstRead: false,
      sends: [],
      lines: [
        'reset list: cards of m not read fresh: intake exited 1',
        'reset list: cards of m not read fresh: intake exited 1',
      ],
    },
    {
      case: 'a rejecting read with no earlier one, the listed snapshot holding cards',
      second: 'reject',
      firstRead: false,
      listed: [I3, I5, I7],
      sends: [
        ['managers/I3', 'managers/I7'],
        ['managers/I3', 'managers/I7'],
      ],
      lines: [
        'reset list: cards of m not read fresh: intake exited 1',
        'reset list: cards of m not read fresh: intake exited 1',
      ],
    },
    {
      case: 'dispose during the read',
      second: [I7],
      firstRead: true,
      during: (list) => list.list.dispose(),
      sends: [['managers/I3']],
      lines: [],
    },
    {
      case: 'the manager gone during the read',
      second: [I7],
      firstRead: true,
      during: (list) => {
        delete list.managers.m;
      },
      sends: [['managers/I3']],
      lines: [],
    },
  ])('reset_FreshReadFails ($case)', async (testCase) => {
    const second = deferred<readonly Initiative[]>();
    let isFirstRead = true;
    const list = startList({
      now: T - HOUR,
      plans: [plan('main', [row('five_hour', T), row('seven_day', T + HOUR)])],
      listed: testCase.listed,
      cardsOf: () => {
        if (!isFirstRead) {
          return second.promise;
        }
        isFirstRead = false;
        return testCase.firstRead
          ? Promise.resolve([I3])
          : Promise.reject(new Error('intake exited 1'));
      },
    });
    await list.reach(T);

    await list.reach(T + HOUR);
    testCase.during?.(list);
    if (testCase.second === 'reject') {
      second.reject(new Error('intake exited 1'));
    } else if (testCase.second === 'hang') {
      list.timers.runAfter(2_000);
    } else {
      second.resolve(testCase.second);
    }
    await flush();

    expect({
      sends: list.sends.map(({ data }) =>
        data.kind === 'reset-list' ? data.cards : [],
      ),
      lines: list.lines.filter((line) => line.includes('not read fresh')),
    }).toEqual({ sends: testCase.sends, lines: testCase.lines });
  });

  // Breaks if a refusal is not logged with the manager's title, or a refused list is sent again.
  it.each<{ given: string; mailbox: Setup['mailbox']; line: string }>([
    {
      given: 'refused',
      mailbox: { refusal: 'Boss is closed' },
      line: 'reset list not sent to Boss: Boss is closed',
    },
    {
      given: 'rejected',
      mailbox: 'reject',
      line: 'reset list not sent to Boss: mailbox down',
    },
  ])('reset_SendRefused_LogsAndDoesNotRetry ($given)', async (testCase) => {
    const list = startList({
      now: T - HOUR,
      plans: [plan('main', [row('five_hour', T)])],
      mailbox: testCase.mailbox,
    });

    await list.reach(T);
    await list.show([plan('main', [row('five_hour', T)])]);

    expect({ sends: list.sends.length, lines: list.lines }).toEqual({
      sends: 1,
      lines: [testCase.line],
    });
  });

  // Breaks if rows resetting together send a list each, or rows resetting apart share one.
  it.each<{ given: string; second: number; sent: number[] }>([
    { given: 'TwoRowsSameTime_SendsOneList', second: T, sent: [T] },
    {
      given: 'TwoRowsDifferentTimes_SendsAListEach',
      second: T + HOUR,
      sent: [T, T + HOUR],
    },
  ])('reset_$given', async ({ second, sent }) => {
    const list = startList({
      now: T - HOUR,
      plans: [plan('main', [row('five_hour', T), row('seven_day', second)])],
    });

    await list.reach(T);
    await list.reach(T + HOUR);

    expect(list.sentResets()).toEqual(sent);
  });

  // Breaks if a stored row the snapshot no longer shows is forgotten, or handling it disarms the other row's timer.
  it('start_TwoRowsAppClosedAcrossTheNearerOne', async () => {
    const t1 = T - 2 * HOUR;
    const t2 = T + HOUR;
    const list = startList({
      now: T,
      plans: [plan('main', [row('a', null), row('b', t2)])],
      stored: {
        main: {
          a: { ahead: t1, sent: t1 - DAY },
          b: { ahead: t2, sent: null },
        },
      },
    });
    await flush();
    const atStart = { sent: list.sentResets(), saved: list.saves.at(-1) };

    await list.reach(t2);

    expect({ atStart, sent: list.sentResets() }).toEqual({
      atStart: {
        sent: [t1],
        saved: {
          main: { a: { ahead: t1, sent: t1 }, b: { ahead: t2, sent: null } },
        },
      },
      sent: [t1, t2],
    });
  });

  // Breaks if a plan with no usage or a row with no resetsAt is read as a reset or arms a timer.
  it.each<{ given: string; plans: readonly ProfilePlan[] }>([
    { given: 'a plan with no usage', plans: [plan('main', null)] },
    {
      given: 'a row with no resetsAt',
      plans: [plan('main', [row('five_hour', null)])],
    },
  ])('reset_SkippedRows ($given)', async ({ plans }) => {
    const list = startList({ now: T, plans });

    await list.reach(T + DAY);

    expect({ sends: list.sends, armed: list.armedDelays() }).toEqual({
      sends: [],
      armed: [],
    });
  });

  // Breaks if a rejected save stops the sends or goes unlogged.
  it('reset_SaveRejected_StillSends', async () => {
    const list = startList({
      now: T + HOUR,
      plans: [plan('main', [row('five_hour', T)])],
      saveRejects: true,
    });
    await flush();

    await list.show([plan('main', [row('five_hour', T)])]);

    expect({ sent: list.sentResets(), lines: list.lines.toSorted() }).toEqual({
      sent: [T],
      lines: [
        'reset list: 2 cards → Boss',
        'reset list: resets not saved: disk full',
      ],
    });
  });

  // Breaks if dispose leaves the timer armed or the snapshot listener live.
  it('dispose_ClearsTheTimer', async () => {
    const list = startList({
      now: T - HOUR,
      plans: [plan('main', [row('five_hour', T)])],
    });

    list.list.dispose();
    await list.reach(T);
    await list.show([plan('main', [row('five_hour', T)])]);

    expect({ sends: list.sends, armed: list.armedDelays() }).toEqual({
      sends: [],
      armed: [],
    });
  });
});

describe('resetListText', () => {
  const longText = '😀'.repeat(250);

  // Breaks if the label falls back wrongly, the cut counts UTF-16 units, or the time ignores now's day.
  it.each<{
    given: string;
    resetAt: number;
    now: number;
    cards: readonly Initiative[];
    lines: string[];
  }>([
    {
      given: 'title present, a reset on the day of now',
      resetAt: T,
      now: T + HOUR,
      cards: [I3],
      lines: [
        'Plan usage reset at 4:00 AM. These cards were parked until the reset:',
        '- managers/I3 Retro digest',
      ],
    },
    {
      given: 'title null, long text',
      resetAt: T,
      now: T,
      cards: [card('managers/I8', { title: null, text: longText })],
      lines: [
        'Plan usage reset at 4:00 AM. These cards were parked until the reset:',
        `- managers/I8 ${'😀'.repeat(199)}…`,
      ],
    },
    {
      given: 'a reset the day before now',
      resetAt: T - DAY,
      now: T,
      cards: [I7],
      lines: [
        'Plan usage reset at Dec 13, 4:00 AM. These cards were parked until the reset:',
        '- managers/I7 Docs sweep',
      ],
    },
  ])('$given', ({ resetAt, now, cards, lines }) => {
    expect(resetListText(resetAt, now, cards)).toBe(
      [
        ...lines,
        'Go over them with the user before starting any, unless the user said to start one as soon as tokens reset (managers/D44).',
      ].join('\n'),
    );
  });
});
