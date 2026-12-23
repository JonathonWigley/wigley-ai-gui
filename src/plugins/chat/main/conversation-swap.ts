import type { ChatEntry } from '../../../contracts/agent';
import type { Timers } from '../../../contracts/ambient';
import type { PluginLog } from '../../../contracts/log';
import { CARRIED_TEXT_MARKER_START } from '../../../shared/carried-text';
import { joinParts } from '../../../shared/message-parts';
import type {
  CarriedStart,
  OutgoingMessage,
  PostedApproval,
  SwapOutcome,
} from '../contract';
import type { CarriedSwap } from './carried-conversations';
import type { RowPins } from './row-pins';

export const SWAP_START_LIMIT_MS = 120_000;

export const SWAP_TERM_AFTER_MS = 15_000;

export interface SwapRequest {
  build: () => Promise<CarriedStart | null>;
  reason: string;
  beforeTokens: number | null;
  goOnText: string;
}

export interface SwapRecord {
  from: string;
  to: string | null;
  fromProcessId: string;
  toProcessId: string | null;
  message: OutgoingMessage | null;
  mailIds: readonly number[];
  pins: RowPins;
  path: string;
  line: { beforeTokens: number | null; reason: string; startedAt: number };
}

export type SwapStage = 'building' | 'ending' | 'starting' | 'written' | 'done';

export interface SwapCall {
  readonly outcome: Promise<SwapOutcome>;
  startLimit(onPassed: () => void): void;
  settle(outcome: SwapOutcome): void;
}

export function isFirstMessage(entry: ChatEntry): boolean {
  return (
    entry.kind === 'user' && entry.text.startsWith(CARRIED_TEXT_MARKER_START)
  );
}

export function openSwapCall(timers: Timers): SwapCall {
  const { promise, resolve } = Promise.withResolvers<SwapOutcome>();
  let limit: number | null = null;
  let isSettled = false;

  function clearLimit() {
    if (limit !== null) {
      timers.clear(limit);
      limit = null;
    }
  }

  return {
    outcome: promise,
    startLimit(onPassed) {
      if (isSettled) {
        return;
      }
      clearLimit();
      limit = timers.set(() => {
        limit = null;
        onPassed();
      }, SWAP_START_LIMIT_MS);
    },
    settle(outcome) {
      isSettled = true;
      clearLimit();
      resolve(outcome);
    },
  };
}

export function swapLeadOf(
  start: CarriedStart,
  saved: readonly PostedApproval[],
  log: PluginLog,
): string {
  const lines = start.approvals.flatMap(({ roundId, action }) => {
    const approval = saved.find(
      (held) => held.roundId === roundId && held.action === action,
    );
    if (approval === undefined) {
      log(
        `approval of ${action} in round ${roundId ?? 'none'} not carried: the row holds no text for it`,
      );
      return [];
    }
    return [approval.text];
  });
  return joinParts([start.text, lines.join('\n')]);
}

export function carriedSwapOf(
  record: SwapRecord,
  to: string,
  now: number,
): CarriedSwap {
  const { beforeTokens, reason, startedAt } = record.line;
  return {
    from: record.from,
    to,
    at: now,
    line: {
      beforeTokens,
      afterTokens: null,
      reason,
      durationMs: now - startedAt,
      path: record.path,
    },
  };
}

export function restartEntryIdOf(to: string): string {
  return `restart:${to}`;
}

export function restartEntryOf({ to, at, line }: CarriedSwap): ChatEntry {
  return { kind: 'restart', id: restartEntryIdOf(to), at, ...line, raw: [] };
}

export function withEntryBefore(
  entries: readonly ChatEntry[],
  entry: ChatEntry,
  beforeId: string | null,
): readonly ChatEntry[] {
  const index = entries.findIndex(({ id }) => id === beforeId);
  return index === -1
    ? [...entries, entry]
    : [...entries.slice(0, index), entry, ...entries.slice(index)];
}
