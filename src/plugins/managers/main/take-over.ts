import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { ChatMainExports } from '../../chat/contract';
import {
  normalizedTitle,
  type SessionsMainExports,
} from '../../sessions/contract';
import type { EndedManager, ManagersState } from '../contract';
import {
  type FormerWorkerSkip,
  formerWorkerSkip,
  type ManagersOutcome,
  tookOver,
} from './managers-state';

export const TAKE_OVER_COMMAND = 'managers.takeOver';

// `from` is the manager row taken over, open or ended; `title` is the caller's new title, `''` keeping `from`'s.
export interface TakeOverArg {
  from: string;
  title: string;
}

export interface TakeOverDeps {
  // The real state; a demo link is not in it.
  state(): ManagersState;
  isDemoRow(rowId: string): boolean;
  // Whether `sessions.rows` holds the row.
  isOpenRow(rowId: string): boolean;
  // The row's title now, else the last one read.
  titleOf(rowId: string): string;
  // Sets the real state, publishing, routing and saving it, and marks the pins of each running row it changed.
  commit(state: ManagersState): void;
  // Marks the row so its coming close records no ended manager; the returned call clears the mark.
  markTakenOver(rowId: string): () => void;
  // Runs `step` on the managers change queue, once every earlier change settled.
  runStep(step: () => Promise<void>): Promise<void>;
  chat: Pick<ChatMainExports, 'close' | 'pinsMoved'>;
  sessions: Pick<SessionsMainExports, 'setTitle'>;
  log: PluginLog;
}

type ChangedOutcome = Extract<ManagersOutcome, { kind: 'changed' }>;

// `0 workers`, `1 worker (w1)`, or `<n> workers (w1, w2)`.
function workersText(workerIds: readonly string[]): string {
  if (workerIds.length === 0) {
    return '0 workers';
  }
  const noun = workerIds.length === 1 ? 'worker' : 'workers';
  return `${workerIds.length} ${noun} (${workerIds.join(', ')})`;
}

// The caller manager takes over `from` in one step on the change queue. From an open manager: it takes `from`'s
// workers and answers switch and publishes them, so held forms route to it before `from` closes; closes
// `from` as the user's close, which then releases no worker and records no ended manager; takes `from`'s title, or
// `title`. From an ended manager: it links each former worker `formerWorkerSkip` passes, takes the ended switch and
// drops the ended entry, closes nothing and takes the ended title, or `title`. Each refusal, a title that normalizes to
// empty included, changes nothing. A failed close or title rejects; nothing is rolled back but the taken-over mark,
// which a failed close clears. It logs its reply line, since a command returns no result.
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

  // Sets the caller's title, and rejects when the title did not take.
  const retitle = (callerId: string, title: string): void => {
    let failure: string | null = null;
    try {
      deps.sessions.setTitle(callerId, 'user', title);
      if (deps.titleOf(callerId) !== normalizedTitle(title)) {
        failure = 'title unchanged';
      }
    } catch (error) {
      failure = errorText(error);
    }
    if (failure !== null) {
      fail(
        `setting the title of row ${callerId} to "${title}" failed: ${failure}`,
      );
    }
  };

  const takeOverManager = async (
    before: ManagersState,
    outcome: ManagersOutcome,
    callerId: string,
    fromId: string,
    fromTitle: string,
    title: string,
  ): Promise<void> => {
    const movedIds = Object.keys(before.workers).filter(
      (workerId) => before.workers[workerId] === fromId,
    );
    if (outcome.kind === 'changed') {
      deps.commit(outcome.state);
    }
    const unmarkTakenOver = deps.markTakenOver(fromId);
    try {
      try {
        await deps.chat.close(fromId, 'user');
      } catch (error) {
        unmarkTakenOver();
        fail(`closing row ${fromId} failed: ${errorText(error)}`);
      }
      retitle(callerId, title);
    } finally {
      for (const workerId of movedIds) {
        deps.chat.pinsMoved(workerId);
      }
    }
    log(
      `Took over from "${fromTitle}" (row ${fromId}): moved ${workersText(movedIds)}, copied the answers switch, closed row ${fromId}, this row is now "${deps.titleOf(callerId)}".`,
    );
  };

  // Why each skipped former worker was left be, as the reply line names it.
  const skipText = (
    before: ManagersState,
    workerId: string,
    skip: FormerWorkerSkip,
  ): string => {
    switch (skip) {
      case 'closed':
        return `${workerId} (closed)`;
      case 'is-a-manager':
        return `${workerId} (a manager)`;
      case 'linked':
        return `${workerId} (linked to "${deps.titleOf(before.workers[workerId])}")`;
    }
  };

  const takeOverEnded = (
    before: ManagersState,
    outcome: ChangedOutcome,
    callerId: string,
    fromId: string,
    ended: EndedManager,
    title: string,
  ): void => {
    const relinked: string[] = [];
    const skipped: string[] = [];
    for (const workerId of ended.workers) {
      const skip = formerWorkerSkip(before, workerId, deps.isOpenRow);
      if (skip === null) {
        relinked.push(workerId);
      } else {
        skipped.push(skipText(before, workerId, skip));
      }
    }
    deps.commit(outcome.state);
    try {
      retitle(callerId, title);
    } finally {
      for (const workerId of relinked) {
        deps.chat.pinsMoved(workerId);
      }
    }
    const skippedText =
      skipped.length === 0 ? '' : `, skipped ${skipped.join(', ')}`;
    log(
      `Took over from ended "${ended.title}" (row ${fromId}): re-linked ${workersText(relinked)}${skippedText}, copied the answers switch, this row is now "${deps.titleOf(callerId)}".`,
    );
  };

  return ({ arg, callerSessionId }) =>
    deps.runStep(async () => {
      const fromId = arg.from;
      const before = deps.state();
      const callerId = callerOf(before, fromId, callerSessionId);
      const outcome = tookOver(before, callerId, fromId, deps.isOpenRow);
      if (outcome.kind === 'refused') {
        fail(
          outcome.refusal === 'self'
            ? 'a manager cannot take over from itself'
            : `"${deps.titleOf(fromId)}" is not a manager`,
        );
      }
      const isFromOpen = Object.hasOwn(before.managers, fromId);
      const ended = isFromOpen ? null : before.ended[fromId];
      const fromTitle = ended?.title ?? deps.titleOf(fromId);
      const title = arg.title === '' ? fromTitle : arg.title;
      if (normalizedTitle(title) === '') {
        fail('the title is empty');
      }
      if (ended === null) {
        await takeOverManager(
          before,
          outcome,
          callerId,
          fromId,
          fromTitle,
          title,
        );
      } else if (outcome.kind === 'changed') {
        takeOverEnded(before, outcome, callerId, fromId, ended, title);
      }
    });
}
