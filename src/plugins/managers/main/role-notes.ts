import type { MessageNotice } from '../../../contracts/agent';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { ChatMainExports } from '../../chat/contract';

export const TAGGED_NOTE = 'This session is now a manager.';

export const UNTAGGED_NOTE =
  'This session is no longer a manager: the manager rules above no longer apply.';

// The start of every role note's notice id.
const ROLE_NOTICE_ID_PREFIX = 'role:';

// Whether the notice is a role note's, which belongs to the row's own chat alone.
export function isRoleNotice(notice: MessageNotice): boolean {
  return notice.id.startsWith(ROLE_NOTICE_ID_PREFIX);
}

export interface RoleNotesDeps {
  chat: Pick<ChatMainExports, 'sendIntoTurn' | 'roleRules'>;
  // The managers `role` setting: the role that makes a row a manager.
  managerRole(): string;
  // The app's pinned manager rules from their latest read; null when they cannot be read. Never rejects.
  managerRules(): Promise<string | null>;
  // Whether the row's process runs: false for a resting row.
  processRuns(rowId: string): boolean;
  // Whether a turn runs on the row now: false for a resting row and for an idle one whose process runs.
  turnRuns(rowId: string): boolean;
  // Hears each row's turn start, chat's `turnStarted`.
  onTurnStarted(listener: (rowId: string) => void): Disposable;
  title(rowId: string): string;
  // The clock's epoch ms, read into each note's notice id.
  now(): number;
  log: PluginLog;
}

// What a row is owed: a tag's note, its text null while the role's rules are read, or an untag's, with its notice.
interface Owed {
  tagged: boolean;
  text: string | null;
  notice: MessageNotice;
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

// Tells a row whose process runs once that it became a manager, with its role's rules and the app's manager rules, or
// stopped being one, as a `note` notice from Managers. The note is built at the change and goes into the row's running
// turn, else into its next turn as that turn starts, by `sendIntoTurn` alone: a turn that does not take it leaves the
// row owed it again, unless a newer change or a forget came while the write was unsettled, and a row with no turn
// running is never sent a message of its own. A resting row is owed nothing, since its next process start carries its
// role. A change back before the note went cancels it, and a `quiet` change owes nothing and cancels what was owed: a
// launch's first start, whose start carried the role, and the restore's reconcile. `forget` drops what a row is owed.
// `dispose` stops hearing turn starts.
export function createRoleNotes(deps: RoleNotesDeps): {
  changed(rowId: string, role: string | null, quiet: boolean): void;
  forget(rowId: string): void;
  dispose(): void;
} {
  const { chat, log } = deps;
  const owed = new Map<string, Owed>();
  // Row id → raised by each change and forget: a rules read that settles builds its note, and a `sendIntoTurn` that
  // settles untaken re-owes its note, only while the generation it began at holds.
  const generations = new Map<string, number>();
  // Notes made so far, so two in one millisecond keep two notice ids.
  let noteCount = 0;

  const generationOf = (rowId: string): number => generations.get(rowId) ?? 0;

  const raiseGeneration = (rowId: string): void => {
    generations.set(rowId, generationOf(rowId) + 1);
  };

  const noticeOf = (rowId: string, tagged: boolean): MessageNotice => ({
    id: `${ROLE_NOTICE_ID_PREFIX}${rowId}:${deps.now()}:${noteCount++}`,
    from: 'Managers',
    kind: 'note',
    summary: tagged ? 'now a manager' : 'no longer a manager',
  });

  const deliver = (rowId: string): void => {
    const note = owed.get(rowId);
    if (note === undefined || note.text === null) {
      return;
    }
    owed.delete(rowId);
    const title = deps.title(rowId);
    const generationAtSend = generationOf(rowId);
    const oweUnlessSuperseded = (): void => {
      if (generationOf(rowId) === generationAtSend) {
        owed.set(rowId, note);
      }
    };
    chat
      .sendIntoTurn(rowId, { text: note.text, images: [], notice: note.notice })
      .then(
        (joined) => {
          if (joined) {
            log(`role note: ${title}`);
            return;
          }
          oweUnlessSuperseded();
        },
        (error: unknown) => {
          log(`role note not sent to ${title}: ${errorText(error)}`);
          oweUnlessSuperseded();
        },
      );
  };

  const owe = (rowId: string, note: Owed): void => {
    owed.set(rowId, note);
    if (deps.turnRuns(rowId)) {
      deliver(rowId);
    }
  };

  const oweTagged = (rowId: string, role: string): void => {
    const notice = noticeOf(rowId, true);
    owed.set(rowId, { tagged: true, text: null, notice });
    const generationAtRead = generationOf(rowId);
    const roleRules = chat.roleRules(role).catch((error: unknown) => {
      log(`role rules of ${role} not read: ${errorText(error)}`);
      return null;
    });
    void Promise.all([roleRules, deps.managerRules()]).then(
      ([rules, managerRules]) => {
        if (generationOf(rowId) === generationAtRead) {
          owe(rowId, {
            tagged: true,
            text: taggedNote(rules, managerRules),
            notice,
          });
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
      if (quiet || isChangeBack || !deps.processRuns(rowId)) {
        return;
      }
      if (isTagged) {
        oweTagged(rowId, role);
        return;
      }
      owe(rowId, {
        tagged: false,
        text: UNTAGGED_NOTE,
        notice: noticeOf(rowId, false),
      });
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
