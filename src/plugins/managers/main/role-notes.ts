import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { ChatMainExports } from '../../chat/contract';
import type { MailboxMainExports } from '../../mailbox/contract';
import { sendEvent } from './send-event';

export const TAGGED_NOTE = 'This session is now a manager.';

export const UNTAGGED_NOTE =
  'This session is no longer a manager: the manager rules above no longer apply.';

export interface RoleNotesDeps {
  mailbox: Pick<MailboxMainExports, 'send'>;
  chat: Pick<ChatMainExports, 'roleRules'>;
  // The managers `role` setting: the role that makes a row a manager.
  managerRole(): string;
  // The app's pinned manager rules from their latest read; null when they cannot be read. Never rejects.
  managerRules(): Promise<string | null>;
  // Whether the row's process runs: false for a resting row.
  processRuns(rowId: string): boolean;
  title(rowId: string): string;
  log: PluginLog;
}

// The tag's note: the role's rules, then the app's pinned manager rules, each when it was read.
export function taggedNote(
  roleRules: string | null,
  managerRules: string | null,
): string {
  const texts = [roleRules, managerRules].filter((text) => text !== null);
  return texts.length === 0
    ? TAGGED_NOTE
    : `${TAGGED_NOTE} Its manager rules, pinned at its next process start:\n\n${texts.join('\n\n')}`;
}

// Tells a row whose process runs that it became a manager, with its role's rules and the app's manager rules, or
// stopped being one, as a `role-changed` event through the mailbox, which leads the row's next turn. A tag's note goes
// once the rules are read, only while no newer change or forget came during the read; an untag's goes at once. A
// resting row is sent nothing, since its next process start carries its role, and so is a `quiet` change: a launch's
// first start, whose start carried the role, and the restore's reconcile. A note still owed at a process start the
// mailbox drops. A change back after a note went sends its own note, which leads the next turn after the first.
export function createRoleNotes(deps: RoleNotesDeps): {
  changed(rowId: string, role: string | null, quiet: boolean): void;
  forget(rowId: string): void;
} {
  const { chat, log } = deps;
  // Row id → raised by each change and forget: a rules read that settles sends its note only while the generation it
  // began at holds.
  const generations = new Map<string, number>();

  const generationOf = (rowId: string): number => generations.get(rowId) ?? 0;

  const raiseGeneration = (rowId: string): void => {
    generations.set(rowId, generationOf(rowId) + 1);
  };

  const send = (
    rowId: string,
    role: string | null,
    isManager: boolean,
    text: string,
  ): void => {
    const title = deps.title(rowId);
    log(`role note: ${title}`);
    sendEvent(
      deps.mailbox,
      rowId,
      text,
      { kind: 'role-changed', role, isManager },
      (reason) => log(`role note not sent to ${title}: ${reason}`),
    );
  };

  const sendTagged = (rowId: string, role: string): void => {
    const generationAtRead = generationOf(rowId);
    const roleRules = chat.roleRules(role).catch((error: unknown) => {
      log(`role rules of ${role} not read: ${errorText(error)}`);
      return null;
    });
    void Promise.all([roleRules, deps.managerRules()]).then(
      ([rules, managerRules]) => {
        if (generationOf(rowId) === generationAtRead) {
          send(rowId, role, true, taggedNote(rules, managerRules));
        }
      },
    );
  };

  return {
    changed(rowId, role, quiet) {
      raiseGeneration(rowId);
      if (quiet || !deps.processRuns(rowId)) {
        return;
      }
      const isTagged = role === deps.managerRole();
      if (isTagged) {
        sendTagged(rowId, role);
        return;
      }
      send(rowId, role, false, UNTAGGED_NOTE);
    },
    forget(rowId) {
      raiseGeneration(rowId);
    },
  };
}
