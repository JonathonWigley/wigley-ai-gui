export interface PinMarksDeps {
  pinnedRows(): readonly string[];
  processRuns(rowId: string): boolean;
  loudBlocksOf(rowId: string): readonly (string | boolean | null)[] | null;
  pinsMoved(rowId: string): void;
}

const NOT_PINNED = '';

export function createPinMarks(deps: PinMarksDeps): {
  see(): void;
  check(): void;
  forget(rowId: string): void;
} {
  const lastKeys = new Map<string, string | null>();

  const see = (): void => {
    for (const rowId of deps.pinnedRows()) {
      if (deps.processRuns(rowId) && !lastKeys.has(rowId)) {
        lastKeys.set(rowId, null);
      }
    }
  };

  const keyOf = (rowId: string): string | null => {
    const blocks = deps.loudBlocksOf(rowId);
    return blocks === null ? null : JSON.stringify(blocks);
  };

  return {
    see,
    check() {
      see();
      const pinned = new Set(deps.pinnedRows());
      for (const [rowId, lastKey] of lastKeys) {
        if (!deps.processRuns(rowId)) {
          lastKeys.delete(rowId);
          continue;
        }
        const key = pinned.has(rowId) ? keyOf(rowId) : NOT_PINNED;
        if (key !== null && key !== lastKey) {
          lastKeys.set(rowId, key);
          deps.pinsMoved(rowId);
        }
      }
    },
    forget(rowId) {
      lastKeys.delete(rowId);
    },
  };
}
