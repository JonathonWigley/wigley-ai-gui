import type { AgentEvent, UsageAgentEvent } from '../contracts/agent';
import { replacesUsage } from './replaces-usage';

export type LatestUsage = ReadonlyMap<string, UsageAgentEvent>;

export function withAgentEvent(
  latest: LatestUsage,
  hostSessionId: string,
  event: AgentEvent,
): LatestUsage {
  if (event.type === 'usage') {
    return replacesUsage(latest.get(hostSessionId) ?? null, event)
      ? new Map(latest).set(hostSessionId, event)
      : latest;
  }
  const compactionDone =
    event.type === 'compactionEnded' && event.outcome === 'done';
  return compactionDone ? withoutHost(latest, hostSessionId) : latest;
}

export function withoutHost(
  latest: LatestUsage,
  hostSessionId: string,
): LatestUsage {
  if (!latest.has(hostSessionId)) {
    return latest;
  }
  const dropped = new Map(latest);
  dropped.delete(hostSessionId);
  return dropped;
}
