import { type AgentEvent, MAIN_AGENT_ID } from '../../../contracts/agent';
import type { TurnRole } from '../../sessions/contract';

// What the main agent did in each session's current live turn. `worked`: a tool
// call, or a reply, which only `usage` shows when the agent calls no tool; the
// first `usage` after a compaction carries the size after a `/compact`, no
// reply. `reminderDue`: a tool call whose role is `work`, no `touchList`, and no
// `waitsOnUser` call that no later `work` call followed. A tool call with no
// `appTool` is `work`.
export interface TurnWork {
  note(sessionId: string, event: AgentEvent): void;
  worked(sessionId: string): boolean;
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
  endsOnUser: boolean;
}

function newTurn(): SessionTurn {
  return {
    worked: false,
    afterCompaction: false,
    didWork: false,
    listTouched: false,
    endsOnUser: false,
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
            noteMainTool(turnOf(sessionId), role);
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
      return turn.didWork && !turn.listTouched && !turn.endsOnUser;
    },
    touchList: (sessionId) => {
      turnOf(sessionId).listTouched = true;
    },
    forget: (sessionId) => {
      turns.delete(sessionId);
    },
  };
}

function noteMainTool(turn: SessionTurn, role: TurnRole): void {
  turn.worked = true;
  if (role === 'work') {
    turn.didWork = true;
    turn.endsOnUser = false;
  } else if (role === 'waitsOnUser') {
    turn.endsOnUser = true;
  }
}

function noteMainUsage(turn: SessionTurn): void {
  if (turn.afterCompaction) {
    turn.afterCompaction = false;
  } else {
    turn.worked = true;
  }
}
