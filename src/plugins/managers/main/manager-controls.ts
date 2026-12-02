import { CONTROL_ROLES, type SessionControl } from '../../../contracts/agent';
import type { PluginLog } from '../../../contracts/log';
import type { KeyedSlotReader } from '../../../contracts/state';
import { errorText } from '../../../shared/error-text';
import type { ChatMainExports, ChatSessionInfo } from '../../chat/contract';

// The end of chat's refusal of a row whose attach has not settled.
const ATTACHING_REFUSAL_END = ' is still attaching';

// The start of the claude-code harness's refusal of a control change while the agent works.
const WORKING_REFUSAL_START = 'The agent is working';

// The roles a tag sets, in order: a model change can change which effort values hold.
const TAGGED_ROLES = [CONTROL_ROLES.model, CONTROL_ROLES.effort] as const;

type TaggedRole = (typeof TAGGED_ROLES)[number];

export interface ManagerControlsDeps {
  settings(): { model: string; effort: string };
  // Whether the row is a manager in the real state, the demo step's left out.
  isManager(rowId: string): boolean;
  chat: Pick<ChatMainExports, 'pickControl'>;
  chatSessions: KeyedSlotReader<ChatSessionInfo>;
  controls: KeyedSlotReader<SessionControl[]>;
  title(rowId: string): string;
  log: PluginLog;
}

// Sets a row's model and effort controls, picked by role, to the settings as they are at the apply, as the user's own
// pick in the chat picker does; `tagged` is the only start. A row whose turn runs waits for that turn to end, a pick
// that starts a turn (a running row's model change) sends the roles after it to wait for that turn the same way, and a row
// chat holds with no controls yet waits for its first controls, in memory only. A role the row's controls lack, or a
// setting none of its choices holds, leaves that control as it is and logs why; a refused pick logs and leaves the tag.
export function createManagerControls(deps: ManagerControlsDeps): {
  tagged(rowId: string): void;
  finished(event: { sessionId: string; how: 'idle' | 'rested' }): void;
  controlsChanged(rowId: string): void;
} {
  const { chat, log } = deps;
  // Rows with picks waiting for their turn to end, each with the roles still to pick.
  const waitingForTurn = new Map<string, readonly TaggedRole[]>();
  // Rows tagged before chat held a control of them, until their controls come.
  const waitingForControls = new Set<string>();
  // Rows whose current tag already logged the wait for controls.
  const toldWaitForControls = new Set<string>();

  const waitForControls = (rowId: string): void => {
    waitingForControls.add(rowId);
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
    wasWaiting: boolean,
  ): void => {
    waitingForTurn.set(rowId, roles);
    if (!wasWaiting) {
      log(`model and effort wait for the turn to end on ${deps.title(rowId)}`);
    }
  };

  const apply = (
    rowId: string,
    roles: readonly TaggedRole[],
    wasWaiting: boolean,
  ): void => {
    const controls = deps.controls.get(rowId) ?? [];
    const isHeldByChat = deps.chatSessions.get(rowId) !== undefined;
    if (isHeldByChat && controls.length === 0) {
      waitForControls(rowId);
      return;
    }
    const settings = deps.settings();
    const settingOf: Record<TaggedRole, string> = {
      model: settings.model,
      effort: settings.effort,
    };
    for (const [index, role] of roles.entries()) {
      const setting = settingOf[role];
      if (setting === '') {
        continue;
      }
      // An earlier pick of this apply can have started a turn, which refuses every pick until it ends.
      const outcome = isWorking(rowId)
        ? 'working'
        : pickRole(rowId, controls, role, setting);
      if (outcome === 'attaching') {
        waitForControls(rowId);
        return;
      }
      if (outcome === 'working') {
        waitForTurn(rowId, roles.slice(index), wasWaiting);
        return;
      }
    }
  };

  // A row whose turn runs waits for it to end; any other row takes the settings now.
  // The wait is logged only when the row starts waiting, not on a re-wait after a turn end.
  const applyOnceIdle = (
    rowId: string,
    roles: readonly TaggedRole[] = TAGGED_ROLES,
    wasWaiting = false,
  ): void => {
    if (isWorking(rowId)) {
      waitForTurn(rowId, roles, wasWaiting);
      return;
    }
    apply(rowId, roles, wasWaiting);
  };

  return {
    tagged(rowId) {
      toldWaitForControls.delete(rowId);
      waitingForTurn.delete(rowId);
      applyOnceIdle(rowId);
    },
    finished({ sessionId }) {
      const roles = waitingForTurn.get(sessionId);
      if (roles === undefined) {
        return;
      }
      waitingForTurn.delete(sessionId);
      if (deps.isManager(sessionId)) {
        applyOnceIdle(sessionId, roles, true);
      }
    },
    controlsChanged(rowId) {
      if (!waitingForControls.has(rowId)) {
        return;
      }
      const controls = deps.controls.get(rowId);
      if (controls?.length === 0) {
        return;
      }
      waitingForControls.delete(rowId);
      if (controls !== undefined && deps.isManager(rowId)) {
        applyOnceIdle(rowId);
      }
    },
  };
}
