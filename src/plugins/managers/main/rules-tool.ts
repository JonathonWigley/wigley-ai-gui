import { MAIN_AGENT_ID } from '../../../contracts/agent';
import { isJsonObject } from '../../../shared/json';
import {
  type AgentSession,
  errorResult,
  textResult,
  type ToolCallContext,
  type ToolDefinition,
  type ToolResult,
  type ToolSession,
} from '../../sessions/contract';

export const SET_WORKER_RULES = 'set_worker_rules';

// The most code points a manager's worker rules hold.
export const WORKER_RULES_MAX = 6000;

const NOT_A_MANAGER =
  'set_worker_rules is for a manager session: this session is not one.';

export const RULES_TOOLS: ToolDefinition[] = [
  {
    name: SET_WORKER_RULES,
    description:
      "Sets the rules every worker of this manager session carries at each process start, after the app's own worker " +
      "note. Replaces the rules set before; an empty string clears them. Only a manager session's main agent may call " +
      `it. Up to ${WORKER_RULES_MAX} characters.`,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['rules'],
      properties: {
        rules: {
          type: 'string',
          description: 'The rules text; an empty string clears the rules.',
        },
      },
    },
  },
];

export interface RulesToolDeps {
  // Whether the row is a manager in the real state.
  isManager(rowId: string): boolean;
  // Chat's agent of a tool call: MAIN_AGENT_ID, a subagent's id, or null.
  toolCaller(sessionId: string, toolUseId: string): Promise<string | null>;
  // Commits the manager's rules on the change queue; resolves to how many workers the manager has once they are set,
  // or null when the row is no manager by then.
  setRules(managerId: string, rules: string): Promise<number | null>;
}

// The `set_worker_rules` tool session of each session `sessions.contributeTools` starts.
export function createRulesTool(
  deps: RulesToolDeps,
): (session: AgentSession) => ToolSession {
  return (session) => ({
    call: (name, args, context) =>
      name === SET_WORKER_RULES
        ? setWorkerRulesCall(deps, session.id, args, context)
        : Promise.resolve(errorResult(`Unknown tool ${name}`)),
    end: () => undefined,
  });
}

// Refuses a caller that is not a manager, then a call chat does not name as the main agent's, then rules over
// `WORKER_RULES_MAX` code points; else sets the rules and replies with the manager's worker count.
async function setWorkerRulesCall(
  deps: RulesToolDeps,
  callerId: string,
  args: unknown,
  context: ToolCallContext,
): Promise<ToolResult> {
  const rules = isJsonObject(args) ? args.rules : undefined;
  if (typeof rules !== 'string') {
    return errorResult('rules must be a string');
  }
  if (!deps.isManager(callerId)) {
    return errorResult(NOT_A_MANAGER);
  }
  const { toolUseId } = context;
  const callerIsMainAgent =
    toolUseId !== null &&
    (await deps.toolCaller(callerId, toolUseId)) === MAIN_AGENT_ID;
  if (!callerIsMainAgent) {
    return errorResult(
      "set_worker_rules is for the manager's main agent, not a subagent.",
    );
  }
  const length = [...rules].length;
  if (length > WORKER_RULES_MAX) {
    return errorResult(
      `rules are ${length} characters; the most is ${WORKER_RULES_MAX}.`,
    );
  }
  const workers = await deps.setRules(callerId, rules);
  return workers === null
    ? errorResult(NOT_A_MANAGER)
    : textResult(`Set the rules for ${workers} workers.`);
}
