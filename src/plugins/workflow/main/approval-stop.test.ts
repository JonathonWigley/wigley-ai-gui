import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '../../../contracts/agent';
import type { SessionInfo, TurnRole } from '../../sessions/contract';
import { createApprovalStop } from './approval-stop';

const SESSION_ID = 'a';

// One step against session `sessionId` (default `a`): a hook request, a heard agent event, a forget, or a form opening.
type Step = { sessionId?: string } & (
  | { request: unknown }
  | { event: AgentEvent }
  | { forget: true }
  | { formOpens: true }
);

const TURN_ROLES: Readonly<Record<string, TurnRole>> = {
  ask_round: 'waitsOnUser',
  set_workflow_step: 'reports',
};

const denied = (tool?: string, sessionId?: string): Step => ({
  sessionId,
  request: tool === undefined ? { mode: 'denied' } : { mode: 'denied', tool },
});
const stop = (sessionId?: string): Step => ({
  sessionId,
  request: { mode: 'stop' },
});
const turnStarted: Step = { event: { type: 'turnStarted', at: 0 } };
// A call of the app tool `appTool` by `agentId`, started and then finished as `ok` says.
const toolCall = (appTool: string, ok: boolean, agentId = 'main'): Step[] => [
  {
    event: {
      type: 'toolStarted',
      at: 0,
      agentId,
      toolUseId: 't1',
      tool: `mcp__auri__${appTool}`,
      summary: '',
      appTool,
    },
  },
  { event: { type: 'toolFinished', at: 0, agentId, toolUseId: 't1', ok } },
];

const remindText = (call: string) =>
  `The auto-mode classifier denied ${call} this turn, and the turn is ending with no form open. The classifier ` +
  "takes an approval only from the user's own message, so ask for it in a form: call ask_round with a question " +
  'whose choice that approves the action carries `approves`, and end the turn on that form. If the call ran after ' +
  'all, or the work no longer needs it, end the turn.';

describe('createApprovalStop', () => {
  // Breaks if a stop is sent back with no denial, with a form open, after a form answered since the denial, twice in
  // one turn, after a turn start or forget, in another session, or for a mode other than stop; if it is not sent back
  // after a form started before the denial and answered after it; if a turn's send-back blocks the next turn's; or if
  // the text drops, repeats or misorders a tool name.
  it.each<{ given: string; steps: Step[]; reply: Record<string, unknown> }>([
    {
      given: 'a denied Bash call, then a stop',
      steps: [denied('Bash'), stop()],
      reply: { remind: true, text: remindText('your `Bash` call') },
    },
    { given: 'a stop with no denial', steps: [stop()], reply: {} },
    {
      given: 'a denied call, then a stop with a form open',
      steps: [denied('Bash'), { formOpens: true }, stop()],
      reply: {},
    },
    {
      given: 'a second stop of a sent-back turn',
      steps: [denied('Bash'), stop(), stop()],
      reply: {},
    },
    {
      given: 'a denied call, then a turn starting',
      steps: [denied('Bash'), turnStarted, stop()],
      reply: {},
    },
    {
      given: 'a sent-back turn, then a queued turn denied with no idle between',
      steps: [denied('Bash'), stop(), turnStarted, denied('Edit'), stop()],
      reply: { remind: true, text: remindText('your `Edit` call') },
    },
    {
      given: 'a denied call, then a form opened and answered',
      steps: [denied('Bash'), ...toolCall('ask_round', true), stop()],
      reply: {},
    },
    {
      given: 'a denied call, then a form call that failed',
      steps: [denied('Bash'), ...toolCall('ask_round', false), stop()],
      reply: { remind: true, text: remindText('your `Bash` call') },
    },
    {
      given: "a denied call, then a subagent's form call",
      steps: [denied('Bash'), ...toolCall('ask_round', true, 'sub'), stop()],
      reply: { remind: true, text: remindText('your `Bash` call') },
    },
    {
      given: 'a denied call, then a call that does not wait on the user',
      steps: [denied('Bash'), ...toolCall('set_workflow_step', true), stop()],
      reply: { remind: true, text: remindText('your `Bash` call') },
    },
    {
      given: 'a form answered, then a denied call',
      steps: [...toolCall('ask_round', true), denied('Bash'), stop()],
      reply: { remind: true, text: remindText('your `Bash` call') },
    },
    {
      given: 'a form started before a denial and answered after it',
      steps: [
        toolCall('ask_round', true)[0],
        denied('Bash'),
        toolCall('ask_round', true)[1],
        stop(),
      ],
      reply: { remind: true, text: remindText('your `Bash` call') },
    },
    {
      given: 'a denied call, then a forget',
      steps: [denied('Bash'), { forget: true }, stop()],
      reply: {},
    },
    {
      given: 'denied Bash, Edit and Bash calls, then a stop',
      steps: [denied('Bash'), denied('Edit'), denied('Bash'), stop()],
      reply: { remind: true, text: remindText('your `Bash`, `Edit` call') },
    },
    {
      given: 'a denial naming no tool, then a stop',
      steps: [denied(), stop()],
      reply: { remind: true, text: remindText('your call') },
    },
    {
      given: "another session's denied call, then a stop",
      steps: [denied('Bash', 'a'), stop('b')],
      reply: {},
    },
    {
      given: 'a request of another mode',
      steps: [denied('Bash'), { request: { mode: 'other' } }],
      reply: {},
    },
    {
      given: 'a later denial in a sent-back turn, then a stop',
      steps: [denied('Bash'), stop(), denied('Edit'), stop()],
      reply: {},
    },
  ])(
    'approvalStop_SendsBackADeniedTurnOnce: $given',
    async ({ steps, reply }) => {
      const openForms = new Set<string>();
      const check = createApprovalStop({
        formOpen: (sessionId) => openForms.has(sessionId),
        roleOf: (appTool) => TURN_ROLES[appTool] ?? 'work',
      });

      let last: Record<string, unknown> | null = null;
      for (const step of steps) {
        const sessionId = step.sessionId ?? SESSION_ID;
        if ('request' in step) {
          last = await check.handler(
            { id: sessionId, info: {} as SessionInfo },
            step.request,
          );
        } else if ('event' in step) {
          check.note(sessionId, step.event);
        } else if ('forget' in step) {
          check.forget(sessionId);
        } else {
          openForms.add(sessionId);
        }
      }

      expect(last).toEqual(reply);
    },
  );
});
