import type { ProfilePlan } from '../contract';
import type { DetailsProfileInput } from '../layouts/layout';
import { formatDuration } from './usage-format';

const MINUTE_MS = 60_000;

export type ReadStatus = Pick<ProfilePlan, 'lastGoodAt' | 'error' | 'stale'>;

export function readState(
  status: ReadStatus,
  readAt: number | null,
): DetailsProfileInput['state'] {
  if (readAt === null) {
    return status.error === null ? 'loading' : 'error';
  }
  return status.stale ? 'stale' : 'fresh';
}

export function freshness(
  status: ReadStatus,
  readAt: number | null,
  now: number,
): string {
  if (readAt === null) {
    return status.error === null ? 'loading' : 'no good read yet';
  }
  if (status.stale) {
    return `stale, last good ${ago(now - (status.lastGoodAt ?? readAt))}`;
  }
  return `updated ${ago(now - readAt)}`;
}

function ago(ms: number): string {
  return ms < MINUTE_MS ? 'just now' : `${formatDuration(ms)} ago`;
}
