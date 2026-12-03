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
      "Releases the hold a user's stop put on this manager session: every worker delivery the app held since (stop " +
      'reports, form hand-offs, chatroom posts, reminders) is delivered, oldest first. Call it only after the user ' +
      "said yes to moving on, never on your own. Only a manager session's main agent may call it.",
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
  // Chat's `release`: how many waiting messages it delivered, null when no hold was up.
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
  const delivered = await deps.release(callerId);
  return delivered === null
    ? textResult('Nothing waits: no hold is up.')
    : textResult(`Moved on: ${delivered} waiting items delivered in order.`);
}
