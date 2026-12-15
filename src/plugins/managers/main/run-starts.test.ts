import { describe, expect, it } from 'vitest';
import type { AgentEvent, CompactionTrigger } from '../../../contracts/agent';
import { createRunStarts, type RunStart, type RunStarts } from './run-starts';

const W = 'row-w';

function compaction(
  type: 'compactionStarted' | 'compactionEnded',
  trigger: CompactionTrigger,
): AgentEvent {
  return type === 'compactionStarted'
    ? { type, at: 0, trigger }
    : {
        type,
        at: 0,
        trigger,
        outcome: 'done',
        beforeTokens: null,
        durationMs: null,
      };
}

// One step at clock `at`: a chat event of the worker, or a forget.
type Step =
  | 'turnStarted'
  | 'turnFinished'
  | 'messageSent'
  | 'forget'
  | ['compactionStarted' | 'compactionEnded', CompactionTrigger];

function apply(runStarts: RunStarts, step: Step): void {
  if (Array.isArray(step)) {
    runStarts.agentEvent(W, compaction(step[0], step[1]));
    return;
  }
  switch (step) {
    case 'turnStarted':
      runStarts.turnStarted(W);
      return;
    case 'turnFinished':
      runStarts.turnFinished(W);
      return;
    case 'messageSent':
      runStarts.messageSent(W);
      return;
    case 'forget':
      runStarts.forget(W);
      return;
  }
}

describe('createRunStarts', () => {
  // Breaks if a run with no turn start heard reads no start, or one past the part's start or the forget; if a turn
  // start does not begin a run; or if a crossing that only ran an app compaction, its compaction heard before or after
  // the crossing, begins one, while one that took in a message or ran the harness's own compaction does not.
  it.each<{ given: string; steps: [number, Step][]; start: RunStart }>([
    {
      given: 'no turn start heard',
      steps: [],
      start: { at: 100, known: false },
    },
    {
      given: 'a turn start',
      steps: [[200, 'turnStarted']],
      start: { at: 200, known: true },
    },
    {
      given: 'a run, then a forget',
      steps: [
        [200, 'turnStarted'],
        [300, 'forget'],
      ],
      start: { at: 300, known: false },
    },
    {
      given: 'an app compaction heard before its crossing, still running',
      steps: [
        [200, 'turnStarted'],
        [250, 'turnFinished'],
        [300, ['compactionStarted', 'app']],
        [310, 'turnStarted'],
      ],
      start: { at: 200, known: true },
    },
    {
      given: 'an app compaction heard after its crossing began, finished',
      steps: [
        [200, 'turnStarted'],
        [250, 'turnFinished'],
        [310, 'turnStarted'],
        [320, ['compactionStarted', 'app']],
        [330, ['compactionEnded', 'app']],
        [340, 'turnFinished'],
      ],
      start: { at: 200, known: true },
    },
    {
      given: 'an app compaction crossing, then the next turn',
      steps: [
        [200, 'turnStarted'],
        [250, 'turnFinished'],
        [300, ['compactionStarted', 'app']],
        [310, 'turnStarted'],
        [330, ['compactionEnded', 'app']],
        [340, 'turnFinished'],
        [400, 'messageSent'],
        [410, 'turnStarted'],
      ],
      start: { at: 410, known: true },
    },
    {
      given: 'an app compaction whose crossing then took in a message',
      steps: [
        [200, 'turnStarted'],
        [250, 'turnFinished'],
        [300, ['compactionStarted', 'app']],
        [310, 'turnStarted'],
        [330, ['compactionEnded', 'app']],
        [335, 'messageSent'],
      ],
      start: { at: 310, known: true },
    },
    {
      given: "the harness's own compaction in a crossing",
      steps: [
        [200, 'turnStarted'],
        [250, 'turnFinished'],
        [310, 'turnStarted'],
        [320, ['compactionStarted', 'harness']],
      ],
      start: { at: 310, known: true },
    },
    {
      given: 'an app compaction crossing with no run before it',
      steps: [
        [300, ['compactionStarted', 'app']],
        [310, 'turnStarted'],
        [330, ['compactionEnded', 'app']],
        [340, 'turnFinished'],
      ],
      start: { at: 100, known: false },
    },
  ])('of_TheRunsStart: $given', ({ steps, start }) => {
    let now = 100;
    const runStarts = createRunStarts({ now: () => now });

    for (const [at, step] of steps) {
      now = at;
      apply(runStarts, step);
    }

    expect(runStarts.of(W)).toEqual(start);
  });
});
