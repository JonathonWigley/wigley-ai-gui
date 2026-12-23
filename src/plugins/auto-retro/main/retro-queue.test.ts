import { describe, expect, it } from 'vitest';
import type { RetroTrigger } from '../../../contracts/contributions';
import type { SessionCloseReason } from '../../chat/contract';
import type { SessionTitles } from '../../sessions/contract';
import {
  commandPrefix,
  EMPTY_QUEUE,
  type ManagerRef,
  nextQueue,
  nextQueueStep,
  parseQueue,
  type QueueEvent,
  type QueueStep,
  type RetroItem,
  type RetroPolicy,
  type RetroQueue,
  retroCommandText,
  stretchRefusal,
} from './retro-queue';

// The wigley strategy's policy, picked, every row's unless it names its own.
const WIGLEY_POLICY: RetroPolicy = {
  prefixes: ['/wigley:retro auto '],
  on: ['close', 'clear'],
};

const EVERY_TRIGGER: RetroPolicy = {
  ...WIGLEY_POLICY,
  on: ['close', 'clear', 'managerCompaction', 'asked'],
};

const TITLES: SessionTitles = {
  user: 'Fix login',
  agent: null,
  firstMessage: 'hi',
};

const OTHER_TITLES: SessionTitles = {
  user: 'Other title',
  agent: null,
  firstMessage: 'hello',
};

const T1 = Date.UTC(2026, 11, 1, 9, 0, 0);
const T2 = T1 + 60_000;
const T3 = T1 + 120_000;
const T4 = T1 + 180_000;

const MANAGER: ManagerRef = { hostId: 'hm', title: 'Docs' };
const OTHER_MANAGER: ManagerRef = { hostId: 'hx', title: 'Ops' };

const A: RetroItem = { hostIds: ['a1'], profile: 'work', title: 'Alpha' };
const B: RetroItem = { hostIds: ['b0', 'b1'], profile: 'work', title: null };
const OLD_A: RetroItem = { ...A, profile: 'old' };

// The item an event on row `row-<host>` titled `Fix login` queues for `host`, up to `at`; an ask's item is marked
// asked.
function queuedItem(
  host: string,
  trigger: RetroTrigger = 'close',
  at = T1,
): RetroItem {
  return {
    hostIds: [host],
    profile: 'work',
    title: 'Fix login',
    rowId: `row-${host}`,
    trigger,
    until: new Date(at).toISOString(),
    ...(trigger === 'asked' ? { asked: true as const } : {}),
  };
}

function closed(
  hostSessionId: string,
  reason: SessionCloseReason = 'user',
  sent = true,
  titles: SessionTitles = TITLES,
  manager: ManagerRef | null = null,
): Extract<QueueEvent, { kind: 'closed' }> {
  return {
    kind: 'closed',
    sessionId: `row-${hostSessionId}`,
    hostSessionId,
    at: T1,
    manager,
    profile: 'work',
    titles,
    sent,
    reason,
  };
}

function cleared(
  oldHostSessionId: string,
  newHostSessionId: string,
  sent = true,
  titles: SessionTitles = TITLES,
): Extract<QueueEvent, { kind: 'cleared' }> {
  return {
    kind: 'cleared',
    sessionId: `row-${oldHostSessionId}`,
    oldHostSessionId,
    newHostSessionId,
    at: T1,
    profile: 'work',
    titles,
    sent,
  };
}

function carried(
  fromHostSessionId: string,
  toHostSessionId: string,
  fields: Partial<Extract<QueueEvent, { kind: 'carried' }>> = {},
): QueueEvent {
  return {
    kind: 'carried',
    sessionId: `row-${fromHostSessionId}`,
    fromHostSessionId,
    toHostSessionId,
    at: T1,
    profile: 'work',
    titles: TITLES,
    sent: true,
    isManager: false,
    ...fields,
  };
}

function compacted(
  hostSessionId: string,
  at: number,
  titles: SessionTitles = TITLES,
): Extract<QueueEvent, { kind: 'managerCompacted' }> {
  return {
    kind: 'managerCompacted',
    sessionId: `row-${hostSessionId}`,
    hostSessionId,
    at,
    profile: 'work',
    titles,
  };
}

function asked(
  hostSessionId: string,
  at: number,
  note: string,
  titles: SessionTitles = TITLES,
): QueueEvent {
  return {
    kind: 'asked',
    sessionId: `row-${hostSessionId}`,
    hostSessionId,
    at,
    note,
    profile: 'work',
    titles,
  };
}

function workerClosed(sessionId: string, manager: ManagerRef): QueueEvent {
  return { kind: 'workerClosed', sessionId, manager };
}

const RETRO_TITLES: SessionTitles = {
  user: 'Fix login',
  agent: null,
  firstMessage: '/wigley:retro auto h1',
};

const queueOf = (fields: Partial<RetroQueue>): RetroQueue => ({
  ...EMPTY_QUEUE,
  ...fields,
});

const SERVED = '2026-11-30T08:00:00.000Z';

const CLOSE_A: RetroItem = { ...queuedItem('ha'), profile: 'p' };
const ASKED_B: RetroItem = { ...queuedItem('hb', 'asked'), profile: 'p' };
const CLEAR_C: RetroItem = { ...queuedItem('hc', 'clear'), profile: 'q' };
const CLOSE_D: RetroItem = { ...queuedItem('hd'), profile: 'p' };

const batched = (item: RetroItem): RetroItem => ({ ...item, batched: true });

describe('nextQueue', () => {
  it.each<{
    case: string;
    start: RetroQueue;
    events: QueueEvent[];
    policy?: RetroPolicy;
    expected: RetroQueue;
  }>([
    {
      case: 'a user close that sent queues its host id',
      start: EMPTY_QUEUE,
      events: [closed('h1')],
      expected: queueOf({ queued: [queuedItem('h1')] }),
    },
    {
      case: 'a user close that sent nothing queues nothing',
      start: EMPTY_QUEUE,
      events: [closed('h1', 'user', false)],
      expected: EMPTY_QUEUE,
    },
    {
      case: 'a start-failed close queues nothing',
      start: EMPTY_QUEUE,
      events: [closed('h1', 'start-failed')],
      expected: EMPTY_QUEUE,
    },
    {
      case: 'a project-closed close queues nothing',
      start: EMPTY_QUEUE,
      events: [closed('h1', 'project-closed')],
      expected: EMPTY_QUEUE,
    },
    {
      case: 'a finished close queues nothing',
      start: EMPTY_QUEUE,
      events: [closed('h1', 'finished')],
      expected: EMPTY_QUEUE,
    },
    {
      case: "the title falls back to the agent's, else none",
      start: EMPTY_QUEUE,
      events: [
        closed('h1', 'user', true, {
          user: null,
          agent: 'Agent title',
          firstMessage: null,
        }),
        closed('h2', 'user', true, {
          user: null,
          agent: null,
          firstMessage: null,
        }),
      ],
      expected: queueOf({
        queued: [
          { ...queuedItem('h1'), title: 'Agent title' },
          { ...queuedItem('h2'), title: null },
        ],
      }),
    },
    {
      case: 'a clear that sent queues the id it ended',
      start: EMPTY_QUEUE,
      events: [cleared('h0', 'h1')],
      expected: queueOf({ queued: [queuedItem('h0', 'clear')] }),
    },
    {
      case: 'a clear that sent nothing queues nothing',
      start: EMPTY_QUEUE,
      events: [cleared('h0', 'h1', false)],
      expected: EMPTY_QUEUE,
    },
    {
      case: 'a clear of a retro row the queue lost queues nothing',
      start: EMPTY_QUEUE,
      events: [cleared('r0', 'r1', true, RETRO_TITLES)],
      expected: EMPTY_QUEUE,
    },
    {
      case: 'two clears and a close queue each conversation, oldest first',
      start: EMPTY_QUEUE,
      events: [cleared('h0', 'h1'), cleared('h1', 'h2'), closed('h2')],
      expected: queueOf({
        queued: [
          queuedItem('h0', 'clear'),
          queuedItem('h1', 'clear'),
          queuedItem('h2'),
        ],
      }),
    },
    {
      case: 'a close of a retro row queues nothing and frees the run',
      start: queueOf({
        running: { items: [A], hostSessionId: 'r1' },
        launched: ['r1'],
        served: SERVED,
      }),
      events: [closed('r1')],
      expected: queueOf({
        running: null,
        launched: [],
        queued: [],
        served: SERVED,
      }),
    },
    {
      case: 'a close of a retro row the queue lost queues nothing',
      start: EMPTY_QUEUE,
      events: [closed('r1', 'user', true, RETRO_TITLES)],
      expected: EMPTY_QUEUE,
    },
    {
      case: 'launching with the batch not due runs nothing, an asked item included',
      start: queueOf({
        queued: [ASKED_B, CLOSE_A, CLEAR_C, CLOSE_D],
        served: SERVED,
      }),
      events: [{ kind: 'launching', batch: 'waits' }],
      expected: queueOf({
        queued: [ASKED_B, CLOSE_A, CLEAR_C, CLOSE_D],
        served: SERVED,
      }),
    },
    {
      case: "a due batch marks every item batched and runs the head's profile, oldest first",
      start: queueOf({ queued: [CLOSE_A, CLEAR_C, CLOSE_D], served: SERVED }),
      events: [{ kind: 'launching', batch: 'due' }],
      expected: queueOf({
        running: {
          items: [batched(CLOSE_A), batched(CLOSE_D)],
          hostSessionId: null,
        },
        queued: [batched(CLEAR_C)],
        served: SERVED,
      }),
    },
    {
      case: 'a due batch runs an asked item with the rest of its profile, in order',
      start: queueOf({ queued: [CLOSE_A, ASKED_B, CLEAR_C] }),
      events: [{ kind: 'launching', batch: 'due' }],
      expected: queueOf({
        running: {
          items: [batched(CLOSE_A), batched(ASKED_B)],
          hostSessionId: null,
        },
        queued: [batched(CLEAR_C)],
      }),
    },
    {
      case: "once a batch's row closes, the next profile's batched items run with the batch no longer due",
      start: queueOf({ queued: [CLOSE_A, CLEAR_C, CLOSE_D], served: SERVED }),
      events: [
        { kind: 'launching', batch: 'due' },
        { kind: 'launched', hostSessionId: 'r1' },
        closed('r1'),
        { kind: 'launching', batch: 'waits' },
      ],
      expected: queueOf({
        running: { items: [batched(CLEAR_C)], hostSessionId: null },
        served: SERVED,
      }),
    },
    {
      case: 'an item queued after the batch launched waits for the next due batch',
      start: queueOf({ queued: [CLOSE_A], served: SERVED }),
      events: [
        { kind: 'launching', batch: 'due' },
        { kind: 'launched', hostSessionId: 'r1' },
        closed('hd'),
        closed('r1'),
        { kind: 'launching', batch: 'waits' },
      ],
      expected: queueOf({ queued: [queuedItem('hd')], served: SERVED }),
    },
    {
      case: 'a held batch runs nothing, a batched item included',
      start: queueOf({ queued: [batched(CLEAR_C)], served: SERVED }),
      events: [{ kind: 'launching', batch: 'held' }],
      expected: queueOf({ queued: [batched(CLEAR_C)], served: SERVED }),
    },
    {
      case: "an earlier build's trigger-less item batches as a close",
      start: queueOf({ queued: [A, queuedItem('h1')] }),
      events: [{ kind: 'launching', batch: 'due' }],
      expected: queueOf({
        running: {
          items: [batched(A), batched(queuedItem('h1'))],
          hostSessionId: null,
        },
      }),
    },
    {
      case: 'launching while one runs changes nothing',
      start: queueOf({
        running: { items: [A], hostSessionId: 'r1' },
        launched: ['r1'],
        queued: [ASKED_B],
        served: SERVED,
      }),
      events: [{ kind: 'launching', batch: 'due' }],
      expected: queueOf({
        running: { items: [A], hostSessionId: 'r1' },
        launched: ['r1'],
        queued: [ASKED_B],
        served: SERVED,
      }),
    },
    {
      case: "launched records the row's host id",
      start: queueOf({
        running: { items: [A], hostSessionId: null },
        served: SERVED,
      }),
      events: [{ kind: 'launched', hostSessionId: 'r1' }],
      expected: queueOf({
        running: { items: [A], hostSessionId: 'r1' },
        launched: ['r1'],
        served: SERVED,
      }),
    },
    {
      case: 'served stores its at as ISO text',
      start: queueOf({ queued: [CLOSE_A] }),
      events: [{ kind: 'served', at: T1 }],
      expected: queueOf({
        queued: [CLOSE_A],
        served: '2026-12-01T09:00:00.000Z',
      }),
    },
    {
      case: 'a failed launch frees the run and keeps the rest',
      start: queueOf({
        running: { items: [A], hostSessionId: null },
        queued: [B],
      }),
      events: [{ kind: 'launchFailed' }],
      expected: queueOf({ running: null, queued: [B] }),
    },
    {
      case: 'a re-closed row queues again',
      start: EMPTY_QUEUE,
      events: [closed('h1'), closed('h1')],
      expected: queueOf({ queued: [queuedItem('h1'), queuedItem('h1')] }),
    },
    {
      case: 'a cleared retro row keeps its run and queues nothing',
      start: queueOf({
        running: { items: [A], hostSessionId: 'r1' },
        launched: ['r1'],
        queued: [B],
      }),
      events: [cleared('r1', 'r2')],
      expected: queueOf({
        running: { items: [A], hostSessionId: 'r2' },
        launched: ['r2'],
        queued: [B],
      }),
    },
    {
      case: "a worker's carried conversation that sent queues the id it ended",
      start: EMPTY_QUEUE,
      events: [carried('h0', 'h1', { at: T2 })],
      policy: EVERY_TRIGGER,
      expected: queueOf({ queued: [queuedItem('h0', 'clear', T2)] }),
    },
    {
      case: "a worker's carried conversation that sent nothing queues nothing",
      start: EMPTY_QUEUE,
      events: [carried('h0', 'h1', { sent: false })],
      policy: EVERY_TRIGGER,
      expected: EMPTY_QUEUE,
    },
    {
      case: "a manager's carried conversation queues a stretch to its at",
      start: EMPTY_QUEUE,
      events: [carried('hm', 'hm2', { isManager: true, sent: false, at: T2 })],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        queued: [queuedItem('hm', 'managerCompaction', T2)],
      }),
    },
    {
      case: "a manager's carried conversation merges into its queued stretch",
      start: queueOf({
        queued: [queuedItem('hm', 'managerCompaction', T1)],
      }),
      events: [carried('hm', 'hm2', { isManager: true, at: T2 })],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        queued: [queuedItem('hm', 'managerCompaction', T2)],
      }),
    },
    {
      case: 'a carried retro row keeps its run and queues nothing, a manager included',
      start: queueOf({
        running: { items: [A], hostSessionId: 'r1' },
        launched: ['r1'],
        queued: [B],
      }),
      events: [carried('r1', 'r2', { isManager: true })],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        running: { items: [A], hostSessionId: 'r2' },
        launched: ['r2'],
        queued: [B],
      }),
    },
    {
      case: 'a carry of a row opening with a retro command queues nothing',
      start: EMPTY_QUEUE,
      events: [carried('r0', 'r1', { titles: RETRO_TITLES })],
      policy: EVERY_TRIGGER,
      expected: EMPTY_QUEUE,
    },
    {
      case: "a start returns every item of a launch the quit cut short to the queue's head, in order",
      start: queueOf({
        running: { items: [CLOSE_A, CLOSE_D], hostSessionId: null },
        queued: [CLEAR_C],
        served: SERVED,
      }),
      events: [{ kind: 'started', profiles: ['p', 'q'] }],
      expected: queueOf({
        running: null,
        queued: [CLOSE_A, CLOSE_D, CLEAR_C],
        served: SERVED,
      }),
    },
    {
      case: 'a start drops a run whose profile is gone',
      start: queueOf({
        running: { items: [OLD_A], hostSessionId: 'r1' },
        launched: ['r1'],
      }),
      events: [{ kind: 'started', profiles: ['work'] }],
      expected: queueOf({ running: null, launched: [] }),
    },
    {
      case: 'a start keeps a run whose profile is there',
      start: queueOf({
        running: { items: [OLD_A], hostSessionId: 'r1' },
        launched: ['r1'],
      }),
      events: [{ kind: 'started', profiles: ['old', 'work'] }],
      expected: queueOf({
        running: { items: [OLD_A], hostSessionId: 'r1' },
        launched: ['r1'],
      }),
    },
    {
      case: 'a missed restore frees the run',
      start: queueOf({
        running: { items: [A], hostSessionId: 'r1' },
        launched: ['r1'],
        queued: [B],
      }),
      events: [{ kind: 'restoreMissed' }],
      expected: queueOf({ running: null, launched: [], queued: [B] }),
    },
    {
      case: 'close_OnLacksClose_QueuesNothing',
      start: EMPTY_QUEUE,
      events: [closed('h1')],
      policy: { ...WIGLEY_POLICY, on: ['clear'] },
      expected: EMPTY_QUEUE,
    },
    {
      case: 'clear_OnLacksClear_QueuesNothing',
      start: EMPTY_QUEUE,
      events: [cleared('h0', 'h1')],
      policy: { ...WIGLEY_POLICY, on: ['close'] },
      expected: EMPTY_QUEUE,
    },
    {
      case: 'close_EmptyOn_StillDropsTheLaunchedHost',
      start: queueOf({
        running: { items: [A], hostSessionId: 'r1' },
        launched: ['r1'],
        queued: [B],
      }),
      events: [closed('r1')],
      policy: { ...WIGLEY_POLICY, on: [] },
      expected: queueOf({ running: null, launched: [], queued: [B] }),
    },
    {
      case: 'close_RowOpensWithASecondStrategysPrefix_QueuesNothing',
      start: EMPTY_QUEUE,
      events: [
        closed('h9', 'user', true, { ...TITLES, firstMessage: '/b:retro h9' }),
      ],
      policy: { prefixes: ['/a:retro ', '/b:retro '], on: ['close', 'clear'] },
      expected: EMPTY_QUEUE,
    },
    {
      case: 'a manager compaction queues a stretch to its at',
      start: EMPTY_QUEUE,
      events: [compacted('hm', T1)],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        queued: [queuedItem('hm', 'managerCompaction', T1)],
      }),
    },
    {
      case: 'a second compaction of a queued host moves until and adds no item',
      start: EMPTY_QUEUE,
      events: [compacted('hm', T1), compacted('hm', T2)],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        queued: [queuedItem('hm', 'managerCompaction', T2)],
      }),
    },
    {
      case: 'an earlier compaction never moves until back',
      start: EMPTY_QUEUE,
      events: [compacted('hm', T2), compacted('hm', T1)],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        queued: [queuedItem('hm', 'managerCompaction', T2)],
      }),
    },
    {
      case: 'an asked retro of a queued stretch takes trigger asked and its note',
      start: EMPTY_QUEUE,
      events: [compacted('hm', T1), asked('hm', T3, 'stop guessing')],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        queued: [{ ...queuedItem('hm', 'asked', T3), note: 'stop guessing' }],
      }),
    },
    {
      case: "two asked retros join their notes with '; '",
      start: EMPTY_QUEUE,
      events: [asked('hm', T1, 'a'), asked('hm', T2, 'b')],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        queued: [{ ...queuedItem('hm', 'asked', T2), note: 'a; b' }],
      }),
    },
    {
      case: 'an asked retro, then a compaction, keeps trigger asked',
      start: EMPTY_QUEUE,
      events: [asked('hm', T1, 'a'), compacted('hm', T2)],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        queued: [{ ...queuedItem('hm', 'asked', T2), note: 'a' }],
      }),
    },
    {
      case: 'rowId, profile and title stay as queued on a merge and on a takeover',
      start: EMPTY_QUEUE,
      events: [
        compacted('hm', T1),
        {
          ...compacted('hm', T2, OTHER_TITLES),
          sessionId: 'row-other',
          profile: 'home',
        },
        {
          ...closed('hm', 'user', true, OTHER_TITLES),
          sessionId: 'row-other',
          profile: 'home',
          at: T3,
        },
      ],
      policy: EVERY_TRIGGER,
      expected: queueOf({ queued: [queuedItem('hm', 'close', T3)] }),
    },
    {
      case: 'a stretch of the running host queues its own item',
      start: queueOf({
        running: {
          items: [queuedItem('hm', 'managerCompaction', T1)],
          hostSessionId: 'r1',
        },
        launched: ['r1'],
      }),
      events: [compacted('hm', T2)],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        running: {
          items: [queuedItem('hm', 'managerCompaction', T1)],
          hostSessionId: 'r1',
        },
        launched: ['r1'],
        queued: [queuedItem('hm', 'managerCompaction', T2)],
      }),
    },
    {
      case: 'a stretch after a queued close of the host queues its own item',
      start: queueOf({ queued: [queuedItem('hm', 'close', T1)] }),
      events: [compacted('hm', T2)],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        queued: [
          queuedItem('hm', 'close', T1),
          queuedItem('hm', 'managerCompaction', T2),
        ],
      }),
    },
    {
      case: 'a close of a host with a queued ask makes it a close item, keeping the note and the asked mark',
      start: EMPTY_QUEUE,
      events: [
        asked('hm', T1, 'a'),
        { ...closed('hm', 'user', true, TITLES, MANAGER), at: T4 },
      ],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        queued: [
          {
            ...queuedItem('hm', 'close', T4),
            note: 'a',
            manager: MANAGER,
            asked: true,
          },
        ],
      }),
    },
    {
      case: 'a clear of a host with a queued stretch makes it a clear item',
      start: EMPTY_QUEUE,
      events: [compacted('hm', T1), { ...cleared('hm', 'hm2'), at: T4 }],
      policy: EVERY_TRIGGER,
      expected: queueOf({ queued: [queuedItem('hm', 'clear', T4)] }),
    },
    {
      case: 'a compaction, then an ask, then a clear keeps the asked mark',
      start: EMPTY_QUEUE,
      events: [
        compacted('hm', T1),
        asked('hm', T2, 'a'),
        { ...cleared('hm', 'hm2'), at: T4 },
      ],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        queued: [{ ...queuedItem('hm', 'clear', T4), note: 'a', asked: true }],
      }),
    },
    {
      case: 'a close of a host whose stretch is running queues its own item',
      start: queueOf({
        running: {
          items: [queuedItem('hm', 'asked', T1)],
          hostSessionId: 'r1',
        },
        launched: ['r1'],
      }),
      events: [{ ...closed('hm'), at: T2 }],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        running: {
          items: [queuedItem('hm', 'asked', T1)],
          hostSessionId: 'r1',
        },
        launched: ['r1'],
        queued: [queuedItem('hm', 'close', T2)],
      }),
    },
    {
      case: 'a compaction with on lacking managerCompaction queues nothing',
      start: EMPTY_QUEUE,
      events: [compacted('hm', T1)],
      policy: { ...WIGLEY_POLICY, on: ['close', 'clear', 'asked'] },
      expected: EMPTY_QUEUE,
    },
    {
      case: 'an asked retro with on lacking asked queues nothing',
      start: EMPTY_QUEUE,
      events: [asked('hm', T1, 'a')],
      policy: { ...WIGLEY_POLICY, on: ['close', 'clear', 'managerCompaction'] },
      expected: EMPTY_QUEUE,
    },
    {
      case: 'a stretch of a launched host queues nothing',
      start: queueOf({
        running: { items: [A], hostSessionId: 'r1' },
        launched: ['r1'],
      }),
      events: [compacted('r1', T1), asked('r1', T2, 'a')],
      policy: EVERY_TRIGGER,
      expected: queueOf({
        running: { items: [A], hostSessionId: 'r1' },
        launched: ['r1'],
      }),
    },
    {
      case: 'a stretch of a row opening with a retro command queues nothing',
      start: EMPTY_QUEUE,
      events: [
        compacted('r1', T1, RETRO_TITLES),
        asked('r1', T2, 'a', RETRO_TITLES),
      ],
      policy: EVERY_TRIGGER,
      expected: EMPTY_QUEUE,
    },
    {
      case: 'a close carrying its manager queues it',
      start: EMPTY_QUEUE,
      events: [closed('w', 'user', true, TITLES, MANAGER)],
      expected: queueOf({
        queued: [{ ...queuedItem('w'), manager: MANAGER }],
      }),
    },
    {
      case: 'workerClosed after the close joins the manager',
      start: EMPTY_QUEUE,
      events: [closed('w'), workerClosed('row-w', MANAGER)],
      expected: queueOf({
        queued: [{ ...queuedItem('w'), manager: MANAGER }],
      }),
    },
    {
      case: 'workerClosed with the item running changes nothing',
      start: queueOf({
        running: { items: [queuedItem('w')], hostSessionId: 'r1' },
        launched: ['r1'],
      }),
      events: [workerClosed('row-w', MANAGER)],
      expected: queueOf({
        running: { items: [queuedItem('w')], hostSessionId: 'r1' },
        launched: ['r1'],
      }),
    },
    {
      case: 'workerClosed for an item with a manager changes nothing',
      start: queueOf({
        queued: [{ ...queuedItem('w'), manager: OTHER_MANAGER }],
      }),
      events: [workerClosed('row-w', MANAGER)],
      expected: queueOf({
        queued: [{ ...queuedItem('w'), manager: OTHER_MANAGER }],
      }),
    },
  ])(
    'nextQueue_AppliesEachRule: $case',
    ({ start, events, policy = WIGLEY_POLICY, expected }) => {
      const startCopy = structuredClone(start);

      const result = events.reduce(
        (queue, event) => nextQueue(queue, event, policy),
        start,
      );

      expect(result).toEqual(expected);
      expect(start).toEqual(startCopy);
    },
  );

  // Breaks: the log naming the wrong item, or a merge read as a new item.
  it.each<{
    case: string;
    start: RetroQueue;
    event: QueueEvent;
    expected: QueueStep['added'];
  }>([
    {
      case: 'a close queues a new item',
      start: queueOf({ queued: [A] }),
      event: closed('h1'),
      expected: { kind: 'queued', item: queuedItem('h1') },
    },
    {
      case: 'an ask merges into the queued stretch behind another item',
      start: queueOf({
        queued: [A, queuedItem('m', 'managerCompaction', T1)],
      }),
      event: asked('m', T2, 'run the tests'),
      expected: {
        kind: 'merged',
        item: {
          ...queuedItem('m', 'asked', T2),
          note: 'run the tests',
        },
      },
    },
    {
      case: 'a launch adds none',
      start: queueOf({ queued: [A] }),
      event: { kind: 'launching', batch: 'due' },
      expected: null,
    },
    {
      case: 'a close the policy refuses adds none',
      start: EMPTY_QUEUE,
      event: closed('h1', 'user', false),
      expected: null,
    },
  ])(
    'nextQueueStep_ReportsWhatItAdded: $case',
    ({ start, event, expected }) => {
      expect(nextQueueStep(start, event, EVERY_TRIGGER).added).toEqual(
        expected,
      );
    },
  );

  // Breaks: `retroNow` and the queue disagreeing on which stretch queues.
  it.each<{
    case: string;
    queue: RetroQueue;
    policy: RetroPolicy;
    trigger: RetroTrigger;
    titles: SessionTitles;
    expected: string | null;
  }>([
    {
      case: 'a policy whose on holds the trigger queues it',
      queue: EMPTY_QUEUE,
      policy: EVERY_TRIGGER,
      trigger: 'asked',
      titles: TITLES,
      expected: null,
    },
    {
      case: 'a policy whose on lacks asked',
      queue: EMPTY_QUEUE,
      policy: WIGLEY_POLICY,
      trigger: 'asked',
      titles: TITLES,
      expected: 'the picked retro strategy does not queue asked retros',
    },
    {
      case: 'a launched retro host',
      queue: queueOf({ launched: ['m'] }),
      policy: EVERY_TRIGGER,
      trigger: 'managerCompaction',
      titles: TITLES,
      expected: 'a retro session asks for no retro',
    },
    {
      case: 'a row whose first message is a retro command',
      queue: EMPTY_QUEUE,
      policy: EVERY_TRIGGER,
      trigger: 'asked',
      titles: RETRO_TITLES,
      expected: 'a retro session asks for no retro',
    },
  ])(
    'stretchRefusal_ReadsWhyAStretchQueuesNone: $case',
    ({ queue, policy, trigger, titles, expected }) => {
      expect(stretchRefusal(queue, policy, trigger, 'm', titles)).toBe(
        expected,
      );
    },
  );
});

describe('nextQueue removed', () => {
  const removed = (
    queue: RetroQueue,
    ...entries: { hostId: string; until: string | null }[]
  ) => nextQueue(queue, { kind: 'removed', entries }, WIGLEY_POLICY);

  const isoOf = (at: number) => new Date(at).toISOString();

  it('removed_HostAndExactUntil_DropsOnlyThatItem', () => {
    const later = queuedItem('ha', 'clear', T2);
    const queue = queueOf({ queued: [CLOSE_A, later, CLOSE_D] });

    expect(removed(queue, { hostId: 'ha', until: isoOf(T1) }).queued).toEqual([
      later,
      CLOSE_D,
    ]);
  });

  it('removed_AnyOfTheItemsHostsWithNullUntil_DropsAnItemWithNoUntil', () => {
    const queue = queueOf({ queued: [A, B, CLOSE_D] });

    expect(removed(queue, { hostId: 'b1', until: null }).queued).toEqual([
      A,
      CLOSE_D,
    ]);
  });

  it.each([
    { case: 'a newer until', hostId: 'ha', until: isoOf(T1 - 60_000) },
    { case: 'a null until for a ranged item', hostId: 'ha', until: null },
    { case: 'another host', hostId: 'hz', until: isoOf(T1) },
  ])('removed_NotQueuedAsNamed_Stays: $case', ({ hostId, until }) => {
    const queue = queueOf({ queued: [CLOSE_A] });

    expect(removed(queue, { hostId, until }).queued).toEqual([CLOSE_A]);
  });

  it('removed_NamedRunningItem_LeavesRunningLaunchedAndServed', () => {
    const queue = queueOf({
      queued: [CLOSE_D],
      running: { items: [CLOSE_A], hostSessionId: 'retro-1' },
      launched: ['retro-1'],
      served: SERVED,
    });

    expect(
      removed(
        queue,
        { hostId: 'ha', until: isoOf(T1) },
        { hostId: 'retro-1', until: null },
        { hostId: 'hd', until: isoOf(T1) },
      ),
    ).toEqual({ ...queue, queued: [] });
  });
});

describe('retro command', () => {
  it('commandPrefix_WigleyCommand_IsTheUntrimmedTextBeforeSessions', () => {
    expect(commandPrefix('/wigley:retro auto {sessions}')).toBe(
      '/wigley:retro auto ',
    );
  });

  it.each<{
    command: string;
    hostIds: string[];
    requestPath: string | null;
    expected: string;
  }>([
    {
      command: '/wigley:retro auto {sessions}',
      hostIds: ['h1', 'h2'],
      requestPath: null,
      expected: '/wigley:retro auto h1 h2',
    },
    {
      command: '/acme:retro {sessions} --quiet',
      hostIds: ['h1'],
      requestPath: '/a/r.json',
      expected: '/acme:retro h1 --quiet',
    },
    {
      command: '/wigley:retro auto {sessions} --request {request}',
      hostIds: ['h1'],
      requestPath: '/a b/r.json',
      expected: '/wigley:retro auto h1 --request "/a b/r.json"',
    },
  ])(
    'retroCommandText_PutsTheHostIdsInPlaceOfSessions: $command',
    ({ command, hostIds, requestPath, expected }) => {
      expect(retroCommandText(command, hostIds, requestPath)).toBe(expected);
    },
  );

  it('retroCommandText_RequestWithNoPath_Throws', () => {
    expect(() =>
      retroCommandText('/acme:retro {sessions} {request}', ['h1'], null),
    ).toThrow('retro command holds {request} but no request file was written');
  });
});

describe('parseQueue', () => {
  const FULL: RetroQueue = {
    queued: [A, B],
    running: { items: [OLD_A], hostSessionId: 'r1' },
    launched: ['r1', 'r0'],
    served: SERVED,
  };
  const { launched: _launched, ...withoutLaunched } = FULL;
  const EVERY_FIELD: RetroItem = {
    ...queuedItem('w', 'asked', T2),
    note: 'stop guessing',
    manager: MANAGER,
    batched: true,
  };

  it.each([
    { case: 'not json', text: '{' },
    { case: 'an array', text: '[]' },
    { case: 'no launched', text: JSON.stringify(withoutLaunched) },
    {
      case: 'an item with no hostIds',
      text: JSON.stringify({
        ...FULL,
        queued: [{ profile: 'work', title: null }],
      }),
    },
    {
      case: 'an item with an unknown trigger',
      text: JSON.stringify({
        ...FULL,
        queued: [{ ...queuedItem('w'), trigger: 'quit' }],
      }),
    },
    {
      case: 'an item whose manager has no hostId',
      text: JSON.stringify({
        ...FULL,
        queued: [{ ...queuedItem('w'), manager: { title: 'Docs' } }],
      }),
    },
    {
      case: 'an item whose until is a number',
      text: JSON.stringify({
        ...FULL,
        queued: [{ ...queuedItem('w'), until: T1 }],
      }),
    },
    {
      case: 'an item whose batched is false',
      text: JSON.stringify({
        ...FULL,
        queued: [{ ...queuedItem('w'), batched: false }],
      }),
    },
    {
      case: 'a running entry with no items',
      text: JSON.stringify({
        ...FULL,
        running: { items: [], hostSessionId: 'r1' },
      }),
    },
    {
      case: 'a served that is a number',
      text: JSON.stringify({ ...FULL, served: T1 }),
    },
  ])('parseQueue_BadText_Throws: $case', ({ text }) => {
    expect(() => parseQueue(text)).toThrow('queue.json is not a queue');
  });

  it.each<{ case: string; text: string; expected: RetroQueue }>([
    {
      case: "the installed build's items",
      text: JSON.stringify(FULL),
      expected: FULL,
    },
    {
      case: 'the old shape with a cleared map',
      text: JSON.stringify({ ...FULL, cleared: { h2: ['h0', 'h1'] } }),
      expected: FULL,
    },
    {
      case: 'an item with every new field',
      text: JSON.stringify({
        ...FULL,
        queued: [EVERY_FIELD],
        running: { items: [EVERY_FIELD], hostSessionId: 'r1' },
      }),
      expected: {
        ...FULL,
        queued: [EVERY_FIELD],
        running: { items: [EVERY_FIELD], hostSessionId: 'r1' },
      },
    },
    {
      case: 'an empty queue as saved, served null',
      text: JSON.stringify(EMPTY_QUEUE),
      expected: EMPTY_QUEUE,
    },
    {
      case: "an earlier build's running item and no served",
      text: JSON.stringify({
        queued: [A],
        running: { item: OLD_A, hostSessionId: 'r1' },
        launched: ['r1'],
      }),
      expected: {
        queued: [A],
        running: { items: [OLD_A], hostSessionId: 'r1' },
        launched: ['r1'],
        served: null,
      },
    },
    {
      case: 'a running entry with both items and item reads items',
      text: JSON.stringify({
        ...FULL,
        running: { items: [A], item: OLD_A, hostSessionId: 'r1' },
      }),
      expected: { ...FULL, running: { items: [A], hostSessionId: 'r1' } },
    },
  ])('parseQueue_GoodText_ReturnsTheQueue: $case', ({ text, expected }) => {
    expect(parseQueue(text)).toEqual(expected);
  });
});
