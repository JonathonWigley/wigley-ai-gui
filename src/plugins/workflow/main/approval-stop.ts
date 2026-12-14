import { type AgentEvent, MAIN_AGENT_ID } from '../../../contracts/agent';
import type { HookHandler, TurnRole } from '../../sessions/contract';

export const APPROVAL_STOP_HOOK = 'workflow.approvalStop';

export interface ApprovalStopDeps {
  formOpen(sessionId: string): boolean;
  roleOf(appTool: string): TurnRole;
}

export interface ApprovalStop {
  // A live agent event of the session.
  note(sessionId: string, event: AgentEvent): void;
  forget(sessionId: string): void;
  handler: HookHandler;
}

// A turn holding a call the auto-mode classifier denied.
interface DeniedTurn {
  // The denied calls' tool names, in first-seen order, each once.
  tools: string[];
  sentBack: boolean;
  // Tool-use ids of the main agent's `waitsOnUser` calls started after the denial and not finished yet.
  formCalls: Set<string>;
}

const NO_REMINDER = {};

// The reminder a turn that ends after a denied call gets; no tool names reads `your call`.
export function approvalReminderText(tools: readonly string[]): string {
  const call =
    tools.length === 0
      ? 'your call'
      : `your ${tools.map((tool) => `\`${tool}\``).join(', ')} call`;
  return (
    `The auto-mode classifier denied ${call} this turn, and the turn is ending with no form open. The classifier ` +
    "takes an approval only from the user's own message, so ask for it in a form: call ask_round with a question " +
    'whose choice that approves the action carries `approves`, and end the turn on that form. If the call ran after ' +
    'all, or the work no longer needs it, end the turn.'
  );
}

// Answers the approval Stop hook: a `denied` request marks the session's turn, and a `stop` of a marked turn with no
// form open is sent back once per turn. The harness's turn start drops the mark, and so does a main-agent
// `waitsOnUser` call started after the denial that finishes ok.
export function createApprovalStop(deps: ApprovalStopDeps): ApprovalStop {
  const deniedTurns = new Map<string, DeniedTurn>();

  const markDenied = (sessionId: string, tool: string | null) => {
    let turn = deniedTurns.get(sessionId);
    if (turn === undefined) {
      turn = { tools: [], sentBack: false, formCalls: new Set() };
      deniedTurns.set(sessionId, turn);
    }
    if (tool !== null && !turn.tools.includes(tool)) {
      turn.tools.push(tool);
    }
  };

  return {
    note(sessionId, event) {
      if (event.type === 'turnStarted') {
        deniedTurns.delete(sessionId);
        return;
      }
      const turn = deniedTurns.get(sessionId);
      if (turn === undefined) {
        return;
      }
      if (isMainFormCall(deps, event)) {
        turn.formCalls.add(event.toolUseId);
      } else if (
        event.type === 'toolFinished' &&
        turn.formCalls.delete(event.toolUseId) &&
        event.ok
      ) {
        deniedTurns.delete(sessionId);
      }
    },
    forget(sessionId) {
      deniedTurns.delete(sessionId);
    },
    handler: async (session, request) => {
      const mode = fieldOf(request, 'mode');
      if (mode === 'denied') {
        const tool = fieldOf(request, 'tool');
        markDenied(session.id, typeof tool === 'string' ? tool : null);
        return NO_REMINDER;
      }
      const turn = deniedTurns.get(session.id);
      const isSendBackDue =
        mode === 'stop' &&
        turn !== undefined &&
        !turn.sentBack &&
        !deps.formOpen(session.id);
      if (!isSendBackDue) {
        return NO_REMINDER;
      }
      turn.sentBack = true;
      return { remind: true, text: approvalReminderText(turn.tools) };
    },
  };
}

// A main-agent call of an app tool whose turn role is `waitsOnUser`: a form the user answers.
function isMainFormCall(
  deps: ApprovalStopDeps,
  event: AgentEvent,
): event is Extract<AgentEvent, { type: 'toolStarted' }> {
  return (
    event.type === 'toolStarted' &&
    event.agentId === MAIN_AGENT_ID &&
    event.appTool !== undefined &&
    deps.roleOf(event.appTool) === 'waitsOnUser'
  );
}

function fieldOf(request: unknown, field: string): unknown {
  return typeof request === 'object' && request !== null
    ? (request as Record<string, unknown>)[field]
    : undefined;
}
