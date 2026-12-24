import type { SlotChange } from '../../contracts/state';

export interface SlotPushes {
  push(seq: number, change: SlotChange): void;
  flush(): void;
}

export function createSlotPushes(
  send: (seq: number, change: SlotChange) => void,
): SlotPushes {
  const held = new Map<number, SlotChange>();
  const written = new Map<string, Map<string, number | null>>();

  const supersede = (seq: number, id: string, key: string) => {
    const keys = written.get(id) ?? new Map<string, number | null>();
    written.set(id, keys);
    const last = keys.get(key);
    if (last === undefined) {
      keys.set(key, null);
      return;
    }
    if (last !== null) {
      held.delete(last);
    }
    keys.set(key, seq);
  };

  const flush = () => {
    const batch = [...held];
    held.clear();
    written.clear();
    for (const [seq, change] of batch) {
      send(seq, change);
    }
  };

  return {
    push(seq, change) {
      if (held.size === 0) {
        queueMicrotask(flush);
      }
      if (change.kind === 'cleared') {
        written.delete(change.id);
      } else if (change.kind !== 'list') {
        const key = change.kind === 'keyed' ? change.key : '';
        if (change.value === undefined) {
          written.get(change.id)?.delete(key);
        } else {
          supersede(seq, change.id, key);
        }
      }
      held.set(seq, change);
    },
    flush,
  };
}
