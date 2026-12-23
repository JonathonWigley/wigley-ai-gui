import type { UsageAgentEvent } from '../../../contracts/agent';
import { formatTokens } from '../../../shared/format-tokens';
import type { SendGateVerdict } from '../../chat/contract';

export function compactionDeadlineMs(deadlineMinutes: number): number | null {
  return deadlineMinutes > 0 ? deadlineMinutes * 60_000 : null;
}

// A restart compacts a session whose context is above `minTokens`, warm cache
// or cold: its pinned rules then load into the system prompt at a pause the user
// chose. 0 turns it off, and a session with no usage read compacts nothing.
export function restartCompacts(
  usage: UsageAgentEvent | null,
  minTokens: number,
): boolean {
  return minTokens > 0 && usage !== null && usage.contextTokens > minTokens;
}

// Chat asks gates only for an idle session, so idleness is not checked here. A
// slash command passes: `/compact` is the user's own instruction and would
// compact twice.
export function sendGateVerdict(
  usage: UsageAgentEvent | null,
  minTokens: number,
  text: string,
  now: number,
): SendGateVerdict | null {
  const isSlashCommand = text.trimStart().startsWith('/');
  if (minTokens === 0 || isSlashCommand || usage === null) {
    return null;
  }
  const isCacheCold =
    usage.cacheExpiresAt !== null && usage.cacheExpiresAt <= now;
  if (!isCacheCold || usage.contextTokens <= minTokens) {
    return null;
  }
  return {
    action: 'compact',
    reason: `auto · cache cold · ${formatTokens(usage.contextTokens)}`,
  };
}
