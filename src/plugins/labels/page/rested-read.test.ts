import { describe, expect, it } from 'vitest';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { createRestedRead } from './rested-read';

const REST_MS = 150;

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

// Runs `steps` on a rested read of string targets, keyed by the target:
// `now <t>` and `rest <t>` (`rest none` for null) call the read, `fire` runs
// the rest wait, `reply <n>` and `fail <n>` settle the nth ask, `dispose`
// disposes. Returns each ask, landed reply and failure, in order.
async function runSteps(steps: readonly string[]): Promise<string[]> {
  const timers = fakeTimers();
  const events: string[] = [];
  const replies: ReturnType<typeof deferred<string>>[] = [];
  const read = createRestedRead<string, string>({
    timers: timers.timers,
    restMs: REST_MS,
    key: (target) => target,
    ask: (target) => {
      events.push(`ask ${target}`);
      const reply = deferred<string>();
      replies.push(reply);
      return reply.promise;
    },
    landed: (target, reply) => events.push(`landed ${target} ${reply}`),
    failed: (target) => events.push(`failed ${target}`),
  });
  for (const step of steps) {
    const [verb, arg] = step.split(' ');
    switch (verb) {
      case 'now':
        read.now(arg);
        break;
      case 'rest':
        read.afterRest(arg === 'none' ? null : arg);
        break;
      case 'fire':
        timers.runAfter(REST_MS);
        break;
      case 'reply':
        replies[Number(arg)].resolve(`r${arg}`);
        await settle();
        break;
      case 'fail':
        replies[Number(arg)].reject(new Error('read failed'));
        await settle();
        break;
      case 'dispose':
        read.dispose();
        break;
    }
  }
  return events;
}

describe('rested read', () => {
  it.each([
    { name: 'waits for the rest', steps: ['rest a'], events: [] },
    {
      name: 'asks after the rest',
      steps: ['rest a', 'fire', 'reply 0'],
      events: ['ask a', 'landed a r0'],
    },
    {
      name: 'a further target restarts the wait',
      steps: ['rest a', 'rest b', 'fire'],
      events: ['ask b'],
    },
    {
      name: 'the read last asked is not asked again',
      steps: ['now a', 'rest a', 'fire'],
      events: ['ask a'],
    },
    {
      name: 'later ask stands over replies out of order',
      steps: ['now a', 'now a', 'reply 1', 'reply 0'],
      events: ['ask a', 'ask a', 'landed a r1'],
    },
    {
      name: 'a move drops the reply still out',
      steps: ['rest a', 'fire', 'rest b', 'reply 0'],
      events: ['ask a'],
    },
    {
      name: 'none cancels the wait',
      steps: ['rest a', 'rest none', 'fire'],
      events: [],
    },
    {
      name: 'the latest failure arrives',
      steps: ['now a', 'fail 0'],
      events: ['ask a', 'failed a'],
    },
    {
      name: 'a replaced failure is dropped',
      steps: ['now a', 'now b', 'fail 0'],
      events: ['ask a', 'ask b'],
    },
    {
      name: 'dispose cancels the wait',
      steps: ['rest a', 'dispose', 'fire'],
      events: [],
    },
    {
      name: 'dispose drops the reply still out',
      steps: ['now a', 'dispose', 'reply 0'],
      events: ['ask a'],
    },
  ])('restedRead_$name', async ({ steps, events }) => {
    expect(await runSteps(steps)).toEqual(events);
  });
});
