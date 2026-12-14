import type { HookHandler } from '../../sessions/contract';

export const APPROVAL_STOP_HOOK = 'workflow.approvalStop';

export interface ApprovalStopDeps {
  formOpen(sessionId: string): boolean;
}

// What the check hears of a session: its turn starting and its turn ending.
export type ApprovalStopEvent =
  | { type: 'turnStarted' }
  | { type: 'turnFinished' };

export interface ApprovalStop {
  note(sessionId: string, event: ApprovalStopEvent): void;
  forget(sessionId: string): void;
  handler: HookHandler;
}

// A turn holding a call the auto-mode classifier denied.
interface DeniedTurn {
  // The denied calls' tool names, in first-seen order, each once.
  tools: string[];
  sentBack: boolean;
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
// form open is sent back once per turn. A turn's start or end drops the mark.
export function createApprovalStop(deps: ApprovalStopDeps): ApprovalStop {
  const deniedTurns = new Map<string, DeniedTurn>();

  const markDenied = (sessionId: string, tool: string | null) => {
    let turn = deniedTurns.get(sessionId);
    if (turn === undefined) {
      turn = { tools: [], sentBack: false };
      deniedTurns.set(sessionId, turn);
    }
    if (tool !== null && !turn.tools.includes(tool)) {
      turn.tools.push(tool);
    }
  };

  return {
    note(sessionId) {
      deniedTurns.delete(sessionId);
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

function fieldOf(request: unknown, field: string): unknown {
  return typeof request === 'object' && request !== null
    ? (request as Record<string, unknown>)[field]
    : undefined;
}
