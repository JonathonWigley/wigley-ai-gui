import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '../../../contracts/agent';
import { MAIN_AGENT_ID } from '../../../contracts/agent';
import type { TurnRole } from '../../sessions/contract';
import { createTurnWork } from './turn-work';

const TURN_STARTED: AgentEvent = { type: 'turnStarted', at: 1 };
const COMPACTION_ENDED = { type: 'compactionEnded', at: 1 } as AgentEvent;
const TOUCH_LIST = 'touchList';

const ROLES: Readonly<Record<string, TurnRole>> = {
  read_messages: 'reports',
  send_message: 'reports',
  set_workflow_step: 'reports',
  ask_round: 'waitsOnUser',
};

const roleOf = (appTool: string): TurnRole => ROLES[appTool] ?? 'work';

function usage(agentId: string): AgentEvent {
  return { type: 'usage', at: 1, agentId } as AgentEvent;
}

function toolStarted(agentId: string, tool = 'Read'): AgentEvent {
  return {
    type: 'toolStarted',
    at: 1,
    agentId,
    toolUseId: 't1',
    tool,
    summary: '',
  };
}

function readToolStarted(tool: string): AgentEvent {
  return { ...toolStarted(MAIN_AGENT_ID, tool), readsOnly: true } as AgentEvent;
}

function appToolStarted(appTool: string): AgentEvent {
  return {
    type: 'toolStarted',
    at: 1,
    agentId: MAIN_AGENT_ID,
    toolUseId: 't1',
    tool: `mcp__plugin_auri_auri__${appTool}`,
    summary: '',
    appTool,
  };
}

describe('createTurnWork', () => {
  it.each<{ name: string; events: AgentEvent[]; worked: boolean }>([
    {
      name: "the main agent's usage",
      events: [TURN_STARTED, usage(MAIN_AGENT_ID)],
      worked: true,
    },
    {
      name: "the main agent's tool",
      events: [TURN_STARTED, toolStarted(MAIN_AGENT_ID)],
      worked: true,
    },
    {
      name: "the main agent's readsOnly tool",
      events: [TURN_STARTED, readToolStarted('Read')],
      worked: true,
    },
    {
      name: "the main agent's reports tool",
      events: [TURN_STARTED, appToolStarted('read_messages')],
      worked: true,
    },
    {
      name: 'a turn with nothing in it',
      events: [TURN_STARTED],
      worked: false,
    },
    {
      name: "a subagent's usage",
      events: [TURN_STARTED, usage('sub-1')],
      worked: false,
    },
    {
      name: "a subagent's tool",
      events: [TURN_STARTED, toolStarted('sub-1')],
      worked: false,
    },
    {
      name: 'the usage of a compaction',
      events: [TURN_STARTED, COMPACTION_ENDED, usage(MAIN_AGENT_ID)],
      worked: false,
    },
    {
      name: 'a reply after the usage of a compaction',
      events: [
        TURN_STARTED,
        COMPACTION_ENDED,
        usage(MAIN_AGENT_ID),
        usage(MAIN_AGENT_ID),
      ],
      worked: true,
    },
    {
      name: 'a new turn after work',
      events: [TURN_STARTED, usage(MAIN_AGENT_ID), TURN_STARTED],
      worked: false,
    },
  ])('$name → $worked', ({ events, worked }) => {
    const turnWork = createTurnWork({ roleOf });

    for (const event of events) {
      turnWork.note('s1', event);
    }

    expect(turnWork.worked('s1')).toBe(worked);
    expect(turnWork.worked('s2')).toBe(false);
  });

  // Breaks: a read or report counted as work, or a shell call counted as
  // resuming work, so a `git log` on a finished run starts a new one.
  it.each<{
    name: string;
    steps: (AgentEvent | typeof TOUCH_LIST)[];
    didWork: boolean;
    didResumeWork: boolean;
    reminderDue: boolean;
  }>([
    {
      name: 'a Bash call, then an Edit',
      didWork: true,
      didResumeWork: true,
      steps: [
        TURN_STARTED,
        toolStarted(MAIN_AGENT_ID, 'Bash'),
        toolStarted(MAIN_AGENT_ID, 'Edit'),
      ],
      reminderDue: true,
    },
    {
      name: 'a Write only',
      didWork: true,
      didResumeWork: true,
      steps: [TURN_STARTED, toolStarted(MAIN_AGENT_ID, 'Write')],
      reminderDue: true,
    },
    {
      name: 'reports calls only',
      didWork: false,
      didResumeWork: false,
      steps: [
        TURN_STARTED,
        appToolStarted('read_messages'),
        appToolStarted('set_workflow_step'),
      ],
      reminderDue: false,
    },
    {
      name: 'Read, Grep and Glob calls only',
      didWork: false,
      didResumeWork: false,
      steps: [
        TURN_STARTED,
        readToolStarted('Read'),
        readToolStarted('Grep'),
        readToolStarted('Glob'),
      ],
      reminderDue: false,
    },
    {
      name: 'a Read, then a Bash call',
      didWork: true,
      didResumeWork: false,
      steps: [
        TURN_STARTED,
        readToolStarted('Read'),
        toolStarted(MAIN_AGENT_ID, 'Bash'),
      ],
      reminderDue: true,
    },
    {
      name: 'ask_round only',
      didWork: false,
      didResumeWork: false,
      steps: [TURN_STARTED, appToolStarted('ask_round')],
      reminderDue: false,
    },
    {
      name: 'an Edit, then a reply',
      didWork: true,
      didResumeWork: true,
      steps: [
        TURN_STARTED,
        toolStarted(MAIN_AGENT_ID, 'Edit'),
        usage(MAIN_AGENT_ID),
      ],
      reminderDue: true,
    },
    {
      name: 'a Bash call, then ask_round',
      didWork: true,
      didResumeWork: false,
      steps: [
        TURN_STARTED,
        toolStarted(MAIN_AGENT_ID, 'Bash'),
        appToolStarted('ask_round'),
      ],
      reminderDue: true,
    },
    {
      name: 'ask_round, then an Edit',
      didWork: true,
      didResumeWork: true,
      steps: [
        TURN_STARTED,
        appToolStarted('ask_round'),
        toolStarted(MAIN_AGENT_ID, 'Edit'),
      ],
      reminderDue: true,
    },
    {
      name: 'an Edit and an intake task write that touches the list',
      didWork: true,
      didResumeWork: true,
      steps: [
        TURN_STARTED,
        toolStarted(MAIN_AGENT_ID, 'Edit'),
        toolStarted(MAIN_AGENT_ID, 'Bash'),
        TOUCH_LIST,
      ],
      reminderDue: false,
    },
    {
      name: "a subagent's Bash call only",
      didWork: false,
      didResumeWork: false,
      steps: [TURN_STARTED, toolStarted('sub-1', 'Bash')],
      reminderDue: false,
    },
    {
      name: 'an Edit, then ask_round, then send_message',
      didWork: true,
      didResumeWork: true,
      steps: [
        TURN_STARTED,
        toolStarted(MAIN_AGENT_ID, 'Edit'),
        appToolStarted('ask_round'),
        appToolStarted('send_message'),
      ],
      reminderDue: true,
    },
    {
      name: 'a reply only',
      didWork: false,
      didResumeWork: false,
      steps: [TURN_STARTED, usage(MAIN_AGENT_ID)],
      reminderDue: false,
    },
    {
      name: 'a new turnStarted after a working turn',
      didWork: false,
      didResumeWork: false,
      steps: [TURN_STARTED, toolStarted(MAIN_AGENT_ID, 'Edit'), TURN_STARTED],
      reminderDue: false,
    },
    {
      name: 'touchList before any tool call, then an Edit',
      didWork: true,
      didResumeWork: true,
      steps: [TURN_STARTED, TOUCH_LIST, toolStarted(MAIN_AGENT_ID, 'Edit')],
      reminderDue: false,
    },
    {
      name: 'touchList in one turn, then turnStarted and an Edit',
      didWork: true,
      didResumeWork: true,
      steps: [
        TURN_STARTED,
        TOUCH_LIST,
        TURN_STARTED,
        toolStarted(MAIN_AGENT_ID, 'Edit'),
      ],
      reminderDue: true,
    },
  ])(
    'didWork, didResumeWork and reminderDue: $name → $didWork, $didResumeWork, $reminderDue',
    ({ steps, didWork, didResumeWork, reminderDue }) => {
      const turnWork = createTurnWork({ roleOf });

      for (const step of steps) {
        if (step === TOUCH_LIST) {
          turnWork.touchList('s1');
        } else {
          turnWork.note('s1', step);
        }
      }

      expect({
        didWork: turnWork.didWork('s1'),
        didResumeWork: turnWork.didResumeWork('s1'),
        reminderDue: turnWork.reminderDue('s1'),
        other: [turnWork.didWork('s2'), turnWork.reminderDue('s2')],
      }).toEqual({
        didWork,
        didResumeWork,
        reminderDue,
        other: [false, false],
      });
    },
  );

  it('forget drops the session', () => {
    const turnWork = createTurnWork({ roleOf });
    turnWork.note('s1', toolStarted(MAIN_AGENT_ID));

    turnWork.forget('s1');

    expect(turnWork.worked('s1')).toBe(false);
    expect(turnWork.reminderDue('s1')).toBe(false);
  });
});
