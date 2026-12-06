import type { HookHandler } from '../../sessions/contract';

// The hook the `auri` plugin's agent-guard script asks before a main agent's foreground Agent call.
export const AGENT_GUARD_HOOK = 'managers.agentGuard';

// Answers the agent guard's `{ mode: 'agent' }` request: a real manager's foreground Agent call runs in the
// background, since a manager never blocks on a subagent (managers/D33); any other session's call, and any other
// request, runs as asked.
export function createAgentGuard(
  isManager: (rowId: string) => boolean,
): HookHandler {
  return async (session, request) => ({
    background: isAgentRequest(request) && isManager(session.id),
  });
}

function isAgentRequest(request: unknown): boolean {
  return (
    typeof request === 'object' &&
    request !== null &&
    (request as { mode?: unknown }).mode === 'agent'
  );
}
