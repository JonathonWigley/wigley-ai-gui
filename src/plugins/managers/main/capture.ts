import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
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

// Captures each message the user typed to a real manager as a hidden card in the manager's first ledger.
//
// `typed` resolves the new card's id, or null when nothing was captured: a row that is no manager, a slash command, a
// blank message with no image, a row with no domain ledger (logged), or a board write that failed (logged, no retry).
// It never rejects and posts nothing in the chat. `settled` resolves once every `typed` of the row made before it has
// settled, at once when none is in flight; it never rejects.
export interface Capture {
  typed(rowId: string, text: string, images: number): Promise<CardId | null>;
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

  return {
    typed(rowId, text, images) {
      if (!deps.isManager(rowId)) {
        return Promise.resolve(null);
      }
      const captured = captureText(text, images);
      if (captured === null) {
        return Promise.resolve(null);
      }
      const ledger = deps.ledgerOf(rowId);
      if (ledger === null) {
        deps.log(
          `capture: ${rowId} has no domain ledger; message not captured`,
        );
        return Promise.resolve(null);
      }
      const at = new Date(deps.now()).toISOString();
      const source = `chat:${deps.hostSessionId(rowId) ?? rowId}@${at}`;
      const capture = deps.board
        .capture(ledger, captured, source)
        .catch((error: unknown) => {
          deps.log(
            `capture: ${rowId} message not captured: ${errorText(error)}`,
          );
          return null;
        });
      track(rowId, capture);
      return capture;
    },
    async settled(rowId) {
      const row = inFlight.get(rowId);
      if (row !== undefined) {
        await Promise.all([...row]);
      }
    },
  };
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
