import {
  type AgentSession,
  errorResult,
  textResult,
  type ToolDefinition,
  type ToolResult,
  type ToolSession,
} from '../../sessions/contract';
import { TELL_USER } from '../contract';

const NOT_A_MANAGER =
  'tell_user is for a manager session: this session is not one.';
const BLANK_TEXT = 'text must be non-blank markdown';

export const TELL_USER_TOOLS: ToolDefinition[] = [
  {
    name: TELL_USER,
    description:
      'Tells the user, in your own chat, that work they asked for is finished or took a major turn (failed, stopped for ' +
      'good, scope changed), with what they owe next. The text draws as your own message even in a turn only worker ' +
      'messages started, and marks your row. Send one per item; no status or start notices. Only a manager session\'s ' +
      'main agent may call it.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['text'],
      properties: {
        text: {
          type: 'string',
          description:
            'Markdown the user reads in your chat as your own message: what finished, or the major update, and what the ' +
            'user owes next (an app install, a push, a review).',
        },
      },
    },
  },
];

export interface TellUserToolDeps {
  // Whether the row is a manager in the real state.
  isManager(rowId: string): boolean;
  // Marks the manager's row: its dot and toast.
  mark(rowId: string): void;
}

// The `tell_user` tool session of each session `sessions.contributeTools` starts.
export function createTellUserTool(
  deps: TellUserToolDeps,
): (session: AgentSession) => ToolSession {
  return (session) => ({
    call: (name, args) =>
      Promise.resolve(
        name === TELL_USER
          ? tellUserCall(deps, session.id, args)
          : errorResult(`Unknown tool ${name}`),
      ),
    end: () => undefined,
  });
}

function tellUserCall(
  deps: TellUserToolDeps,
  callerId: string,
  args: unknown,
): ToolResult {
  if (!deps.isManager(callerId)) {
    return errorResult(NOT_A_MANAGER);
  }
  const text = (args as { text?: unknown } | null)?.text;
  if (typeof text !== 'string' || text.trim() === '') {
    return errorResult(BLANK_TEXT);
  }
  deps.mark(callerId);
  return textResult("Shown in the user's chat.");
}
