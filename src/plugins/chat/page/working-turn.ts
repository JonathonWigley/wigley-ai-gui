import { type ChatEntry, MAIN_AGENT_ID } from '../../../contracts/agent';
import type { SessionCompaction } from '../contract';
import type {
  DoneWorkingInput,
  LiveWorkingInput,
  WorkingInput,
  WorkingState,
} from '../layouts/layout';
import { isStep, type StepEntry } from './activity-runs';
import { messageToolText } from './message-tools';

type ResultEntry = Extract<ChatEntry, { kind: 'result' }>;

// The activity dock's input while the session works. The turn starts at the
// later of the last `user` entry and the first entry after the last `result`
// entry; with neither, it is every entry. A turn with no entries starts at
// `now`. Steps leave out subagents' steps and the message tool entries
// `isMessageTool` makes (`messageToolText`), and the state reads the main
// agent's entries only. While `compaction` is not null the time counts from its
// start, and the state is `compacting`, or `restarting` for a restart, whatever
// the turn does; for `note`, the note step before a restart, the state is the
// turn's and the input names no compaction.
export function workingInput(
  entries: readonly ChatEntry[],
  now: number,
  compaction: SessionCompaction | null,
  isMessageTool: (entry: ChatEntry) => boolean,
): LiveWorkingInput {
  const turn = entries.slice(turnStart(entries));
  const steps = dockSteps(turn, isMessageTool);
  if (compaction !== null && compaction.trigger !== 'note') {
    return {
      state: compaction.trigger === 'restart' ? 'restarting' : 'compacting',
      steps,
      startedAt: compaction.startedAt,
      now,
      compaction: compactionLabel(compaction),
    };
  }
  return {
    state: turnState(turn),
    steps,
    startedAt: compaction?.startedAt ?? (turn.length > 0 ? turn[0].at : now),
    now,
    compaction: null,
  };
}

// What started the compaction, as the dock reads it; the dock never draws
// `note`'s.
export function compactionLabel(compaction: SessionCompaction): string {
  switch (compaction.trigger) {
    case 'app':
    case 'note':
    case 'restart':
      return compaction.reason ?? 'auto';
    case 'manual':
      return '/compact';
    case 'harness':
      return 'autocompact';
  }
}

// Whether the running turn holds no entries: the last entry is a `result`,
// or there are none.
export function isTurnEmpty(entries: readonly ChatEntry[]): boolean {
  return turnStart(entries) >= entries.length;
}

// The activity dock's finished line once the session is idle: the turn is
// every entry from the last `user` entry on (every entry with none), results
// before the last one included, its steps as `workingInput` reads them. Null
// when the turn holds no `result`.
export function doneInput(
  entries: readonly ChatEntry[],
  isMessageTool: (entry: ChatEntry) => boolean,
): DoneWorkingInput | null {
  const lastUser = entries.findLastIndex((entry) => entry.kind === 'user');
  const turn = entries.slice(Math.max(lastUser, 0));
  const results = turn.filter(
    (entry): entry is ResultEntry => entry.kind === 'result',
  );
  const lastResult = results.at(-1);
  if (lastResult === undefined) {
    return null;
  }
  return {
    state: 'done',
    steps: dockSteps(turn, isMessageTool),
    startedAt: turn[0].at,
    endedAt: lastResult.at,
    stopReason: lastResult.stopReason,
    costUsd: costOf(results),
  };
}

// How many steps the turn ending at result `resultId` took: the main agent's
// steps from that turn's start, the later of the last `user` entry and the
// previous result. `entries` are as the list shows them, so a message tool
// entry is already a message and the count matches the dock's steps.
export function resultStepCount(
  entries: readonly ChatEntry[],
  resultId: string,
): number {
  const before = entries.slice(
    0,
    entries.findIndex((entry) => entry.id === resultId),
  );
  return before.slice(turnStart(before)).filter(isMainStep).length;
}

// The Main agent section's summary: a live dock's time as `m:ss`, `h:mm:ss` from
// one hour, a negative span reading `0:00`; null for a finished turn or no turn.
export function dockSummary(input: WorkingInput | null): string | null {
  if (input === null || input.state === 'done') {
    return null;
  }
  const total = Math.floor(Math.max(0, input.now - input.startedAt) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  if (hours === 0) {
    return `${minutes}:${seconds}`;
  }
  return `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`;
}

function turnStart(entries: readonly ChatEntry[]): number {
  const lastUser = entries.findLastIndex((entry) => entry.kind === 'user');
  const lastResult = entries.findLastIndex((entry) => entry.kind === 'result');
  return Math.max(lastUser, lastResult + 1);
}

function turnState(turn: readonly ChatEntry[]): WorkingState {
  if (
    turn.some((entry) => entry.kind === 'permission' && entry.answer === null)
  ) {
    return 'waiting';
  }
  if (
    turn.some(
      (entry) =>
        entry.kind === 'tool' &&
        entry.agentId === MAIN_AGENT_ID &&
        entry.result === null,
    )
  ) {
    return 'working';
  }
  const last = turn.findLast(
    (entry) => !('agentId' in entry) || entry.agentId === MAIN_AGENT_ID,
  );
  if (last?.kind === 'assistant' && last.streaming) {
    return 'writing';
  }
  return 'thinking';
}

// Every step but a subagent's.
function isMainStep(entry: ChatEntry): entry is StepEntry {
  return (
    isStep(entry) && (entry.kind === 'raw' || entry.agentId === MAIN_AGENT_ID)
  );
}

// The steps the dock shows of `turn`: its main steps but the message tool
// entries (`messageToolText`), which chat draws as messages.
function dockSteps(
  turn: readonly ChatEntry[],
  isMessageTool: (entry: ChatEntry) => boolean,
): StepEntry[] {
  return turn.filter(
    (entry): entry is StepEntry =>
      isMainStep(entry) && messageToolText(entry, isMessageTool) === null,
  );
}

// The sum of the results' non-null costs; null when none has one.
function costOf(results: readonly ResultEntry[]): number | null {
  return results.reduce<number | null>(
    (sum, result) =>
      result.costUsd === null ? sum : (sum ?? 0) + result.costUsd,
    null,
  );
}
