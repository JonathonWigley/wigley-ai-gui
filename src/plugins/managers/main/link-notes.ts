import type { UserMessage } from '../../../contracts/agent';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { ChatMainExports } from '../../chat/contract';
import type { ManagersState } from '../contract';
import { releaseLine, workerNote } from './worker-note';

export interface LinkNotesDeps {
  chat: Pick<ChatMainExports, 'send' | 'sendIntoTurn'>;
  // Whether the row's process runs now.
  running(rowId: string): boolean;
  // The row's title, asked before the change commits, so a manager that ends keeps its name.
  title(rowId: string): string;
  // Calls `listener` with the row of each turn that starts, until the handle is disposed.
  onTurnStarted(listener: (rowId: string) => void): Disposable;
  log: PluginLog;
}

function managerOf(state: ManagersState, rowId: string): string | null {
  return Object.hasOwn(state.workers, rowId) ? state.workers[rowId] : null;
}

// Tells each worker of a change to its link once: the new manager's note on a new link or a move, the old manager's
// release line on a dropped link, and the note again when its manager's rules changed. A running worker gets it at
// once; a resting one at its next turn start, since a resume keeps the system prompt of the conversation's first
// request, and only the latest message it is owed. Sends by `sendIntoTurn`, else `send`. The row `launchedRowId` a
// launch just linked gets nothing: its start already carried the note. `dispose` stops hearing turn starts.
export function createLinkNotes(deps: LinkNotesDeps): {
  changed(
    before: ManagersState,
    after: ManagersState,
    launchedRowId: string | null,
  ): void;
  dispose(): void;
} {
  const { chat, log } = deps;
  // Row id → the latest message a resting worker is owed, sent at its next turn start.
  const pending = new Map<string, string>();

  // The message the change brings the worker, or null for none.
  const messageOf = (
    before: ManagersState,
    after: ManagersState,
    workerId: string,
  ): string | null => {
    const managerBefore = managerOf(before, workerId);
    const managerAfter = managerOf(after, workerId);
    if (managerAfter === null) {
      return managerBefore === null ? null : releaseLine(deps.title(managerBefore));
    }
    const { workerRules } = after.managers[managerAfter];
    const isNewLink = managerAfter !== managerBefore;
    const rulesChanged =
      !isNewLink && before.managers[managerAfter].workerRules !== workerRules;
    if (!isNewLink && !rulesChanged) {
      return null;
    }
    return workerNote({
      title: deps.title(managerAfter),
      rowId: managerAfter,
      rules: workerRules,
    });
  };

  // A rejection of `sendIntoTurn` ends the note: no `send` follows.
  const sendNote = (workerId: string, text: string): void => {
    const message: UserMessage = { text, images: [] };
    const workerTitle = deps.title(workerId);
    log(`link note: ${workerTitle}`);
    chat
      .sendIntoTurn(workerId, message)
      .then((joined) => (joined ? undefined : chat.send(workerId, message)))
      .catch((error: unknown) =>
        log(`link note not sent to ${workerTitle}: ${errorText(error)}`),
      );
  };

  const turnsHeard = deps.onTurnStarted((rowId) => {
    const text = pending.get(rowId);
    if (text === undefined) {
      return;
    }
    pending.delete(rowId);
    sendNote(rowId, text);
  });

  return {
    changed(before, after, launchedRowId) {
      const workerIds = new Set([
        ...Object.keys(before.workers),
        ...Object.keys(after.workers),
      ]);
      for (const workerId of workerIds) {
        const text =
          workerId === launchedRowId ? null : messageOf(before, after, workerId);
        if (text === null) {
          continue;
        }
        if (deps.running(workerId)) {
          pending.delete(workerId);
          sendNote(workerId, text);
        } else {
          pending.set(workerId, text);
        }
      }
    },
    dispose() {
      turnsHeard.dispose();
    },
  };
}
