import type { TurnBlock } from '../../../contracts/agent';
import type { OsName } from '../../../contracts/platform';
import { resetTimeText } from '../../../shared/clock-text';
import { formatDuration } from '../../../shared/format-duration';

// What an agent is owed for one reason, summed over its pauses.
export interface OwedPause {
  reason: string;
  why: string;
  startedAt: number;
  ms: number;
  resetsAt: number | null;
}

export const STOPPED_WHY = 'the user stopped you';
export const REQUEST_WHYS = {
  network: 'the network was out, so requests could not be sent',
  provider: "the model's provider was refusing requests",
} as const;

export function sleepWhy(os: OsName): string {
  return os === 'macos' ? 'the Mac was asleep' : 'the computer was asleep';
}

export function blockWhy(block: TurnBlock): string {
  switch (block.reason) {
    case 'limit':
      return `a limit was reached ("${block.message.trim().split('\n')[0]}")`;
    case 'signIn':
      return 'the sign-in had expired';
    case 'contextFull':
      return 'the context window was full';
  }
}

export function pauseLine(pause: OwedPause, now: number): string {
  const reset =
    pause.resetsAt === null
      ? ''
      : `, which resets at ${resetTimeText(pause.resetsAt, now)}`;
  return `Paused ${formatDuration(pause.ms)}: ${pause.why}${reset}.`;
}

export function ranLine(tool: string, ranMs: number): string {
  const call = tool === 'Bash' ? 'command' : 'call';
  return `This ${call} ran for ${formatDuration(ranMs)}.`;
}
