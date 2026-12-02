import { compareText } from '../../../shared/key-hints';
import {
  NEEDS_YOU_ACTIVITY,
  type RowActivity,
  type RowActivitySource,
} from '../../sessions/contract';
import type { ManagerFootInput } from '../layouts/layout';

interface StateGroup {
  word: string;
  count: number;
  rank: number;
}

// The activity the worker's row shows: the highest rank, the later source winning a tie, as the slot holds them in
// last-set order; null with no source.
function topActivity(
  sources: readonly RowActivitySource[],
): RowActivity | null {
  let top: RowActivity | null = null;
  for (const { activity } of sources) {
    if (top === null || activity.rank >= top.rank) {
      top = activity;
    }
  }
  return top;
}

// `needs you` first, then the highest rank, then the word.
function compareGroups(a: StateGroup, b: StateGroup): number {
  const aNeedsYou = a.word === NEEDS_YOU_ACTIVITY.word;
  const bNeedsYou = b.word === NEEDS_YOU_ACTIVITY.word;
  if (aNeedsYou !== bNeedsYou) {
    return aNeedsYou ? -1 : 1;
  }
  return b.rank - a.rank || compareText(a.word, b.word);
}

// `1 worker` or `<n> workers`.
export function workersText(count: number): string {
  return count === 1 ? '1 worker' : `${count} workers`;
}

// A manager's foot line: its workers counted, then grouped by the word of the activity each one's row shows, a
// worker with no activity in no group: `3 workers · 1 needs you · 1 at manager · 1 working`.
export function managerFoot(
  workerIds: readonly string[],
  activities: (rowId: string) => readonly RowActivitySource[],
): ManagerFootInput {
  const groups = new Map<string, StateGroup>();
  for (const workerId of workerIds) {
    const top = topActivity(activities(workerId));
    if (top === null) {
      continue;
    }
    const group = groups.get(top.word);
    if (group === undefined) {
      groups.set(top.word, { word: top.word, count: 1, rank: top.rank });
    } else {
      group.count += 1;
      group.rank = Math.max(group.rank, top.rank);
    }
  }
  const ordered = [...groups.values()].sort(compareGroups);
  const text = [
    workersText(workerIds.length),
    ...ordered.map(({ word, count }) => `${count} ${word}`),
  ].join(' · ');
  return {
    workers: workerIds.length,
    states: ordered.map(({ word, count }) => ({ word, count })),
    text,
  };
}
