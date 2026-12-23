import { describe, expect, it } from 'vitest';
import type { WaitOutcome } from '../contract';
import { openSendWait, type SendWait } from './send-wait';

type Run = PromiseWithResolvers<WaitOutcome>;

const COMPACT: WaitOutcome = { action: 'compact', reason: 'r' };

describe('openSendWait', () => {
  it.each<{
    given: string;
    throwsAtOnce?: true;
    act(run: Run, wait: SendWait): Promise<void> | void;
    outcome: WaitOutcome;
    logged: unknown[];
  }>([
    {
      given: 'a resolve',
      act: (run) => run.resolve(COMPACT),
      outcome: COMPACT,
      logged: [],
    },
    {
      given: 'a rejection',
      act: (run) => run.reject(new Error('no script')),
      outcome: { action: 'next' },
      logged: [expect.stringContaining('no script')],
    },
    {
      given: 'a synchronous throw',
      throwsAtOnce: true,
      act: () => undefined,
      outcome: { action: 'next' },
      logged: [expect.stringContaining('bad call')],
    },
    {
      given: 'a skip before the resolve',
      act: (run, wait) => {
        wait.skip();
        run.resolve(COMPACT);
      },
      outcome: { action: 'send' },
      logged: [],
    },
    {
      given: 'a skip after the resolve',
      act: async (run, wait) => {
        run.resolve(COMPACT);
        await wait.settled;
        wait.skip();
      },
      outcome: COMPACT,
      logged: [],
    },
  ])(
    'openSendWait_Outcome_SettlesOnce given $given',
    async ({ throwsAtOnce, act, outcome, logged }) => {
      const run = Promise.withResolvers<WaitOutcome>();
      const lines: string[] = [];
      const wait = openSendWait(
        {
          kind: 'message',
          queuedId: 'queued-1',
          hostSessionId: 'host-1',
          processStart: 1,
        },
        () => {
          if (throwsAtOnce === true) {
            throw new Error('bad call');
          }
          return run.promise;
        },
        (line) => lines.push(line),
      );

      await act(run, wait);

      expect(await wait.settled).toEqual(outcome);
      expect(lines).toEqual(logged);
    },
  );
});
