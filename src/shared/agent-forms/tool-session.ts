import type {
  AgentFormSession,
  AgentFormToolResult,
  AgentFormToolSession,
  AgentFormType,
} from '../../contracts/agent-forms';
import { isJsonObject } from '../json';

// The parts of a form type its tool session reads.
type AgentFormTools = Pick<
  AgentFormType<unknown, unknown, unknown>,
  'openTool' | 'collectTool' | 'argsErrorText' | 'takesRoundIds'
>;

function payloadResult(payload: object): AgentFormToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: { ...payload },
  };
}

// Only an explicit `wait: false` returns the draft at once.
function waitArgument(args: unknown): boolean {
  return (args as { wait?: unknown } | undefined)?.wait !== false;
}

// The `round_id` a collect names; null when it names none or a blank one.
function roundIdArgument(args: unknown): string | null {
  const roundId = (args as { round_id?: unknown } | undefined)?.round_id;
  return typeof roundId === 'string' && roundId.trim() !== '' ? roundId : null;
}

// The open tool's args with its `wait` key taken out, so `wait` never
// reaches the type's parse, the saved args or the fingerprint.
function argsWithoutWait(args: unknown): unknown {
  if (!isJsonObject(args)) {
    return args;
  }
  const { wait: _wait, ...formArgs } = args;
  return formArgs;
}

function callFormTool<Payload>(
  session: AgentFormSession<Payload>,
  tools: AgentFormTools,
  name: string,
  args: unknown,
  toolUseId: string | null,
  signal: AbortSignal,
): Promise<Payload> {
  if (name === tools.openTool) {
    const openArgs = args ?? {};
    return tools.takesRoundIds
      ? session.open(argsWithoutWait(openArgs), toolUseId, signal, {
          wait: waitArgument(openArgs),
        })
      : session.open(openArgs, toolUseId, signal);
  }
  if (name === tools.collectTool) {
    const roundId = tools.takesRoundIds ? roundIdArgument(args) : null;
    return session.collect(waitArgument(args), roundId, signal);
  }
  return Promise.reject(new Error(`no agent form tool "${name}"`));
}

// A form type's two MCP tools, `type.openTool` and `type.collectTool`, over
// one session; with `type.takesRoundIds` the open tool reads `wait` and the
// collect tool `round_id`. A malformed call, an error `type.argsErrorText` has text for,
// comes back as an error result holding that text alone; any other error
// rejects the call.
export function createAgentFormToolSession<Payload extends object>(
  session: AgentFormSession<Payload>,
  type: AgentFormTools,
): AgentFormToolSession {
  return {
    async call(name, args, { toolUseId, signal }) {
      try {
        return payloadResult(
          await callFormTool(session, type, name, args, toolUseId, signal),
        );
      } catch (error) {
        const text = type.argsErrorText(error);
        if (text !== null) {
          return { content: [{ type: 'text', text }], isError: true };
        }
        throw error;
      }
    },
    end: () => session.end(),
  };
}
