import type { UiState } from '../../../contracts/ui-state';
import { isStringArray } from '../../../shared/json';

const FOLDED_KEY = 'folded';

// The side bar rows the user folded, by row id, saved in `uiState` so a reload
// keeps them. An id stays while its row has no nested rows. `toggle` folds or
// unfolds the row and returns whether it is folded after; `forget` drops the
// ids of rows that left; `keepOnly` drops every id `isHeld` answers false for.
// Each change saves the list; a `forget` or `keepOnly` that drops nothing
// saves nothing.
export interface RowFolds {
  folded(): ReadonlySet<string>;
  toggle(sessionId: string): boolean;
  forget(sessionIds: readonly string[]): void;
  keepOnly(isHeld: (sessionId: string) => boolean): void;
}

// The list read once from `uiState`'s `folded`; any value but an array of
// strings reads as none and is replaced at the first change.
export function createRowFolds(uiState: UiState): RowFolds {
  const saved = uiState.get(FOLDED_KEY);
  let folded: ReadonlySet<string> = new Set(isStringArray(saved) ? saved : []);
  const save = (next: Set<string>) => {
    folded = next;
    uiState.set(FOLDED_KEY, [...next]);
  };
  const keepOnly = (isHeld: (sessionId: string) => boolean) => {
    const kept = new Set([...folded].filter(isHeld));
    if (kept.size !== folded.size) {
      save(kept);
    }
  };
  return {
    folded: () => folded,
    toggle(sessionId) {
      const next = new Set(folded);
      const isFolded = !next.delete(sessionId);
      if (isFolded) {
        next.add(sessionId);
      }
      save(next);
      return isFolded;
    },
    forget(sessionIds) {
      keepOnly((sessionId) => !sessionIds.includes(sessionId));
    },
    keepOnly,
  };
}
