import { describe, expect, it } from 'vitest';
import type { KeyedSlotReader } from '../../../contracts/state';
import type { RiskyRun } from '../../agent-commands/contract';
import type { ChatSessionInfo } from '../../chat/contract';
import type { HeldRound } from '../../forms/contract';
import type { ManagersState } from '../contract';
import { closeExemption } from './close-exemption';

// Manager `row-m` with worker `row-w`.
const STATE: ManagersState = {
  managers: { 'row-m': { answersForms: false, workerRules: '' } },
  workers: { 'row-w': 'row-m' },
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
  // Breaks if any one condition is dropped: the close command, its plugin, the caller's own worker (its rows are
  // `ownWorkerTarget`'s), chat holding the worker's row, the worker's idleness or a resting worker counted idle, or an
  // open form (its rows are `ownsOpenForm`'s).
  it.each<{
    given: string;
    run?: Partial<RiskyRun>;
    // `row-w`'s `chat.session` over `IDLE`; null for no entry.
    worker?: Partial<ChatSessionInfo> | null;
    heldRound?: true;
    reason: string | null;
  }>([
    { given: "the manager's main agent on its idle worker", reason: REASON },
    {
      given: 'a resting worker',
      worker: { running: false, activity: 'working', background: 1 },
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
  ])(
    'closeExemption_Conditions: $given',
    ({ run, worker, heldRound, reason }) => {
      const sessions: Record<string, ChatSessionInfo> = {};
      if (worker !== null) {
        sessions['row-w'] = { ...IDLE, ...worker };
      }
      const held: Record<string, readonly HeldRound[]> =
        heldRound === true
          ? {
              'row-w': [
                {
                  roundId: 'round-1',
                  presentIn: 'row-m',
                  stop: 'before-user',
                  heading: 'Pick a name',
                  handedOffTurn: null,
                },
              ],
            }
          : {};
      const exemption = closeExemption({
        state: () => STATE,
        chatSessions: keyedReader(sessions),
        held: keyedReader(held),
        sessions: { closeRefusal: () => null },
        title: (rowId) => TITLES[rowId] ?? rowId,
      });

      expect(exemption({ ...BASE_RUN, ...run })).toBe(reason);
    },
  );
});
