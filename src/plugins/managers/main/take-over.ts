import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { ChatMainExports } from '../../chat/contract';
import type { SessionsMainExports } from '../../sessions/contract';
import type { ManagersState } from '../contract';
import type { createLinkNotes } from './link-notes';
import { tookOver } from './managers-state';

export const TAKE_OVER_COMMAND = 'managers.takeOver';

// `from` is the manager row taken over; `title` is the caller's new title, `''` keeping `from`'s.
export interface TakeOverArg {
  from: string;
  title: string;
}

export interface TakeOverDeps {
  // The real state; a demo link is not in it.
  state(): ManagersState;
  isDemoRow(rowId: string): boolean;
  // The row's title now, else the last one read.
  titleOf(rowId: string): string;
  // Sets the real state, publishing, routing and saving it.
  commit(state: ManagersState): void;
  // Runs `step` on the managers change queue, once every earlier change settled.
  runStep(step: () => Promise<void>): Promise<void>;
  chat: Pick<ChatMainExports, 'close'>;
  sessions: Pick<SessionsMainExports, 'setTitle'>;
  linkNotes: Pick<ReturnType<typeof createLinkNotes>, 'changed'>;
  log: PluginLog;
}

// The successor's first message: the old manager's title, row, host session and profile, and the skill to run.
export function takeoverPrompt(from: {
  title: string;
  rowId: string;
  hostSessionId: string;
  profile: string;
}): string {
  return `Take over as manager from "${from.title}" (row ${from.rowId}, session ${from.hostSessionId}, profile ${from.profile}). Run the auri:manager-handoff skill, § Taking over.`;
}

// The caller manager takes over `from` in one step on the change queue: it takes `from`'s workers, answers switch and
// worker rules and publishes them, so held forms route to it before `from` closes; closes `from` as the user's close,
// which then releases no worker; takes `from`'s title, or `title`; and only then tells each moved worker, so the note
// names the final title. Each refusal changes nothing. A failed close or title still tells the workers, whose links
// already moved, and rejects; nothing is rolled back. It logs its reply line, since a command returns no result.
export function createTakeOver(
  deps: TakeOverDeps,
): (run: { arg: TakeOverArg; callerSessionId?: string }) => Promise<void> {
  const { log } = deps;

  const fail = (reason: string): never => {
    const text = `${TAKE_OVER_COMMAND}: ${reason}`;
    log(text);
    throw new Error(text);
  };

  // The caller's row once every refusal has passed.
  const callerOf = (
    state: ManagersState,
    fromId: string,
    callerSessionId: string | undefined,
  ): string => {
    if (callerSessionId === undefined) {
      return fail("run it from a manager's session");
    }
    const demoRowId = [callerSessionId, fromId].find(deps.isDemoRow);
    if (demoRowId !== undefined) {
      return fail(`"${deps.titleOf(demoRowId)}" is a demo session`);
    }
    if (!Object.hasOwn(state.managers, callerSessionId)) {
      return fail('this session is not a manager');
    }
    return callerSessionId;
  };

  // The caller's title read back once it is set; the reason it is not, else.
  const titleFailure = (callerId: string, title: string): string | null => {
    try {
      deps.sessions.setTitle(callerId, 'user', title);
    } catch (error) {
      return errorText(error);
    }
    return deps.titleOf(callerId) === title ? null : 'title unchanged';
  };

  return ({ arg, callerSessionId }) =>
    deps.runStep(async () => {
      const fromId = arg.from;
      const before = deps.state();
      const callerId = callerOf(before, fromId, callerSessionId);
      const outcome = tookOver(before, callerId, fromId);
      if (outcome.kind === 'refused') {
        fail(
          outcome.refusal === 'self'
            ? 'a manager cannot take over from itself'
            : `"${deps.titleOf(fromId)}" is not a manager`,
        );
      }
      const fromTitle = deps.titleOf(fromId);
      const movedIds = Object.keys(before.workers).filter(
        (workerId) => before.workers[workerId] === fromId,
      );
      const tellWorkers =
        outcome.kind === 'changed'
          ? () => deps.linkNotes.changed(before, outcome.state, null)
          : () => undefined;
      if (outcome.kind === 'changed') {
        deps.commit(outcome.state);
      }
      try {
        await deps.chat.close(fromId, 'user');
      } catch (error) {
        tellWorkers();
        fail(`closing row ${fromId} failed: ${errorText(error)}`);
      }
      const title = arg.title === '' ? fromTitle : arg.title;
      const failure = titleFailure(callerId, title);
      tellWorkers();
      if (failure !== null) {
        fail(
          `setting the title of row ${callerId} to "${title}" failed: ${failure}`,
        );
      }
      log(
        `Took over from "${fromTitle}" (row ${fromId}): moved ${movedIds.length} workers (${movedIds.join(', ')}), copied worker rules and the answers switch, closed row ${fromId}, this row is now "${deps.titleOf(callerId)}".`,
      );
    });
}
