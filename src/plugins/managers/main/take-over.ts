import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { ChatMainExports } from '../../chat/contract';
import type { SessionsMainExports } from '../../sessions/contract';
import type { EndedManager, ManagersState } from '../contract';
import type { createLinkNotes } from './link-notes';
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
  // Sets the real state, publishing, routing and saving it.
  commit(state: ManagersState): void;
  // Marks the row so its coming close records no ended manager.
  markTakenOver(rowId: string): void;
  // Runs `step` on the managers change queue, once every earlier change settled.
  runStep(step: () => Promise<void>): Promise<void>;
  chat: Pick<ChatMainExports, 'close'>;
  sessions: Pick<SessionsMainExports, 'setTitle'>;
  linkNotes: Pick<ReturnType<typeof createLinkNotes>, 'changed'>;
  log: PluginLog;
}

type ChangedOutcome = Extract<ManagersOutcome, { kind: 'changed' }>;

// The successor's first message: the old manager's title, row, host session and profile, and the skill to run.
export function takeoverPrompt(from: {
  title: string;
  rowId: string;
  hostSessionId: string;
  profile: string;
}): string {
  return `Take over as manager from "${from.title}" (row ${from.rowId}, session ${from.hostSessionId}, profile ${from.profile}). Run the auri:manager-handoff skill, § Taking over.`;
}

// Whitespace runs collapsed to one space, trimmed: the title sessions' `setTitle` stores.
function normalizedTitle(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

// `0 workers`, `1 worker (w1)`, or `<n> workers (w1, w2)`.
function workersText(workerIds: readonly string[]): string {
  if (workerIds.length === 0) {
    return '0 workers';
  }
  const noun = workerIds.length === 1 ? 'worker' : 'workers';
  return `${workerIds.length} ${noun} (${workerIds.join(', ')})`;
}

// The caller manager takes over `from` in one step on the change queue. From an open manager: it takes `from`'s
// workers, answers switch and worker rules and publishes them, so held forms route to it before `from` closes; closes
// `from` as the user's close, which then releases no worker and records no ended manager; takes `from`'s title, or
// `title`; and only then tells each moved worker, so the note names the final title. From an ended manager: it links
// each former worker `formerWorkerSkip` passes, takes the ended switch and rules and drops the ended entry, closes
// nothing, takes the ended title, or `title`, then tells each linked worker. Each refusal, a title that normalizes to
// empty included, changes nothing. A failed close or title still tells the workers, whose links already moved, and
// rejects; nothing is rolled back. It logs its reply line, since a command returns no result.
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

  // Sets the caller's title, then tells the workers whatever the title did, and rejects when the title did not take.
  const retitle = (
    callerId: string,
    title: string,
    tellWorkers: () => void,
  ): void => {
    let failure: string | null = null;
    try {
      deps.sessions.setTitle(callerId, 'user', title);
      if (deps.titleOf(callerId) !== normalizedTitle(title)) {
        failure = 'title unchanged';
      }
    } catch (error) {
      failure = errorText(error);
    }
    tellWorkers();
    if (failure !== null) {
      fail(
        `setting the title of row ${callerId} to "${title}" failed: ${failure}`,
      );
    }
  };

  const tellerOf = (
    before: ManagersState,
    outcome: ManagersOutcome,
  ): (() => void) =>
    outcome.kind === 'changed'
      ? () => deps.linkNotes.changed(before, outcome.state, null)
      : () => undefined;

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
    const tellWorkers = tellerOf(before, outcome);
    if (outcome.kind === 'changed') {
      deps.commit(outcome.state);
    }
    deps.markTakenOver(fromId);
    try {
      await deps.chat.close(fromId, 'user');
    } catch (error) {
      tellWorkers();
      fail(`closing row ${fromId} failed: ${errorText(error)}`);
    }
    retitle(callerId, title, tellWorkers);
    log(
      `Took over from "${fromTitle}" (row ${fromId}): moved ${workersText(movedIds)}, copied worker rules and the answers switch, closed row ${fromId}, this row is now "${deps.titleOf(callerId)}".`,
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
    retitle(callerId, title, tellerOf(before, outcome));
    const skippedText =
      skipped.length === 0 ? '' : `, skipped ${skipped.join(', ')}`;
    log(
      `Took over from ended "${ended.title}" (row ${fromId}): re-linked ${workersText(relinked)}${skippedText}, copied worker rules and the answers switch, this row is now "${deps.titleOf(callerId)}".`,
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
