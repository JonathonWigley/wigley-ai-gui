import { type AgentEvent, MAIN_AGENT_ID } from '../../../contracts/agent';
import type { TurnRole } from '../../sessions/contract';

// What the main agent did in each session's current live turn.
export interface TurnWork {
  note(sessionId: string, event: AgentEvent): void;
  // A tool call, or a reply (only `usage` shows one); the first `usage` after a compaction is no reply.
  worked(sessionId: string): boolean;
  // A `work` tool call (no `appTool` counts as `work`) the harness did not mark `readsOnly`, and no `touchList`.
  reminderDue(sessionId: string): boolean;
  // Marks that the session's current turn changed its list.
  touchList(sessionId: string): void;
  forget(sessionId: string): void;
}

interface SessionTurn {
  worked: boolean;
  afterCompaction: boolean;
  didWork: boolean;
  listTouched: boolean;
}

function newTurn(): SessionTurn {
  return {
    worked: false,
    afterCompaction: false,
    didWork: false,
    listTouched: false,
  };
}

export function createTurnWork(deps: {
  roleOf(appTool: string): TurnRole;
}): TurnWork {
  const turns = new Map<string, SessionTurn>();

  const turnOf = (sessionId: string): SessionTurn => {
    let turn = turns.get(sessionId);
    if (turn === undefined) {
      turn = newTurn();
      turns.set(sessionId, turn);
    }
    return turn;
  };

  return {
    note(sessionId, event) {
      switch (event.type) {
        case 'turnStarted':
          turns.set(sessionId, newTurn());
          break;
        case 'compactionEnded':
          turnOf(sessionId).afterCompaction = true;
          break;
        case 'toolStarted':
          if (event.agentId === MAIN_AGENT_ID) {
            const role =
              event.appTool === undefined ? 'work' : deps.roleOf(event.appTool);
            noteMainTool(turnOf(sessionId), role, event.readsOnly === true);
          }
          break;
        case 'usage':
          if (event.agentId === MAIN_AGENT_ID) {
            noteMainUsage(turnOf(sessionId));
          }
          break;
        default:
          break;
      }
    },
    worked: (sessionId) => turns.get(sessionId)?.worked ?? false,
    reminderDue: (sessionId) => {
      const turn = turns.get(sessionId);
      if (turn === undefined) {
        return false;
      }
      return turn.didWork && !turn.listTouched;
    },
    touchList: (sessionId) => {
      turnOf(sessionId).listTouched = true;
    },
    forget: (sessionId) => {
      turns.delete(sessionId);
    },
  };
}

function noteMainTool(
  turn: SessionTurn,
  role: TurnRole,
  readsOnly: boolean,
): void {
  turn.worked = true;
  if (role === 'work' && !readsOnly) {
    turn.didWork = true;
  }
}

function noteMainUsage(turn: SessionTurn): void {
  if (turn.afterCompaction) {
    turn.afterCompaction = false;
  } else {
    turn.worked = true;
  }
}
