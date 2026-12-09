import { CONTROL_ROLES, type SessionControl } from '../../../contracts/agent';
import type { PluginLog } from '../../../contracts/log';
import type { KeyedSlotReader } from '../../../contracts/state';
import { errorText } from '../../../shared/error-text';
import type { ChatMainExports, ChatSessionInfo } from '../../chat/contract';

// The end of chat's refusal of a row whose attach has not settled.
const ATTACHING_REFUSAL_END = ' is still attaching';

// The start of the claude-code harness's refusal of a control change while the agent works.
const WORKING_REFUSAL_START = 'The agent is working';

// The roles a tag or a set picks, in order: a model change can change which effort values hold.
const TAGGED_ROLES = [CONTROL_ROLES.model, CONTROL_ROLES.effort] as const;

type TaggedRole = (typeof TAGGED_ROLES)[number];

// A model and effort to pick; '' leaves that role as it is.
export interface ModelAndEffort {
  model: string;
  effort: string;
}

export interface ManagerControlsDeps {
  settings(): ModelAndEffort;
  // Whether the row is a manager in the real state, the demo step's left out.
  isManager(rowId: string): boolean;
  chat: Pick<ChatMainExports, 'pickControl'>;
  chatSessions: KeyedSlotReader<ChatSessionInfo>;
  controls: KeyedSlotReader<SessionControl[]>;
  title(rowId: string): string;
  log: PluginLog;
}

// What a row waits to pick: the values, read at each apply, and whether a wait still holds when it ends.
interface Pending {
  values(controls: readonly SessionControl[]): ModelAndEffort;
  holds(): boolean;
}

// Sets a row's model and effort controls, picked by role, as the user's own pick in the chat picker does: at a tag, to
// the settings as they are at the apply, leaving each role whose control the row's launch named (`launched`, kept until
// `forgetLaunch` after the opened row's first reconcile); at a set, to the values it names. `forget` drops all a closed
// row waits for. A row whose turn runs waits for that turn to end, a pick that starts a turn (a running row's
// model change) sends the roles after it to wait for that turn the same way, and a row chat holds with no controls yet
// waits for its first controls, in memory only. A tag's wait ends with the tag; a set's holds until it applies, and a
// later tag or set replaces it. A role the row's controls lack, or a value none of its choices holds, leaves that
// control as it is and logs why; a refused pick logs and leaves the rest.
export function createManagerControls(deps: ManagerControlsDeps): {
  launched(rowId: string, picks: Readonly<Record<string, string>>): void;
  forgetLaunch(rowId: string): void;
  forget(rowId: string): void;
  tagged(rowId: string): void;
  set(rowId: string, values: ModelAndEffort): void;
  finished(event: { sessionId: string; how: 'idle' | 'rested' }): void;
  controlsChanged(rowId: string): void;
} {
  const { chat, log } = deps;
  // Rows with picks waiting for their turn to end, each with the roles still to pick.
  const waitingForTurn = new Map<
    string,
    { roles: readonly TaggedRole[]; pending: Pending }
  >();
  // Rows waiting for chat to hold a control of them, until their controls come.
  const waitingForControls = new Map<string, Pending>();
  // Rows whose current wait already logged the wait for controls.
  const toldWaitForControls = new Set<string>();
  // Rows whose launch named controls, by control id, until their tag or the opened row's first reconcile.
  const launchPicks = new Map<string, ReadonlySet<string>>();

  const waitForControls = (rowId: string, pending: Pending): void => {
    waitingForControls.set(rowId, pending);
    if (toldWaitForControls.has(rowId)) {
      return;
    }
    toldWaitForControls.add(rowId);
    log(
      `model and effort wait for the controls of ${deps.title(rowId)}; a relaunch before they come drops them`,
    );
  };

  const isWorking = (rowId: string): boolean => {
    const session = deps.chatSessions.get(rowId);
    return session?.running === true && session.activity !== 'idle';
  };

  // Picks `setting` for the row's first control of `role`; 'attaching' when chat refused the row as still attaching, and
  // 'working' when the refusal came as the row's turn started: the next role would be refused the same.
  const pickRole = (
    rowId: string,
    controls: readonly SessionControl[],
    role: TaggedRole,
    setting: string,
  ): 'done' | 'attaching' | 'working' => {
    const title = deps.title(rowId);
    const control = controls.find((candidate) => candidate.role === role);
    if (control === undefined) {
      log(`${role} left as it is on ${title}: no ${role} control`);
      return 'done';
    }
    if (!control.choices.some((choice) => choice.value === setting)) {
      log(`${role} left as it is on ${title}: no choice ${setting}`);
      return 'done';
    }
    try {
      chat.pickControl(rowId, control.id, setting);
    } catch (error) {
      const reason = errorText(error);
      if (reason.endsWith(ATTACHING_REFUSAL_END)) {
        return 'attaching';
      }
      if (reason.startsWith(WORKING_REFUSAL_START) || isWorking(rowId)) {
        return 'working';
      }
      log(`${role} not set on ${title}: ${reason}`);
      return 'done';
    }
    log(`set ${role} to ${setting} on ${title}`);
    return 'done';
  };

  const waitForTurn = (
    rowId: string,
    roles: readonly TaggedRole[],
    pending: Pending,
    wasWaiting: boolean,
  ): void => {
    waitingForTurn.set(rowId, { roles, pending });
    if (!wasWaiting) {
      log(`model and effort wait for the turn to end on ${deps.title(rowId)}`);
    }
  };

  const apply = (
    rowId: string,
    roles: readonly TaggedRole[],
    pending: Pending,
    wasWaiting: boolean,
  ): void => {
    const controls = deps.controls.get(rowId) ?? [];
    const isHeldByChat = deps.chatSessions.get(rowId) !== undefined;
    if (isHeldByChat && controls.length === 0) {
      waitForControls(rowId, pending);
      return;
    }
    const values = pending.values(controls);
    for (const [index, role] of roles.entries()) {
      const setting = values[role];
      if (setting === '') {
        continue;
      }
      // An earlier pick of this apply can have started a turn, which refuses every pick until it ends.
      const outcome = isWorking(rowId)
        ? 'working'
        : pickRole(rowId, controls, role, setting);
      if (outcome === 'attaching') {
        waitForControls(rowId, pending);
        return;
      }
      if (outcome === 'working') {
        waitForTurn(rowId, roles.slice(index), pending, wasWaiting);
        return;
      }
    }
  };

  // A row whose turn runs waits for it to end; any other row takes the values now.
  // The wait is logged only when the row starts waiting, not on a re-wait after a turn end.
  const applyOnceIdle = (
    rowId: string,
    pending: Pending,
    roles: readonly TaggedRole[] = TAGGED_ROLES,
    wasWaiting = false,
  ): void => {
    if (isWorking(rowId)) {
      waitForTurn(rowId, roles, pending, wasWaiting);
      return;
    }
    apply(rowId, roles, pending, wasWaiting);
  };

  // Starts `pending` on the row in place of any wait it had.
  const start = (rowId: string, pending: Pending): void => {
    toldWaitForControls.delete(rowId);
    waitingForTurn.delete(rowId);
    waitingForControls.delete(rowId);
    applyOnceIdle(rowId, pending);
  };

  return {
    launched(rowId, picks) {
      launchPicks.set(rowId, new Set(Object.keys(picks)));
    },
    forgetLaunch(rowId) {
      launchPicks.delete(rowId);
    },
    forget(rowId) {
      launchPicks.delete(rowId);
      waitingForTurn.delete(rowId);
      waitingForControls.delete(rowId);
      toldWaitForControls.delete(rowId);
    },
    tagged(rowId) {
      const named = launchPicks.get(rowId) ?? new Set<string>();
      launchPicks.delete(rowId);
      // A role whose control the launch named keeps the launch's value.
      const isNamed = (
        controls: readonly SessionControl[],
        role: TaggedRole,
      ): boolean =>
        controls.some(
          (control) => control.role === role && named.has(control.id),
        );
      start(rowId, {
        values: (controls) => {
          const settings = deps.settings();
          return {
            model: isNamed(controls, 'model') ? '' : settings.model,
            effort: isNamed(controls, 'effort') ? '' : settings.effort,
          };
        },
        holds: () => deps.isManager(rowId),
      });
    },
    set(rowId, values) {
      start(rowId, { values: () => values, holds: () => true });
    },
    finished({ sessionId }) {
      const waiting = waitingForTurn.get(sessionId);
      if (waiting === undefined) {
        return;
      }
      waitingForTurn.delete(sessionId);
      if (waiting.pending.holds()) {
        applyOnceIdle(sessionId, waiting.pending, waiting.roles, true);
      }
    },
    controlsChanged(rowId) {
      const pending = waitingForControls.get(rowId);
      if (pending === undefined) {
        return;
      }
      const controls = deps.controls.get(rowId);
      if (controls?.length === 0) {
        return;
      }
      waitingForControls.delete(rowId);
      if (controls !== undefined && pending.holds()) {
        applyOnceIdle(rowId, pending);
      }
    },
  };
}
