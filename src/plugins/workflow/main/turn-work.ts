import { type AgentEvent, MAIN_AGENT_ID } from '../../../contracts/agent';
import type { TurnRole } from '../../sessions/contract';

// What the main agent did in each session's current live turn.
export interface TurnWork {
  note(sessionId: string, event: AgentEvent): void;
  // A tool call, or a reply (only `usage` shows one); the first `usage` after a compaction is no reply.
  worked(sessionId: string): boolean;
  // A `work` call (no `appTool` is `work`) the harness did not mark readsOnly.
  didWork(sessionId: string): boolean;
  // As `didWork`, leaving out `Bash`: a shell call alone resumes no run.
  didResumeWork(sessionId: string): boolean;
  // `didWork`, and no `touchList`.
  reminderDue(sessionId: string): boolean;
  // Marks that the session's current turn changed its list.
  touchList(sessionId: string): void;
  forget(sessionId: string): void;
}

// The harness's shell tool, whose calls do not resume a finished run.
const SHELL_TOOL = 'Bash';

interface SessionTurn {
  worked: boolean;
  afterCompaction: boolean;
  didWork: boolean;
  didResumeWork: boolean;
  listTouched: boolean;
}

function newTurn(): SessionTurn {
  return {
    worked: false,
    afterCompaction: false,
    didWork: false,
    didResumeWork: false,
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
            noteMainTool(
              turnOf(sessionId),
              role,
              event.readsOnly === true,
              event.tool === SHELL_TOOL,
            );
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
    didWork: (sessionId) => turns.get(sessionId)?.didWork ?? false,
    didResumeWork: (sessionId) =>
      turns.get(sessionId)?.didResumeWork ?? false,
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
  isShell: boolean,
): void {
  turn.worked = true;
  if (role === 'work' && !readsOnly) {
    turn.didWork = true;
    turn.didResumeWork ||= !isShell;
  }
}

function noteMainUsage(turn: SessionTurn): void {
  if (turn.afterCompaction) {
    turn.afterCompaction = false;
  } else {
    turn.worked = true;
  }
}
