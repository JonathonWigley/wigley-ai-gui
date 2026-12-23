import { describe, expect, it, vi } from 'vitest';
import {
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { createRegistrations } from '../../../shared/registrations';
import { chatMainKey, type LaunchRequest } from '../../chat/contract';
import type {
  ScopedAgentRecord,
  ScopedAgentSpec,
  ScopedAgentsMainExports,
} from '../contract';
import { scopedAgentsMainPart } from './start';

// A store over a map that keeps each write, in order.
function memoryStore() {
  const records = new Map<string, ScopedAgentRecord>();
  const writes: { scope: string; record: ScopedAgentRecord | null }[] = [];
  const store: ScopedAgentSpec['store'] = {
    read: async (scope) => records.get(scope) ?? null,
    async write(scope, record) {
      writes.push({ scope, record });
      if (record === null) {
        records.delete(scope);
      } else {
        records.set(scope, record);
      }
    },
    entries: async () =>
      [...records].map(([scope, record]) => ({ scope, record })),
    superseded: async () => null,
    checkAsk: async () => undefined,
  };
  return { store, writes };
}

function specOf(
  owner: string,
  agentId: string,
  store: ScopedAgentSpec['store'],
): ScopedAgentSpec {
  return {
    owner,
    agentId,
    folder: (scope) => `/work/${scope}`,
    instructions: async () => 'Be terse.',
    title: async (scope) => `Agent: ${scope}`,
    store,
  };
}

// The scoped-agents main part over the harness, chat faked: `launch` resolves
// `row-1`, chat holds only the rows in `heldRows`, and `send` records into
// `sends`. `exportsFor` is the exports a consumer gets.
function startScopedAgents(heldRows: readonly string[] = []) {
  const launches: LaunchRequest[] = [];
  const sends: [string, string][] = [];
  const chat = {
    async launch(request: LaunchRequest) {
      launches.push(request);
      return 'row-1';
    },
    defaultProfile: () => 'default',
    profileOf: (rowId: string) => (heldRows.includes(rowId) ? 'default' : null),
    async send(rowId: string, message: { text: string }) {
      sends.push([rowId, message.text]);
    },
  };
  const harness = startMainPart(scopedAgentsMainPart, {
    dependencies: [fakeDependency(chatMainKey, () => chat)],
  });
  const exportsFor = (consumer: ReturnType<typeof createRegistrations>) =>
    harness.started().exports?.(consumer) as ScopedAgentsMainExports;
  return Object.assign(harness, { launches, sends, exportsFor });
}

describe('scoped-agents main part', () => {
  it('chat session events reach the service once', async () => {
    const harness = startScopedAgents();
    const consumer = createRegistrations();
    const interviewer = memoryStore();
    const assistant = memoryStore();
    harness
      .exportsFor(consumer)
      .addScopedAgent(specOf('practice', 'interviewer', interviewer.store));
    harness
      .exportsFor(consumer)
      .addScopedAgent(specOf('backlog', 'assistant', assistant.store));

    const asking = harness.invoke('ask', 'practice', 'interviewer', 's', 'hi');
    await vi.waitFor(() => expect(harness.launches).toHaveLength(1));
    harness.emit('chat.sessionOpened', {
      sessionId: 'row-1',
      profileDir: '~/.claude',
      hostSessionId: 'host-1',
      projectDir: '/work/s',
      profile: 'default',
      origin: 'launched',
    });
    expect(await asking).toBe('row-1');
    harness.emit('chat.sessionCleared', {
      sessionId: 'row-1',
      oldHostSessionId: 'host-1',
      newHostSessionId: 'host-2',
      projectDir: '/work/s',
      profile: 'default',
      titles: {},
      sent: false,
    });

    await vi.waitFor(() =>
      expect(interviewer.writes).toEqual([
        {
          scope: 's',
          record: { sessionId: 'row-1', hostSessionId: 'host-1' },
        },
        {
          scope: 's',
          record: { sessionId: 'row-1', hostSessionId: 'host-2' },
        },
      ]),
    );
    expect(assistant.writes).toEqual([]);
  });

  it('conversationCarried_ReachesTheService', async () => {
    const harness = startScopedAgents();
    const interviewer = memoryStore();
    await interviewer.store.write('s', {
      sessionId: 'row-1',
      hostSessionId: 'host-1',
    });
    harness
      .exportsFor(createRegistrations())
      .addScopedAgent(specOf('practice', 'interviewer', interviewer.store));

    harness.emit('chat.conversationCarried', {
      sessionId: 'row-1',
      fromHostSessionId: 'host-1',
      toHostSessionId: 'host-2',
      projectDir: '/work/s',
      profile: 'default',
      titles: { user: null, agent: null, firstMessage: null },
      sent: true,
      at: 1,
    });

    await vi.waitFor(() =>
      expect(interviewer.writes.at(-1)).toEqual({
        scope: 's',
        record: { sessionId: 'row-1', hostSessionId: 'host-2' },
      }),
    );
  });

  it('undoneSwap_KeepsTheAgent', async () => {
    const harness = startScopedAgents(['row-1']);
    const interviewer = memoryStore();
    const record = { sessionId: 'row-1', hostSessionId: 'host-1' };
    await interviewer.store.write('s', record);
    const agent = harness
      .exportsFor(createRegistrations())
      .addScopedAgent(specOf('practice', 'interviewer', interviewer.store));
    const moveTo = (hostSessionId: string) =>
      harness.emit('sessions.hostSessionChanged', {
        id: 'row-1',
        info: {
          sessionId: hostSessionId,
          projectDir: '/work/s',
          harness: 'claude',
          rowId: 'row-1',
        },
        carried: true,
      });

    moveTo('host-2');
    harness.emit('chat.contextReset', {
      sessionId: 'row-1',
      isNewConversation: false,
    });
    harness.emit('chat.processStarted', { sessionId: 'row-1' });
    moveTo('host-1');
    harness.emit('chat.processStarted', { sessionId: 'row-1' });

    expect(
      await harness.invoke('ask', 'practice', 'interviewer', 's', 'hi'),
    ).toBe('row-1');
    expect(harness.sends).toEqual([['row-1', 'hi']]);
    expect(harness.launches).toEqual([]);
    expect(await agent.sessionOf('s')).toBe('row-1');
    expect(
      await agent.scopeOf({
        id: 'row-1',
        info: {
          sessionId: 'host-1',
          projectDir: '/work/s',
          harness: 'claude',
          rowId: 'row-1',
        },
      }),
    ).toBe('s');
    expect(interviewer.writes).toEqual([{ scope: 's', record }]);
  });

  it('a registration ends with its consumer', async () => {
    const harness = startScopedAgents();
    const consumer = createRegistrations();
    harness
      .exportsFor(consumer)
      .addScopedAgent(specOf('practice', 'interviewer', memoryStore().store));

    consumer.dispose();

    await expect(
      harness.invoke('ask', 'practice', 'interviewer', 's', 'hi'),
    ).rejects.toThrow('No scoped agent practice/interviewer.');
  });
});
