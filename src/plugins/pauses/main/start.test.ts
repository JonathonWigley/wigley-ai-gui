import { describe, expect, it } from 'vitest';
import {
  type AgentEvent,
  MAIN_AGENT_ID,
  type TurnBlock,
} from '../../../contracts/agent';
import type { MainPart } from '../../../contracts/plugin';
import type { SystemStats } from '../../../contracts/system-stats';
import { definePlugin } from '../../../shared/define-plugin';
import {
  fakeDependency,
  noCounts,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { fakePlatform } from '../../../shared/platform.test-support';
import {
  type ChatMainExports,
  chatMainKey,
  type ChatSessionInfo,
  chatSessionSlot,
  type SendPrefix,
} from '../../chat/contract';
import {
  type AgentSession,
  type HookHandler,
  sessionsMainKey,
} from '../../sessions/contract';
import { type PausesMainExports, pausesMainKey } from '../contract';
import { pausesMainPart } from './start';

const ROW = 'row-1';
const HELPER = 'helper-1';
const START = 1_000_000;
const TICK_MS = 5_000;
const NIGHT_MS = 925_000;

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

const LIMIT: TurnBlock = {
  reason: 'limit',
  message: 'usage limit reached',
  resetsAt: null,
};
const SIGN_IN: TurnBlock = {
  reason: 'signIn',
  message: 'signed out',
  resetsAt: null,
};

// A plugin of its own reason, holding the pauses exports it was given.
function sourcePlugin() {
  const held: { pauses?: PausesMainExports } = {};
  const manifest = definePlugin({
    id: 'source',
    label: 'Source',
    description: 'Pauses agents for a reason of its own.',
    demoSkip: 'A test plugin.',
    dependsOn: { main: ['pauses', 'chat', 'sessions'], page: [] },
    reads: { main: [], page: [] },
    commands: {},
    scopes: {},
    settings: {},
    settingInfo: {},
    designDocs: [],
    themeTokens: {},
  });
  const part: MainPart<typeof manifest> = {
    manifest,
    start(api) {
      held.pauses = api.dependency(pausesMainKey);
      return { commands: {} };
    },
  };
  return { part, held };
}

function startPauses(
  asleepReading?: SystemStats['asleepMs'],
  source?: ReturnType<typeof sourcePlugin>,
) {
  let now = START;
  let asleepMs = 40_000;
  const outlets: {
    hook?: HookHandler;
    readPrefix?: (row: { rowId: string }) => SendPrefix | null;
  } = {};
  const callers = new Map<string, string>();
  const toolCaller: ChatMainExports['toolCaller'] = async (_, toolUseId) =>
    callers.get(toolUseId) ?? null;
  const options = {
    dependencies: [
      fakeDependency(chatMainKey, (consumer) => ({
        addSendPrefix(read) {
          outlets.readPrefix = read;
          return consumer.track({ dispose: () => delete outlets.readPrefix });
        },
        toolCaller,
      })),
      fakeDependency(sessionsMainKey, (consumer) => ({
        addHookHandler(_, handler) {
          outlets.hook = handler;
          return consumer.track({ dispose: () => delete outlets.hook });
        },
      })),
    ],
    services: {
      clock: { now: () => now },
      platform: fakePlatform('macos'),
      systemStats: {
        sample: () => Promise.reject(new Error('a sample was taken')),
        processes: () => Promise.reject(new Error('processes were read')),
        asleepMs: asleepReading ?? (async () => asleepMs),
      },
    },
  };
  const harness =
    source === undefined
      ? startMainPart(pausesMainPart, options)
      : startMainPart(source.part, { ...options, parts: [pausesMainPart] });
  const slot = harness.state.publish(chatSessionSlot);
  let info = {
    sessionId: ROW,
    blocked: null,
    userStopped: false,
    replaying: false,
  } as ChatSessionInfo;
  slot.set(ROW, info);

  const setInfo = (changed: Partial<ChatSessionInfo>) => {
    info = { ...info, ...changed };
    slot.set(ROW, info);
  };
  const event = (
    type: AgentEvent['type'],
    fields: object = {},
    replayed = false,
  ) =>
    harness.emit('chat.agentEvent', {
      sessionId: ROW,
      profileDir: null,
      hostSessionId: 'host-1',
      event: { type, at: now, ...fields },
      replayed,
    });
  return {
    harness,
    outlets,
    setInfo,
    event,
    callers,
    startTool(
      toolUseId: string,
      agentId: string = MAIN_AGENT_ID,
      tool = 'Bash',
    ) {
      callers.set(toolUseId, agentId);
      event('toolStarted', { toolUseId, agentId, tool, summary: '' });
    },
    pass(ms: number) {
      now += ms;
    },
    // The machine sleeps, `readableMs` of it in the OS's reading, and a tick
    // comes after it wakes.
    async sleep(ms: number, readableMs = ms) {
      await settle();
      now += ms;
      asleepMs += readableMs;
      harness.advance(TICK_MS);
      await settle();
    },
    async endTool(toolUseId: string, tool = 'Bash', row = ROW) {
      const request = { toolUseId, tool };
      const reply = await outlets.hook?.({ id: row } as AgentSession, request);
      return reply?.text;
    },
    prefix: (row = ROW) => outlets.readPrefix?.({ rowId: row }) ?? null,
    refuse(block: TurnBlock) {
      event('turnEnded');
      event('turnBlocked', { block });
      setInfo({ blocked: block });
    },
    startHelper: () =>
      event('agentSpawned', { agentId: HELPER, parentAgentId: MAIN_AGENT_ID }),
  };
}

type Pauses = ReturnType<typeof startPauses>;

function note(...lines: string[]) {
  return `[note from app:pauses]\n${lines.join('\n')}\n[end of note]`;
}

describe('pausesMainPart on a sleep', () => {
  it('tells the call that was slept through, with how long it ran, and once', async () => {
    const pauses = startPauses();
    pauses.event('turnStarted');
    pauses.startTool('t1');
    pauses.pass(1_000);
    await pauses.sleep(NIGHT_MS);

    expect(await pauses.endTool('t1')).toBe(
      'Paused 15m 25s: the Mac was asleep. This command ran for 1s.',
    );
    pauses.startTool('t2');
    expect(await pauses.endTool('t2')).toBeUndefined();
  });

  it('finds the sleep when the call ends before a tick, and counts the gap when no reading comes', async () => {
    const pauses = startPauses(() => Promise.reject(new Error('no python')));
    pauses.event('turnStarted');
    pauses.startTool('t1', MAIN_AGENT_ID, 'Read');
    await settle();
    pauses.pass(NIGHT_MS);

    expect(await pauses.endTool('t1', 'Read')).toBe(
      'Paused 15m 25s: the Mac was asleep. This call ran for 0s.',
    );
  });

  it('tells each running agent on its own next call, and an idle session nothing', async () => {
    const pauses = startPauses();
    pauses.event('turnStarted');
    pauses.startHelper();
    await pauses.sleep(NIGHT_MS);
    pauses.startTool('main-call');
    pauses.startTool('helper-call', HELPER);

    const slept = 'Paused 15m 25s: the Mac was asleep.';
    expect(await pauses.endTool('helper-call')).toBe(slept);
    expect(await pauses.endTool('main-call')).toBe(slept);
    expect(await pauses.endTool('main-call', 'Bash', 'row-2')).toBeUndefined();
    expect(pauses.prefix('row-2')).toBeNull();
  });

  it('counts the main agent as running while only its helper does', async () => {
    const pauses = startPauses();
    pauses.event('turnStarted');
    pauses.startHelper();
    pauses.event('turnEnded');
    await pauses.sleep(NIGHT_MS);
    pauses.event('agentFinished', { agentId: HELPER, outcome: 'done' });
    await pauses.sleep(NIGHT_MS);

    expect(pauses.prefix()?.text).toBe(
      note('Paused 15m 25s: the Mac was asleep.'),
    );
    expect(pauses.harness.counts().timers).toBe(0);
  });

  it('adds short sleeps up, and says nothing of a sum under a minute', async () => {
    const pauses = startPauses();
    pauses.event('turnStarted');
    pauses.startTool('t1');
    await pauses.sleep(25_000);
    await pauses.sleep(30_000);
    expect(await pauses.endTool('t1')).toBeUndefined();
    await pauses.sleep(20_000);

    expect(await pauses.endTool('t1')).toBe(
      'Paused 1m 15s: the Mac was asleep. This command ran for 0s.',
    );
  });

  it.each([
    ['none of it asleep', 0, undefined],
    ['part of it asleep', 600_000, 'Paused 10m 00s: the Mac was asleep.'],
  ])('counts only the sleep in a gap: %s', async (_, asleep, text) => {
    const pauses = startPauses();
    pauses.event('turnStarted');
    await pauses.sleep(NIGHT_MS, asleep);
    pauses.startTool('t1');

    expect(await pauses.endTool('t1')).toBe(text);
  });

  it('leaves out sleep from while no agent ran', async () => {
    const pauses = startPauses();
    pauses.event('turnStarted');
    pauses.event('turnEnded');
    await pauses.sleep(NIGHT_MS);
    pauses.event('turnStarted');
    pauses.startTool('t1');
    await pauses.sleep(70_000);

    expect(await pauses.endTool('t1')).toBe(
      'Paused 1m 10s: the Mac was asleep. This command ran for 0s.',
    );
  });
});

describe('pausesMainPart on a stopped or refused turn', () => {
  const sources: [string, (pauses: Pauses) => void, string][] = [
    [
      'a limit',
      (pauses) => pauses.refuse(LIMIT),
      'a limit was reached ("usage limit reached")',
    ],
    [
      'an expired sign-in',
      (pauses) => pauses.refuse(SIGN_IN),
      'the sign-in had expired',
    ],
    [
      'a stopped turn',
      ({ harness, event }) => {
        harness.emit('chat.turnInterrupted', { sessionId: ROW });
        event('turnEnded');
      },
      'the user stopped you',
    ],
    [
      'a stopped session',
      ({ harness, setInfo }) => {
        setInfo({ userStopped: true });
        harness.emit('chat.processEnded', { sessionId: ROW });
      },
      'the user stopped you',
    ],
  ];

  it.each(sources)('leads the next turn, once: %s', (_, pause, why) => {
    const pauses = startPauses();
    pauses.event('turnStarted');
    pause(pauses);
    pauses.pass(300_000);
    pauses.setInfo({ blocked: null });

    const told = note(`Paused 5m 00s: ${why}.`);
    const first = pauses.prefix();
    expect(first?.text).toBe(told);
    expect(pauses.prefix()).toBeNull();
    first?.returned?.();
    expect(pauses.prefix()?.text).toBe(told);
  });

  it('tells a turn that asked for no prefix on its first tool call', async () => {
    const pauses = startPauses();
    pauses.event('turnStarted');
    pauses.harness.emit('chat.turnInterrupted', { sessionId: ROW });
    pauses.event('turnEnded');
    pauses.pass(300_000);
    pauses.event('turnStarted');
    pauses.startTool('t1');
    pauses.pass(3_000);

    expect(await pauses.endTool('t1')).toBe(
      'Paused 5m 00s: the user stopped you.',
    );
  });

  it('tells a limit still on after a replay, and no block that ended in it', () => {
    const pauses = startPauses();
    pauses.setInfo({ replaying: true });
    pauses.pass(600_000);
    pauses.event('turnBlocked', { at: START, block: SIGN_IN }, true);
    pauses.setInfo({ blocked: SIGN_IN });
    pauses.setInfo({ blocked: null });
    pauses.event('turnBlocked', { at: START + 300_000, block: LIMIT }, true);
    pauses.setInfo({ blocked: LIMIT });
    pauses.setInfo({ replaying: false });
    pauses.setInfo({ blocked: null });

    expect(pauses.prefix()?.text).toBe(
      note('Paused 5m 00s: a limit was reached ("usage limit reached").'),
    );
  });
});

describe('pausesMainPart on failing requests', () => {
  it('takes the sleep inside a network pause off it', async () => {
    const pauses = startPauses();
    pauses.event('turnStarted');
    await settle();
    pauses.event('requestsFailing', { cause: 'network' });
    await pauses.sleep(NIGHT_MS);
    for (let tick = 0; tick < 20; tick++) {
      pauses.pass(TICK_MS);
      pauses.harness.advance(TICK_MS);
    }
    pauses.event('requestsRecovered');
    pauses.startTool('t1');

    expect(await pauses.endTool('t1')).toBe(
      [
        'Paused 15m 25s: the Mac was asleep.',
        'Paused 1m 40s: the network was out, so requests could not be sent.',
      ].join('\n'),
    );
  });

  it('takes off a sleep still being read when the network comes back', async () => {
    const pauses = startPauses(async () => null);
    pauses.event('turnStarted');
    await settle();
    pauses.event('requestsFailing', { cause: 'network' });
    pauses.pass(NIGHT_MS);
    pauses.event('requestsRecovered');
    await settle();

    expect(pauses.prefix()?.text).toBe(
      note('Paused 15m 25s: the Mac was asleep.'),
    );
  });

  it.each([
    ['refused', LIMIT, 'limit'],
    ['stopped', null, 'stopped'],
  ])('ends once the turn is %s', (_, block, reason) => {
    const pauses = startPauses();
    pauses.event('requestsFailing', { cause: 'provider' });
    pauses.pass(120_000);
    if (block === null) {
      pauses.harness.emit('chat.turnInterrupted', { sessionId: ROW });
    } else {
      pauses.refuse(block);
    }
    pauses.pass(300_000);
    pauses.setInfo({ blocked: null });
    pauses.prefix();

    expect(pauses.harness.emitted.map(({ data }) => data)).toMatchObject([
      { reason: 'provider', pausedMs: 120_000 },
      { reason, pausedMs: 300_000 },
    ]);
  });
});

describe('pausesMainPart', () => {
  it('tells a reason another plugin names, and emits it', async () => {
    const source = sourcePlugin();
    const pauses = startPauses(undefined, source);
    pauses.event('turnStarted');
    pauses.startTool('t1');
    await settle();
    const pause = source.held.pauses?.begin({
      sessionId: ROW,
      reason: 'unityBusy',
      why: 'the editor was compiling',
      at: START - 90_000,
      holdsUp: 'running',
    });
    pause?.end(START);
    pause?.end(START + 1);

    expect(pauses.harness.emitted.map(({ data }) => data)).toEqual([
      {
        sessionId: ROW,
        reason: 'unityBusy',
        why: 'the editor was compiling',
        startedAt: START - 90_000,
        endedAt: START,
        pausedMs: 90_000,
        resetsAt: null,
        agentIds: [MAIN_AGENT_ID],
      },
    ]);
    expect(await pauses.endTool('t1')).toBe(
      'Paused 1m 30s: the editor was compiling.',
    );
  });

  it.each(['chat.sessionClosed', 'chat.sessionCleared'])(
    'drops the pauses of the row on %s, open and owed',
    async (dropped) => {
      const pauses = startPauses();
      pauses.event('turnStarted');
      await pauses.sleep(NIGHT_MS);
      pauses.refuse(LIMIT);
      pauses.harness.emit(dropped, { sessionId: ROW });
      pauses.pass(300_000);
      pauses.setInfo({ blocked: null });

      expect(pauses.prefix()).toBeNull();
    },
  );

  it('leaves no timer, listener or outlet once stopped', async () => {
    const pauses = startPauses();
    pauses.event('turnStarted');
    await settle();
    expect(pauses.harness.counts().timers).toBe(1);

    await pauses.harness.stop();

    expect(pauses.harness.counts()).toEqual(noCounts);
    expect(pauses.outlets).toEqual({});
  });
});
