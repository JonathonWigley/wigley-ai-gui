import type { SendPrefix } from '../../chat/contract';
import { appNoteBlock } from '../../../shared/app-note';

// `<n> held message waits` or `<n> held messages wait`.
export function heldCountText(waiting: number): string {
  return waiting === 1
    ? '1 held message waits'
    : `${waiting} held messages wait`;
}

// The line that leads each message starting a held manager's turn: the stop hold, how many messages wait, and how the
// manager clears it.
export function heldNote(waiting: number): string {
  return (
    `[Stop hold] The user stopped one of your turns, so the mailbox holds every message to you: ${heldCountText(waiting)} ` +
    "(worker events, form hand-offs, workers' messages). They wait on the user, so name them in any answer about what " +
    'needs the user. Work the matter the user stopped you on; once you judge it closed, call move_on, say in your reply ' +
    'that you moved on, and ask whether the user wants anything more on it. Until then, end each reply with a line ' +
    `saying ${heldCountText(waiting)}.`
  );
}

export interface HeldPrefixDeps {
  // A row in the real state's managers; demo managers are never held.
  isManager(rowId: string): boolean;
  // The mailbox's `heldCount`.
  heldCount(rowId: string): number | null;
}

// Chat's send prefix reader that leads a held real manager's next turn with `heldNote` as an app note, which the
// transcript leaves out, and nothing for any other row.
export function createHeldPrefix(
  deps: HeldPrefixDeps,
): (row: { rowId: string }) => SendPrefix | null {
  return ({ rowId }) => {
    if (!deps.isManager(rowId)) {
      return null;
    }
    const waiting = deps.heldCount(rowId);
    return waiting === null
      ? null
      : {
          text: appNoteBlock('managers', heldNote(waiting)),
          delivered: () => undefined,
        };
  };
}
