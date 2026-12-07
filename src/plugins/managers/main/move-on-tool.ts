import {
  type AgentSession,
  errorResult,
  textResult,
  type ToolDefinition,
  type ToolResult,
  type ToolSession,
} from '../../sessions/contract';

export const MOVE_ON = 'move_on';

const NOT_A_MANAGER =
  'move_on is for a manager session: this session is not one.';

export const MOVE_ON_TOOLS: ToolDefinition[] = [
  {
    name: MOVE_ON,
    description:
      "Releases the hold a user's stop put on this manager session: every message the app held for it since (worker stop " +
      "events, form hand-offs, workers' messages, reminders) arrives oldest first once this turn ends. Call it once you " +
      'judge the matter the user stopped you on closed, then say in your reply that you moved on and ask whether the ' +
      "user wants anything more on it. Only a manager session's main agent may call it.",
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
  },
];

export interface MoveOnToolDeps {
  // Whether the row is a manager in the real state.
  isManager(rowId: string): boolean;
  // The mailbox's `release`: how many messages were waiting, delivered oldest first from the turn's end; null when no
  // hold was up.
  release(rowId: string): Promise<number | null>;
}

// The `move_on` tool session of each session `sessions.contributeTools` starts.
export function createMoveOnTool(
  deps: MoveOnToolDeps,
): (session: AgentSession) => ToolSession {
  return (session) => ({
    call: (name) =>
      name === MOVE_ON
        ? moveOnCall(deps, session.id)
        : Promise.resolve(errorResult(`Unknown tool ${name}`)),
    end: () => undefined,
  });
}

async function moveOnCall(
  deps: MoveOnToolDeps,
  callerId: string,
): Promise<ToolResult> {
  if (!deps.isManager(callerId)) {
    return errorResult(NOT_A_MANAGER);
  }
  const waiting = await deps.release(callerId);
  return waiting === null
    ? textResult('Nothing waits: no hold is up.')
    : textResult(
        `Moved on: ${waiting} waiting items arrive oldest first after this turn.`,
      );
}
