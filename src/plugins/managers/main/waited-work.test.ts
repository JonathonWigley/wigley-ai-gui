import { describe, expect, it } from 'vitest';
import type { AgentEvent, TaskProcesses } from '../../../contracts/agent';
import type { ProcessSample } from '../../../contracts/system-stats';
import { createWaitedWork, type WaitedItem, waitedLines } from './waited-work';

const flush = () => new Promise<void>((settle) => setImmediate(settle));

const MINUTE = 60_000;

const NOW = 1_700_000_000_000;

const OUTPUT_AT = NOW - 41 * MINUTE;

const SHELL: TaskProcesses = { rootPid: 71, outputPath: '/tasks/b1.output' };

function spawned(
  agentId: string,
  description: string,
  at: number,
  parentAgentId = 'main',
): AgentEvent {
  return {
    type: 'agentSpawned',
    at,
    agentId,
    parentAgentId,
    agentType: 'general-purpose',
    description,
    name: description,
    model: null,
    effort: null,
  };
}

function taskStarted(
  taskId: string,
  fields: {
    agentId?: string;
    description?: string;
    command?: string | null;
    background?: boolean;
    at?: number;
  } = {},
): AgentEvent {
  return {
    type: 'taskStarted',
    at: fields.at ?? NOW - 90 * MINUTE,
    taskId,
    agentId: fields.agentId ?? 'main',
    description: fields.description ?? 'Run full suite',
    command: fields.command ?? null,
    background: fields.background ?? true,
  };
}

function toolStarted(
  agentId: string,
  toolUseId: string,
  tool: string,
  at: number,
): AgentEvent {
  return {
    type: 'toolStarted',
    at,
    agentId,
    toolUseId,
    tool,
    summary: tool,
  };
}

function toolFinished(
  agentId: string,
  toolUseId: string,
  at: number,
): AgentEvent {
  return { type: 'toolFinished', at, agentId, toolUseId, ok: true };
}

function fixture() {
  const timers = new Map<number, () => void>();
  let nextHandle = 1;
  const fake = {
    found: null as TaskProcesses | null | 'rejects',
    pids: [] as number[],
    sample: 'read' as 'read' | 'rejects' | 'never',
    sampleWait: null as Promise<void> | null,
    outputMissing: false,
  };
  const log: string[] = [];
  const work = createWaitedWork({
    findTask: () =>
      fake.found === 'rejects'
        ? Promise.reject(new Error('lsof gone'))
        : Promise.resolve(fake.found),
    systemStats: {
      sample: () => Promise.reject(new Error('a full sample was taken')),
      asleepMs: async () => null,
      processes: async () => {
        if (fake.sample === 'rejects') {
          throw new Error('ps gone');
        }
        if (fake.sample === 'never') {
          await new Promise(() => undefined);
        }
        await fake.sampleWait;
        return fake.pids.map((pid) => ({ pid }) as ProcessSample);
      },
    },
    files: {
      modified: (path) =>
        fake.outputMissing || path !== SHELL.outputPath
          ? Promise.reject(new Error(`no file ${path}`))
          : Promise.resolve(OUTPUT_AT),
    },
    now: () => NOW,
    timers: {
      set: (run) => {
        const handle = nextHandle++;
        timers.set(handle, run);
        return handle;
      },
      clear: (handle) => {
        timers.delete(handle as number);
      },
    },
    log: (line) => log.push(line),
  });
  const note = (events: readonly AgentEvent[]): void => {
    for (const event of events) {
      work.agentEvent('row-w', event);
    }
  };
  const fireTimers = (): void => {
    for (const run of timers.values()) {
      run();
    }
  };
  return { work, note, fake, fireTimers, log };
}

describe('createWaitedWork', () => {
  it.each<{
    given: string;
    seen?: true;
    found: TaskProcesses | null | 'rejects';
    pids: number[];
    sample?: 'rejects' | 'never';
    outputMissing?: true;
    state: WaitedItem['state'];
    lastAt: number | null;
  }>([
    {
      given: 'its shell found',
      found: SHELL,
      pids: [71],
      state: 'running',
      lastAt: OUTPUT_AT,
    },
    {
      given: 'a shell seen before and now gone',
      seen: true,
      found: null,
      pids: [12],
      state: 'ended',
      lastAt: OUTPUT_AT,
    },
    {
      given: 'a shell not found whose process is still listed',
      seen: true,
      found: null,
      pids: [71],
      state: 'unknown',
      lastAt: OUTPUT_AT,
    },
    {
      given: 'a task never found',
      found: null,
      pids: [12],
      state: 'unknown',
      lastAt: null,
    },
    {
      given: 'a lookup that fails',
      seen: true,
      found: 'rejects',
      pids: [12],
      state: 'unknown',
      lastAt: OUTPUT_AT,
    },
    {
      given: 'a process sample that fails',
      seen: true,
      found: null,
      pids: [12],
      sample: 'rejects',
      state: 'unknown',
      lastAt: OUTPUT_AT,
    },
    {
      given: 'a process sample past the deadline',
      seen: true,
      found: null,
      pids: [12],
      sample: 'never',
      state: 'unknown',
      lastAt: null,
    },
    {
      given: 'an output file that cannot be read',
      found: SHELL,
      pids: [71],
      outputMissing: true,
      state: 'running',
      lastAt: null,
    },
  ])('reads a task: $given', async (row) => {
    const { work, note, fake, fireTimers } = fixture();
    note([taskStarted('b1')]);
    if (row.seen === true) {
      fake.found = SHELL;
      fake.pids = [71];
      await work.look('row-w');
    }
    fake.found = row.found;
    fake.pids = row.pids;
    fake.sample = row.sample ?? 'read';
    fake.outputMissing = row.outputMissing === true;

    const read = work.read('row-w');
    await flush();
    fireTimers();

    expect(await read).toEqual([
      {
        id: 'b1',
        kind: 'task',
        label: 'Background task "Run full suite"',
        state: row.state,
        lastAt: row.lastAt,
        tool: null,
      },
    ]);
  });

  it.each<{
    given: string;
    events: AgentEvent[];
    found?: TaskProcesses;
    items: [
      WaitedItem['kind'],
      string,
      WaitedItem['state'],
      number | null,
      string | null,
    ][];
  }>([
    {
      given: 'a subagent silent for 62 minutes beside one active a minute ago',
      events: [
        spawned('a1', 'Fix stop gate', NOW - 62 * MINUTE),
        spawned('a2', 'Write docs', NOW - 62 * MINUTE),
        toolStarted('a2', 't1', 'Read', NOW - MINUTE),
      ],
      items: [
        [
          'subagent',
          'Subagent "Fix stop gate"',
          'unknown',
          NOW - 62 * MINUTE,
          null,
        ],
        ['subagent', 'Subagent "Write docs"', 'running', NOW - MINUTE, 'Read'],
      ],
    },
    {
      given: 'a quiet parent whose foreground child is active',
      events: [
        spawned('a1', 'Parent', NOW - 40 * MINUTE),
        spawned('a2', 'Child', NOW - 40 * MINUTE, 'a1'),
        toolStarted('a2', 't1', 'Read', NOW - MINUTE),
      ],
      items: [
        ['subagent', 'Subagent "Parent"', 'running', NOW - 40 * MINUTE, null],
        ['subagent', 'Subagent "Child"', 'running', NOW - MINUTE, 'Read'],
      ],
    },
    {
      given: 'a quiet parent whose launched child is active',
      events: [
        spawned('a1', 'Parent', NOW - 40 * MINUTE),
        spawned('a2', 'Child', NOW - 40 * MINUTE, 'a1'),
        { type: 'agentLaunched', at: NOW - 40 * MINUTE, agentId: 'a2' },
        toolStarted('a2', 't1', 'Read', NOW - MINUTE),
      ],
      items: [
        ['subagent', 'Subagent "Parent"', 'unknown', NOW - 40 * MINUTE, null],
        ['subagent', 'Subagent "Child"', 'running', NOW - MINUTE, 'Read'],
      ],
    },
    {
      given: 'a quiet line down to an active grandchild',
      events: [
        spawned('a1', 'Parent', NOW - 40 * MINUTE),
        spawned('a2', 'Child', NOW - 40 * MINUTE, 'a1'),
        spawned('a3', 'Grandchild', NOW - MINUTE, 'a2'),
      ],
      items: [
        ['subagent', 'Subagent "Parent"', 'running', NOW - 40 * MINUTE, null],
        ['subagent', 'Subagent "Child"', 'running', NOW - 40 * MINUTE, null],
        ['subagent', 'Subagent "Grandchild"', 'running', NOW - MINUTE, null],
      ],
    },
    {
      given: 'a subagent silent for 25 minutes whose own command runs',
      events: [
        spawned('a1', 'Fix stop gate', NOW - 30 * MINUTE),
        taskStarted('b1', {
          agentId: 'a1',
          description: '',
          command: 'npm   test\n --run',
          background: false,
          at: NOW - 25 * MINUTE,
        }),
      ],
      found: SHELL,
      items: [
        [
          'subagent',
          'Subagent "Fix stop gate"',
          'running',
          NOW - 25 * MINUTE,
          null,
        ],
        [
          'task',
          'Command "npm test --run" of subagent "Fix stop gate"',
          'running',
          OUTPUT_AT,
          null,
        ],
      ],
    },
    {
      given: 'tools run at once, the latest one finished',
      events: [
        spawned('a1', '', NOW - 5 * MINUTE),
        toolStarted('a1', 't1', 'Bash', NOW - 4 * MINUTE),
        toolStarted('a1', 't2', 'Read', NOW - 3 * MINUTE),
        toolFinished('a1', 't2', NOW - 2 * MINUTE),
      ],
      items: [
        [
          'subagent',
          'Subagent "no description"',
          'running',
          NOW - 2 * MINUTE,
          'Bash',
        ],
      ],
    },
    {
      given: 'a command moved to the background',
      events: [
        taskStarted('b1', { background: false }),
        {
          type: 'taskBackgrounded',
          at: NOW,
          taskId: 'b1',
          agentId: 'main',
        },
      ],
      items: [
        ['task', 'Background task "Run full suite"', 'unknown', null, null],
      ],
    },
    {
      given: 'the main agent and work that finished',
      events: [
        spawned('main', 'Main', NOW),
        spawned('a1', 'Fix stop gate', NOW),
        taskStarted('b1'),
        { type: 'agentFinished', at: NOW, agentId: 'a1', outcome: 'done' },
        { type: 'taskFinished', at: NOW, taskId: 'b1', outcome: 'done' },
      ],
      items: [],
    },
    {
      given: 'a session that ended',
      events: [
        spawned('a1', 'Fix stop gate', NOW),
        taskStarted('b1'),
        { type: 'sessionEnded', at: NOW },
      ],
      items: [],
    },
    {
      given: 'a description past the longest it quotes',
      events: [taskStarted('b1', { description: 'x'.repeat(81) })],
      items: [
        ['task', `Background task "${'x'.repeat(79)}…"`, 'unknown', null, null],
      ],
    },
  ])('lists what a session waits on: $given', async (row) => {
    const { work, note, fake } = fixture();
    fake.found = row.found ?? null;
    note(row.events);

    const items = await work.read('row-w');

    expect(
      items.map(({ kind, label, state, lastAt, tool }) => [
        kind,
        label,
        state,
        lastAt,
        tool,
      ]),
    ).toEqual(row.items);
  });

  it('leaves out an item that finished while it was read', async () => {
    const { work, note, fake } = fixture();
    note([taskStarted('b1'), spawned('a1', 'Fix stop gate', NOW)]);
    expect(work.holds('row-w', 'b1')).toBe(true);
    let settle: () => void = () => undefined;
    fake.sampleWait = new Promise((resolve) => {
      settle = resolve;
    });

    const read = work.read('row-w');
    note([{ type: 'taskFinished', at: NOW, taskId: 'b1', outcome: 'done' }]);
    settle();

    expect((await read).map(({ id }) => id)).toEqual(['a1']);
    expect(work.holds('row-w', 'b1')).toBe(false);
  });
});

function item(fields: Partial<WaitedItem> & { label: string }): WaitedItem {
  return {
    id: fields.label,
    kind: 'task',
    state: 'running',
    lastAt: NOW - MINUTE,
    tool: null,
    ...fields,
  };
}

const MANY = Array.from({ length: 12 }, (_, index) =>
  item({ label: `Background task "${index}"` }),
);

describe('waitedLines', () => {
  it.each<{
    given: string;
    items: WaitedItem[];
    count: number;
    lines: string[];
  }>([
    {
      given: 'ended first, then unknown, then running, the quietest first',
      items: [
        item({ label: 'Command "npm test" of subagent "Fix stop gate"' }),
        item({
          kind: 'subagent',
          label: 'Subagent "Fix stop gate"',
          state: 'unknown',
          lastAt: NOW - 62 * MINUTE,
          tool: 'Bash',
        }),
        item({
          label: 'Background task "Run full suite"',
          state: 'ended',
          lastAt: OUTPUT_AT,
        }),
        item({
          label: 'Background task "Watch"',
          state: 'unknown',
          lastAt: null,
        }),
        item({
          kind: 'subagent',
          label: 'Subagent "New"',
          lastAt: NOW - 30_000,
        }),
      ],
      count: 5,
      lines: [
        '- Background task "Run full suite": no longer running, last output 41 minutes ago.',
        '- Background task "Watch": unknown if it still runs, last output unknown.',
        '- Subagent "Fix stop gate": unknown if it still runs, last active 62 minutes ago in Bash.',
        '- Command "npm test" of subagent "Fix stop gate": running, last output 1 minute ago.',
        '- Subagent "New": running, last active less than a minute ago.',
      ],
    },
    {
      given: 'more counted than the app has a record of',
      items: [],
      count: 2,
      lines: ['- 2 more the app has no record of: unknown if running.'],
    },
    {
      given: 'more items than it lists',
      items: MANY,
      count: 3,
      lines: [
        ...Array.from(
          { length: 10 },
          (_, index) =>
            `- Background task "${index}": running, last output 1 minute ago.`,
        ),
        '- 2 more not listed.',
      ],
    },
  ])('writes one line per item: $given', ({ items, count, lines }) => {
    expect(waitedLines(items, count, NOW)).toEqual(lines);
  });
});
