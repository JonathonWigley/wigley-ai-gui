import { describe, expect, it } from 'vitest';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import type { SessionInfo } from '../../sessions/contract';
import {
  type CardId,
  type HeldWaits,
  type Initiative,
  UNROUTED_WAITS,
} from '../contract';
import type { WaitsSource } from './card-wants';
import { createRouteGate, type RouteGateDeps } from './route-gate';

const ROW = 'row-m';
const SESSION = { id: ROW, info: {} as SessionInfo };
const STOP = { mode: 'stop' };
const NO_BLOCK = { remind: false };
const BLOCKED_1 = 'Stop blocked 1 of 2 by the route gate.';
const BLOCKED_2 = 'Stop blocked 2 of 2 by the route gate.';

const flush = () => new Promise<void>((settle) => setImmediate(settle));

function card(id: string, overrides: Partial<Initiative> = {}): Initiative {
  return {
    id: `managers/${id}`,
    text: 'fix the dock',
    title: null,
    state: 'captured',
    open: false,
    owner: null,
    waits: [],
    updated: '2026-12-14T10:00:00.000Z',
    rows: [],
    decisions: [],
    until: null,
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
    ...overrides,
  };
}

const I31 = card('I31');
const I31_UNROUTED = card('I31', { waits: [UNROUTED_WAITS], unrouted: true });
const I32 = card('I32', { text: 'move the dock' });

// The block line the gate writes for a captured card, as the manager reads it.
function lineFor(id: string, quote: string): string {
  return `The user's message managers/${id} is still captured: "${quote}". Route it before you end the turn: intake update managers ${id} --route <route> --title "<a few words>" (route answer when it asks for no work).`;
}

function block(...lines: string[]) {
  return { remind: true, text: lines.join('\n') };
}

function lastLineOf(reply: Record<string, unknown>): string | null {
  return typeof reply.text === 'string'
    ? (reply.text.split('\n').at(-1) ?? null)
    : null;
}

type SetWaits = [WaitsSource, CardId, HeldWaits | null];

const mark = (id: string): SetWaits => [
  'routeGate',
  `managers/${id}`,
  UNROUTED_WAITS,
];

// A route gate over a CardWants fake recording each `setWaits` call, its `routeGate` wants starting as `wanted`.
function routeGate(
  overrides: Partial<RouteGateDeps> = {},
  wanted: readonly CardId[] = [],
) {
  const calls: SetWaits[] = [];
  const waitedBy = new Set(wanted);
  const logs: string[] = [];
  let cards: readonly Initiative[] = [];
  let reads = 0;
  const { timers, runAfter } = fakeTimers();
  const gate = createRouteGate({
    isManager: (rowId) => rowId === ROW,
    settled: () => Promise.resolve(),
    cards: () => {
      reads += 1;
      return Promise.resolve(cards);
    },
    wants: {
      setWaits: (source, waitedCard, waits) => {
        calls.push([source, waitedCard, waits]);
        if (source === 'routeGate' && waits === null) {
          waitedBy.delete(waitedCard);
        } else if (source === 'routeGate') {
          waitedBy.add(waitedCard);
        }
      },
      cardsWaitedBy: (source) => (source === 'routeGate' ? [...waitedBy] : []),
    },
    timers,
    log: (line) => logs.push(line),
    ...overrides,
  });
  return {
    gate,
    calls,
    logs,
    runAfter,
    reads: () => reads,
    setCards: (next: readonly Initiative[]) => {
      cards = next;
    },
    stop: (request: unknown = STOP) => gate.handler(SESSION, request),
  };
}

describe('createRouteGate', () => {
  it('handler_BlocksTwiceThenMarksUnrouted', async () => {
    const route = routeGate();
    route.setCards([I31]);

    const replies = [
      await route.stop(),
      await route.stop(),
      await route.stop(),
    ];
    await flush();

    expect(replies.map(lastLineOf)).toEqual([BLOCKED_1, BLOCKED_2, null]);
    expect(replies[2]).toEqual(NO_BLOCK);
    expect(route.calls).toEqual([mark('I31')]);
  });

  // Breaks if a routed or already unrouted card blocks, if the line drops the
  // card's text or quotes it uncut, or if a non-manager or a non-stop request
  // is judged.
  it.each<{
    given: string;
    cards: Initiative[];
    isManager: boolean;
    request: unknown;
    reply: Record<string, unknown>;
    reads: number;
  }>([
    {
      given: 'nothing captured',
      cards: [card('I30', { state: 'routed', open: true })],
      isManager: true,
      request: STOP,
      reply: NO_BLOCK,
      reads: 1,
    },
    {
      given: 'one capture',
      cards: [I31],
      isManager: true,
      request: STOP,
      reply: block(lineFor('I31', 'fix the dock'), BLOCKED_1),
      reads: 1,
    },
    {
      given: 'a capture already unrouted',
      cards: [I31_UNROUTED],
      isManager: true,
      request: STOP,
      reply: NO_BLOCK,
      reads: 1,
    },
    {
      given: 'a long text',
      cards: [card('I31', { text: 'a'.repeat(200) })],
      isManager: true,
      request: STOP,
      reply: block(lineFor('I31', `${'a'.repeat(119)}…`), BLOCKED_1),
      reads: 1,
    },
    {
      given: 'not a manager',
      cards: [I31],
      isManager: false,
      request: STOP,
      reply: NO_BLOCK,
      reads: 0,
    },
    {
      given: 'not a stop',
      cards: [I31],
      isManager: true,
      request: { mode: 'edit' },
      reply: NO_BLOCK,
      reads: 0,
    },
  ])('handler_NamesWhatBlocks: $given', async (row) => {
    const route = routeGate({
      isManager: (rowId) => row.isManager && rowId === ROW,
    });
    route.setCards(row.cards);

    const reply = await route.stop(row.request);

    expect(reply).toEqual(row.reply);
    expect(route.reads()).toBe(row.reads);
  });

  it('handler_StreakRestartsAfterATurnEnds', async () => {
    const route = routeGate();
    route.setCards([I31]);
    await route.stop();
    await route.stop();

    route.gate.turnFinished(ROW);
    const reply = await route.stop();

    expect(lastLineOf(reply)).toBe(BLOCKED_1);
  });

  // Breaks if a routed or closed card keeps the mark, or a mark ends on a card the read leaves out, a card still
  // captured, or a card marked this stop.
  it.each<{
    given: string;
    wanted: CardId[];
    cards: Initiative[];
    stops: number;
    calls: SetWaits[];
  }>([
    {
      given: 'routed',
      wanted: ['managers/I31'],
      cards: [card('I31', { state: 'routed', open: true }), I32],
      stops: 1,
      calls: [['routeGate', 'managers/I31', null]],
    },
    {
      given: 'closed',
      wanted: ['managers/I31'],
      cards: [card('I31', { state: 'done' })],
      stops: 1,
      calls: [['routeGate', 'managers/I31', null]],
    },
    {
      given: 'a wanted card absent from the read',
      wanted: ['managers/I31'],
      cards: [card('I32', { state: 'routed', open: true })],
      stops: 1,
      calls: [],
    },
    {
      given: 'still captured',
      wanted: ['managers/I31'],
      cards: [I31_UNROUTED],
      stops: 1,
      calls: [],
    },
    {
      given: 'a card marked this stop',
      wanted: [],
      cards: [I31],
      stops: 3,
      calls: [mark('I31')],
    },
  ])(
    'handler_ClearsTheMarkOfARoutedCard ($given)',
    async ({ wanted, cards, stops, calls }) => {
      const route = routeGate({}, wanted);
      route.setCards(cards);

      for (let stop = 0; stop < stops; stop += 1) {
        await route.stop();
      }

      expect(route.calls).toEqual(calls);
    },
  );

  // Breaks if a read that hangs or fails blocks the stop, moves the streak,
  // changes a want, or if `cards` is read before `settled` resolves.
  it.each<{
    given: string;
    failing: Partial<RouteGateDeps>;
    log: string;
    readsWhileFailing: number;
  }>([
    {
      given: 'cards never settles',
      failing: { cards: () => new Promise<readonly Initiative[]>(() => {}) },
      log: 'route gate: cards of row-m not read: timed out',
      readsWhileFailing: 1,
    },
    {
      given: 'cards rejects',
      failing: { cards: () => Promise.reject(new Error('intake exited 1')) },
      log: 'route gate: cards of row-m not read: intake exited 1',
      readsWhileFailing: 1,
    },
    {
      given: 'settled never settles',
      failing: { settled: () => new Promise<void>(() => {}) },
      log: 'route gate: cards of row-m not read: timed out',
      readsWhileFailing: 0,
    },
  ])(
    'handler_ACardsReadThatTimesOutPasses: $given',
    async ({ failing, log, readsWhileFailing }) => {
      let failingNow = false;
      let reads = 0;
      const route = routeGate({
        settled: (rowId) =>
          failingNow && failing.settled !== undefined
            ? failing.settled(rowId)
            : Promise.resolve(),
        cards: (rowId) => {
          reads += 1;
          return failingNow && failing.cards !== undefined
            ? failing.cards(rowId)
            : Promise.resolve([I31]);
        },
      });
      await route.stop();

      failingNow = true;
      const readsBefore = reads;
      const failed = route.stop();
      await flush();
      route.runAfter(2_000);
      const failedReply = await failed;
      const readsDuringFailure = reads - readsBefore;
      failingNow = false;
      const next = await route.stop();

      expect(failedReply).toEqual(NO_BLOCK);
      expect(route.logs).toContain(log);
      expect(readsDuringFailure).toBe(readsWhileFailing);
      expect(route.calls).toEqual([]);
      expect(lastLineOf(next)).toBe(BLOCKED_2);
    },
  );

  it('handler_WaitsForPendingCaptures', async () => {
    const captures = deferred<void>();
    const route = routeGate({ settled: () => captures.promise });
    route.setCards([I31]);

    const replying = route.stop();
    await flush();
    const readsBeforeSettled = route.reads();
    captures.resolve();
    const reply = await replying;

    expect(readsBeforeSettled).toBe(0);
    expect(reply).toEqual(block(lineFor('I31', 'fix the dock'), BLOCKED_1));
    expect(route.reads()).toBe(1);
  });

  it('handler_MarksOnlyNamedCards', async () => {
    const route = routeGate();
    route.setCards([I31]);
    await route.stop();
    await route.stop();

    route.setCards([I31, I32]);
    const third = await route.stop();
    route.setCards([I31_UNROUTED, I32]);
    const fourth = await route.stop();

    expect(third).toEqual(NO_BLOCK);
    expect(route.calls).toEqual([mark('I31')]);
    expect(fourth).toEqual(block(lineFor('I32', 'move the dock'), BLOCKED_1));
  });

  // Breaks if a let-through or a forget leaves the streak counting.
  it.each<{
    given: string;
    steps: (readonly Initiative[] | 'forget')[];
    lastLine: string | null;
  }>([
    {
      given: 'a let-through, then a new capture',
      steps: [[I31], [I31], [I31], [I31_UNROUTED, I32]],
      lastLine: BLOCKED_1,
    },
    {
      given: 'two blocks, then a forget',
      steps: [[I31], [I31], 'forget', [I31]],
      lastLine: BLOCKED_1,
    },
  ])('handler_StreakRows: $given', async ({ steps, lastLine }) => {
    const route = routeGate();
    let reply: Record<string, unknown> = NO_BLOCK;
    for (const step of steps) {
      if (step === 'forget') {
        route.gate.forget(ROW);
      } else {
        route.setCards(step);
        reply = await route.stop();
      }
    }

    expect(lastLineOf(reply)).toBe(lastLine);
  });
});
