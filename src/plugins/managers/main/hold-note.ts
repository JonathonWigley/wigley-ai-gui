import type { SendPrefix } from '../../chat/contract';
import type { HookHandler } from '../../sessions/contract';
import { appNoteBlock } from '../../../shared/app-note';

export const HOLD_REMINDER_HOOK = 'managers.holdReminder';

// A reply names the hold when it holds the word `held`.
const NAMES_THE_HOLD = /\bheld\b/i;

const NO_REMINDER = { remind: false };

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

// The reminder to a held manager whose reply said nothing of the hold.
export function holdReminderText(waiting: number): string {
  return (
    `Your mailbox is held since the user's stop: ${heldCountText(waiting)}, and this reply does not say so. If the ` +
    'matter the user stopped you on is closed, call move_on now, tell the user you moved on and ask whether they want ' +
    `anything more on it. Otherwise end the reply with a line saying ${heldCountText(waiting)}.`
  );
}

export interface HoldReminderDeps {
  // A row in the real state's managers; demo managers are never held.
  isManager(rowId: string): boolean;
  // The mailbox's `heldCount`.
  heldCount(rowId: string): number | null;
}

// Answers the hold-reminder Stop hook: a stop of a held real manager with mail waiting whose reply, the hook's `reply`,
// does not name the hold is sent back with `holdReminderText`; every other request, one with no reply included, goes
// through.
export function createHoldReminder(deps: HoldReminderDeps): HookHandler {
  return async (session, request) => {
    const reply = replyOf(request);
    const isManagersStop =
      modeOf(request) === 'stop' && deps.isManager(session.id);
    if (!isManagersStop || reply === null) {
      return NO_REMINDER;
    }
    const waiting = deps.heldCount(session.id);
    const hidesWaitingMail =
      waiting !== null && waiting > 0 && !NAMES_THE_HOLD.test(reply);
    return hidesWaitingMail
      ? { remind: true, text: holdReminderText(waiting) }
      : NO_REMINDER;
  };
}

function modeOf(request: unknown): unknown {
  return typeof request === 'object' && request !== null
    ? (request as { mode?: unknown }).mode
    : undefined;
}

// The request's `reply`, the main agent's last text of the turn; null when it carries none.
function replyOf(request: unknown): string | null {
  const reply =
    typeof request === 'object' && request !== null
      ? (request as { reply?: unknown }).reply
      : undefined;
  return typeof reply === 'string' ? reply : null;
}
