import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { ChatMainExports } from '../../chat/contract';
import { sendIntoTurnOrSend } from './send-into-turn-or-send';

export const TAGGED_NOTE = 'This session is now a manager.';

export const UNTAGGED_NOTE =
  'This session is no longer a manager: the manager rules above no longer apply.';

export interface RoleNotesDeps {
  chat: Pick<ChatMainExports, 'send' | 'sendIntoTurn' | 'roleRules'>;
  // The managers `role` setting: the role that makes a row a manager.
  managerRole(): string;
  // The app's pinned manager rules, read afresh; null when they cannot be read. Never rejects.
  managerRules(): Promise<string | null>;
  // Whether a turn runs on the row now: false for a resting row and for an idle one whose process runs.
  turnRuns(rowId: string): boolean;
  // Hears each row's turn start, chat's `turnStarted`.
  onTurnStarted(listener: (rowId: string) => void): Disposable;
  title(rowId: string): string;
  log: PluginLog;
}

// What a row is owed: a tag's note, its text null while the role's rules are read, or an untag's.
interface Owed {
  tagged: boolean;
  text: string | null;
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

// Tells a row once that it became a manager, with its role's rules and the app's manager rules, or stopped being one. The note is built at the
// change and goes into the row's running turn, else into its next turn as that turn starts, through
// `sendIntoTurnOrSend`; a row with no turn running is never sent a message of its own. A change back before the note
// went cancels it, and a `quiet` change owes nothing and cancels what was owed: a launch's first start, whose start
// carried the role, and the reconcile. `forget` drops what a row is owed. `dispose` stops hearing turn starts.
export function createRoleNotes(deps: RoleNotesDeps): {
  changed(rowId: string, role: string | null, quiet: boolean): void;
  forget(rowId: string): void;
  dispose(): void;
} {
  const { chat, log } = deps;
  const owed = new Map<string, Owed>();
  // Row id → raised by each change and forget: a rules read that settles builds its note only while the generation it
  // began at holds.
  const generations = new Map<string, number>();

  const generationOf = (rowId: string): number => generations.get(rowId) ?? 0;

  const raiseGeneration = (rowId: string): void => {
    generations.set(rowId, generationOf(rowId) + 1);
  };

  const deliver = (rowId: string): void => {
    const note = owed.get(rowId);
    if (note === undefined || note.text === null) {
      return;
    }
    owed.delete(rowId);
    const title = deps.title(rowId);
    log(`role note: ${title}`);
    sendIntoTurnOrSend(chat, rowId, note.text, (reason) =>
      log(`role note not sent to ${title}: ${reason}`),
    );
  };

  const owe = (rowId: string, note: Owed): void => {
    owed.set(rowId, note);
    if (deps.turnRuns(rowId)) {
      deliver(rowId);
    }
  };

  const oweTagged = (rowId: string, role: string): void => {
    owed.set(rowId, { tagged: true, text: null });
    const generationAtRead = generationOf(rowId);
    const roleRules = chat.roleRules(role).catch((error: unknown) => {
      log(`role rules of ${role} not read: ${errorText(error)}`);
      return null;
    });
    void Promise.all([roleRules, deps.managerRules()]).then(
      ([rules, managerRules]) => {
        if (generationOf(rowId) === generationAtRead) {
          owe(rowId, { tagged: true, text: taggedNote(rules, managerRules) });
        }
      },
    );
  };

  const turnStarts = deps.onTurnStarted(deliver);

  return {
    changed(rowId, role, quiet) {
      raiseGeneration(rowId);
      const before = owed.get(rowId);
      owed.delete(rowId);
      const isTagged = role === deps.managerRole();
      const isChangeBack = before !== undefined && before.tagged !== isTagged;
      if (quiet || isChangeBack) {
        return;
      }
      if (isTagged) {
        oweTagged(rowId, role);
        return;
      }
      owe(rowId, { tagged: false, text: UNTAGGED_NOTE });
    },
    forget(rowId) {
      owed.delete(rowId);
      raiseGeneration(rowId);
    },
    dispose() {
      turnStarts.dispose();
    },
  };
}
