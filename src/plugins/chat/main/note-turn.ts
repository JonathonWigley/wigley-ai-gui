import {
  type AgentEvent,
  type ChatEntry,
  INTERRUPT_GRACE_MS,
  MAIN_AGENT_ID,
  type ProcessActivity,
} from '../../../contracts/agent';

export type NoteTurnEnd =
  | { kind: 'text'; text: string }
  | { kind: 'failed'; why: string }
  | { kind: 'stopped' };

export interface NoteTurn {
  readonly from: number;
  readonly ended: Promise<NoteTurnEnd>;
  readonly isStopped: boolean;
  readonly isOver: boolean;
  readonly endedAt: number | null;
  entry(entry: ChatEntry): void;
  event(event: AgentEvent): void;
  activity(activity: ProcessActivity): void;
  endAt(at: number): void;
  fail(why: string): void;
  stop(): void;
  processEnded(): void;
}

export interface NoteTurnDeps {
  from: number;
  now(): number;
  interrupt(): void;
}

const ENDED_BEFORE_ITS_REPLY = 'the turn ended before its reply did';

type MainAgentEntry = Extract<
  ChatEntry,
  { kind: 'assistant' | 'thinking' | 'tool' }
>;

function isMainAgentEntry(entry: ChatEntry): entry is MainAgentEntry {
  const isAgentEntry =
    entry.kind === 'assistant' ||
    entry.kind === 'thinking' ||
    entry.kind === 'tool';
  return isAgentEntry && entry.agentId === MAIN_AGENT_ID;
}

function noteOf(texts: Iterable<string>): NoteTurnEnd {
  const text = [...texts].filter((part) => part.trim() !== '').join('\n\n');
  return text === ''
    ? { kind: 'failed', why: 'the reply holds no text' }
    : { kind: 'text', text };
}

export function createNoteTurn(deps: NoteTurnDeps): NoteTurn {
  const { promise: ended, resolve } = Promise.withResolvers<NoteTurnEnd>();
  const texts = new Map<string, string>();
  const seenEntryIds = new Set<string>();
  let end: NoteTurnEnd | null = null;
  let hasReplyEnded = false;
  let isStopped = false;
  let isWorking = false;
  let isOver = false;
  let endedAt: number | null = null;
  let lastInterruptAt: number | null = null;

  function interrupt() {
    const now = deps.now();
    const isInGrace =
      lastInterruptAt !== null && now - lastInterruptAt <= INTERRUPT_GRACE_MS;
    if (isOver || isInGrace) {
      return;
    }
    lastInterruptAt = now;
    deps.interrupt();
  }

  function failWith(why: string) {
    end ??= { kind: 'failed', why };
  }

  function finish(whyWithNoEnd: string, at: number | null = null) {
    if (isOver) {
      return;
    }
    isOver = true;
    endedAt = at;
    resolve(
      isStopped
        ? { kind: 'stopped' }
        : (end ?? { kind: 'failed', why: whyWithNoEnd }),
    );
  }

  function toolStarted(tool: string) {
    if (!hasReplyEnded) {
      failWith(`it called the tool ${tool}`);
    }
    interrupt();
  }

  function replyEnded() {
    if (hasReplyEnded) {
      return;
    }
    hasReplyEnded = true;
    end ??= noteOf(texts.values());
  }

  return {
    from: deps.from,
    ended,
    get isStopped() {
      return isStopped;
    },
    get isOver() {
      return isOver;
    },
    get endedAt() {
      return endedAt;
    },
    entry(entry) {
      if (isOver || !isMainAgentEntry(entry)) {
        return;
      }
      const isNew = !seenEntryIds.has(entry.id);
      seenEntryIds.add(entry.id);
      if (hasReplyEnded) {
        if (isNew) {
          interrupt();
        }
        return;
      }
      if (entry.kind === 'assistant') {
        texts.set(entry.id, entry.text);
      }
    },
    event(event) {
      if (isOver) {
        return;
      }
      switch (event.type) {
        case 'toolStarted':
          if (event.agentId === MAIN_AGENT_ID) {
            toolStarted(event.tool);
          }
          break;
        case 'replyEnded':
          replyEnded();
          break;
        case 'turnBlocked':
          failWith(`the turn was refused: ${event.block.message}`);
          break;
        case 'compactionStarted':
          failWith('a compaction started');
          break;
        case 'compactionEnded':
          if (isWorking) {
            interrupt();
          }
          break;
        default:
          break;
      }
    },
    activity(activity) {
      const wasWorking = isWorking;
      isWorking = activity !== 'idle';
      if (wasWorking && !isWorking) {
        finish(ENDED_BEFORE_ITS_REPLY);
      }
    },
    endAt(at) {
      finish(ENDED_BEFORE_ITS_REPLY, at);
    },
    fail(why) {
      failWith(why);
      interrupt();
    },
    stop() {
      isStopped = true;
      interrupt();
    },
    processEnded() {
      finish('its process ended');
    },
  };
}
