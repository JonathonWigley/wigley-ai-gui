import { describe, expect, it } from 'vitest';
import type { Git } from '../../../contracts/git';
import {
  fakeDependency,
  noCounts,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { type ChatMainExports, chatMainKey } from '../../chat/contract';
import {
  type SessionsMainExports,
  sessionsMainKey,
} from '../../sessions/contract';
import { SESSION_NOTE } from './session-note';
import { explainMainPart } from './start';

// The part on the harness, over a chat whose `addInstructions` files its handle
// with `consumer.track`, as chat's view does, and whose `launch` and
// `closeSessionsIn` the self-test script would call, a sessions whose
// `activate` does nothing, and a git that records the name of every member
// called; `notes` holds the live notes.
function startOnHarness() {
  const notes = new Set<string>();
  const gitCalls: string[] = [];
  const git = new Proxy(
    {},
    {
      get: (_target, member) => async () => {
        gitCalls.push(String(member));
        return null;
      },
    },
  ) as Git;
  const harness = startMainPart(explainMainPart, {
    services: { git },
    dependencies: [
      fakeDependency(
        chatMainKey,
        (consumer) =>
          ({
            addInstructions(text: string) {
              notes.add(text);
              return consumer.track({
                dispose() {
                  notes.delete(text);
                },
              });
            },
            launch: async () => 'session',
            closeSessionsIn: async () => undefined,
          }) as unknown as ChatMainExports,
      ),
      fakeDependency(
        sessionsMainKey,
        () => ({ activate: () => undefined }) as unknown as SessionsMainExports,
      ),
    ],
  });
  return { harness, notes, gitCalls };
}

describe('explainMainPart', () => {
  it('stop_LeavesNoLiveRegistration', async () => {
    const { harness, notes } = startOnHarness();
    expect([...notes]).toEqual([SESSION_NOTE]);

    await harness.stop();

    expect(harness.counts()).toEqual(noCounts);
    expect([...notes]).toEqual([]);
  });

  it('tourStatus_RelativeRepo_AnswersUnreachableWithNoGit', async () => {
    const { harness, gitCalls } = startOnHarness();

    const status = await harness.invoke('tourStatus', {
      repo: 'r',
      branch: 'main',
      base: 'a1b2c3d',
      commit: '3f2a91c',
    });

    expect(status).toEqual({
      state: 'unreachable',
      reason: 'repo r is not an absolute path',
    });
    expect(gitCalls).toEqual([]);
  });

  it('tourLines_RelativeRepo_AnswersNullWithNoGit', async () => {
    const { harness, gitCalls } = startOnHarness();

    const lines = await harness.invoke('tourLines', {
      repo: 'r',
      commit: '3f2a91c',
      path: 'src/a.ts',
      start: 1,
      end: 2,
    });

    expect(lines).toBeNull();
    expect(gitCalls).toEqual([]);
  });
});
