import { describe, expect, it, vi } from 'vitest';
import {
  type AgentEvent,
  type ChatEntry,
  MAIN_AGENT_ID,
} from '../../../contracts/agent';
import { createNoteTurn, type NoteTurn } from './note-turn';

function startedTurn() {
  const clock = { at: 10_000 };
  const interrupt = vi.fn<() => void>();
  const turn = createNoteTurn({
    from: clock.at,
    now: () => clock.at,
    interrupt,
  });
  turn.activity('working');
  return { turn, clock, interrupt };
}

function assistant(
  id: string,
  text: string,
  agentId = MAIN_AGENT_ID,
): ChatEntry {
  return {
    kind: 'assistant',
    id,
    at: 1,
    agentId,
    text,
    streaming: false,
    raw: [],
  };
}

function thinking(id: string): ChatEntry {
  return {
    kind: 'thinking',
    id,
    at: 1,
    agentId: MAIN_AGENT_ID,
    text: 'weighing it',
    streaming: false,
    raw: [],
  };
}

function toolEntry(id: string): ChatEntry {
  return {
    kind: 'tool',
    id,
    at: 1,
    agentId: MAIN_AGENT_ID,
    toolUseId: `use-${id}`,
    name: 'Bash',
    input: { command: 'ls' },
    summary: 'ls',
    result: null,
    raw: [],
  };
}

function toolStarted(agentId = MAIN_AGENT_ID): AgentEvent {
  return {
    type: 'toolStarted',
    at: 1,
    agentId,
    toolUseId: 'use-1',
    tool: 'Bash',
    summary: 'ls',
  };
}

const REPLY_ENDED: AgentEvent = { type: 'replyEnded', at: 1 };

describe('createNoteTurn', () => {
  it.each<{
    given: string;
    feed: (turn: NoteTurn) => void;
    end: { kind: 'text'; text: string } | { kind: 'failed' };
  }>([
    {
      given: 'one entry',
      feed: (turn) => {
        turn.entry(assistant('a1', 'the note'));
        turn.event(REPLY_ENDED);
      },
      end: { kind: 'text', text: 'the note' },
    },
    {
      given: 'a streamed entry, updated once more after the reply ended',
      feed: (turn) => {
        turn.entry(assistant('a1', 'the'));
        turn.entry(assistant('a1', 'the whole note'));
        turn.event(REPLY_ENDED);
        turn.entry(assistant('a1', 'a later version'));
      },
      end: { kind: 'text', text: 'the whole note' },
    },
    {
      given: 'two text blocks around a blank one',
      feed: (turn) => {
        turn.entry(assistant('a1', 'first block'));
        turn.entry(assistant('a2', '  \n'));
        turn.entry(assistant('a3', 'second block'));
        turn.event(REPLY_ENDED);
      },
      end: { kind: 'text', text: 'first block\n\nsecond block' },
    },
    {
      given: 'a thinking and a tool entry first',
      feed: (turn) => {
        turn.entry(thinking('t1'));
        turn.entry(toolEntry('u1'));
        turn.entry(assistant('a1', 'the note'));
        turn.event(REPLY_ENDED);
      },
      end: { kind: 'text', text: 'the note' },
    },
    {
      given: 'a subagent writing and calling a tool',
      feed: (turn) => {
        turn.entry(assistant('s1', 'subagent text', 'sub-1'));
        turn.event(toolStarted('sub-1'));
        turn.entry(assistant('a1', 'the note'));
        turn.event(REPLY_ENDED);
        turn.entry(assistant('s2', 'more subagent text', 'sub-1'));
      },
      end: { kind: 'text', text: 'the note' },
    },
    {
      given: 'blank text',
      feed: (turn) => {
        turn.entry(assistant('a1', ' \n '));
        turn.event(REPLY_ENDED);
      },
      end: { kind: 'failed' },
    },
  ])('noteTurn_Reply_EndsWithItsText given $given', async ({ feed, end }) => {
    const { turn, interrupt } = startedTurn();

    feed(turn);
    const wasOverBeforeTheIdle = turn.isOver;
    turn.activity('idle');

    expect([wasOverBeforeTheIdle, turn.isOver]).toEqual([false, true]);
    await expect(turn.ended).resolves.toMatchObject(end);
    expect(interrupt).not.toHaveBeenCalled();
  });

  it.each<{ given: string; act: (turn: NoteTurn) => void }>([
    {
      given: 'a tool before the end',
      act: (turn) => {
        turn.event(toolStarted());
        turn.event(toolStarted());
      },
    },
    {
      given: 'a compaction that ends mid-turn',
      act: (turn) => {
        turn.event({ type: 'compactionStarted', at: 1, trigger: 'harness' });
        turn.event({
          type: 'compactionEnded',
          at: 2,
          trigger: 'harness',
          outcome: 'done',
          beforeTokens: null,
          durationMs: null,
        });
      },
    },
    { given: 'fail', act: (turn) => turn.fail('a card was denied') },
  ])('noteTurn_Fails_WithOneInterrupt given $given', async ({ act }) => {
    const { turn, interrupt } = startedTurn();
    turn.entry(assistant('a1', 'the note'));

    act(turn);
    turn.event(REPLY_ENDED);
    turn.activity('idle');

    await expect(turn.ended).resolves.toMatchObject({ kind: 'failed' });
    expect(interrupt).toHaveBeenCalledOnce();
  });

  it.each<{ given: string; act: (turn: NoteTurn) => void }>([
    {
      given: 'a refused turn',
      act: (turn) => {
        turn.event({
          type: 'turnBlocked',
          at: 1,
          block: {
            reason: 'limit',
            message: 'limit reached',
            resetsAt: null,
          },
        });
        turn.activity('idle');
      },
    },
    { given: 'idle with no replyEnded', act: (turn) => turn.activity('idle') },
    { given: "the process's end", act: (turn) => turn.processEnded() },
  ])('noteTurn_Fails_WithNoInterrupt given $given', async ({ act }) => {
    const { turn, interrupt } = startedTurn();
    turn.entry(assistant('a1', 'half a note'));

    act(turn);

    await expect(turn.ended).resolves.toMatchObject({ kind: 'failed' });
    expect(interrupt).not.toHaveBeenCalled();
  });

  it.each<{ given: string; goOn: (turn: NoteTurn) => void }>([
    {
      given: 'an assistant entry',
      goOn: (turn) => turn.entry(assistant('a2', 'the hook asked for more')),
    },
    { given: 'a thinking entry', goOn: (turn) => turn.entry(thinking('t1')) },
    { given: 'a tool entry', goOn: (turn) => turn.entry(toolEntry('u1')) },
    { given: 'toolStarted', goOn: (turn) => turn.event(toolStarted()) },
  ])(
    'noteTurn_GoesOnAfterReplyEnded_InterruptsOnceAndKeepsTheText given $given',
    async ({ goOn }) => {
      const { turn, interrupt } = startedTurn();
      turn.entry(assistant('a1', 'the note'));
      turn.event(REPLY_ENDED);

      goOn(turn);
      goOn(turn);
      turn.activity('idle');

      await expect(turn.ended).resolves.toEqual({
        kind: 'text',
        text: 'the note',
      });
      expect(interrupt).toHaveBeenCalledOnce();
    },
  );

  it.each([
    { afterMs: 1000, interrupts: 1 },
    { afterMs: 5000, interrupts: 1 },
    { afterMs: 6000, interrupts: 2 },
  ])(
    'noteTurn_StopAfterAnInterrupt_RespectsTheGrace at $afterMs ms',
    async ({ afterMs, interrupts }) => {
      const { turn, clock, interrupt } = startedTurn();
      turn.entry(assistant('a1', 'the note'));
      turn.event(REPLY_ENDED);
      turn.entry(thinking('t1'));

      clock.at += afterMs;
      turn.stop();
      turn.activity('idle');

      await expect(turn.ended).resolves.toEqual({ kind: 'stopped' });
      expect(interrupt).toHaveBeenCalledTimes(interrupts);
    },
  );

  it('noteTurn_EndAt_IsOverAndHearsNothingLater', async () => {
    const { turn, interrupt } = startedTurn();
    turn.entry(assistant('a1', 'the note'));
    turn.event(REPLY_ENDED);

    turn.endAt(10_500);
    turn.entry(assistant('a2', 'a later turn'));
    turn.event(toolStarted());
    turn.activity('idle');

    expect(turn.isOver).toBe(true);
    expect(turn.endedAt).toBe(10_500);
    await expect(turn.ended).resolves.toEqual({
      kind: 'text',
      text: 'the note',
    });
    expect(interrupt).not.toHaveBeenCalled();
  });

  it('noteTurn_IdleBeforeWork_DoesNotEnd', async () => {
    const turn = createNoteTurn({
      from: 1,
      now: () => 1,
      interrupt: () => undefined,
    });

    turn.activity('idle');
    turn.activity('working');
    turn.entry(assistant('a1', 'the note'));
    turn.event(REPLY_ENDED);
    turn.activity('idle');

    await expect(turn.ended).resolves.toEqual({
      kind: 'text',
      text: 'the note',
    });
  });
});
