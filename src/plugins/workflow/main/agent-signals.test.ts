import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '../../../contracts/agent';
import { isBusy, type SessionFlow, type WorkflowSignal } from '../contract';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { foldFlow, newFlow } from '../flow';
import { signalOf } from './agent-signals';

const FLOW = newFlow('s1', '/r');

function running(...agentIds: string[]): SessionFlow {
  return { ...FLOW, turnRunning: true, runningSubagents: agentIds };
}

function skill(args: string, agentId = 'main'): AgentEvent {
  return {
    type: 'skillStarted',
    at: 1,
    agentId,
    skill: 'wigley:make',
    args,
  };
}

function appTool(agentId: string, tool?: string): AgentEvent {
  return {
    type: 'toolStarted',
    at: 1,
    agentId,
    toolUseId: 't1',
    tool: tool === undefined ? 'Read' : `mcp__plugin_auri_auri__${tool}`,
    summary: '',
    ...(tool === undefined ? {} : { appTool: tool }),
  };
}

const ROWS: {
  name: string;
  event: AgentEvent;
  flow: SessionFlow;
  fromCurrentHost: boolean;
  workFolders?: string[];
  expected: WorkflowSignal[];
}[] = [
  {
    name: 'main skillStarted with an absolute path keeps it',
    event: skill('/a/plan-x'),
    flow: FLOW,
    fromCurrentHost: true,
    expected: [
      {
        type: 'skillStarted',
        at: 1,
        skill: 'wigley:make',
        args: '/a/plan-x',
        argsPath: '/a/plan-x',
      },
    ],
  },
  {
    name: 'a relative path resolves against the project folder',
    event: skill('docs/features/x/plan-a'),
    flow: FLOW,
    fromCurrentHost: true,
    expected: [
      {
        type: 'skillStarted',
        at: 1,
        skill: 'wigley:make',
        args: 'docs/features/x/plan-a',
        argsPath: '/r/docs/features/x/plan-a',
      },
    ],
  },
  {
    name: 'text args keep args and resolve argsPath as a path',
    event: skill('two words'),
    flow: FLOW,
    fromCurrentHost: true,
    expected: [
      {
        type: 'skillStarted',
        at: 1,
        skill: 'wigley:make',
        args: 'two words',
        argsPath: '/r/two words',
      },
    ],
  },
  {
    name: 'empty args give a null argsPath',
    event: skill(''),
    flow: FLOW,
    fromCurrentHost: true,
    expected: [
      {
        type: 'skillStarted',
        at: 1,
        skill: 'wigley:make',
        args: '',
        argsPath: null,
      },
    ],
  },
  {
    name: "a subagent's skillStarted gives nothing",
    event: skill('/a/plan-x', 'a1'),
    flow: FLOW,
    fromCurrentHost: true,
    expected: [],
  },
  {
    name: "a subagent's fileWritten gives its path",
    event: { type: 'fileWritten', at: 1, agentId: 'a1', path: '/r/x.md' },
    flow: FLOW,
    fromCurrentHost: true,
    expected: [
      {
        type: 'fileWritten',
        path: '/r/x.md',
        agentId: 'a1',
        inWorkFolder: true,
      },
    ],
  },
  {
    name: 'main fileWritten gives its path',
    event: { type: 'fileWritten', at: 1, agentId: 'main', path: '/r/x.md' },
    flow: FLOW,
    fromCurrentHost: true,
    expected: [
      {
        type: 'fileWritten',
        path: '/r/x.md',
        agentId: 'main',
        inWorkFolder: true,
      },
    ],
  },
  {
    name: 'a write in a work folder is in a work folder',
    event: { type: 'fileWritten', at: 1, agentId: 'main', path: '/w/fix/x.md' },
    flow: FLOW,
    fromCurrentHost: true,
    workFolders: ['/w/other', '/w/fix'],
    expected: [
      {
        type: 'fileWritten',
        path: '/w/fix/x.md',
        agentId: 'main',
        inWorkFolder: true,
      },
    ],
  },
  {
    name: 'a write outside the project and work folders is not',
    event: { type: 'fileWritten', at: 1, agentId: 'main', path: '/w/fixed.md' },
    flow: FLOW,
    fromCurrentHost: true,
    workFolders: ['/w/fix'],
    expected: [
      {
        type: 'fileWritten',
        path: '/w/fixed.md',
        agentId: 'main',
        inWorkFolder: false,
      },
    ],
  },
  {
    name: 'turnStarted carries its time',
    event: { type: 'turnStarted', at: 7_000 },
    flow: FLOW,
    fromCurrentHost: true,
    expected: [{ type: 'turnStarted', at: 7_000 }],
  },
  {
    name: 'turnEnded',
    event: { type: 'turnEnded', at: 1 },
    flow: FLOW,
    fromCurrentHost: true,
    expected: [{ type: 'turnEnded' }],
  },
  {
    name: 'userMessage gives nothing',
    event: { type: 'userMessage', at: 1 },
    flow: FLOW,
    fromCurrentHost: true,
    expected: [],
  },
  {
    name: 'agentSpawned by main starts a subagent',
    event: {
      type: 'agentSpawned',
      at: 1,
      agentId: 'a1',
      parentAgentId: 'main',
      agentType: 'worker',
      description: 'd',
      name: 'worker',
      model: null,
      effort: null,
    },
    flow: FLOW,
    fromCurrentHost: true,
    expected: [{ type: 'subagentStarted', agentId: 'a1' }],
  },
  {
    name: "a subagent's own agentSpawned starts a subagent",
    event: {
      type: 'agentSpawned',
      at: 1,
      agentId: 'a2',
      parentAgentId: 'a1',
      agentType: 'worker',
      description: 'd',
      name: 'worker',
      model: null,
      effort: null,
    },
    flow: running('a1'),
    fromCurrentHost: true,
    expected: [{ type: 'subagentStarted', agentId: 'a2' }],
  },
  {
    name: 'agentFinished of a running subagent finishes it',
    event: { type: 'agentFinished', at: 1, agentId: 'a1', outcome: 'done' },
    flow: running('a1'),
    fromCurrentHost: true,
    expected: [{ type: 'subagentFinished', agentId: 'a1' }],
  },
  {
    name: 'agentFinished of an id not running gives nothing',
    event: { type: 'agentFinished', at: 1, agentId: 'a1', outcome: 'done' },
    flow: FLOW,
    fromCurrentHost: true,
    expected: [],
  },
  {
    name: 'sessionEnded from the current host ends subagents, then the turn',
    event: { type: 'sessionEnded', at: 1 },
    flow: running('a1', 'a2'),
    fromCurrentHost: true,
    expected: [
      { type: 'subagentFinished', agentId: 'a1' },
      { type: 'subagentFinished', agentId: 'a2' },
      { type: 'turnEnded' },
    ],
  },
  {
    name: 'sessionEnded from an earlier host gives nothing',
    event: { type: 'sessionEnded', at: 1 },
    flow: running('a1', 'a2'),
    fromCurrentHost: false,
    expected: [],
  },
  {
    name: 'a main toolStarted with no app tool gives nothing',
    event: appTool('main'),
    flow: FLOW,
    fromCurrentHost: true,
    expected: [],
  },
  {
    name: 'a main app toolStarted gives appToolCalled',
    event: appTool('main', 'ask_round'),
    flow: FLOW,
    fromCurrentHost: true,
    expected: [{ type: 'appToolCalled', tool: 'ask_round' }],
  },
  {
    name: "a subagent's app toolStarted gives nothing",
    event: appTool('a1', 'ask_round'),
    flow: FLOW,
    fromCurrentHost: true,
    expected: [],
  },
];

describe('signalOf', () => {
  it.each(ROWS)(
    '$name',
    ({ event, flow, fromCurrentHost, workFolders = [], expected }) => {
      expect(
        signalOf(event, flow, fromCurrentHost, posixPaths, workFolders),
      ).toEqual(expected);
    },
  );
});

describe('nested subagents', () => {
  function spawned(agentId: string, parentAgentId: string): AgentEvent {
    return {
      type: 'agentSpawned',
      at: 1,
      agentId,
      parentAgentId,
      agentType: 'worker',
      description: 'd',
      name: 'worker',
      model: null,
      effort: null,
    };
  }

  function finished(agentId: string): AgentEvent {
    return { type: 'agentFinished', at: 2, agentId, outcome: 'done' };
  }

  function foldEvent(flow: SessionFlow, event: AgentEvent): SessionFlow {
    return signalOf(event, flow, true, posixPaths, []).reduce(
      (folded, signal) => foldFlow(folded, signal, []),
      flow,
    );
  }

  it('nestedSubagents_SpawnAndFinish_BusyUntilTheLastEnds', () => {
    let flow = FLOW;
    for (const event of [
      spawned('a1', 'main'),
      spawned('a2', 'a1'),
      finished('a2'),
    ]) {
      flow = foldEvent(flow, event);
    }
    expect(flow.runningSubagents).toEqual(['a1']);
    expect(isBusy(flow)).toBe(true);

    flow = foldEvent(flow, finished('a1'));
    expect(flow.runningSubagents).toEqual([]);
    expect(isBusy(flow)).toBe(false);
  });
});
