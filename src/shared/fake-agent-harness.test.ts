import { describe, expect, it } from 'vitest';
import {
  MAIN_AGENT_ID,
  type AgentAsk,
  type AgentEvent,
  type AgentHarness,
  type AgentProcess,
  type AgentProcessEvents,
  type AgentStart,
  type ChatEntry,
  type LogInEvents,
  type PermissionDecision,
  type RestartPlan,
  type UserDelivery,
} from '../contracts/agent';
import type { Timers } from '../contracts/ambient';
import type { Files } from '../contracts/files';
import {
  createFakeAgentHarness,
  type FakeAgentHarness,
  type FakeAttachScript,
  FAKE_AGENT_COMMAND,
  FAKE_AGENT_PID,
  FAKE_AGENTS_TEXT,
  FAKE_ASK_REPLY,
  FAKE_BLOCKS_REPLY,
  FAKE_BLOCKS_TEXT,
  FAKE_CANCELLED_REASON,
  FAKE_COLD_TEXT,
  FAKE_COMPACT_TEXT,
  FAKE_END_TEXT,
  FAKE_HISTORY_IMAGES,
  FAKE_HARNESS_ID,
  FAKE_HOLD_TEXT,
  FAKE_MICROTASK_TIMERS,
  FAKE_PAST_SESSIONS,
  FAKE_PERMISSION_TEXT,
  FAKE_PLAYTEST_TEXT,
  FAKE_PROFILES,
  FAKE_SIGN_IN_CODE,
  FAKE_SIGN_IN_URL,
  FAKE_STEPS_TEXT,
  FAKE_TELL_TEXT,
  FAKE_TOOL_TEXT,
  FAKE_VISUAL_HOLD_MS,
  FAKE_VISUAL_TEXT,
  FAKE_WORKFLOW_FEATURE_TEXT,
  FAKE_WORKFLOW_STEP_TEXT,
  fakePlanRowUpdate,
  fakePlanUsage,
  fakeUsageEvent,
  fakeWorkflowPlan,
  isFakeAgentHarness,
} from './fake-agent-harness';
import { createMemoryFiles } from './memory-files';
import {
  SAMPLE_VISUALS_OPEN_TEXT,
  SAMPLE_VISUALS_TEXT,
} from './sample-visuals';

const clock = { now: () => 1000 };
// The second fake history entry's `at`.
const FAKE_HISTORY_AT_SECOND = 1767236646000;

const request: AgentStart = {
  processId: 'p-1',
  sessionId: 's-1',
  resume: false,
  projectDir: '/p',
  profileDir: null,
  controls: {},
  instructions: [],
  idleCompactMinTokens: null,
  rowId: 'row-1',
  permissions: 'default',
  role: null,
};

// Every event the process emits, as `[event name, payload]`, in emit order,
// except the agent events other than `usage`, which `agentEvents` holds.
// `timeline` holds every event, those included, in emit order. `sessionIds`
// holds each reported session id, and `firstEvents` each event's name in emit
// order, `sessionId` included, which `heard` and `timeline` leave out.
function recordingEvents() {
  const heard: [string, unknown][] = [];
  const agentEvents: AgentEvent[] = [];
  const timeline: [string, unknown][] = [];
  const sessionIds: string[] = [];
  const firstEvents: string[] = [];
  const hear = (name: string, payload: unknown) => {
    heard.push([name, payload]);
    timeline.push([name, payload]);
    firstEvents.push(name);
  };
  const events: AgentProcessEvents = {
    sessionId: (id) => {
      sessionIds.push(id);
      firstEvents.push('sessionId');
    },
    entry: (entry) => hear('entry', entry),
    controls: (controls) => hear('controls', controls),
    activity: (activity) => hear('activity', activity),
    pid: (pid) => hear('pid', pid),
    commands: (commands) => hear('commands', commands),
    planUsage: (update) => hear('planUsage', update),
    agentEvent: (event) => {
      if (event.type === 'usage') {
        hear('agentEvent', event);
        return;
      }
      agentEvents.push(event);
      timeline.push(['agentEvent', event]);
      firstEvents.push('agentEvent');
    },
    messageQueued: (entryId) => hear('messageQueued', entryId),
    messageDropped: (entryId) => hear('messageDropped', entryId),
    messageKept: (entryId) => hear('messageKept', entryId),
    messageWaiting: (entryId) => hear('messageWaiting', entryId),
    permission: (permissionRequest) => hear('permission', permissionRequest),
    ended: (end) => hear('ended', end),
  };
  return { heard, agentEvents, timeline, sessionIds, firstEvents, events };
}

// One timeline event as a line: an entry as its kind, id and tool result text,
// an agent event as its type, task id, agent id, trigger and outcome, any other
// as its name and, for activity, its value.
function timelineLine([name, payload]: [string, unknown]): string {
  if (name === 'entry') {
    const entry = payload as ChatEntry;
    const resultText = entry.kind === 'tool' ? entry.result?.text : undefined;
    return [entry.kind, entry.id, resultText].filter(Boolean).join(' ');
  }
  if (name === 'agentEvent') {
    const event = payload as AgentEvent;
    const taskId = 'taskId' in event ? event.taskId : undefined;
    const agentId = 'agentId' in event ? event.agentId : undefined;
    const trigger = 'trigger' in event ? event.trigger : undefined;
    const outcome = 'outcome' in event ? event.outcome : undefined;
    return [event.type, taskId, agentId, trigger, outcome]
      .filter(Boolean)
      .join(' ');
  }
  return name === 'activity' ? `activity ${String(payload)}` : name;
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

// The `heard` lines a send of `text` that starts turn 1 opens with.
function takenInLines(text: string): [string, unknown][] {
  const userEntry = (delivery: UserDelivery): [string, unknown] => [
    'entry',
    {
      kind: 'user',
      id: 'user-1',
      at: 1000,
      text,
      images: [],
      delivery,
      raw: [{ fake: 'user', text }],
    },
  ];
  return [userEntry('sent'), ['activity', 'working'], userEntry('received')];
}

// Timers that run nothing themselves: each `set` is recorded with a fresh
// handle for the test to run, and each `clear` records its handle.
function heldTimers() {
  const set: { run: () => void; ms: number; handle: number }[] = [];
  const cleared: number[] = [];
  const timers: Timers = {
    set(run, ms) {
      const handle = set.length + 1;
      set.push({ run, ms, handle });
      return handle;
    },
    clear(handle) {
      cleared.push(handle);
    },
  };
  return { timers, set, cleared };
}

// How many lines of `text` equal `line`.
const linesEqualTo = (text: string, line: string) =>
  text.split('\n').filter((each) => each === line).length;

// A started process with its start events flushed and cleared.
async function startedProcess(
  files: Pick<Files, 'write' | 'trash'> = createMemoryFiles(),
  timers: Timers = FAKE_MICROTASK_TIMERS,
) {
  const harness = createFakeAgentHarness(clock, files, timers);
  const { heard, agentEvents, timeline, events } = recordingEvents();
  const agent = harness.start(request, events);
  await flush();
  heard.length = 0;
  agentEvents.length = 0;
  timeline.length = 0;
  return {
    harness,
    agent,
    heard,
    agentEvents,
    timeline,
    record: harness.processes[0],
  };
}

describe('createFakeAgentHarness', () => {
  it('start_RecordsRequestAndEvents_ThenPidControlsCommandsIdle', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const { heard, events } = recordingEvents();

    harness.start(request, events);
    expect(heard).toEqual([]);
    await flush();

    expect(harness.processes[0].request).toBe(request);
    expect(harness.processes[0].events).toBe(events);
    expect(heard.map(([name]) => name)).toEqual([
      'pid',
      'controls',
      'commands',
      'activity',
    ]);
    expect(heard[0]).toEqual(['pid', FAKE_AGENT_PID]);
    const controls = heard[1][1] as Parameters<
      AgentProcessEvents['controls']
    >[0];
    expect(controls.map((control) => control.id)).toEqual([
      'mode',
      'effort',
      'model',
      'verbosity',
    ]);
    expect(heard[2]).toEqual([
      'commands',
      [
        {
          name: 'fake-command',
          description: 'A fake agent command',
          argumentHint: '',
          aliases: ['fake-alias'],
        },
      ],
    ]);
    expect(heard[3]).toEqual(['activity', 'idle']);
  });

  it.each([
    { runTag: null, minted: ['fake-session-1', 'fake-session-2', 's-9'] },
    {
      runTag: 'a1b2',
      minted: ['fake-session-a1b2-1', 'fake-session-a1b2-2', 's-9'],
    },
  ])(
    'start_NoSessionId_MintsCountingIds given run tag $runTag',
    async ({ runTag, minted }) => {
      const harness = createFakeAgentHarness(
        clock,
        createMemoryFiles(),
        FAKE_MICROTASK_TIMERS,
        undefined,
        runTag,
      );
      const runs = [null, null, 's-9'].map((sessionId) => {
        const recording = recordingEvents();
        harness.start({ ...request, sessionId }, recording.events);
        return recording;
      });
      await flush();

      expect(runs.map((run) => run.sessionIds)).toEqual(
        minted.map((id) => [id]),
      );
      expect(runs.map((run) => run.firstEvents[0])).toEqual([
        'sessionId',
        'sessionId',
        'sessionId',
      ]);
      expect(harness.processes.map((record) => record.sessionId)).toEqual(
        minted,
      );
      expect(harness.processes[0].request.sessionId).toBeNull();
    },
  );

  it('start_RequestControls_ReplaceStartingValues', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const { heard, events } = recordingEvents();

    harness.start({ ...request, controls: { effort: 'high' } }, events);
    await flush();

    const controls = heard.find(
      ([name]) => name === 'controls',
    )?.[1] as Parameters<AgentProcessEvents['controls']>[0];
    expect(controls.map((control) => [control.id, control.value])).toEqual([
      ['mode', 'auto'],
      ['effort', 'high'],
      ['model', 'fake-small'],
      ['verbosity', 'brief'],
    ]);
  });

  it('failNextStart_ThrowsOnce', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    harness.failNextStart('no claude');

    expect(() => harness.start(request, recordingEvents().events)).toThrow(
      'no claude',
    );
    expect(harness.processes).toHaveLength(0);
    harness.start(request, recordingEvents().events);
    expect(harness.processes).toHaveLength(1);
    harness.failNextStart('no agent');
    const message = { text: 'go', images: [] };
    await expect(harness.prepareRun(request, message, {})).rejects.toThrow(
      'no agent',
    );
    expect((await harness.prepareRun(request, message, {})).id).toBe('p-1');
  });

  it.each([
    { case: 'alone', act: () => undefined, calls: [] },
    {
      case: 'sent to first',
      act: (agent: AgentProcess) => {
        agent.send({ text: 'hi', images: [] });
        agent.compact();
      },
      calls: [
        { method: 'send', text: 'hi', imageCount: 0 },
        { method: 'compact' },
      ],
    },
    {
      case: 'ended first',
      act: (agent: AgentProcess) => void agent.end(),
      calls: [{ method: 'end' }],
    },
  ])(
    'failNextStartLate_ReportsItsIdThenEnds_Once ($case)',
    async ({ act, calls }) => {
      const harness = createFakeAgentHarness(
        clock,
        createMemoryFiles(),
        FAKE_MICROTASK_TIMERS,
      );
      harness.failNextStartLate('no model');
      harness.scriptReply({ text: 'kept' });
      const { timeline, sessionIds, firstEvents, events } = recordingEvents();

      const agent = harness.start(request, events);
      act(agent);
      await flush();
      await flush();

      expect(firstEvents[0]).toBe('sessionId');
      expect(sessionIds).toEqual(['s-1']);
      expect(timeline).toEqual([
        ['agentEvent', { type: 'sessionStarted', at: 1000 }],
        ['agentEvent', { type: 'sessionEnded', at: 1000 }],
        ['ended', { code: null, error: 'no model' }],
      ]);
      expect(harness.processes[0].calls).toEqual(calls);
      expect(harness.processes[0].ended).toBe(true);
      expect(() => agent.send({ text: 'x', images: [] })).toThrow();

      const next = recordingEvents();
      harness.start(request, next.events).send({ text: 'hi', images: [] });
      await flush();
      expect(next.heard).toContainEqual(['pid', FAKE_AGENT_PID]);
      expect(next.heard).toContainEqual([
        'entry',
        expect.objectContaining({ kind: 'assistant', text: 'kept' }),
      ]);
    },
  );

  it('prepareRun_ReturnsTheSpecAndRecordsIt_StartsNothing', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const message = { text: 'go', images: [] };
    const env = { WIGLEY_FORMS_OFFLINE: '/calls' };

    const spawn = await harness.prepareRun(request, message, env);

    expect(spawn.command).toBe(FAKE_AGENT_COMMAND);
    expect(spawn.env).toEqual({
      WIGLEY_FORMS_OFFLINE: '/calls',
      WIGLEY_SESSION_ROW: 'row-1',
    });
    expect(spawn.inheritEnv).toBe(true);
    const lines = spawn.stdin.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    );
    expect(lines).toEqual([{ type: 'user', text: 'go', images: [] }]);
    expect(spawn.idleRule.busyStdinValues).toContain(
      lines[0][spawn.idleRule.key],
    );
    expect(harness.preparedRuns).toEqual([
      { request, firstMessage: message, env, spawn },
    ]);
    expect(harness.processes).toEqual([]);
  });

  it('startControls_AllValuesNull_CapControlsLowersModeToPlan', () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );

    const controls = harness.startControls();

    expect(controls.map((control) => [control.id, control.value])).toEqual([
      ['mode', null],
      ['effort', null],
      ['model', null],
      ['verbosity', null],
    ]);
    expect(harness.capControls({ mode: 'auto' }, { mode: 'plan' })).toEqual({
      mode: 'plan',
    });
  });

  it('send_PlainText_StreamsReplyThenResult', async () => {
    const { agent, heard, record } = await startedProcess();

    const entryId = agent.send({ text: 'hi', images: [] });
    await flush();

    expect(entryId).toBe('user-1');
    expect(heard).toEqual([
      ...takenInLines('hi'),
      [
        'entry',
        {
          kind: 'assistant',
          id: 'assistant-1',
          at: 1000,
          agentId: MAIN_AGENT_ID,
          text: 'fake agent heard: ',
          streaming: true,
          raw: [{ fake: 'assistant', text: 'fake agent heard: ' }],
        },
      ],
      [
        'entry',
        {
          kind: 'assistant',
          id: 'assistant-1',
          at: 1000,
          agentId: MAIN_AGENT_ID,
          text: 'fake agent heard: hi',
          streaming: false,
          raw: [
            { fake: 'assistant', text: 'fake agent heard: ' },
            { fake: 'assistant', text: 'hi' },
          ],
        },
      ],
      [
        'entry',
        {
          kind: 'result',
          id: 'result-1',
          at: 1000,
          stopReason: 'end_turn',
          costUsd: null,
          durationMs: null,
          raw: [{ fake: 'result' }],
        },
      ],
      ['agentEvent', fakeUsageEvent(1, 1000)],
      ['planUsage', fakePlanRowUpdate(1, 1000)],
      ['activity', 'idle'],
    ]);
    expect(record.calls).toEqual([
      { method: 'send', text: 'hi', imageCount: 0 },
    ]);
  });

  const assistantTexts = (heard: readonly [string, unknown][]) =>
    heard.flatMap(([name, payload]) => {
      const entry = payload as ChatEntry;
      return name === 'entry' && entry.kind === 'assistant' ? [entry.text] : [];
    });

  it('scriptReply_AnswersTheNextPlainSendOnce', async () => {
    const { harness, agent, heard, timeline } = await startedProcess();
    harness.scriptReply({ text: 'the note' });

    agent.send({ text: FAKE_TOOL_TEXT, images: [] });
    agent.send({ text: FAKE_COLD_TEXT, images: [] });
    await flush();
    expect(assistantTexts(heard)).not.toContain('the note');
    heard.length = 0;
    timeline.length = 0;

    agent.send({ text: 'write it', images: [] });
    await flush();
    expect(assistantTexts(heard)).toEqual(['the note']);
    expect(timeline.map(timelineLine)).toEqual([
      'user user-3',
      'userMessage',
      'turnStarted',
      'activity working',
      'user user-3',
      'assistant assistant-3',
      'replyEnded',
      'result result-3',
      'usage main',
      'planUsage',
      'turnEnded',
      'activity idle',
    ]);

    agent.send({ text: 'hi', images: [] });
    await flush();
    expect(assistantTexts(heard).at(-1)).toBe('fake agent heard: hi');
  });

  const continuedLines = [
    'user user-1',
    'userMessage',
    'turnStarted',
    'activity working',
    'user user-1',
    'assistant assistant-1',
    'replyEnded',
    'assistant assistant-1-continued',
  ];
  const interruptedLines = ['notice notice-1', 'turnEnded', 'activity idle'];

  it.each([
    {
      case: 'left alone',
      interruptsOn: null,
      lines: [
        ...continuedLines,
        'replyEnded',
        'result result-1',
        'usage main',
        'planUsage',
        'turnEnded',
        'activity idle',
      ],
    },
    {
      case: 'interrupted on the second entry',
      interruptsOn: 'assistant assistant-1-continued',
      lines: [...continuedLines, ...interruptedLines],
    },
    {
      case: 'interrupted on the first replyEnded',
      interruptsOn: 'replyEnded',
      lines: [...continuedLines.slice(0, -1), ...interruptedLines],
    },
    {
      case: 'interrupted before the reply',
      interruptsOn: 'turnStarted',
      lines: [...continuedLines.slice(0, 5), ...interruptedLines],
    },
  ])(
    'scriptReply_Continuation_KeepsTheTurnOpen ($case)',
    async ({ interruptsOn, lines }) => {
      const harness = createFakeAgentHarness(
        clock,
        createMemoryFiles(),
        FAKE_MICROTASK_TIMERS,
      );
      const { timeline, events } = recordingEvents();
      let hasInterrupted = false;
      const interruptOnLine = () => {
        const line = timelineLine(timeline[timeline.length - 1]);
        if (!hasInterrupted && line === interruptsOn) {
          hasInterrupted = true;
          agent.interrupt();
        }
      };
      const agent = harness.start(request, {
        ...events,
        entry: (entry) => {
          events.entry(entry);
          interruptOnLine();
        },
        agentEvent: (event) => {
          events.agentEvent(event);
          interruptOnLine();
        },
      });
      await flush();
      timeline.length = 0;
      harness.scriptReply({ text: 'the note', continuation: 'and more' });

      agent.send({ text: 'write it', images: [] });
      await flush();
      await flush();

      expect(timeline.map(timelineLine)).toEqual(lines);
    },
  );

  const claudeOpening = ['user user-1', 'userMessage', 'activity working'];
  const claudeEcho = [
    'turnStarted',
    'user user-1',
    'assistant assistant-1',
    'assistant assistant-1',
    'replyEnded',
    'result result-1',
    'usage main',
    'planUsage',
    'turnEnded',
    'activity idle',
  ];

  it('useClaudeTurnOrder_TurnStartsOneMicrotaskAfterTheUserEntry', async () => {
    const { harness, agent, timeline } = await startedProcess();
    harness.useClaudeTurnOrder();

    agent.send({ text: 'hi', images: [] });
    await Promise.resolve();
    expect(timeline.map(timelineLine)).toEqual(claudeOpening);
    await Promise.resolve();

    expect(timeline.map(timelineLine)).toEqual([
      ...claudeOpening,
      ...claudeEcho,
    ]);
  });

  it.each([
    {
      case: 'interrupt',
      text: FAKE_HOLD_TEXT,
      act: (agent: AgentProcess) => agent.interrupt(),
      lines: ['turnStarted', 'user user-1', ...interruptedLines],
    },
    {
      case: 'end',
      text: 'hi',
      act: (agent: AgentProcess) => void agent.end(),
      lines: [...claudeEcho, 'sessionEnded', 'ended'],
    },
    {
      case: 'kill',
      text: 'hi',
      act: (agent: AgentProcess) => agent.kill(),
      lines: [...claudeEcho, 'sessionEnded', 'ended'],
    },
    {
      case: 'end text',
      text: 'hi',
      act: (agent: AgentProcess) =>
        void agent.send({ text: FAKE_END_TEXT, images: [] }),
      lines: [
        ...claudeEcho,
        'user user-2',
        'userMessage',
        'activity working',
        'sessionEnded',
        'ended',
      ],
    },
    {
      case: 'compact',
      text: 'hi',
      act: (agent: AgentProcess) => agent.compact(),
      lines: [
        ...claudeEcho,
        'turnStarted',
        'activity working',
        'compactionStarted app',
        'compaction compaction-1',
        'compactionEnded app done',
        'turnEnded',
        'activity idle',
      ],
    },
  ])(
    'useClaudeTurnOrder_CallInTheSameTick_WaitsForTheTurnStart ($case)',
    async ({ text, act, lines }) => {
      const { harness, agent, timeline } = await startedProcess();
      harness.useClaudeTurnOrder();

      agent.send({ text, images: [] });
      act(agent);
      await flush();
      await flush();

      expect(timeline.map(timelineLine)).toEqual([...claudeOpening, ...lines]);
    },
  );

  it.each([
    {
      given: 'a tool text',
      text: FAKE_TOOL_TEXT,
      name: 'Bash',
      input: { command: 'echo fake' },
      summary: 'echo fake',
      result: 'fake',
      reply: 'fake agent ran a tool',
    },
    {
      given: 'a playtest text',
      text: FAKE_PLAYTEST_TEXT,
      name: 'Bash',
      input: {
        command: `unity command editor_play --result-only --project-path '${request.projectDir}'`,
      },
      summary: `unity command editor_play --result-only --project-path '${request.projectDir}'`,
      result: 'Entered Play Mode.',
      reply: 'fake agent entered Play Mode',
    },
    {
      given: 'a tell text after a mail envelope line',
      text: `[#1 note from "Worker" at 10:00]\n${FAKE_TELL_TEXT}`,
      name: 'mcp__plugin_auri_auri__tell_user',
      input: { text: 'Done' },
      summary: 'Done',
      result: 'Sent',
      reply: 'fake agent told the user',
    },
  ])(
    'send_ToolText_EmitsToolWithResult given $given',
    async ({ text, name, input, summary, result, reply }) => {
      const { agent, heard, agentEvents } = await startedProcess();

      agent.send({ text, images: [] });
      await flush();

      const tool = {
        kind: 'tool',
        id: 'tool-1',
        at: 1000,
        agentId: MAIN_AGENT_ID,
        toolUseId: 'fake-tool-1',
        name,
        input,
        summary,
      };
      expect(agentEvents).toContainEqual({
        type: 'toolStarted',
        at: 1000,
        agentId: MAIN_AGENT_ID,
        toolUseId: 'fake-tool-1',
        tool: name,
        summary,
      });
      expect(heard.slice(3)).toEqual([
        ['entry', { ...tool, result: null, raw: [{ fake: 'tool' }] }],
        [
          'entry',
          {
            ...tool,
            result: { text: result, isError: false },
            raw: [{ fake: 'tool' }, { fake: 'tool-result' }],
          },
        ],
        [
          'entry',
          {
            kind: 'assistant',
            id: 'assistant-1',
            at: 1000,
            agentId: MAIN_AGENT_ID,
            text: reply,
            streaming: false,
            raw: [{ fake: 'assistant', text: reply }],
          },
        ],
        [
          'entry',
          {
            kind: 'result',
            id: 'result-1',
            at: 1000,
            stopReason: 'end_turn',
            costUsd: null,
            durationMs: null,
            raw: [{ fake: 'result' }],
          },
        ],
        ['agentEvent', fakeUsageEvent(1, 1000)],
        ['planUsage', fakePlanRowUpdate(1, 1000)],
        ['activity', 'idle'],
      ]);
      expect(heard.slice(0, 3)).toEqual(takenInLines(text));
    },
  );

  it.each([
    {
      given: 'allowed',
      decision: { allowed: true, reason: null },
      result: { text: 'fake', isError: false },
      reply: 'fake agent ran an allowed tool',
    },
    {
      given: 'denied',
      decision: { allowed: false, reason: null },
      result: { text: 'Permission denied', isError: true },
      reply: 'fake agent was refused',
    },
  ])(
    'send_PermissionText_AsksThenFinishesTheTool given $given',
    async ({ decision, result, reply }) => {
      const { agent, heard } = await startedProcess();

      agent.send({ text: FAKE_PERMISSION_TEXT, images: [] });
      await flush();
      await flush();
      const whileAsking = heard.map(timelineLine);
      agent.answerPermission('fake-permission-1', decision);
      await flush();
      await flush();

      const tool = {
        kind: 'tool',
        id: 'tool-1',
        at: 1000,
        agentId: MAIN_AGENT_ID,
        toolUseId: 'fake-permission-1',
        name: 'Bash',
        input: { command: 'rm fake.txt' },
        summary: 'rm fake.txt',
      };
      const permission = {
        kind: 'permission',
        id: 'fake-permission-1',
        at: 1000,
        toolName: 'Bash',
        input: tool.input,
        summary: 'rm fake.txt',
        answer: null,
        raw: [{ fake: 'permission', toolUseId: 'fake-permission-1' }],
      };
      expect(whileAsking).toEqual([
        'user user-1',
        'activity working',
        'user user-1',
        'tool tool-1',
        'permission',
      ]);
      expect(heard.slice(3, 8)).toEqual([
        ['entry', { ...tool, result: null, raw: [{ fake: 'tool' }] }],
        ['permission', { entry: permission }],
        ['entry', { ...permission, answer: decision }],
        [
          'entry',
          {
            ...tool,
            result,
            raw: [{ fake: 'tool' }, { fake: 'tool-result' }],
          },
        ],
        [
          'entry',
          {
            kind: 'assistant',
            id: 'assistant-1',
            at: 1000,
            agentId: MAIN_AGENT_ID,
            text: reply,
            streaming: false,
            raw: [{ fake: 'assistant', text: reply }],
          },
        ],
      ]);
      expect(heard.at(-1)).toEqual(['activity', 'idle']);
    },
  );

  it('send_PermissionText_InterruptedWhileAsking_EmitsNothingOnTheAnswer', async () => {
    const { agent, heard } = await startedProcess();
    agent.send({ text: FAKE_PERMISSION_TEXT, images: [] });
    await flush();
    await flush();
    agent.interrupt();
    await flush();
    await flush();
    const interrupted = heard.length;

    agent.answerPermission('fake-permission-1', {
      allowed: true,
      reason: null,
    });
    await flush();
    await flush();

    expect(heard.slice(interrupted)).toEqual([]);
    expect(heard).toContainEqual([
      'entry',
      expect.objectContaining({
        id: 'fake-permission-1',
        answer: { allowed: false, reason: FAKE_CANCELLED_REASON },
      }),
    ]);
    expect(heard.at(-1)).toEqual(['activity', 'idle']);
  });

  const ALLOW: PermissionDecision = { allowed: true, reason: null };
  const CANCELLED: PermissionDecision = {
    allowed: false,
    reason: FAKE_CANCELLED_REASON,
  };

  it.each<{
    given: string;
    rowId: string;
    act: (agent: AgentProcess) => void;
    outcome: { resolves: PermissionDecision } | { rejects: string };
    raised: number;
    shown: PermissionDecision[];
  }>([
    {
      given: 'a live row, answered',
      rowId: 'row-1',
      act: (agent: AgentProcess) =>
        agent.answerPermission('fake-permission-1', ALLOW),
      outcome: { resolves: ALLOW },
      raised: 1,
      shown: [ALLOW],
    },
    {
      given: 'no live record',
      rowId: 'r9',
      act: () => undefined,
      outcome: { rejects: 'fake harness has no live process for row r9' },
      raised: 0,
      shown: [],
    },
    {
      given: 'the process ending first',
      rowId: 'row-1',
      act: (agent: AgentProcess) => void agent.end(),
      outcome: { resolves: CANCELLED },
      raised: 1,
      shown: [CANCELLED],
    },
  ])(
    'askPermission_RaisesOnTheRowsLiveProcess given $given',
    async ({ rowId, act, outcome, raised, shown }) => {
      const { harness, agent, heard } = await startedProcess();
      const entry = {
        kind: 'permission',
        id: 'fake-permission-1',
        at: 1000,
        toolName: 'Bash',
        input: { command: 'ls' },
        summary: 'ls',
        answer: null,
        raw: [{ fake: 'permission', toolUseId: 'tu-1' }],
      };
      const settled = harness
        .askPermission(rowId, {
          toolName: 'Bash',
          input: { command: 'ls' },
          toolUseId: 'tu-1',
        })
        .then(
          (decision) => ({ resolves: decision }),
          (error: Error) => ({ rejects: error.message }),
        );
      await flush();

      act(agent);
      await flush();
      await flush();

      expect(await settled).toEqual(outcome);
      expect(heard.filter(([name]) => name === 'permission')).toEqual(
        Array.from({ length: raised }, () => ['permission', { entry }]),
      );
      expect(
        heard.filter(
          ([name, payload]) =>
            name === 'entry' && (payload as ChatEntry).kind === 'permission',
        ),
      ).toEqual(shown.map((answer) => ['entry', { ...entry, answer }]));
    },
  );

  it('send_VisualText_StreamsAnOpenBlockThenBothVisuals', async () => {
    const timers = heldTimers();
    const { agent, heard } = await startedProcess(
      createMemoryFiles(),
      timers.timers,
    );

    agent.send({ text: FAKE_VISUAL_TEXT, images: [] });
    await flush();

    const first = { fake: 'assistant', text: SAMPLE_VISUALS_OPEN_TEXT };
    expect(timers.set.map(({ ms }) => ms)).toEqual([FAKE_VISUAL_HOLD_MS]);
    expect(heard.slice(3)).toEqual([
      [
        'entry',
        {
          kind: 'assistant',
          id: 'assistant-1',
          at: 1000,
          agentId: MAIN_AGENT_ID,
          text: SAMPLE_VISUALS_OPEN_TEXT,
          streaming: true,
          raw: [first],
        },
      ],
    ]);

    timers.set[0].run();
    await flush();

    expect(heard.slice(4)).toEqual([
      [
        'entry',
        {
          kind: 'assistant',
          id: 'assistant-1',
          at: 1000,
          agentId: MAIN_AGENT_ID,
          text: SAMPLE_VISUALS_TEXT,
          streaming: false,
          raw: [
            first,
            {
              fake: 'assistant',
              text: SAMPLE_VISUALS_TEXT.slice(SAMPLE_VISUALS_OPEN_TEXT.length),
            },
          ],
        },
      ],
      [
        'entry',
        {
          kind: 'result',
          id: 'result-1',
          at: 1000,
          stopReason: 'end_turn',
          costUsd: null,
          durationMs: null,
          raw: [{ fake: 'result' }],
        },
      ],
      ['agentEvent', fakeUsageEvent(1, 1000)],
      ['planUsage', fakePlanRowUpdate(1, 1000)],
      ['activity', 'idle'],
    ]);
    const fenceShape = (text: string) => [
      linesEqualTo(text, '```html'),
      linesEqualTo(text, '```'),
    ];
    expect(fenceShape(SAMPLE_VISUALS_OPEN_TEXT)).toEqual([2, 1]);
    expect(fenceShape(SAMPLE_VISUALS_TEXT)).toEqual([2, 2]);
    expect(SAMPLE_VISUALS_TEXT.startsWith(SAMPLE_VISUALS_OPEN_TEXT)).toBe(true);
  });

  const streamingVisualEntry = {
    kind: 'assistant',
    id: 'assistant-1',
    at: 1000,
    agentId: MAIN_AGENT_ID,
    text: SAMPLE_VISUALS_OPEN_TEXT,
    streaming: true,
  };

  it.each([
    {
      case: 'interrupt',
      call: (agent: AgentProcess) => agent.interrupt(),
      lastEntry: {
        kind: 'notice',
        id: 'notice-1',
        text: 'Interrupted',
        tone: 'info',
      },
    },
    {
      case: 'end',
      call: (agent: AgentProcess) => agent.end(),
      lastEntry: streamingVisualEntry,
    },
    {
      case: 'kill',
      call: (agent: AgentProcess) => agent.kill(),
      lastEntry: streamingVisualEntry,
    },
    {
      case: 'send',
      call: (agent: AgentProcess) => agent.send({ text: 'hi', images: [] }),
      lastEntry: { kind: 'result', id: 'result-2' },
    },
  ])(
    'visualHold_CutShort_ClearsTheTimer ($case)',
    async ({ call, lastEntry }) => {
      const timers = heldTimers();
      const { agent, heard } = await startedProcess(
        createMemoryFiles(),
        timers.timers,
      );
      agent.send({ text: FAKE_VISUAL_TEXT, images: [] });
      await flush();

      await call(agent);
      await flush();

      expect(timers.cleared).toEqual(timers.set.map(({ handle }) => handle));
      expect(timers.set).toHaveLength(1);
      const entries = heard.filter(([name]) => name === 'entry');
      expect(entries.at(-1)?.[1]).toMatchObject(lastEntry);
    },
  );

  it('send_VisualText_InterruptedInTheSameTick_HoldsNothing', async () => {
    const timers = heldTimers();
    const { agent, heard } = await startedProcess(
      createMemoryFiles(),
      timers.timers,
    );

    agent.send({ text: FAKE_VISUAL_TEXT, images: [] });
    agent.interrupt();
    await flush();

    expect(timers.set).toEqual([]);
    expect(heard.at(-1)).toEqual(['activity', 'idle']);
  });

  it('send_BlocksText_RepliesWithEachBlockKindThenEndsTheTurn', async () => {
    const { agent, heard } = await startedProcess();

    agent.send({ text: FAKE_BLOCKS_TEXT, images: [] });
    await flush();

    expect(heard.slice(3)).toEqual([
      [
        'entry',
        {
          kind: 'assistant',
          id: 'assistant-1',
          at: 1000,
          agentId: MAIN_AGENT_ID,
          text: FAKE_BLOCKS_REPLY,
          streaming: false,
          raw: [{ fake: 'assistant', text: FAKE_BLOCKS_REPLY }],
        },
      ],
      [
        'entry',
        {
          kind: 'result',
          id: 'result-1',
          at: 1000,
          stopReason: 'end_turn',
          costUsd: null,
          durationMs: null,
          raw: [{ fake: 'result' }],
        },
      ],
      ['agentEvent', fakeUsageEvent(1, 1000)],
      ['planUsage', fakePlanRowUpdate(1, 1000)],
      ['activity', 'idle'],
    ]);
  });

  it('send_HoldText_HoldsTurnOpen', async () => {
    const { agent, heard } = await startedProcess();

    agent.send({ text: FAKE_HOLD_TEXT, images: [] });
    await flush();

    expect(heard).toEqual(takenInLines(FAKE_HOLD_TEXT));
  });

  it('interrupt_HeldTurn_EndsWithNotice', async () => {
    const { agent, heard, record } = await startedProcess();
    agent.send({ text: FAKE_HOLD_TEXT, images: [] });
    await flush();
    heard.length = 0;

    agent.interrupt();
    await flush();

    expect(heard).toEqual([
      [
        'entry',
        {
          kind: 'notice',
          id: 'notice-1',
          at: 1000,
          text: 'Interrupted',
          tone: 'info',
          raw: [{ fake: 'interrupt' }],
        },
      ],
      ['activity', 'idle'],
    ]);
    expect(record.calls.at(-1)).toEqual({ method: 'interrupt' });
  });

  it('send_StepsText_EmitsStepsAndHoldsTurnOpen', async () => {
    const { agent, heard, agentEvents } = await startedProcess();

    agent.send({ text: FAKE_STEPS_TEXT, images: [] });
    await flush();

    // Each event as `[kind, id]` for an entry, `[event name, payload]` else.
    expect(
      heard.map(([name, payload]) =>
        name === 'entry'
          ? [(payload as ChatEntry).kind, (payload as ChatEntry).id]
          : [name, payload],
      ),
    ).toEqual([
      ['user', 'user-1'],
      ['activity', 'working'],
      ['user', 'user-1'],
      ['tool', 'step-1-1'],
      ['tool', 'step-1-2'],
      ['tool', 'step-1-3'],
      ['tool', 'step-1-4'],
      ['tool', 'step-1-5'],
      ['tool', 'step-1-6'],
      ['thinking', 'step-1-7'],
    ]);
    const steps = heard.slice(3).map(([, payload]) => payload as ChatEntry);
    expect(steps.every((step) => step.at === 1000)).toBe(true);
    expect(
      steps.map((step) =>
        step.kind === 'tool'
          ? [step.name, step.summary, step.result?.isError]
          : step.kind,
      ),
    ).toEqual([
      ['Read', 'src/app.ts', false],
      ['Read', 'src/view.ts', false],
      ['Read', 'src/state.ts', false],
      ['Bash', 'false', true],
      ['Edit', 'src/app.ts', false],
      ['Bash', 'npm test', false],
      'thinking',
    ]);
    const stepTools = ['Read', 'Read', 'Read', 'Bash', 'Edit', 'Bash'];
    const stepSummaries = [
      'src/app.ts',
      'src/view.ts',
      'src/state.ts',
      'false',
      'src/app.ts',
      'npm test',
    ];
    expect(agentEvents).toEqual([
      { type: 'userMessage', at: 1000 },
      { type: 'turnStarted', at: 1000 },
      ...stepTools.flatMap((tool, index) => {
        const toolUseId = `fake-step-1-${index + 1}`;
        const agentId = MAIN_AGENT_ID;
        return [
          {
            type: 'toolStarted',
            at: 1000,
            agentId,
            toolUseId,
            tool,
            summary: stepSummaries[index],
            ...(tool === 'Read' ? { readsOnly: true } : {}),
          },
          {
            type: 'toolFinished',
            at: 1000,
            agentId,
            toolUseId,
            ok: index !== 3,
          },
        ];
      }),
    ]);
    heard.length = 0;

    agent.interrupt();
    await flush();

    expect(heard).toEqual([
      [
        'entry',
        {
          kind: 'notice',
          id: 'notice-1',
          at: 1000,
          text: 'Interrupted',
          tone: 'info',
          raw: [{ fake: 'interrupt' }],
        },
      ],
      ['activity', 'idle'],
    ]);
  });

  it('interrupt_NoTurn_EmitsNothing', async () => {
    const { agent, heard, record } = await startedProcess();

    agent.interrupt();
    await flush();

    expect(heard).toEqual([]);
    expect(record.calls).toEqual([{ method: 'interrupt' }]);
  });

  it('stopTask_RunningAndUnknownTask_FailsOnlyTheRunningOne', async () => {
    const { agent, agentEvents, record } = await startedProcess();
    agent.send({ text: FAKE_AGENTS_TEXT, images: [] });
    await flush();
    const eventsBefore = agentEvents.length;

    agent.stopTask('fake-task-1-2');
    agent.stopTask('fake-task-9-9');
    await flush();

    expect(agentEvents.slice(eventsBefore)).toEqual([
      {
        type: 'taskFinished',
        at: 1000,
        taskId: 'fake-task-1-2',
        outcome: 'failed',
      },
    ]);
    expect(record.calls.slice(1)).toEqual([
      { method: 'stopTask', taskId: 'fake-task-1-2' },
      { method: 'stopTask', taskId: 'fake-task-9-9' },
    ]);
  });

  it.each<{
    given: string;
    options: { keepsBackgroundTasks: true } | undefined;
    events: string[];
    emitted: string[];
  }>([
    {
      given: 'no options',
      options: undefined,
      events: ['taskFinished', 'taskFinished'],
      emitted: ['entry'],
    },
    {
      given: 'kept background tasks',
      options: { keepsBackgroundTasks: true },
      events: [],
      emitted: [],
    },
  ])(
    'interrupt_IdleWithTasksRunning_EndsThemUnlessKeptWithoutEndingATurn given $given',
    async ({ options, events, emitted }) => {
      const { agent, agentEvents, heard } = await startedProcess();
      agent.send({ text: FAKE_AGENTS_TEXT, images: [] });
      await flush();
      agent.send({ text: 'next', images: [] });
      await flush();
      const eventsBefore = agentEvents.length;
      const heardBefore = heard.length;

      agent.interrupt(options);
      await flush();

      expect(
        agentEvents.slice(eventsBefore).map((event) => event.type),
      ).toEqual(events);
      expect(heard.slice(heardBefore).map(([name]) => name)).toEqual(emitted);
    },
  );

  it('send_AgentsText_SpawnsTwoSubagentsAndHoldsTurn', async () => {
    const { agent, heard, agentEvents } = await startedProcess();

    agent.send({ text: FAKE_AGENTS_TEXT, images: [] });
    await flush();

    const subagentTool = (
      n: number,
      tool: string,
      summary: string,
      reply: {
        model: string;
        spendUsd: number;
        contextTokens: number;
        contextWindow: number;
        autocompactLimit: null;
      },
      isLaunched: boolean,
    ) => [
      {
        type: 'agentReplied',
        at: 1000,
        agentId: `fake-agent-1-${n}`,
        ...reply,
      },
      ...(isLaunched
        ? [{ type: 'agentLaunched', at: 1000, agentId: `fake-agent-1-${n}` }]
        : []),
      {
        type: 'toolStarted',
        at: 1000,
        agentId: `fake-agent-1-${n}`,
        toolUseId: `fake-agent-1-${n}-tool`,
        tool,
        summary,
        readsOnly: true,
      },
      {
        type: 'toolFinished',
        at: 1000,
        agentId: `fake-agent-1-${n}`,
        toolUseId: `fake-agent-1-${n}-tool`,
        ok: true,
      },
    ];
    expect(agentEvents).toEqual([
      { type: 'userMessage', at: 1000 },
      { type: 'turnStarted', at: 1000 },
      {
        type: 'agentSpawned',
        at: 1000,
        agentId: 'fake-agent-1-1',
        parentAgentId: MAIN_AGENT_ID,
        agentType: 'wigley:sonnet-medium',
        description: 'Map the stream decoder',
        name: 'map-decoder',
        model: 'sonnet',
        effort: 'medium',
      },
      {
        type: 'agentSpawned',
        at: 1000,
        agentId: 'fake-agent-1-2',
        parentAgentId: MAIN_AGENT_ID,
        agentType: 'Explore',
        description: 'Find every Files adapter',
        name: 'Explore',
        model: null,
        effort: null,
      },
      ...subagentTool(
        1,
        'Read',
        'src/main/claude-code/stream-decoder.ts',
        {
          model: 'claude-sonnet-5-5',
          spendUsd: 0.0421,
          contextTokens: 84_000,
          contextWindow: 200_000,
          autocompactLimit: null,
        },
        false,
      ),
      ...subagentTool(
        2,
        'Grep',
        'append',
        {
          model: 'claude-haiku-5-5',
          spendUsd: 0.0019,
          contextTokens: 166_000,
          contextWindow: 200_000,
          autocompactLimit: null,
        },
        true,
      ),
      {
        type: 'taskStarted',
        at: 1000,
        taskId: 'fake-task-1-1',
        agentId: MAIN_AGENT_ID,
        description: 'Run the self-test',
        command: 'npm run selftest',
        background: true,
      },
      {
        type: 'taskStarted',
        at: 1000,
        taskId: 'fake-task-1-2',
        agentId: 'fake-agent-1-1',
        description: 'Watch the build',
        command: 'npm run build -- --watch',
        background: true,
      },
    ]);
    // Each entry as `[kind, id, tool result text]`.
    expect(
      heard.map(([name, payload]) => {
        const entry = payload as ChatEntry;
        return name === 'entry'
          ? [entry.kind, entry.id, entry.kind === 'tool' && entry.result?.text]
          : [name, payload];
      }),
    ).toEqual([
      ['user', 'user-1', false],
      ['activity', 'working'],
      ['user', 'user-1', false],
      ['tool', 'agent-1-1', undefined],
      ['tool', 'agent-1-2', undefined],
      ['tool', 'agent-1-1-tool', undefined],
      ['tool', 'agent-1-1-tool', 'fake'],
      ['tool', 'agent-1-2-tool', undefined],
      ['tool', 'agent-1-2-tool', 'fake'],
    ]);
    // Each tool entry as `[id, agentId]`.
    expect(
      heard.flatMap(([, payload]) => {
        const entry = payload as ChatEntry;
        return entry.kind === 'tool' ? [[entry.id, entry.agentId]] : [];
      }),
    ).toEqual([
      ['agent-1-1', MAIN_AGENT_ID],
      ['agent-1-2', MAIN_AGENT_ID],
      ['agent-1-1-tool', 'fake-agent-1-1'],
      ['agent-1-1-tool', 'fake-agent-1-1'],
      ['agent-1-2-tool', 'fake-agent-1-2'],
      ['agent-1-2-tool', 'fake-agent-1-2'],
    ]);
    expect(heard[3][1]).toMatchObject({
      toolUseId: 'fake-agent-1-1',
      name: 'Agent',
      input: {
        subagent_type: 'wigley:sonnet-medium',
        description: 'Map the stream decoder',
      },
      summary: 'Map the stream decoder',
    });
  });

  // vitest reads `$name_suffix` as one key, so each row's case names the
  // whole tail.
  it.each([
    {
      case: 'interrupt_FinishesSubagentsAsFailed',
      end: (agent: AgentProcess) => agent.interrupt(),
      lines: [
        'taskFinished fake-task-1-1 failed',
        'taskFinished fake-task-1-2 failed',
        'tool agent-1-1 Interrupted',
        'agentFinished fake-agent-1-1 failed',
        'tool agent-1-2 Interrupted',
        'agentFinished fake-agent-1-2 failed',
        'notice notice-1',
        'turnEnded',
        'activity idle',
      ],
    },
    {
      case: 'send_FinishesSubagentsAsDone',
      end: (agent: AgentProcess) => agent.send({ text: 'hi', images: [] }),
      lines: [
        'tool agent-1-1 fake subagent done',
        'agentFinished fake-agent-1-1 done',
        'tool agent-1-2 fake subagent done',
        'agentFinished fake-agent-1-2 done',
        'user user-2',
        'userMessage',
        'turnStarted',
        'activity working',
        'user user-2',
        'assistant assistant-2',
        'assistant assistant-2',
        'replyEnded',
        'result result-2',
        'usage main',
        'planUsage',
        'turnEnded',
        'activity idle',
      ],
    },
    {
      case: 'sendAgentsThenInterrupt_FailsTasksOfEveryTurn',
      end: (agent: AgentProcess) => {
        agent.send({ text: FAKE_AGENTS_TEXT, images: [] });
        agent.interrupt();
      },
      lines: [
        'tool agent-1-1 fake subagent done',
        'agentFinished fake-agent-1-1 done',
        'tool agent-1-2 fake subagent done',
        'agentFinished fake-agent-1-2 done',
        'user user-2',
        'userMessage',
        'turnStarted',
        'activity working',
        'user user-2',
        'tool agent-2-1',
        'agentSpawned fake-agent-2-1',
        'tool agent-2-2',
        'agentSpawned fake-agent-2-2',
        'agentReplied fake-agent-2-1',
        'tool agent-2-1-tool',
        'toolStarted fake-agent-2-1',
        'tool agent-2-1-tool fake',
        'toolFinished fake-agent-2-1',
        'agentReplied fake-agent-2-2',
        'agentLaunched fake-agent-2-2',
        'tool agent-2-2-tool',
        'toolStarted fake-agent-2-2',
        'tool agent-2-2-tool fake',
        'toolFinished fake-agent-2-2',
        'taskStarted fake-task-2-1 main',
        'taskStarted fake-task-2-2 fake-agent-2-1',
        'taskFinished fake-task-1-1 failed',
        'taskFinished fake-task-1-2 failed',
        'taskFinished fake-task-2-1 failed',
        'taskFinished fake-task-2-2 failed',
        'tool agent-2-1 Interrupted',
        'agentFinished fake-agent-2-1 failed',
        'tool agent-2-2 Interrupted',
        'agentFinished fake-agent-2-2 failed',
        'notice notice-2',
        'turnEnded',
        'activity idle',
      ],
    },
    {
      case: 'end_LeavesSubagentsToSessionEnded',
      end: (agent: AgentProcess) => void agent.end(),
      lines: ['sessionEnded', 'ended'],
    },
    {
      case: 'interruptThenEnd_FinishesSubagentsBeforeSessionEnded',
      end: (agent: AgentProcess) => {
        agent.interrupt();
        void agent.end();
      },
      lines: [
        'taskFinished fake-task-1-1 failed',
        'taskFinished fake-task-1-2 failed',
        'tool agent-1-1 Interrupted',
        'agentFinished fake-agent-1-1 failed',
        'tool agent-1-2 Interrupted',
        'agentFinished fake-agent-1-2 failed',
        'notice notice-1',
        'turnEnded',
        'activity idle',
        'sessionEnded',
        'ended',
      ],
    },
    {
      case: 'interruptThenKill_FinishesSubagentsBeforeSessionEnded',
      end: (agent: AgentProcess) => {
        agent.interrupt();
        agent.kill();
      },
      lines: [
        'taskFinished fake-task-1-1 failed',
        'taskFinished fake-task-1-2 failed',
        'tool agent-1-1 Interrupted',
        'agentFinished fake-agent-1-1 failed',
        'tool agent-1-2 Interrupted',
        'agentFinished fake-agent-1-2 failed',
        'notice notice-1',
        'turnEnded',
        'activity idle',
        'sessionEnded',
        'ended',
      ],
    },
  ])('agentsTurn_$case', async ({ end, lines }) => {
    const { agent, timeline } = await startedProcess();
    agent.send({ text: FAKE_AGENTS_TEXT, images: [] });
    await flush();
    timeline.length = 0;

    end(agent);
    await flush();

    expect(timeline.map(timelineLine)).toEqual(lines);
  });

  it.each([
    {
      case: 'start',
      run: async () => {
        const { agentEvents, events } = recordingEvents();
        createFakeAgentHarness(
          clock,
          createMemoryFiles(),
          FAKE_MICROTASK_TIMERS,
        ).start(request, events);
        await flush();
        return agentEvents;
      },
      expected: [{ type: 'sessionStarted', at: 1000 }],
    },
    {
      case: 'plain send',
      run: async () => {
        const { agent, agentEvents } = await startedProcess();
        agent.send({ text: 'hi', images: [] });
        await flush();
        return agentEvents;
      },
      expected: [
        { type: 'userMessage', at: 1000 },
        { type: 'turnStarted', at: 1000 },
        { type: 'replyEnded', at: 1000 },
        { type: 'turnEnded', at: 1000 },
      ],
    },
    {
      case: 'slash send',
      run: async () => {
        const { agent, agentEvents } = await startedProcess();
        agent.send({ text: '/wigley:feature x', images: [] });
        await flush();
        return agentEvents;
      },
      expected: [
        { type: 'userMessage', at: 1000 },
        {
          type: 'skillStarted',
          at: 1000,
          agentId: MAIN_AGENT_ID,
          skill: 'wigley:feature',
          args: 'x',
        },
        { type: 'turnStarted', at: 1000 },
        { type: 'replyEnded', at: 1000 },
        { type: 'turnEnded', at: 1000 },
      ],
    },
    {
      case: 'tool turn',
      run: async () => {
        const { agent, agentEvents } = await startedProcess();
        agent.send({ text: FAKE_TOOL_TEXT, images: [] });
        await flush();
        return agentEvents;
      },
      expected: [
        { type: 'userMessage', at: 1000 },
        { type: 'turnStarted', at: 1000 },
        {
          type: 'toolStarted',
          at: 1000,
          agentId: MAIN_AGENT_ID,
          toolUseId: 'fake-tool-1',
          tool: 'Bash',
          summary: 'echo fake',
        },
        {
          type: 'toolFinished',
          at: 1000,
          agentId: MAIN_AGENT_ID,
          toolUseId: 'fake-tool-1',
          ok: true,
        },
        { type: 'replyEnded', at: 1000 },
        { type: 'turnEnded', at: 1000 },
      ],
    },
    {
      case: 'end',
      run: async () => {
        const { agent, agentEvents } = await startedProcess();
        await agent.end();
        return agentEvents;
      },
      expected: [{ type: 'sessionEnded', at: 1000 }],
    },
    {
      case: 'kill',
      run: async () => {
        const { agent, agentEvents } = await startedProcess();
        agent.kill();
        await flush();
        return agentEvents;
      },
      expected: [{ type: 'sessionEnded', at: 1000 }],
    },
    {
      case: 'held end released',
      run: async () => {
        const { harness, agent, agentEvents } = await startedProcess();
        harness.holdEnd();
        const ending = agent.end();
        await flush();
        harness.releaseEnd();
        await ending;
        return agentEvents;
      },
      expected: [{ type: 'sessionEnded', at: 1000 }],
    },
    {
      case: 'end text',
      run: async () => {
        const { agent, agentEvents } = await startedProcess();
        agent.send({ text: FAKE_END_TEXT, images: [] });
        await flush();
        return agentEvents;
      },
      expected: [
        { type: 'userMessage', at: 1000 },
        { type: 'sessionEnded', at: 1000 },
      ],
    },
  ])('sessionEvents_$case', async ({ run, expected }) => {
    expect(await run()).toEqual(expected);
  });

  it('setControl_KnownChoice_ReportsNewValue', async () => {
    const { agent, heard, record } = await startedProcess();

    agent.setControl('effort', 'high');
    await flush();

    expect(heard).toEqual([
      [
        'controls',
        [
          expect.objectContaining({ id: 'mode', value: 'auto' }),
          expect.objectContaining({ id: 'effort', value: 'high' }),
          expect.objectContaining({ id: 'model', value: 'fake-small' }),
          expect.objectContaining({ id: 'verbosity', value: 'brief' }),
        ],
      ],
    ]);
    expect(record.calls).toEqual([
      { method: 'setControl', id: 'effort', value: 'high' },
    ]);
  });

  it('setControl_UnknownChoice_Throws', async () => {
    const { agent, record } = await startedProcess();

    expect(() => agent.setControl('effort', 'max')).toThrow(/effort.*max/);
    expect(record.calls).toEqual([
      { method: 'setControl', id: 'effort', value: 'max' },
    ]);
  });

  it('end_EndsOnceAndRefusesSend', async () => {
    const { agent, heard, record } = await startedProcess();

    await agent.end();
    await agent.end();
    await flush();

    expect(heard).toEqual([['ended', { code: 0, error: null }]]);
    expect(record.ended).toBe(true);
    expect(() => agent.send({ text: 'x', images: [] })).toThrow();
  });

  it('end_TermAfterMs_IsRecordedOnlyWhenGiven', async () => {
    const { agent, record } = await startedProcess();

    await agent.end({ termAfterMs: 15_000 });
    await agent.end({});

    expect(record.calls).toStrictEqual([
      { method: 'end', termAfterMs: 15_000 },
      { method: 'end' },
    ]);
  });

  it('send_EndText_EmitsUserEntryThenEnded', async () => {
    const { agent, heard, record } = await startedProcess();

    agent.send({ text: FAKE_END_TEXT, images: [] });
    await flush();

    expect(heard).toEqual([
      [
        'entry',
        {
          kind: 'user',
          id: 'user-1',
          at: 1000,
          text: FAKE_END_TEXT,
          images: [],
          delivery: 'notReceived',
          raw: [{ fake: 'user', text: FAKE_END_TEXT }],
        },
      ],
      ['activity', 'working'],
      ['ended', { code: 0, error: null }],
    ]);
    expect(record.ended).toBe(true);
  });

  it('end_AfterEndText_ResolvesWithoutSecondEnded', async () => {
    const { agent, heard } = await startedProcess();
    agent.send({ text: FAKE_END_TEXT, images: [] });
    await flush();
    heard.length = 0;

    await agent.end();
    await flush();

    expect(heard).toEqual([]);
  });

  it('send_AfterEndText_Throws', async () => {
    const { agent } = await startedProcess();
    agent.send({ text: FAKE_END_TEXT, images: [] });
    await flush();

    expect(() => agent.send({ text: 'x', images: [] })).toThrow();
  });

  it('holdEnd_KeepsEndPendingUntilRelease', async () => {
    const { harness, agent, heard, record } = await startedProcess();
    harness.holdEnd();
    let isSettled = false;

    const ending = agent.end().then(() => {
      isSettled = true;
    });
    await flush();

    expect(record.ended).toBe(true);
    expect(heard).toEqual([]);
    expect(isSettled).toBe(false);
    harness.releaseEnd();
    await ending;
    expect(heard).toEqual([['ended', { code: 0, error: null }]]);
    expect(isSettled).toBe(true);
  });

  it('holdEnd_SecondEndPendingUntilRelease', async () => {
    const { harness, agent } = await startedProcess();
    harness.holdEnd();
    let isSecondSettled = false;

    void agent.end();
    const secondEnding = agent.end().then(() => {
      isSecondSettled = true;
    });
    await flush();

    expect(isSecondSettled).toBe(false);
    harness.releaseEnd();
    await secondEnding;
    expect(isSecondSettled).toBe(true);
  });

  it('listSessions_ReturnsTheFakeSessionsAndRecords', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );

    const sessions = await harness.listSessions('/a', '/p');

    expect(sessions).toEqual(FAKE_PAST_SESSIONS);
    expect(sessions).not.toBe(FAKE_PAST_SESSIONS);
    expect(harness.pastSessionCalls).toEqual([
      {
        method: 'listSessions',
        sessionId: null,
        projectDir: '/a',
        profileDir: '/p',
        before: null,
      },
    ]);
  });

  it('history_KnownUnknownAndFailNext', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const known = '00000000-0000-4000-8000-000000000001';

    expect(await harness.history(known, '/a', null, null)).toEqual([
      {
        kind: 'user',
        id: `history:${known}-user`,
        at: 1767236645000,
        text: 'fake earlier message',
        images: FAKE_HISTORY_IMAGES,
        delivery: null,
        raw: [{ fake: 'history-user' }],
      },
      {
        kind: 'assistant',
        id: `history:${known}-assistant`,
        at: 1767236646000,
        agentId: MAIN_AGENT_ID,
        text: 'fake earlier reply',
        streaming: false,
        raw: [{ fake: 'history-assistant' }],
      },
    ]);
    await expect(harness.history('nope', '/a', null, null)).rejects.toThrow(
      /nope/,
    );
    harness.failNextHistory('cannot read');
    await expect(harness.history(known, '/a', null, null)).rejects.toThrow(
      'cannot read',
    );
    expect(await harness.history(known, '/a', null, null)).toHaveLength(2);
    const cut = FAKE_HISTORY_AT_SECOND;
    expect(
      (await harness.history(known, '/a', null, cut)).map(
        (entry) => entry.kind,
      ),
    ).toEqual(['user']);
    expect(harness.pastSessionCalls).toEqual([
      {
        method: 'history',
        sessionId: known,
        projectDir: '/a',
        profileDir: null,
        before: null,
      },
      {
        method: 'history',
        sessionId: 'nope',
        projectDir: '/a',
        profileDir: null,
        before: null,
      },
      {
        method: 'history',
        sessionId: known,
        projectDir: '/a',
        profileDir: null,
        before: null,
      },
      {
        method: 'history',
        sessionId: known,
        projectDir: '/a',
        profileDir: null,
        before: null,
      },
      {
        method: 'history',
        sessionId: known,
        projectDir: '/a',
        profileDir: null,
        before: FAKE_HISTORY_AT_SECOND,
      },
    ]);
  });

  it('setHistory_AnswersItsEntriesCutByBefore', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const noticeAt = (at: number): ChatEntry => ({
      kind: 'notice',
      id: `n-${at}`,
      at,
      text: 'saved',
      tone: 'info',
      raw: [],
    });
    const entries = [noticeAt(10), noticeAt(20), noticeAt(30)];
    harness.setHistory('s-old', entries);

    expect(await harness.history('s-old', '/a', null, null)).toEqual(entries);
    expect(await harness.history('s-old', '/a', null, 20)).toEqual([
      noticeAt(10),
    ]);
    expect(await harness.listSessions('/a', null)).toEqual(FAKE_PAST_SESSIONS);
    harness.failNextHistory('cannot read');
    await expect(harness.history('s-old', '/a', null, null)).rejects.toThrow(
      'cannot read',
    );
  });

  it('setRestartPlan_AnswersEveryModel_NullBefore', () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const plan: RestartPlan = {
      tier: 'weak',
      sizes: {
        weakest: 10,
        weak: 20,
        strong: 30,
        strongest: 40,
        unplaced: 50,
      },
    };

    expect(harness.restartPlan?.('fake-small')).toBeNull();
    harness.setRestartPlan(plan);
    expect(harness.restartPlan?.('fake-small')).toEqual(plan);
    expect(harness.restartPlan?.(null)).toEqual(plan);
    harness.setRestartPlan(null);
    expect(harness.restartPlan?.('fake-small')).toBeNull();
  });

  it('setTranscriptPath_AnswersItsIdOnly', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    harness.setTranscriptPath('s-1', '/t/s-1.jsonl');

    expect(await harness.transcriptPath?.('s-1', '/a', null)).toBe(
      '/t/s-1.jsonl',
    );
    expect(await harness.transcriptPath?.('s-2', '/a', null)).toBeNull();
  });

  it('ask_AnswersTheScriptedReply_FailNextAskRejectsOnce', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const askOf = (prompt: string): AgentAsk => ({
      profileDir: '/profile',
      instructions: 'Review it.',
      prompt,
      signal: new AbortController().signal,
    });
    const asks = ['first', 'second', 'third', 'fourth'].map(askOf);

    expect(await harness.ask(asks[0])).toBe(FAKE_ASK_REPLY);
    harness.setAskReply('x');
    expect(await harness.ask(asks[1])).toBe('x');
    harness.failNextAsk('m');
    await expect(harness.ask(asks[2])).rejects.toHaveProperty('message', 'm');
    expect(await harness.ask(asks[3])).toBe('x');
    expect(harness.askCalls).toEqual(asks);
  });

  it.each([
    {
      given: 'a multi-line Bash command',
      toolName: 'Bash',
      input: { command: 'ls -la\necho done' },
      summary: 'ls -la',
    },
    {
      given: 'a Write after another string field',
      toolName: 'Write',
      input: { content: 'body', file_path: '/a.ts' },
      summary: '/a.ts',
    },
  ])(
    'askPermission_SummaryFollowsToolSummary given $given',
    async ({ toolName, input, summary }) => {
      const { harness, heard } = await startedProcess();

      void harness.askPermission('row-1', {
        toolName,
        input,
        toolUseId: 'tu-1',
      });
      await flush();

      const [raised] = heard.filter(([name]) => name === 'permission');
      expect(raised[1]).toMatchObject({ entry: { summary } });
    },
  );

  it('planUsage_ResolvesFakeRows_FailNextRejectsOnce', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );

    expect(await harness.planUsage('/p')).toEqual(fakePlanUsage(1000));
    harness.failNextPlanUsage('offline');
    await expect(harness.planUsage('/p')).rejects.toThrow('offline');
    expect(await harness.planUsage(null)).toEqual(fakePlanUsage(1000));
  });

  it('lastUsage_ScriptedUnscriptedAndFailNext_RecordsEveryCall', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const event = fakeUsageEvent(2, 5000);
    harness.setLastUsage('s-1', event);
    harness.setLastUsage('s-2', null);

    expect(await harness.lastUsage('s-1', '/a', null)).toEqual(event);
    expect(await harness.lastUsage('s-2', '/a', null)).toBeNull();
    expect(await harness.lastUsage('s-3', '/a', null)).toBeNull();
    harness.failNextLastUsage('cannot read');
    await expect(harness.lastUsage('s-1', '/a', null)).rejects.toThrow(
      'cannot read',
    );
    expect(await harness.lastUsage('s-1', '/a', null)).toEqual(event);
    expect(harness.lastUsageCalls).toEqual(['s-1', 's-2', 's-3', 's-1', 's-1']);
    expect(harness.pastSessionCalls).toEqual([]);
  });

  it('lastUsage_Held_ResolvesOnlyAfterRelease', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const event = fakeUsageEvent(1, 5000);
    harness.setLastUsage('s-1', event);
    const release = harness.holdNextLastUsage();
    let resolved: unknown = 'pending';

    const read = harness.lastUsage('s-1', '/a', null).then((value) => {
      resolved = value;
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(resolved).toBe('pending');
    release();
    await read;

    expect(resolved).toEqual(event);
  });

  it('isFakeAgentHarness_TellsTheFakeFromAnother', () => {
    // A copy has every member of the fake but is not the object it made.
    const other: AgentHarness = {
      ...createFakeAgentHarness(
        clock,
        createMemoryFiles(),
        FAKE_MICROTASK_TIMERS,
      ),
    };

    expect(
      isFakeAgentHarness(
        createFakeAgentHarness(
          clock,
          createMemoryFiles(),
          FAKE_MICROTASK_TIMERS,
        ),
      ),
    ).toBe(true);
    expect(isFakeAgentHarness(other)).toBe(false);
  });

  it('declarations_AnswerEveryNewMember', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const plugin = {
      key: 'p@m',
      installDir: '/cache/p',
      version: '1.0',
      listedAt: { path: '~/p/plugins/installed_plugins.json', line: 3 },
    };

    expect(
      harness
        .controls(null)
        .map(({ id, role, value }) => ({ id, role, value })),
    ).toEqual([
      { id: 'mode', role: 'permissionMode', value: 'auto' },
      { id: 'effort', role: 'effort', value: 'medium' },
      { id: 'model', role: 'model', value: 'fake-small' },
      { id: 'verbosity', role: undefined, value: 'brief' },
    ]);
    expect(harness.id).toBe('fake');
    expect(FAKE_HARNESS_ID).toBe('fake');
    expect(harness.info()).toEqual({
      label: 'Fake',
      capabilities: {
        interrupt: true,
        resume: true,
        images: true,
        midTurnSend: true,
      },
      clearAliases: ['reset'],
      projectConfigFolder: '.claude',
      profiles: FAKE_PROFILES,
    });
    expect(harness.toolUseIdOf({ 'fake/toolUseId': 'u' })).toBe('u');
    expect(harness.toolUseIdOf(null)).toBeNull();
    expect(harness.configRoots('~/p')).toEqual({
      configDir: '~/p',
      pluginCacheDirs: ['~/p/plugins/cache'],
      installedPluginsFile: '~/p/plugins/installed_plugins.json',
    });
    expect(await harness.installedPlugins('~/p')).toEqual([]);

    harness.setInstalledPlugins('~/p', [plugin]);

    expect(await harness.installedPlugins('~/p')).toEqual([plugin]);
    expect(await harness.installedPlugins(null)).toEqual([]);
  });

  it.each([
    {
      given: 'no identity',
      identity: undefined,
      expected: {
        id: 'fake',
        label: 'Fake',
        profiles: FAKE_PROFILES,
        hasUnlisted: false,
      },
    },
    {
      given: 'an identity',
      identity: {
        id: 'fake-return',
        label: 'Fake return',
        profiles: [{ name: 'fake-return', configDir: '~/.fake-return' }],
      },
      expected: {
        id: 'fake-return',
        label: 'Fake return',
        profiles: [{ name: 'fake-return', configDir: '~/.fake-return' }],
        hasUnlisted: false,
      },
    },
    {
      given: 'an unlisted identity',
      identity: {
        id: 'demo',
        label: 'Demo',
        profiles: [{ name: 'demo', configDir: '/demo' }],
        unlisted: true as const,
      },
      expected: {
        id: 'demo',
        label: 'Demo',
        profiles: [{ name: 'demo', configDir: '/demo' }],
        hasUnlisted: true,
        unlisted: true,
      },
    },
  ])(
    'createFakeAgentHarness_Identity_IdLabelProfilesAndUnlistedAsGiven given $given',
    ({ identity, expected }) => {
      const harness = createFakeAgentHarness(
        clock,
        createMemoryFiles(),
        FAKE_MICROTASK_TIMERS,
        identity,
      );
      const info = harness.info();

      expect({
        id: harness.id,
        label: info.label,
        profiles: info.profiles,
        hasUnlisted: 'unlisted' in info,
        unlisted: info.unlisted,
      }).toEqual(expected);
    },
  );
});

describe('createFakeAgentHarness compaction', () => {
  const hi = { text: 'hi', images: [] };
  const sendText = (agent: AgentProcess, text: string) =>
    agent.send({ text, images: [] });
  const compactionEntries = (timeline: [string, unknown][]) =>
    timeline
      .filter(
        ([name, payload]) =>
          name === 'entry' && (payload as ChatEntry).kind === 'compaction',
      )
      .map(([, payload]) => payload);

  it.each([
    {
      case: 'app',
      trigger: 'app',
      start: (agent: AgentProcess) => agent.compact(),
      lines: [
        'turnStarted',
        'activity working',
        'compactionStarted app',
        'compaction compaction-1',
        'compactionEnded app done',
        'turnEnded',
        'activity idle',
      ],
    },
    {
      case: 'manual',
      trigger: 'manual',
      start: (agent: AgentProcess) => sendText(agent, '/compact'),
      lines: [
        'user user-2',
        'userMessage',
        'skillStarted main',
        'turnStarted',
        'activity working',
        'user user-2',
        'compactionStarted manual',
        'compaction compaction-1',
        'compactionEnded manual done',
        'turnEnded',
        'activity idle',
      ],
    },
    {
      case: 'manualWithArgs',
      trigger: 'manual',
      start: (agent: AgentProcess) => sendText(agent, '/compact keep the plan'),
      lines: [
        'user user-2',
        'userMessage',
        'skillStarted main',
        'turnStarted',
        'activity working',
        'user user-2',
        'compactionStarted manual',
        'compaction compaction-1',
        'compactionEnded manual done',
        'turnEnded',
        'activity idle',
      ],
    },
    {
      case: 'harness',
      trigger: 'harness',
      start: (agent: AgentProcess) => sendText(agent, FAKE_COMPACT_TEXT),
      lines: [
        'user user-2',
        'userMessage',
        'turnStarted',
        'activity working',
        'user user-2',
        'compactionStarted harness',
        'compaction compaction-1',
        'compactionEnded harness done',
        'assistant assistant-2',
        'result result-2',
        'compaction compaction-1',
        'usage main',
        'planUsage',
        'turnEnded',
        'activity idle',
      ],
    },
  ])('compaction_$case', async ({ trigger, start, lines }) => {
    const { agent, timeline } = await startedProcess();
    agent.send(hi);
    await flush();
    timeline.length = 0;

    start(agent);
    await flush();

    expect(timeline.map(timelineLine)).toEqual(lines);
    expect(compactionEntries(timeline)[0]).toEqual({
      kind: 'compaction',
      id: 'compaction-1',
      at: 1000,
      trigger,
      beforeTokens: 42000,
      afterTokens: null,
      durationMs: 0,
      raw: [{ fake: 'compaction' }],
    });
  });

  it('send_CompactText_NextUsageReadsTheCompactedSize', async () => {
    const { agent, timeline } = await startedProcess();

    sendText(agent, FAKE_COMPACT_TEXT);
    await flush();

    expect(timeline).toContainEqual([
      'agentEvent',
      { ...fakeUsageEvent(1, 1000), contextTokens: 24000 },
    ]);
    expect(compactionEntries(timeline)[1]).toMatchObject({
      id: 'compaction-1',
      beforeTokens: null,
      afterTokens: 24000,
    });
  });

  it('afterSize_NextMainUsage_FillsTheEntryOnce', async () => {
    const { agent, timeline } = await startedProcess();
    agent.send(hi);
    await flush();
    agent.compact();
    await flush();
    timeline.length = 0;

    agent.send(hi);
    await flush();

    const usageIndex = timeline.findIndex(
      ([, payload]) => (payload as AgentEvent).type === 'usage',
    );
    expect(timeline[usageIndex - 1]).toEqual([
      'entry',
      {
        kind: 'compaction',
        id: 'compaction-1',
        at: 1000,
        trigger: 'app',
        beforeTokens: 42000,
        afterTokens: 24000,
        durationMs: 0,
        raw: [{ fake: 'compaction' }, { fake: 'compaction-after' }],
      },
    ]);
    expect(timeline[usageIndex]).toEqual([
      'agentEvent',
      { ...fakeUsageEvent(2, 1000), contextTokens: 24000 },
    ]);

    timeline.length = 0;
    agent.send(hi);
    await flush();

    expect(compactionEntries(timeline)).toEqual([]);
    expect(timeline).toContainEqual(['agentEvent', fakeUsageEvent(3, 1000)]);
  });

  it('afterSize_NewerDoneCompaction_ReplacesTheWaitingOne', async () => {
    const { agent, timeline } = await startedProcess();
    agent.compact();
    await flush();
    agent.compact();
    await flush();
    timeline.length = 0;

    agent.send(hi);
    await flush();

    expect(compactionEntries(timeline)).toMatchObject([
      { id: 'compaction-2', afterTokens: 24000 },
    ]);
  });

  it('afterSize_CutShortCompaction_LeavesTheDoneOneWaiting', async () => {
    const { harness, agent, timeline } = await startedProcess();
    agent.compact();
    await flush();
    harness.holdCompactions();
    agent.compact();
    await flush();
    agent.interrupt();
    await flush();
    timeline.length = 0;

    agent.send(hi);
    await flush();

    expect(compactionEntries(timeline)).toMatchObject([
      { id: 'compaction-1', afterTokens: 24000 },
    ]);
  });

  it('send_ColdText_UsageIsColdAtOnce', async () => {
    const { agent, timeline } = await startedProcess();

    sendText(agent, FAKE_COLD_TEXT);
    await flush();

    expect(timeline).toContainEqual([
      'agentEvent',
      {
        ...fakeUsageEvent(1, 1000),
        contextTokens: 200000,
        cacheExpiresAt: 1000,
      },
    ]);
  });

  it('send_ColdTextAfterCompaction_ItsSizeWins', async () => {
    const { agent, timeline } = await startedProcess();
    agent.compact();
    await flush();
    timeline.length = 0;

    sendText(agent, FAKE_COLD_TEXT);
    await flush();

    expect(compactionEntries(timeline)).toMatchObject([
      { id: 'compaction-1', afterTokens: 200000 },
    ]);
    expect(timeline).toContainEqual([
      'agentEvent',
      {
        ...fakeUsageEvent(1, 1000),
        contextTokens: 200000,
        cacheExpiresAt: 1000,
      },
    ]);
  });

  type HeldContext = {
    agent: AgentProcess;
    harness: FakeAgentHarness;
  };
  const interruptLines = (trigger: string) => [
    `compactionEnded ${trigger} interrupted`,
    'notice notice-compaction-1',
    'turnEnded',
    'activity idle',
  ];
  const failedLines = ['compactionEnded app failed', 'sessionEnded', 'ended'];

  it.each([
    {
      case: 'release',
      call: ({ harness }: HeldContext) => harness.releaseCompactions(),
      lines: [
        'compaction compaction-1',
        'compactionEnded app done',
        'turnEnded',
        'activity idle',
      ],
    },
    {
      case: 'interrupt',
      call: ({ agent }: HeldContext) => agent.interrupt(),
      lines: interruptLines('app'),
    },
    {
      case: 'interruptManual',
      trigger: 'manual',
      start: (agent: AgentProcess) => sendText(agent, '/compact'),
      call: ({ agent }: HeldContext) => agent.interrupt(),
      lines: interruptLines('manual'),
    },
    {
      case: 'interruptHarness',
      trigger: 'harness',
      start: (agent: AgentProcess) => sendText(agent, FAKE_COMPACT_TEXT),
      call: ({ agent }: HeldContext) => agent.interrupt(),
      lines: interruptLines('harness'),
    },
    {
      case: 'interruptThenRelease',
      call: async ({ agent, harness }: HeldContext) => {
        agent.interrupt();
        await flush();
        harness.releaseCompactions();
      },
      lines: interruptLines('app'),
    },
    {
      case: 'end',
      call: ({ agent }: HeldContext) => agent.end(),
      lines: failedLines,
    },
    {
      case: 'kill',
      call: ({ agent }: HeldContext) => agent.kill(),
      lines: failedLines,
    },
    {
      case: 'endText',
      call: ({ agent }: HeldContext) => sendText(agent, FAKE_END_TEXT),
      lines: ['user user-2', 'userMessage', 'activity working', ...failedLines],
    },
    {
      case: 'heldEnd',
      call: async ({ agent, harness }: HeldContext) => {
        harness.holdEnd();
        void agent.end();
        await flush();
        harness.releaseEnd();
      },
      lines: failedLines,
    },
    {
      case: 'heldEndThenRelease',
      call: async ({ agent, harness }: HeldContext) => {
        harness.holdEnd();
        void agent.end();
        await flush();
        harness.releaseCompactions();
        await flush();
        harness.releaseEnd();
      },
      lines: failedLines,
    },
    {
      case: 'send',
      call: ({ agent }: HeldContext) => agent.send(hi),
      lines: [
        'compaction compaction-1',
        'compactionEnded app done',
        'turnEnded',
        'activity idle',
        'user user-2',
        'userMessage',
        'turnStarted',
        'activity working',
        'user user-2',
        'assistant assistant-2',
        'assistant assistant-2',
        'replyEnded',
        'result result-2',
        'compaction compaction-1',
        'usage main',
        'planUsage',
        'turnEnded',
        'activity idle',
      ],
    },
    {
      case: 'holdTextThenInterrupt',
      call: async ({ agent }: HeldContext) => {
        sendText(agent, FAKE_HOLD_TEXT);
        await flush();
        agent.interrupt();
      },
      lines: [
        'compaction compaction-1',
        'compactionEnded app done',
        'turnEnded',
        'activity idle',
        'user user-2',
        'userMessage',
        'turnStarted',
        'activity working',
        'user user-2',
        'notice notice-2',
        'turnEnded',
        'activity idle',
      ],
    },
  ])(
    'heldCompaction_$case',
    async ({ trigger = 'app', start, call, lines }) => {
      const { harness, agent, timeline } = await startedProcess();
      agent.send(hi);
      await flush();
      harness.holdCompactions();

      if (start === undefined) {
        agent.compact();
      } else {
        start(agent);
      }
      await flush();
      expect(timeline.map(timelineLine).at(-1)).toBe(
        `compactionStarted ${trigger}`,
      );
      timeline.length = 0;

      await call({ agent, harness });
      await flush();

      expect(timeline.map(timelineLine)).toEqual(lines);
    },
  );

  it.each([
    {
      case: 'interrupt',
      call: ({ agent }: HeldContext) => agent.interrupt(),
      outcome: 'interrupted',
      beforeTokens: null,
    },
    {
      case: 'end',
      call: ({ agent }: HeldContext) => agent.end(),
      outcome: 'failed',
      beforeTokens: null,
    },
    {
      case: 'release',
      call: ({ harness }: HeldContext) => harness.releaseCompactions(),
      outcome: 'done',
      beforeTokens: null,
    },
  ])(
    'heldCompaction_ClockAdvanced_EndCarriesTheDuration ($case)',
    async ({ call, outcome, beforeTokens }) => {
      let now = 1000;
      const harness = createFakeAgentHarness(
        { now: () => now },
        createMemoryFiles(),
        FAKE_MICROTASK_TIMERS,
      );
      const { agentEvents, events } = recordingEvents();
      const agent = harness.start(request, events);
      await flush();
      harness.holdCompactions();
      agent.compact();
      await flush();

      now += 3000;
      await call({ agent, harness });
      await flush();

      expect(
        agentEvents.filter((event) => event.type === 'compactionEnded'),
      ).toEqual([
        {
          type: 'compactionEnded',
          at: 4000,
          trigger: 'app',
          outcome,
          beforeTokens,
          durationMs: 3000,
        },
      ]);
    },
  );

  it.each([
    {
      case: 'interrupt',
      holds: false,
      call: ({ agent }: HeldContext) => agent.interrupt(),
      after: [
        'compactionEnded app interrupted',
        'notice notice-compaction-1',
        'turnEnded',
        'activity idle',
      ],
    },
    {
      case: 'interruptWhileHeldThenRelease',
      holds: true,
      call: ({ agent }: HeldContext) => agent.interrupt(),
      after: [
        'compactionEnded app interrupted',
        'notice notice-compaction-1',
        'turnEnded',
        'activity idle',
      ],
    },
    {
      case: 'kill',
      holds: false,
      call: ({ agent }: HeldContext) => agent.kill(),
      after: ['compactionEnded app failed', 'sessionEnded', 'ended'],
    },
  ])(
    'compact_EndedInTheSameTick_PairsItsEvents ($case)',
    async ({ holds, call, after }) => {
      const { harness, agent, timeline } = await startedProcess();
      if (holds) {
        harness.holdCompactions();
      }

      agent.compact();
      call({ agent, harness });
      await flush();
      harness.releaseCompactions();
      await flush();

      expect(timeline.map(timelineLine)).toEqual([
        'turnStarted',
        'activity working',
        'compactionStarted app',
        ...after,
      ]);
    },
  );

  it('releaseCompactions_AcrossProcesses_FinishesInStartOrder', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const finished: string[] = [];
    const startNamed = (name: string) =>
      harness.start(request, {
        ...recordingEvents().events,
        agentEvent: (event) => {
          if (event.type === 'compactionEnded') {
            finished.push(name);
          }
        },
      });
    const first = startNamed('first');
    const second = startNamed('second');
    await flush();
    harness.holdCompactions();
    second.compact();
    first.compact();
    await flush();
    expect(finished).toEqual([]);

    harness.releaseCompactions();
    await flush();

    expect(finished).toEqual(['second', 'first']);
  });

  it('releaseCompactions_NothingHeld_ClearsTheHold', async () => {
    const { harness, agent, timeline } = await startedProcess();
    harness.holdCompactions();
    harness.releaseCompactions();

    agent.compact();
    await flush();

    expect(timeline.map(timelineLine).at(-1)).toBe('activity idle');
  });

  it('heldCompaction_LateAnswerToAnInterruptedPermissionTurn_LeavesItOpen', async () => {
    const { harness, agent, timeline } = await startedProcess();
    sendText(agent, FAKE_PERMISSION_TEXT);
    await flush();
    await flush();
    agent.interrupt();
    await flush();
    harness.holdCompactions();
    agent.compact();
    await flush();
    timeline.length = 0;

    agent.answerPermission('fake-permission-1', {
      allowed: true,
      reason: null,
    });
    await flush();
    await flush();

    expect(timeline).toEqual([]);
    expect(() => agent.compact()).toThrow();
  });

  it.each([
    {
      case: 'app',
      start: (agent: AgentProcess) => agent.compact(),
      text: 'Compaction canceled.',
    },
    {
      case: 'manual',
      start: (agent: AgentProcess) => sendText(agent, '/compact'),
      text: 'Compaction canceled.',
    },
    {
      case: 'harness',
      start: (agent: AgentProcess) => sendText(agent, FAKE_COMPACT_TEXT),
      text: 'Interrupted',
    },
  ])('interrupt_HeldCompaction_NoticeText ($case)', async ({ start, text }) => {
    const { harness, agent, heard } = await startedProcess();
    harness.holdCompactions();
    start(agent);
    await flush();

    agent.interrupt();
    await flush();

    expect(heard).toContainEqual([
      'entry',
      expect.objectContaining({ id: 'notice-compaction-1', text }),
    ]);
  });

  it.each([
    {
      case: 'afterEnd',
      arrange: async ({ agent }: HeldContext) => {
        await agent.end();
      },
    },
    {
      case: 'heldTurn',
      arrange: async ({ agent }: HeldContext) => {
        sendText(agent, FAKE_HOLD_TEXT);
        await flush();
      },
    },
    {
      case: 'heldCompaction',
      arrange: async ({ agent, harness }: HeldContext) => {
        harness.holdCompactions();
        agent.compact();
        await flush();
      },
    },
    {
      case: 'sameTick',
      arrange: ({ agent }: HeldContext) => {
        agent.compact();
      },
    },
    {
      case: 'workflowTurn',
      files: {
        write: () => new Promise<void>(() => undefined),
        trash: () => Promise.resolve(),
      },
      arrange: async ({ agent }: HeldContext) => {
        sendText(agent, FAKE_WORKFLOW_FEATURE_TEXT);
        await flush();
      },
    },
  ])('compact_Refused_ThrowsAndRecords ($case)', async ({ files, arrange }) => {
    const { harness, agent, record } = await startedProcess(files);
    // Only an async row awaits: an await would flush `sameTick`'s microtask.
    const arranged = arrange({ agent, harness });
    if (arranged !== undefined) {
      await arranged;
    }

    expect(() => agent.compact()).toThrow();

    expect(record.calls.at(-1)).toEqual({ method: 'compact' });
  });
});

describe('createFakeAgentHarness attach and detach', () => {
  const replayedEntry: ChatEntry = {
    kind: 'notice',
    id: 'replayed',
    at: 1000,
    text: 'replayed',
    tone: 'info',
    raw: [],
  };
  const replayOne = (events: AgentProcessEvents) => events.entry(replayedEntry);

  function attachRig() {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    return { harness, ...recordingEvents() };
  }

  it.each([
    { case: 'no script', script: null, resolved: 'null' },
    { case: 'null', script: { outcome: 'null' }, resolved: 'null' },
    {
      case: 'reject',
      script: { outcome: 'reject', message: 'gone' },
      resolved: 'gone',
    },
    {
      case: 'process',
      script: { outcome: 'process', replay: replayOne },
      resolved: 'process',
    },
  ] as { case: string; script: FakeAttachScript | null; resolved: string }[])(
    'attach_Scripted_ResolvesAsSet ($case)',
    async ({ script, resolved }) => {
      const { harness, events, heard, agentEvents } = attachRig();
      if (script !== null) {
        harness.scriptAttach('p-1', script);
      }

      const outcome = await harness.attach(request, events).then(
        (process) => (process === null ? 'null' : 'process'),
        (error: Error) => error.message,
      );
      const heardBeforeResolve = [...heard];
      await flush();

      expect(outcome).toBe(resolved);
      expect(harness.attachCalls).toEqual([request]);
      if (resolved === 'process') {
        expect(heardBeforeResolve).toEqual([['entry', replayedEntry]]);
        expect(harness.processes[0].attached).toBe(true);
        expect(agentEvents).toEqual([]);
        expect(heard).toEqual(heardBeforeResolve);
      } else {
        expect(heard).toEqual([]);
        expect(harness.processes).toEqual([]);
      }
    },
  );

  it('attach_Scripted_ScriptIsUsedOnce', async () => {
    const { harness, events } = attachRig();
    harness.scriptAttach('p-1', { outcome: 'process', replay: replayOne });

    await harness.attach(request, events);

    expect(await harness.attach(request, events)).toBeNull();
    expect(harness.attachCalls).toHaveLength(2);
  });

  it('attach_Scripted_TurnsContinueTheReplayedIds', async () => {
    const { harness, events } = attachRig();
    harness.scriptAttach('p-1', {
      outcome: 'process',
      turns: 2,
      replay: replayOne,
    });

    const agent = await harness.attach(request, events);

    expect(agent?.send({ text: 'hi', images: [] })).toBe('user-3');
  });

  it('detach_StopsEventsAndRefusesCalls', async () => {
    const { agent, heard, agentEvents, record } = await startedProcess();
    agent.send({ text: FAKE_HOLD_TEXT, images: [] });
    await flush();
    agent.interrupt();
    agent.detach();
    heard.length = 0;
    agentEvents.length = 0;

    await flush();
    expect(() => agent.send({ text: 'hi', images: [] })).toThrow(
      'fake agent process has detached',
    );
    expect(() => agent.interrupt()).toThrow('fake agent process has detached');
    expect(() => agent.setControl('mode', 'plan')).toThrow(
      'fake agent process has detached',
    );
    agent.kill();
    await agent.end();
    await flush();

    expect(heard).toEqual([]);
    expect(agentEvents).toEqual([]);
    expect(record.detached).toBe(true);
    expect(record.calls).toContainEqual({ method: 'detach' });
    expect(record.calls.slice(0, 3)).toEqual([
      { method: 'send', text: FAKE_HOLD_TEXT, imageCount: 0 },
      { method: 'interrupt' },
      { method: 'detach' },
    ]);
  });

  it('detach_HeldEnd_SettlesItsOwnWithNoEnded', async () => {
    const { harness, agent, heard } = await startedProcess();
    const other = harness.start(request, recordingEvents().events);
    harness.holdEnd();
    let hasOtherSettled = false;
    void other.end().then(() => {
      hasOtherSettled = true;
    });

    const ending = agent.end();
    agent.detach();
    await ending;
    await flush();

    expect(hasOtherSettled).toBe(false);
    harness.releaseEnd();
    await flush();
    expect(hasOtherSettled).toBe(true);
    expect(heard).toEqual([]);
  });
});

describe('createFakeAgentHarness accounts and projects', () => {
  // Every event a sign-in emits, as `[event name, payload]`, in emit order.
  function recordingLogIn() {
    const heard: [string, unknown][] = [];
    const events: LogInEvents = {
      link: (url) => heard.push(['link', url]),
      ended: (end) => heard.push(['ended', end]),
    };
    return { heard, events };
  }

  it('logIn_RightCode_SignsIn', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    await harness.logOut('/p');
    const { heard, events } = recordingLogIn();

    const login = harness.logIn('/p', events);
    await flush();
    login.sendCode(FAKE_SIGN_IN_CODE);
    await flush();

    const signedIn = { signedIn: true, account: 'fake@example.invalid' };
    expect(heard).toEqual([
      ['link', FAKE_SIGN_IN_URL],
      ['ended', { status: signedIn, error: null }],
    ]);
    expect(await harness.accountStatus('/p')).toEqual(signedIn);
  });

  it('logIn_WrongCodeThenCancel_EndsOnceWithStatusUnchanged', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const { heard, events } = recordingLogIn();

    const login = harness.logIn(null, events);
    login.sendCode('nope');
    login.cancel();
    await flush();

    expect(heard).toEqual([
      ['link', FAKE_SIGN_IN_URL],
      [
        'ended',
        {
          status: { signedIn: true, account: 'fake@example.invalid' },
          error: 'Wrong code',
        },
      ],
    ]);
  });

  it('logOut_ThenStatus_SignedOut', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    expect(await harness.accountStatus(null)).toEqual({
      signedIn: true,
      account: 'fake@example.invalid',
    });

    await harness.logOut(null);

    expect(await harness.accountStatus(null)).toEqual({
      signedIn: false,
      account: null,
    });
    expect((await harness.accountStatus('/other')).signedIn).toBe(true);
  });

  it('listProjects_StartedFolders_NewestFirst', async () => {
    const harness = createFakeAgentHarness(
      clock,
      createMemoryFiles(),
      FAKE_MICROTASK_TIMERS,
    );
    const { events } = recordingEvents();
    harness.start({ ...request, projectDir: '/a', profileDir: '/p' }, events);
    harness.start({ ...request, projectDir: '/b', profileDir: '/p' }, events);
    harness.start({ ...request, projectDir: '/c', profileDir: null }, events);
    harness.start({ ...request, projectDir: '/a', profileDir: '/p' }, events);

    const projects = await harness.listProjects('/p');

    expect(projects.map((project) => project.projectDir)).toEqual(['/a', '/b']);
    expect(projects[0].modified).toBeGreaterThan(projects[1].modified);
  });
});

describe('createFakeAgentHarness workflow', () => {
  const planDir = '/p/docs/features/fake-flow/plan-fake-flow';
  const planPath = `${planDir}/plan.md`;
  const workflowTypes = new Set([
    'skillStarted',
    'fileWritten',
    'turnStarted',
    'turnEnded',
  ]);

  // The events of the four workflow types, without their `at`.
  const workflowEvents = (agentEvents: readonly AgentEvent[]) =>
    agentEvents
      .filter((event) => workflowTypes.has(event.type))
      .map(({ at: _at, ...event }) => event);

  // Lets the queued events and the files' awaited changes run.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  const turnStarted = { type: 'turnStarted' };
  const turnEnded = { type: 'turnEnded' };
  const planWritten = {
    type: 'fileWritten',
    agentId: MAIN_AGENT_ID,
    path: planPath,
  };
  const skillStarted = (skill: string, args: string) => ({
    type: 'skillStarted',
    agentId: MAIN_AGENT_ID,
    skill,
    args,
  });

  // The assistant entries' last texts, in emit order.
  const replies = (heard: readonly [string, unknown][]) =>
    heard.flatMap(([name, payload]) => {
      const entry = payload as ChatEntry;
      const isFinalReply =
        name === 'entry' && entry.kind === 'assistant' && !entry.streaming;
      return isFinalReply ? [entry.text] : [];
    });

  it.each([
    {
      case: 'none',
      ticked: 0,
      reviewRounds: 0,
      boxes: [
        '- [ ] [Fake first task](01-fake-first.md)',
        '- [ ] [Fake second task](02-fake-second.md)',
        '- [ ] [Fake third task](03-fake-third.md) — after 01, 02',
      ],
      rounds: [],
    },
    {
      case: 'wave one done',
      ticked: 2,
      reviewRounds: 0,
      boxes: [
        '- [x] [Fake first task](01-fake-first.md)',
        '- [x] [Fake second task](02-fake-second.md)',
        '- [ ] [Fake third task](03-fake-third.md) — after 01, 02',
      ],
      rounds: [],
    },
    {
      case: 'all done, two rounds',
      ticked: 3,
      reviewRounds: 2,
      boxes: [
        '- [x] [Fake first task](01-fake-first.md)',
        '- [x] [Fake second task](02-fake-second.md)',
        '- [x] [Fake third task](03-fake-third.md) — after 01, 02',
      ],
      rounds: ['- Round 1 · no findings', '- Round 2 · no findings'],
    },
  ])(
    'fakeWorkflowPlan_TicksAndRounds ($case)',
    ({ ticked, reviewRounds, boxes, rounds }) => {
      const lines = fakeWorkflowPlan(ticked, reviewRounds).split('\n');
      const roundsAt = lines.indexOf('### Review rounds');

      expect(lines.filter((line) => line.startsWith('- ['))).toEqual(boxes);
      expect(roundsAt).toBeGreaterThan(lines.indexOf('## Run log'));
      expect(
        lines.slice(roundsAt).filter((line) => line.startsWith('- ')),
      ).toEqual(rounds);
    },
  );

  it('workflowRun_FeatureThenMake_WalksEveryStage', async () => {
    const files = createMemoryFiles();
    const harness = createFakeAgentHarness(clock, files, FAKE_MICROTASK_TIMERS);
    const planText = async () =>
      (await files.stat(planDir)) === null ? null : files.read(planPath);
    const first = recordingEvents();
    const feature = harness.start(request, first.events);

    feature.send({ text: FAKE_WORKFLOW_FEATURE_TEXT, images: [] });
    await settle();

    expect(workflowEvents(first.agentEvents)).toEqual([
      turnStarted,
      skillStarted('wigley:build', ''),
      planWritten,
      turnEnded,
    ]);
    expect(await planText()).toBe(fakeWorkflowPlan(0, 0));
    await feature.end();

    const second = recordingEvents();
    const make = harness.start(request, second.events);
    const steps = [
      {
        text: `/wigley:build ${planDir}`,
        events: [
          skillStarted('wigley:build', planDir),
          turnStarted,
          planWritten,
          turnEnded,
        ],
        plan: fakeWorkflowPlan(1, 0),
      },
      {
        text: FAKE_WORKFLOW_STEP_TEXT,
        events: [turnStarted, planWritten, turnEnded],
        plan: fakeWorkflowPlan(2, 0),
      },
      {
        text: FAKE_WORKFLOW_STEP_TEXT,
        events: [
          turnStarted,
          skillStarted('wigley:review', ''),
          planWritten,
          turnEnded,
        ],
        plan: fakeWorkflowPlan(3, 1),
      },
      {
        text: FAKE_WORKFLOW_STEP_TEXT,
        events: [turnStarted, turnEnded],
        plan: null,
      },
    ];
    for (const step of steps) {
      second.agentEvents.length = 0;

      make.send({ text: step.text, images: [] });
      await settle();

      expect(workflowEvents(second.agentEvents)).toEqual(step.events);
      expect(await planText()).toBe(step.plan);
    }
  });

  it('doneCompaction_ReplylessTurn_NoUsageUntilTheNextMainReply', async () => {
    const { agent, timeline } = await startedProcess({
      write: () => Promise.reject(new Error('disk full')),
      trash: () => Promise.resolve(),
    });
    agent.compact();
    await settle();
    const usageEvents = () =>
      timeline.filter(
        ([name, payload]) =>
          name === 'agentEvent' && (payload as AgentEvent).type === 'usage',
      );

    agent.send({ text: FAKE_WORKFLOW_FEATURE_TEXT, images: [] });
    await settle();
    expect(usageEvents()).toEqual([]);

    agent.send({ text: 'hello', images: [] });
    await settle();
    expect(usageEvents()).toHaveLength(1);
  });

  it('compact_AfterAWorkflowTurnEnds_Runs', async () => {
    const { agent, record } = await startedProcess();
    agent.send({ text: FAKE_WORKFLOW_FEATURE_TEXT, images: [] });
    await settle();

    agent.compact();

    expect(record.calls.at(-1)).toEqual({ method: 'compact' });
  });

  it('workflowTypedFeature_RunsTheScriptWithOneSkillStarted', async () => {
    const files = createMemoryFiles();
    const { agent, agentEvents } = await startedProcess(files);

    agent.send({
      text: `/wigley:build ${FAKE_WORKFLOW_FEATURE_TEXT}`,
      images: [],
    });
    await settle();

    expect(await files.read(planPath)).toBe(fakeWorkflowPlan(0, 0));
    expect(workflowEvents(agentEvents)).toEqual([
      skillStarted('wigley:build', FAKE_WORKFLOW_FEATURE_TEXT),
      turnStarted,
      planWritten,
      turnEnded,
    ]);
  });

  it.each([
    {
      case: 'makeOfAFolderNeverWritten',
      text: '/wigley:build /p/elsewhere',
      events: [
        skillStarted('wigley:build', '/p/elsewhere'),
        turnStarted,
        turnEnded,
      ],
    },
    {
      case: 'stepWithNoMakeRun',
      text: FAKE_WORKFLOW_STEP_TEXT,
      events: [turnStarted, turnEnded],
    },
  ])('workflowSend_$case', async ({ text, events }) => {
    const changed: string[] = [];
    const { agent, heard, agentEvents } = await startedProcess({
      write: async (path) => {
        changed.push(path);
      },
      trash: async (path) => {
        changed.push(path);
      },
    });
    agent.send({ text: FAKE_WORKFLOW_FEATURE_TEXT, images: [] });
    await settle();
    changed.length = 0;
    heard.length = 0;
    agentEvents.length = 0;

    agent.send({ text, images: [] });
    await settle();

    expect(workflowEvents(agentEvents)).toEqual(events);
    expect(replies(heard)).toEqual([`fake agent heard: ${text}`]);
    expect(changed).toEqual([]);
  });

  // Files whose writes and trashes land at once outside `hold()` and
  // `release()`, and between them wait in `pending` until the test settles
  // them. `changes` lists every write and trash in call order.
  function holdableFiles() {
    let isHeld = false;
    const pending: { resolve: () => void; reject: (error: Error) => void }[] =
      [];
    const changes: string[][] = [];
    const change = () =>
      isHeld
        ? new Promise<void>((resolve, reject) =>
            pending.push({ resolve, reject }),
          )
        : Promise.resolve();
    return {
      files: {
        write: (path: string, text: string) => {
          changes.push(['write', path, text]);
          return change();
        },
        trash: (path: string) => {
          changes.push(['trash', path]);
          return change();
        },
      },
      pending,
      changes,
      hold: () => {
        isHeld = true;
      },
      release: () => {
        isHeld = false;
      },
    };
  }

  const makeSteps = [
    FAKE_WORKFLOW_FEATURE_TEXT,
    `/wigley:build ${planDir}`,
    FAKE_WORKFLOW_STEP_TEXT,
    FAKE_WORKFLOW_STEP_TEXT,
  ];

  // `nextChanges` are the changes the next process's `/wigley:build` makes.
  it.each([
    {
      case: 'featureWriteLands',
      landed: [],
      held: FAKE_WORKFLOW_FEATURE_TEXT,
      settle: (change: { resolve: () => void }) => change.resolve(),
      nextChanges: [['write', planPath, fakeWorkflowPlan(1, 0)]],
    },
    {
      case: 'featureWriteRejects',
      landed: [],
      held: FAKE_WORKFLOW_FEATURE_TEXT,
      settle: (change: { reject: (error: Error) => void }) =>
        change.reject(new Error('disk full')),
      nextChanges: [],
    },
    {
      case: 'makeEditLands',
      landed: makeSteps.slice(0, 2),
      held: FAKE_WORKFLOW_STEP_TEXT,
      settle: (change: { resolve: () => void }) => change.resolve(),
      nextChanges: [['write', planPath, fakeWorkflowPlan(3, 1)]],
    },
    {
      case: 'makeTrashLands',
      landed: makeSteps,
      held: FAKE_WORKFLOW_STEP_TEXT,
      settle: (change: { resolve: () => void }) => change.resolve(),
      nextChanges: [],
    },
    {
      case: 'makeTrashRejects',
      landed: makeSteps,
      held: FAKE_WORKFLOW_STEP_TEXT,
      settle: (change: { reject: (error: Error) => void }) =>
        change.reject(new Error('disk full')),
      nextChanges: [['trash', planDir]],
    },
  ])(
    'workflowChange_EndBeforeItSettles_EmitsNothingAfterSessionEnded ($case)',
    async ({ landed, held, settle: settleChange, nextChanges }) => {
      const { files, pending, changes, hold, release } = holdableFiles();
      const { harness, agent, timeline } = await startedProcess(files);
      for (const text of landed) {
        agent.send({ text, images: [] });
        await settle();
      }
      hold();
      agent.send({ text: held, images: [] });
      await settle();
      expect(pending).toHaveLength(1);

      await agent.end();
      settleChange(pending[0]);
      await settle();

      const lines = timeline.map(timelineLine);
      expect(lines.slice(lines.indexOf('sessionEnded'))).toEqual([
        'sessionEnded',
        'ended',
      ]);

      release();
      changes.length = 0;
      const next = harness.start(request, recordingEvents().events);
      next.send({ text: `/wigley:build ${planDir}`, images: [] });
      await settle();

      expect(changes).toEqual(nextChanges);
    },
  );

  it('workflowWrite_Rejects_EndsTheTurnWithANotice', async () => {
    const { agent, heard, agentEvents } = await startedProcess({
      write: async () => {
        throw new Error('disk full');
      },
      trash: async () => {},
    });

    agent.send({ text: FAKE_WORKFLOW_FEATURE_TEXT, images: [] });
    await settle();

    expect(heard.map(([, payload]) => payload)).toContainEqual(
      expect.objectContaining({
        kind: 'notice',
        tone: 'error',
        text: expect.stringMatching(new RegExp(`${planPath}.*disk full`)),
      }),
    );
    expect(
      agentEvents.flatMap((event) =>
        event.type === 'toolFinished' ? [event.ok] : [],
      ),
    ).toEqual([true, false]);
    expect(workflowEvents(agentEvents)).toEqual([
      turnStarted,
      skillStarted('wigley:build', ''),
      turnEnded,
    ]);
  });
});
