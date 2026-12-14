import { describe, expect, it } from 'vitest';
import type { SessionInfo } from '../../sessions/contract';
import { type ApprovalStopEvent, createApprovalStop } from './approval-stop';

const SESSION_ID = 'a';

// One step against session `sessionId` (default `a`): a hook request, a heard turn event, a forget, or a form opening.
type Step = { sessionId?: string } & (
  | { request: unknown }
  | { event: ApprovalStopEvent }
  | { forget: true }
  | { formOpens: true }
);

const denied = (tool?: string, sessionId?: string): Step => ({
  sessionId,
  request: tool === undefined ? { mode: 'denied' } : { mode: 'denied', tool },
});
const stop = (sessionId?: string): Step => ({
  sessionId,
  request: { mode: 'stop' },
});

const remindText = (call: string) =>
  `The auto-mode classifier denied ${call} this turn, and the turn is ending with no form open. The classifier ` +
  "takes an approval only from the user's own message, so ask for it in a form: call ask_round with a question " +
  'whose choice that approves the action carries `approves`, and end the turn on that form. If the call ran after ' +
  'all, or the work no longer needs it, end the turn.';

describe('createApprovalStop', () => {
  // Breaks if a stop is sent back with no denial, with a form open, twice in one turn, after a turn start, end or
  // forget, in another session, or for a mode other than stop; or if the text drops, repeats or misorders a tool name.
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
      given: 'a denied call, then the turn finishing',
      steps: [denied('Bash'), { event: { type: 'turnFinished' } }, stop()],
      reply: {},
    },
    {
      given: 'a denied call, then a turn starting',
      steps: [denied('Bash'), { event: { type: 'turnStarted' } }, stop()],
      reply: {},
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
