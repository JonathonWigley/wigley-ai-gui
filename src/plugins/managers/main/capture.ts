import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { FormsMainEvents } from '../../forms/contract';
import type { CardId } from '../contract';
import type { BoardWriter } from './board-writer';

// A harness slash command (`/compact`, `/clear now`); a path such as `/Users/you/a.ts` is no command.
const SLASH_COMMAND = /^\/[A-Za-z][\w:-]*(\s|$)/;

export interface CaptureDeps {
  // A row in the real state's managers; demo managers are left out.
  isManager(rowId: string): boolean;
  // The row's first domain ledger, root first; null while its domain is pending.
  ledgerOf(rowId: string): string | null;
  hostSessionId(rowId: string): string | null;
  board: Pick<BoardWriter, 'capture'>;
  now(): number;
  log: PluginLog;
}

// A form's notes as forms publishes them.
export type FormNotesEvent = FormsMainEvents['notesSubmitted'];

// Captures each message the user typed to a real manager, and the notes of each form the user submitted for one, as a
// hidden card in the manager's first ledger.
//
// `typed` resolves the new card's id, or null when nothing was captured: a row that is no manager, a slash command, a
// blank message with no image, a row with no domain ledger (logged), or a board write that failed (logged, no retry).
// It never rejects and posts nothing in the chat. `formNotes` captures `text` (formNotesText) with the source
// `form:<roundId>@<ISO time>`, skipping and logging as `typed` does; it returns at once, its capture already counted
// in `settled`. `settled` resolves once every `typed` and `formNotes` of the row made before it has settled, at once
// when none is in flight; it never rejects.
export interface Capture {
  typed(rowId: string, text: string, images: number): Promise<CardId | null>;
  formNotes(managerRowId: string, text: string, roundId: string): void;
  settled(rowId: string): Promise<void>;
}

export function createCapture(deps: CaptureDeps): Capture {
  const inFlight = new Map<string, Set<Promise<unknown>>>();

  const track = (rowId: string, capture: Promise<unknown>): void => {
    let row = inFlight.get(rowId);
    if (row === undefined) {
      row = new Set();
      inFlight.set(rowId, row);
    }
    const held = row;
    held.add(capture);
    void capture.then(() => {
      held.delete(capture);
      if (held.size === 0 && inFlight.get(rowId) === held) {
        inFlight.delete(rowId);
      }
    });
  };

  // Captures `text` into the real manager `rowId`'s first ledger with the source `<origin>@<ISO time>`, counted in
  // `settled`; null for a row that is no manager or has no ledger (logged), and a failed write logs and resolves null.
  const captureInto = (
    rowId: string,
    text: string,
    origin: string,
    what: string,
  ): Promise<CardId | null> => {
    if (!deps.isManager(rowId)) {
      return Promise.resolve(null);
    }
    const ledger = deps.ledgerOf(rowId);
    if (ledger === null) {
      deps.log(`capture: ${rowId} has no domain ledger; ${what} not captured`);
      return Promise.resolve(null);
    }
    const at = new Date(deps.now()).toISOString();
    const capture = deps.board
      .capture(ledger, text, `${origin}@${at}`)
      .catch((error: unknown) => {
        deps.log(`capture: ${rowId} ${what} not captured: ${errorText(error)}`);
        return null;
      });
    track(rowId, capture);
    return capture;
  };

  return {
    typed(rowId, text, images) {
      const captured = captureText(text, images);
      if (captured === null) {
        return Promise.resolve(null);
      }
      const origin = `chat:${deps.hostSessionId(rowId) ?? rowId}`;
      return captureInto(rowId, captured, origin, 'message');
    },
    formNotes(managerRowId, text, roundId) {
      void captureInto(managerRowId, text, `form:${roundId}`, 'form notes');
    },
    async settled(rowId) {
      const row = inFlight.get(rowId);
      if (row !== undefined) {
        await Promise.all(row);
      }
    },
  };
}

// The manager a form's notes go to: the session that showed the form when it is a real manager, else the form's owner
// when it is one, else null.
export function formNotesManager(
  event: Pick<FormNotesEvent, 'presenterRowId' | 'ownerRowId'>,
  isManager: (rowId: string) => boolean,
): string | null {
  if (isManager(event.presenterRowId)) {
    return event.presenterRowId;
  }
  return isManager(event.ownerRowId) ? event.ownerRowId : null;
}

// The card text for a form's notes: a head line naming the form and its round, then one `<label>: <text>` line per
// note, in the event's order.
export function formNotesText(
  event: Pick<FormNotesEvent, 'heading' | 'roundId' | 'notes'>,
): string {
  return [
    `Notes on the form "${event.heading}" (round ${event.roundId}):`,
    ...event.notes.map((note) => `${note.label}: ${note.text}`),
  ].join('\n');
}

// The card text for a typed message: the text trimmed, with ` [1 image]` or ` [<n> images]` after it, or the image tag
// alone for an images-only message; null for a slash command and for blank text with no image.
export function captureText(text: string, images: number): string | null {
  const trimmed = text.trim();
  if (SLASH_COMMAND.test(trimmed)) {
    return null;
  }
  const imageTag =
    images === 0 ? null : images === 1 ? '[1 image]' : `[${images} images]`;
  if (trimmed === '') {
    return imageTag;
  }
  return imageTag === null ? trimmed : `${trimmed} ${imageTag}`;
}
