import type {
  RowActivity,
  RowActivitySource,
} from '../../sessions/contract';

// The activity a row shows: the highest rank, the later source winning a tie, as the slot holds them in last-set
// order; null with no source.
export function topActivity(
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
