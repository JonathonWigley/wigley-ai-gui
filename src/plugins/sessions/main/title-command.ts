import type { CommandSessions } from '../../../contracts/commands';
import { errorText } from '../../../shared/error-text';
import type { SessionsMainExports } from '../contract';

// The command an agent runs, through `run_command`, to replace the title its row
// shows: the same `user` title the rename dialog writes.
export const SET_TITLE_COMMAND = 'sessions.setTitle';

export interface SetTitleDeps {
  // Stores the title as the session's `user` title, or clears it for one that
  // normalizes to empty; throws the limit's problem for one past it.
  setUserTitle(sessionId: string, title: string): void;
  titles: SessionsMainExports['titles'];
}

// Sets the `user` title of the run's target, else of the session that ran it: a
// rename the user asked an agent for, with no dialog. An empty title clears the
// user's title, so the agent's own shows again. Rejects, storing nothing, with
// no session, an ended one, or a title past the limit.
export function runSetTitle(
  deps: SetTitleDeps,
  run: CommandSessions & { arg: string },
): void {
  const sessionId = run.targetSessionId ?? run.callerSessionId;
  if (sessionId === undefined) {
    throw new Error(
      `${SET_TITLE_COMMAND}: run it from a session, or name the session as its target`,
    );
  }
  if (deps.titles(sessionId) === null) {
    throw new Error(`${SET_TITLE_COMMAND}: the session has ended`);
  }
  try {
    deps.setUserTitle(sessionId, run.arg);
  } catch (error) {
    throw new Error(`${SET_TITLE_COMMAND}: ${errorText(error)}`, {
      cause: error,
    });
  }
}
