import type { PluginLog } from '../../../contracts/log';
import type { MailboxMainExports } from '../../mailbox/contract';
import { sendEvent } from './send-event';

export const TAGGED_NOTE =
  'This session is now a manager. Its rules come in the pinned instructions note, in this turn or a later one.';

export const UNTAGGED_NOTE =
  'This session is no longer a manager: the manager rules above no longer apply.';

export interface RoleNotesDeps {
  mailbox: Pick<MailboxMainExports, 'send'>;
  // The managers `role` setting: the role that makes a row a manager.
  managerRole(): string;
  // Whether the row's process runs: false for a resting row.
  processRuns(rowId: string): boolean;
  title(rowId: string): string;
  log: PluginLog;
}

// Tells a row whose process runs that it became a manager or stopped being one, as a `role-changed` event through the
// mailbox, sent at once, which leads the row's next turn; chat's pinned instructions note carries the rules. A
// resting row is sent nothing, since its next process start carries its role, and so is a `quiet` change: a launch's
// first start, whose start carried the role, and the restore's reconcile. A note still owed at a process start the
// mailbox drops.
export function createRoleNotes(deps: RoleNotesDeps): {
  changed(rowId: string, role: string | null, quiet: boolean): void;
} {
  const { log } = deps;
  return {
    changed(rowId, role, quiet) {
      if (quiet || !deps.processRuns(rowId)) {
        return;
      }
      const isManager = role === deps.managerRole();
      const title = deps.title(rowId);
      log(`role note: ${title}`);
      sendEvent(
        deps.mailbox,
        rowId,
        isManager ? TAGGED_NOTE : UNTAGGED_NOTE,
        { kind: 'role-changed', role, isManager },
        (reason) => log(`role note not sent to ${title}: ${reason}`),
      );
    },
  };
}
