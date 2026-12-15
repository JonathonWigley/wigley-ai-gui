import { describe, expect, it } from 'vitest';
import { MAIN_AGENT_ID } from '../../../contracts/agent';
import type { SessionInfo } from '../../sessions/contract';
import {
  type ChecklistItem,
  type RunStart,
  type SessionFlow,
  sampleFlow,
} from '../contract';
import type { ChecklistHookReply } from '../declared/checklist-hook';
import { createStaleListGate } from './stale-list-gate';

const SESSION_ID = 'a';

// What the fake deps answer; every step reads it as it stands then.
interface Given {
  items: ChecklistItem[];
  stageFinishes: boolean;
  didWork: boolean;
  resumedWorkPending?: boolean;
  tracked?: boolean;
  plan?: boolean;
  formOpen?: boolean;
  subagents?: string[];
  runStart?: RunStart | null;
}

// One step: a hook request, a stop with a forget while it reads the list, a file write heard from `agentId` at `path`,
// a claim starting a run, a turn end, or a forget.
type Step =
  | { request: unknown }
  | { stopThenForget: true }
  | { write: number; agentId?: string; path?: string }
  | { claim: number }
  | { turnFinished: true }
  | { forget: true };

const pending = (id: string): ChecklistItem => ({
  id,
  text: id,
  done: false,
  running: false,
});
const running = (id: string): ChecklistItem => ({
  id,
  text: id,
  done: false,
  running: true,
});
const done = (id: string): ChecklistItem => ({
  id,
  text: id,
  done: true,
  running: false,
});

const stop: Step = { request: { mode: 'stop' } };
const mainWrite: Step = { write: 300 };
const runFrom = (carrySince: number): RunStart => ({
  seq: 1,
  label: 'run',
  kind: 'workflow',
  carrySince,
  written: true,
});

const ALL_PENDING = [pending('T1'), pending('T2'), pending('T3')];
const BUILD_ALL_PENDING: Given = {
  items: ALL_PENDING,
  stageFinishes: false,
  didWork: false,
  runStart: runFrom(200),
};

const ALL_PENDING_LINE =
  'You wrote files in this run, and every task on your list is still pending. Start the task you are on ' +
  '(`intake task start <id>`) and mark each finished one done (`intake task done <id>`).';
const NONE_RUNNING_LINE =
  'No task on your list is running while you work. Start the task you are on (`intake task start <id>`), mark ' +
  'finished ones done, and drop the ones no longer needed.';
const closeLine = (ids: string) =>
  `Your task list still shows ${ids} running, but this run reached its close. Mark each finished task done ` +
  '(`intake task done <id>`) and drop the rest (`intake task drop <id> --why <reason>`).';
const blocked = (line: string, n: number) => ({
  remind: true,
  text: `${line}\nStop blocked ${n} of 2 by the stale-list gate.`,
});
const NO_BLOCK = { remind: false };

// The checklist reply the gate reads for `given`: running entries are the items marked running.
function replyOf(given: Given): ChecklistHookReply {
  return {
    reported: true,
    open: given.items.filter((item) => !item.done).length,
    items: given.items,
    step: null,
    tracked: given.tracked ?? true,
    remind: false,
    plan: given.plan ?? false,
    running: given.items.flatMap((item, index) =>
      item.running === true && !item.done
        ? [{ id: item.id ?? null, number: index + 1, text: item.text }]
        : [],
    ),
  };
}

describe('createStaleListGate', () => {
  // Breaks if a rule's condition flips or is skipped, a skip (untracked, plan, no open item, form, subagent, other
  // mode) is dropped, resumed work waiting for its fold reads as the run's close, a write outside the run, outside a
  // work folder or by a subagent counts, the streak passes its cap or misses a reset (turn end, forget, let through),
  // a forget during the list read is undone, or the close line drops a running entry with no id.
  it.each<{ given: Given; steps: Step[]; replies: Record<string, unknown>[] }>([
    {
      given: BUILD_ALL_PENDING,
      steps: [mainWrite, stop],
      replies: [blocked(ALL_PENDING_LINE, 1)],
    },
    {
      given: BUILD_ALL_PENDING,
      steps: [mainWrite, stop, stop],
      replies: [blocked(ALL_PENDING_LINE, 1), blocked(ALL_PENDING_LINE, 2)],
    },
    {
      given: BUILD_ALL_PENDING,
      steps: [mainWrite, stop, stop, stop, stop],
      replies: [
        blocked(ALL_PENDING_LINE, 1),
        blocked(ALL_PENDING_LINE, 2),
        NO_BLOCK,
        blocked(ALL_PENDING_LINE, 1),
      ],
    },
    {
      given: {
        items: [done('T1'), running('T2'), pending('T3')],
        stageFinishes: true,
        didWork: false,
      },
      steps: [stop],
      replies: [blocked(closeLine('T2'), 1)],
    },
    {
      given: {
        items: [done('T1'), running('T2'), pending('T3')],
        stageFinishes: true,
        didWork: true,
        resumedWorkPending: true,
      },
      steps: [stop],
      replies: [NO_BLOCK],
    },
    {
      given: {
        items: [done('T1'), pending('T2')],
        stageFinishes: false,
        didWork: true,
      },
      steps: [stop],
      replies: [blocked(NONE_RUNNING_LINE, 1)],
    },
    {
      given: {
        items: [running('T1'), pending('T2')],
        stageFinishes: false,
        didWork: true,
      },
      steps: [mainWrite, stop],
      replies: [NO_BLOCK],
    },
    {
      given: BUILD_ALL_PENDING,
      steps: [{ write: 300, agentId: 'sub' }, stop],
      replies: [NO_BLOCK],
    },
    {
      given: BUILD_ALL_PENDING,
      steps: [{ write: 300, path: '/scratch/notes.md' }, stop],
      replies: [NO_BLOCK],
    },
    {
      given: BUILD_ALL_PENDING,
      steps: [{ write: 100 }, stop],
      replies: [NO_BLOCK],
    },
    {
      given: { ...BUILD_ALL_PENDING, runStart: runFrom(50) },
      steps: [{ write: 100 }, { claim: 90 }, stop],
      replies: [blocked(ALL_PENDING_LINE, 1)],
    },
    {
      given: { ...BUILD_ALL_PENDING, runStart: null },
      steps: [{ write: 100 }, stop],
      replies: [blocked(ALL_PENDING_LINE, 1)],
    },
    {
      given: { ...BUILD_ALL_PENDING, stageFinishes: true },
      steps: [mainWrite, stop],
      replies: [NO_BLOCK],
    },
    {
      given: {
        items: [running('T1')],
        stageFinishes: true,
        didWork: true,
        tracked: false,
      },
      steps: [stop],
      replies: [NO_BLOCK],
    },
    {
      given: { ...BUILD_ALL_PENDING, formOpen: true },
      steps: [mainWrite, stop],
      replies: [NO_BLOCK],
    },
    {
      given: { ...BUILD_ALL_PENDING, subagents: ['sub'] },
      steps: [mainWrite, stop],
      replies: [NO_BLOCK],
    },
    {
      given: { ...BUILD_ALL_PENDING, plan: true },
      steps: [mainWrite, stop],
      replies: [NO_BLOCK],
    },
    {
      given: {
        items: [done('T1'), done('T2')],
        stageFinishes: false,
        didWork: true,
      },
      steps: [mainWrite, stop],
      replies: [NO_BLOCK],
    },
    {
      given: BUILD_ALL_PENDING,
      steps: [mainWrite, stop, { turnFinished: true }, stop],
      replies: [blocked(ALL_PENDING_LINE, 1), blocked(ALL_PENDING_LINE, 1)],
    },
    {
      given: { ...BUILD_ALL_PENDING, didWork: true },
      steps: [mainWrite, stop, { forget: true }, stop],
      replies: [blocked(ALL_PENDING_LINE, 1), blocked(NONE_RUNNING_LINE, 1)],
    },
    {
      given: { ...BUILD_ALL_PENDING, didWork: true },
      steps: [mainWrite, stop, { stopThenForget: true }, stop],
      replies: [
        blocked(ALL_PENDING_LINE, 1),
        NO_BLOCK,
        blocked(NONE_RUNNING_LINE, 1),
      ],
    },
    {
      given: BUILD_ALL_PENDING,
      steps: [mainWrite, { request: { mode: 'denied' } }],
      replies: [NO_BLOCK],
    },
    {
      given: {
        items: [
          done('T1'),
          done('T2'),
          { text: 'C', done: false, running: true },
        ],
        stageFinishes: true,
        didWork: false,
      },
      steps: [stop],
      replies: [blocked(closeLine('#3'), 1)],
    },
  ])(
    'staleListGate_BlocksAStaleListTwiceInARow: row %#',
    async ({ given, steps, replies }) => {
      let flow: SessionFlow = sampleFlow(SESSION_ID, '/p', {
        runStart: given.runStart ?? null,
        runningSubagents: given.subagents ?? [],
      });
      const gate = createStaleListGate({
        checklist: async () => replyOf(given),
        flowOf: () => flow,
        stageFinishes: () => given.stageFinishes,
        pendingResumedWork: () => given.resumedWorkPending ?? false,
        didWork: () => given.didWork,
        formOpen: () => given.formOpen ?? false,
        inWorkFolder: (_sessionId, path) => path.startsWith('/p/'),
      });

      const session = { id: SESSION_ID, info: {} as SessionInfo };
      const heard: Record<string, unknown>[] = [];
      for (const step of steps) {
        if ('request' in step) {
          heard.push(await gate.handler(session, step.request));
        } else if ('stopThenForget' in step) {
          const reply = gate.handler(session, { mode: 'stop' });
          gate.forget(SESSION_ID);
          heard.push(await reply);
        } else if ('write' in step) {
          gate.note(SESSION_ID, {
            type: 'fileWritten',
            at: step.write,
            agentId: step.agentId ?? MAIN_AGENT_ID,
            path: step.path ?? '/p/a.ts',
          });
        } else if ('claim' in step) {
          flow = { ...flow, runStart: runFrom(step.claim) };
        } else if ('turnFinished' in step) {
          gate.turnFinished(SESSION_ID);
        } else {
          gate.forget(SESSION_ID);
        }
      }

      expect(heard).toEqual(replies);
    },
  );
});
