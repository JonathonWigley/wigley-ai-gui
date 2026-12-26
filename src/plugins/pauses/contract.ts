import type { DependencyKey, EventShape } from '../../contracts/plugin';

export interface PauseStart {
  // The row's id.
  sessionId: string;
  // An open set: a new source names its own.
  reason: string;
  // The words after "Paused 5m 02s: ", with no full stop.
  why: string;
  // Epoch ms.
  at: number;
  // The main agent, or every agent running in the session.
  holdsUp: 'main' | 'running';
  // Epoch ms; told after `why`.
  resetsAt?: number;
}

export interface OpenPause {
  // Epoch ms. A second call does nothing.
  end(at: number): void;
}

// `pausedMs` leaves out the sleep inside the pause, which is a `sleep` pause
// of its own. `agentIds` are the agents it held up.
export interface EndedPause {
  sessionId: string;
  reason: string;
  why: string;
  startedAt: number;
  endedAt: number;
  pausedMs: number;
  resetsAt: number | null;
  agentIds: readonly string[];
}

export interface PausesMainExports {
  // Stopping the plugin that began a pause ends it.
  begin(pause: PauseStart): OpenPause;
}

export interface PausesMainEvents extends EventShape {
  ended: EndedPause;
}

export const pausesMainKey: DependencyKey<PausesMainExports, 'main', 'pauses'> =
  {
    id: 'pauses',
    process: 'main',
  };

// The hook `agent-plugin/scripts/pauses/hook.py` asks after a tool call:
// `{ "toolUseId": str, "tool": str, "durationMs": int | null }`, answered `{ "text"?: str }`.
export const PAUSES_HOOK_TOOL_ENDED = 'pauses.toolEnded';
