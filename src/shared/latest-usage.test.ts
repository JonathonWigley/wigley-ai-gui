import { describe, expect, it } from 'vitest';
import {
  type AgentEvent,
  MAIN_AGENT_ID,
  type UsageAgentEvent,
} from '../contracts/agent';
import { type LatestUsage, withAgentEvent } from './latest-usage';

function usage(
  contextTokens: number,
  at: number,
  agentId = MAIN_AGENT_ID,
): UsageAgentEvent {
  return {
    type: 'usage',
    agentId,
    at,
    contextTokens,
    contextWindow: 1_000_000,
    autocompact: { configured: null, reported: null },
    cacheExpiresAt: null,
    spendUsd: null,
  };
}

function compactionEnded(
  outcome: 'done' | 'failed' | 'interrupted',
): AgentEvent {
  return {
    type: 'compactionEnded',
    at: 950_000,
    trigger: 'app',
    outcome,
    beforeTokens: null,
    durationMs: null,
  };
}

function fold(events: [string, AgentEvent][]): LatestUsage {
  let latest: LatestUsage = new Map();
  for (const [hostSessionId, event] of events) {
    latest = withAgentEvent(latest, hostSessionId, event);
  }
  return latest;
}

const KEPT = usage(182_400, 900_000);
const OTHER = usage(300_000, 910_000);
const NEWER = usage(40_000, 950_000);
const SAME_TIME = usage(52_000, 900_000);

describe('latest usage', () => {
  it.each<{
    name: string;
    events: [string, AgentEvent][];
    expected: [string, UsageAgentEvent][];
  }>([
    { name: 'a first usage', events: [['h1', KEPT]], expected: [['h1', KEPT]] },
    {
      name: 'a newer usage',
      events: [
        ['h1', KEPT],
        ['h1', NEWER],
      ],
      expected: [['h1', NEWER]],
    },
    {
      name: 'a usage with the same time',
      events: [
        ['h1', KEPT],
        ['h1', SAME_TIME],
      ],
      expected: [['h1', SAME_TIME]],
    },
    {
      name: 'a done compaction of one of two sessions',
      events: [
        ['h1', KEPT],
        ['h2', OTHER],
        ['h1', compactionEnded('done')],
      ],
      expected: [['h2', OTHER]],
    },
    {
      name: 'a usage after a done compaction',
      events: [
        ['h1', KEPT],
        ['h1', compactionEnded('done')],
        ['h1', NEWER],
      ],
      expected: [['h1', NEWER]],
    },
  ])('withAgentEvent_Change_FoldsUsage: $name', ({ events, expected }) => {
    expect(fold(events)).toEqual(new Map(expected));
  });

  it.each<{ name: string; hostSessionId: string; event: AgentEvent }>([
    {
      name: 'a subagent usage',
      hostSessionId: 'h1',
      event: usage(10_000, 950_000, 'fake-agent-1-1'),
    },
    {
      name: 'an older main usage',
      hostSessionId: 'h1',
      event: usage(50_000, 800_000),
    },
    {
      name: 'turnEnded',
      hostSessionId: 'h1',
      event: { type: 'turnEnded', at: 950_000 },
    },
    {
      name: 'sessionEnded for a known host id',
      hostSessionId: 'h1',
      event: { type: 'sessionEnded', at: 950_000 },
    },
    {
      name: 'sessionEnded for an unknown host id',
      hostSessionId: 'h9',
      event: { type: 'sessionEnded', at: 950_000 },
    },
    {
      name: 'a failed compaction',
      hostSessionId: 'h1',
      event: compactionEnded('failed'),
    },
    {
      name: 'an interrupted compaction',
      hostSessionId: 'h1',
      event: compactionEnded('interrupted'),
    },
    {
      name: 'a done compaction for an unknown host id',
      hostSessionId: 'h9',
      event: compactionEnded('done'),
    },
  ])(
    'withAgentEvent_NoChange_ReturnsSameMap: $name',
    ({ hostSessionId, event }) => {
      const latest = fold([['h1', KEPT]]);
      expect(withAgentEvent(latest, hostSessionId, event)).toBe(latest);
    },
  );
});
