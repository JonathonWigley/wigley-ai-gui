import { describe, expect, it } from 'vitest';
import type { KeyedSlotReader } from '../../../contracts/state';
import type { RiskyRun } from '../../agent-commands/contract';
import type { ChatSessionInfo } from '../../chat/contract';
import type { HeldRound } from '../../forms/contract';
import type { ManagersState } from '../contract';
import { closeExemption } from './close-exemption';

// Manager `row-m` with worker `row-w`, manager `row-m2` with worker `row-w2`.
const STATE: ManagersState = {
  managers: {
    'row-m': { answersForms: false, workerRules: '' },
    'row-m2': { answersForms: false, workerRules: '' },
  },
  workers: { 'row-w': 'row-m', 'row-w2': 'row-m2' },
};

const TITLES: Record<string, string> = {
  'row-m': 'Boss',
  'row-w': 'Docs audit',
};

// `row-w` running, at the end of its turn, with nothing left in its process.
const IDLE: ChatSessionInfo = {
  running: true,
  activity: 'idle',
  background: 0,
  compaction: null,
} as ChatSessionInfo;

// The manager's main agent closing its own worker.
const BASE_RUN: RiskyRun = {
  command: 'sessions.closeSession',
  plugin: 'sessions',
  callerSessionId: 'row-m',
  callerIsMainAgent: true,
  targetSessionId: 'row-w',
  arg: undefined,
};

const REASON = 'manager "Boss" closes its idle worker "Docs audit"';

function keyedReader<V>(values: Record<string, V>): KeyedSlotReader<V> {
  return {
    get: (key) => values[key],
    all: () => new Map(Object.entries(values)),
    on: () => ({ dispose: () => undefined }),
  };
}

describe('closeExemption', () => {
  // Breaks if any one condition is dropped: the close command, its plugin, the main agent, the target, the caller's
  // own worker, chat holding the worker's row, the worker's idleness, a held round or a close guard's refusal.
  it.each<{
    given: string;
    run?: Partial<RiskyRun>;
    // `row-w`'s `chat.session` over `IDLE`; null for no entry.
    worker?: Partial<ChatSessionInfo> | null;
    heldRound?: true;
    refusal?: string;
    reason: string | null;
  }>([
    { given: "the manager's main agent on its idle worker", reason: REASON },
    {
      given: 'a resting worker',
      worker: { running: false, activity: 'idle' },
      reason: REASON,
    },
    {
      given: 'another sessions command',
      run: { command: 'sessions.renameSession' },
      reason: null,
    },
    {
      given: 'the same command id of another plugin',
      run: { plugin: 'docs' },
      reason: null,
    },
    {
      given: 'a subagent of the manager',
      run: { callerIsMainAgent: false },
      reason: null,
    },
    { given: 'no target', run: { targetSessionId: null }, reason: null },
    {
      given: 'another manager',
      run: { callerSessionId: 'row-m2' },
      reason: null,
    },
    {
      given: "another manager's worker",
      run: { targetSessionId: 'row-w2' },
      reason: null,
    },
    {
      given: 'a caller that is no manager',
      run: { callerSessionId: 'row-w' },
      reason: null,
    },
    { given: 'a worker chat does not hold', worker: null, reason: null },
    {
      given: 'a working worker',
      worker: { activity: 'working' },
      reason: null,
    },
    {
      given: 'a waiting worker',
      worker: { activity: 'waiting' },
      reason: null,
    },
    {
      given: 'a worker with a background task',
      worker: { background: 1 },
      reason: null,
    },
    {
      given: 'a compacting worker',
      worker: {
        compaction: { startedAt: 1 } as ChatSessionInfo['compaction'],
      },
      reason: null,
    },
    { given: 'a round held under the worker', heldRound: true, reason: null },
    {
      given: "a close guard's refusal",
      refusal: 'Docs audit shows a form',
      reason: null,
    },
  ])(
    'closeExemption_Conditions: $given',
    ({ run, worker, heldRound, refusal, reason }) => {
      const sessions: Record<string, ChatSessionInfo> = { 'row-w2': IDLE };
      if (worker !== null) {
        sessions['row-w'] = { ...IDLE, ...worker };
      }
      const held: Record<string, readonly HeldRound[]> =
        heldRound === true
          ? {
              'row-w': [
                { roundId: 'round-1', presentIn: 'row-m', stop: 'before-user' },
              ],
            }
          : {};
      const exemption = closeExemption({
        state: () => STATE,
        chatSessions: keyedReader(sessions),
        held: keyedReader(held),
        sessions: {
          closeRefusal: (sessionId) =>
            sessionId === 'row-w' ? (refusal ?? null) : null,
        },
        title: (rowId) => TITLES[rowId] ?? rowId,
      });

      expect(exemption({ ...BASE_RUN, ...run })).toBe(reason);
    },
  );
});
