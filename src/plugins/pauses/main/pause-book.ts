import { MAIN_AGENT_ID } from '../../../contracts/agent';
import type { EndedPause, OpenPause, PauseStart } from '../contract';
import type { OwedPause } from './pause-text';
import type { Slept } from './sleep-watch';

const SHORTEST_TOLD_MS = 60_000;

export interface BookedPause extends OpenPause {
  startedAt: number;
  // Ends the pause and tells no one of it.
  discard(): void;
}

export interface TakenPauses {
  // One per reason, in the order they began.
  pauses: readonly OwedPause[];
  // Owes them again.
  giveBack(): void;
}

// The one record of pauses: those open, and what each agent is still owed.
export interface PauseBook {
  begin(pause: PauseStart): BookedPause;
  // Called at the moment a gap is found, with the agents running then: what it
  // returns books the sleep to each and takes it off the pauses open then.
  sleepers(
    sessionId: string,
    agentIds: readonly string[],
    why: string,
  ): (slept: Slept) => void;
  // Takes what the agent is owed for each reason that adds up to a minute;
  // null when none does.
  take(sessionId: string, agentId: string): TakenPauses | null;
  // Whether any agent of the session is owed a pause, however short.
  owesAny(sessionId: string): boolean;
  subagentEnded(sessionId: string, agentId: string): void;
  // Drops every pause of the session, open ones included.
  forget(sessionId: string): void;
}

export interface PauseBookDeps {
  agentsOf(sessionId: string): string[];
  isSubagentRunning(sessionId: string, agentId: string): boolean;
  // Runs `run` once every sleep found so far is booked.
  afterReadings(run: () => void): void;
  ended(pause: EndedPause): void;
}

interface OpenEntry {
  agentIds: readonly string[];
  // Each agent's sleeps since the pause began. One that came after its end can
  // be among them: an end is sometimes found late.
  sleeps: Map<string, Slept[]>;
}

interface Row {
  open: Set<OpenEntry>;
  owed: Map<string, Map<string, OwedPause>>;
}

export function createPauseBook(deps: PauseBookDeps): PauseBook {
  const rows = new Map<string, Row>();

  function rowOf(sessionId: string): Row {
    let row = rows.get(sessionId);
    if (row === undefined) {
      row = { open: new Set(), owed: new Map() };
      rows.set(sessionId, row);
    }
    return row;
  }

  // An earlier pause of the same reason keeps the newer one's words.
  function owe(row: Row, agentId: string, pause: OwedPause) {
    let owed = row.owed.get(agentId);
    if (owed === undefined) {
      owed = new Map();
      row.owed.set(agentId, owed);
    }
    const held = owed.get(pause.reason);
    const newer =
      held !== undefined && held.startedAt > pause.startedAt ? held : pause;
    owed.set(pause.reason, {
      ...newer,
      ms: pause.ms + (held?.ms ?? 0),
      startedAt: Math.min(pause.startedAt, held?.startedAt ?? Infinity),
    });
  }

  function close(
    row: Row,
    pause: EndedPause,
    msOf: (agentId: string) => number,
  ) {
    const { sessionId, reason, why, startedAt, resetsAt } = pause;
    for (const agentId of pause.agentIds) {
      const isThere =
        agentId === MAIN_AGENT_ID || deps.isSubagentRunning(sessionId, agentId);
      const ms = msOf(agentId);
      if (isThere && ms > 0) {
        owe(row, agentId, { reason, why, startedAt, ms, resetsAt });
      }
    }
    deps.ended(pause);
  }

  return {
    begin({ sessionId, reason, why, at, holdsUp, resetsAt = null }) {
      const row = rowOf(sessionId);
      const entry: OpenEntry = {
        agentIds:
          holdsUp === 'main' ? [MAIN_AGENT_ID] : deps.agentsOf(sessionId),
        sleeps: new Map(),
      };
      row.open.add(entry);
      return {
        startedAt: at,
        end(endedAt) {
          if (!row.open.delete(entry)) {
            return;
          }
          deps.afterReadings(() => {
            if (rows.get(sessionId) !== row) {
              return;
            }
            const { agentIds } = entry;
            const msOf = (agentId: string) => {
              const sleptMs = (entry.sleeps.get(agentId) ?? [])
                .filter(({ from }) => from < endedAt)
                .reduce((sum, { ms }) => sum + ms, 0);
              return Math.max(0, endedAt - at - sleptMs);
            };
            close(
              row,
              {
                sessionId,
                reason,
                why,
                startedAt: at,
                endedAt,
                pausedMs: Math.min(
                  Math.max(0, endedAt - at),
                  ...agentIds.map(msOf),
                ),
                resetsAt,
                agentIds,
              },
              msOf,
            );
          });
        },
        discard: () => void row.open.delete(entry),
      };
    },
    sleepers(sessionId, agentIds, why) {
      const row = rowOf(sessionId);
      const openThen = [...row.open];
      return (slept) => {
        const { from, to, ms } = slept;
        if (rows.get(sessionId) !== row) {
          return;
        }
        for (const { agentIds: heldUp, sleeps } of openThen) {
          for (const agentId of heldUp) {
            if (agentIds.includes(agentId)) {
              sleeps.set(agentId, [...(sleeps.get(agentId) ?? []), slept]);
            }
          }
        }
        close(
          row,
          {
            sessionId,
            reason: 'sleep',
            why,
            startedAt: from,
            endedAt: to,
            pausedMs: ms,
            resetsAt: null,
            agentIds,
          },
          () => ms,
        );
      };
    },
    take(sessionId, agentId) {
      const row = rows.get(sessionId);
      const owed = row?.owed.get(agentId);
      if (row === undefined || owed === undefined) {
        return null;
      }
      const pauses = [...owed.values()]
        .filter(({ ms }) => ms >= SHORTEST_TOLD_MS)
        .toSorted((a, b) => a.startedAt - b.startedAt);
      if (pauses.length === 0) {
        return null;
      }
      pauses.forEach(({ reason }) => owed.delete(reason));
      return {
        pauses,
        giveBack() {
          if (rows.get(sessionId) === row) {
            pauses.forEach((pause) => owe(row, agentId, pause));
          }
        },
      };
    },
    owesAny: (sessionId) =>
      [...(rows.get(sessionId)?.owed.values() ?? [])].some(
        (owed) => owed.size > 0,
      ),
    subagentEnded(sessionId, agentId) {
      rows.get(sessionId)?.owed.delete(agentId);
    },
    forget: (sessionId) => void rows.delete(sessionId),
  };
}
