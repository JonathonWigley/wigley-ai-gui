import type { KeyedSlotWriter } from '../../../contracts/state';
import {
  type RowActivity,
  type RowActivitySource,
  topActivity,
} from '../contract';

// Every session's activities in `sessionsActivitySlot`, one per source, in the
// order they were last set. `set` stores or, for null, removes the source's
// activity and returns whether the session's top changed, writing nothing when
// the sources stay equal in order and content; a session needs no row to hold
// activities. `top` is the session's `topActivity`. `forget` drops all of the
// session's activities.
export interface RowActivities {
  set(
    sessionId: string,
    sourceId: string,
    activity: RowActivity | null,
  ): boolean;
  top(sessionId: string): RowActivity | null;
  forget(sessionId: string): void;
}

export function createRowActivities(
  slot: KeyedSlotWriter<RowActivitySource[]>,
): RowActivities {
  const top = (sessionId: string): RowActivity | null =>
    topActivity(slot.get(sessionId) ?? []);

  return {
    set(sessionId, sourceId, activity) {
      const before = top(sessionId);
      const held = slot.get(sessionId) ?? [];
      const others = held.filter((source) => source.sourceId !== sourceId);
      const sources =
        activity === null ? others : [...others, { sourceId, activity }];
      if (sameSources(held, sources)) {
        return false;
      }
      if (sources.length === 0) {
        slot.delete(sessionId);
      } else {
        slot.set(sessionId, sources);
      }
      return !sameDrawnActivity(before, top(sessionId));
    },
    top,
    forget(sessionId) {
      slot.delete(sessionId);
    },
  };
}

function sameSources(
  first: readonly RowActivitySource[],
  second: readonly RowActivitySource[],
): boolean {
  return (
    first.length === second.length &&
    first.every(
      ({ sourceId, activity }, index) =>
        sourceId === second[index].sourceId &&
        activity.rank === second[index].activity.rank &&
        sameDrawnActivity(activity, second[index].activity),
    )
  );
}

function sameDrawnActivity(
  first: RowActivity | null,
  second: RowActivity | null,
): boolean {
  if (first === null || second === null) {
    return first === second;
  }
  return (
    first.word === second.word &&
    first.tone === second.tone &&
    first.emphasis === second.emphasis
  );
}
