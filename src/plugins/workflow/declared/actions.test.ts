import { describe, expect, it } from 'vitest';
import type { LaunchRequest } from '../../chat/contract';
import {
  actionCommandShortId,
  type LaunchLinkReader,
  type SessionFlow,
  type WorkflowSignal,
} from '../contract';
import { newFlow } from '../flow';
import { CANCEL_COUNTDOWN_ACTION, createDeclaredActions } from './actions';
import { SAMPLE_PLAN_DIR, samplePlan } from './sample-fixtures.test-support';
import { sampleDeclared } from './sample-workflows';

const BUILD = sampleDeclared('build');

const PLANNED: SessionFlow = {
  ...newFlow('s1', '/r'),
  workflow: BUILD.id,
  stage: 'planReady',
  plan: samplePlan({ tasks: [] }),
};
const NO_PLAN: SessionFlow = { ...PLANNED, plan: null };
const MAKE = {
  text: `/wigley:build ${SAMPLE_PLAN_DIR}\n\n[written by app:workflow]`,
  images: [],
};
// MAKE sent into the row the user ran the action on, marked the user's.
const SENT_MAKE = { ...MAKE, byUser: true };

// The short command id of the Build example's action `actionId`.
const build = (actionId: string) => actionCommandShortId(BUILD.id, actionId);

// Declared actions of the Build example over a chat fake that records each
// call in order; `clearFails` makes `clear` reject, and `stopsDuringLaunch`
// stops the part while `launch` runs. The flow `flowOf` returns is `flow`, and
// `headless` names the sessions chat reads as headless. `timeline` holds the
// same calls with each `reviewActed` and its settle among them.
function startActions(
  flow: SessionFlow | null,
  options: {
    profile?: string | null;
    clearFails?: boolean;
    headless?: readonly string[];
    stopsDuringLaunch?: boolean;
    stopsDuringClear?: boolean;
    // A `send` action `say` of the Build example holding this text.
    sayText?: string;
    launchLinkOf?: LaunchLinkReader;
  } = {},
) {
  const calls: unknown[][] = [];
  const timeline: unknown[][] = [];
  const record = (call: unknown[]) => {
    calls.push(call);
    timeline.push(call);
  };
  const signals: WorkflowSignal[] = [];
  const logs: string[] = [];
  const stopped = { isStopped: false };
  const actions = createDeclaredActions({
    chat: {
      send: async (sessionId, message) => {
        record(['send', sessionId, message]);
      },
      clear: async (sessionId) => {
        record(['clear', sessionId]);
        stopped.isStopped = options.stopsDuringClear === true;
        if (options.clearFails === true) {
          throw new Error('fresh process did not start');
        }
      },
      launch: async (request: LaunchRequest) => {
        record(['launch', request]);
        stopped.isStopped = options.stopsDuringLaunch === true;
        return 's2';
      },
      profileOf: () =>
        options.profile === undefined ? 'personal' : options.profile,
      isHeadless: (sessionId) => options.headless?.includes(sessionId) ?? false,
    },
    log: (line) => logs.push(line),
    workflows: () => [
      sampleDeclared('spike'),
      options.sayText === undefined ? BUILD : saying(options.sayText),
    ],
    flowOf: () => flow,
    launchLinkOf: options.launchLinkOf ?? (() => null),
    signal: (_sessionId, signal) => signals.push(signal),
    cancelCountdown: (sessionId) => record(['cancelCountdown', sessionId]),
    reviewActed: (sessionId, callerSessionId) => {
      timeline.push(['reviewActed', sessionId, callerSessionId]);
      return (ran) => timeline.push(['settled', ran]);
    },
    isStopped: () => stopped.isStopped,
  });
  return { actions, calls, timeline, signals, logs };
}

const saying = (text: string) => ({
  ...BUILD,
  decl: {
    ...BUILD.decl,
    actions: { say: { kind: 'send' as const, label: 'Say', text } },
  },
});

describe('createDeclaredActions', () => {
  it.each([
    { text: '', sent: '' },
    { text: '/compact', sent: '/compact' },
    { text: '/clear', sent: '/clear' },
    { text: '/model opus', sent: '/model opus' },
    { text: '/effort high', sent: '/effort high' },
    { text: '/compactor', sent: '/compactor [written by app:workflow]' },
    { text: 'Go on.', sent: '[written by app:workflow]\n\nGo on.' },
  ])('Send_MarksAllButEmptyAndControls: $text', async ({ text, sent }) => {
    const subject = startActions(PLANNED, { sayText: text });

    await subject.actions.run('s1', build('say'), null);

    expect(subject.calls).toEqual([
      ['send', 's1', { text: sent, images: [], byUser: true }],
    ]);
  });

  it.each([
    {
      action: build('clearAndMake'),
      calls: [
        ['clear', 's1'],
        ['send', 's1', SENT_MAKE],
      ],
      signals: [],
    },
    {
      action: build('resumeMake'),
      calls: [
        ['clear', 's1'],
        ['send', 's1', SENT_MAKE],
      ],
      signals: [],
    },
    {
      action: build('makeInNewSession'),
      calls: [
        [
          'launch',
          {
            projectDir: '/r',
            profile: 'personal',
            message: MAKE,
            headless: false,
          },
        ],
      ],
      signals: [{ type: 'event', event: 'handedOff' }],
    },
    {
      action: build('retro'),
      calls: [
        [
          'send',
          's1',
          {
            text: '/wigley:retro [written by app:workflow]',
            images: [],
            byUser: true,
          },
        ],
      ],
      signals: [],
    },
    {
      action: build('dismiss'),
      calls: [],
      signals: [{ type: 'event', event: 'dismissed' }],
    },
    {
      action: CANCEL_COUNTDOWN_ACTION,
      calls: [['cancelCountdown', 's1']],
      signals: [],
    },
  ])('$action', async ({ action, calls, signals }) => {
    const subject = startActions(PLANNED);

    const ran = await subject.actions.run('s1', action, null);

    expect(ran).toBe(true);
    expect(subject.calls).toEqual(calls);
    expect(subject.signals).toEqual(signals);
  });

  it.each([
    {
      name: 'an unknown action',
      action: 'toString',
      flow: PLANNED,
      profile: 'personal',
      message: 'Unknown workflow action toString',
    },
    {
      name: 'no flow',
      action: build('retro'),
      flow: null,
      profile: 'personal',
      message: 'No workflow flow for session s1',
    },
    {
      name: 'no profile',
      action: build('makeInNewSession'),
      flow: PLANNED,
      profile: null,
      message: 'The session is not a chat session',
    },
  ])('$name rejects', async ({ action, flow, profile, message }) => {
    const subject = startActions(flow, { profile });

    await expect(subject.actions.run('s1', action, null)).rejects.toThrow(
      message,
    );
    expect(subject.calls).toEqual([]);
    expect(subject.signals).toEqual([]);
  });

  it.each(['clearAndMake', 'resumeMake', 'makeInNewSession'])(
    '%s with no plan logs and does nothing',
    async (actionId) => {
      const subject = startActions(NO_PLAN);

      const ran = await subject.actions.run('s1', build(actionId), null);

      expect(ran).toBe(false);
      expect(subject.calls).toEqual([]);
      expect(subject.logs).toEqual(['no plan to make']);
    },
  );

  it.each(
    ['clearAndMake', 'resumeMake', 'retro'].flatMap((actionId) => [
      {
        actionId,
        busy: 'a turn running',
        flow: { ...PLANNED, turnRunning: true },
      },
      {
        actionId,
        busy: 'a subagent running',
        flow: { ...PLANNED, runningSubagents: ['a1'] },
      },
    ]),
  )(
    '$actionId with $busy is not enabled and does nothing',
    async ({ actionId, flow }) => {
      const subject = startActions(flow);

      const ran = await subject.actions.run('s1', build(actionId), null);

      expect(ran).toBe(false);
      expect(subject.calls).toEqual([]);
      expect(subject.logs).toEqual([
        `${build(actionId)} not run in session s1: not enabled`,
      ]);
    },
  );

  it.each([
    { given: 'a headless source', headless: ['s1'], expected: true },
    { given: 'a source not headless', headless: ['s9'], expected: false },
  ])(
    'Launch_HeadlessSource_LaunchesHeadless: $given',
    async ({ headless, expected }) => {
      const subject = startActions(PLANNED, { headless });

      await subject.actions.run('s1', build('makeInNewSession'), null);

      expect(subject.calls).toEqual([
        [
          'launch',
          {
            projectDir: '/r',
            profile: 'personal',
            message: MAKE,
            headless: expected,
          },
        ],
      ]);
    },
  );

  it.each<{
    given: string;
    startedBy: string | null;
    sent: { startedBy?: string };
  }>([
    { given: 'a managed row', startedBy: 'm', sent: { startedBy: 'm' } },
    { given: 'an unmanaged row', startedBy: null, sent: {} },
  ])('Launch_LinkedPlanSession_PassesTheLink: $given', async (row) => {
    const launched: string[] = [];
    const subject = startActions(PLANNED, {
      launchLinkOf: (sessionId) =>
        sessionId === 's1'
          ? {
              startedBy: row.startedBy,
              cards: ['docs/I1', 'docs/I2'],
              launched: (rowId) => launched.push(rowId),
            }
          : null,
    });

    await subject.actions.run('s1', build('makeInNewSession'), null);

    expect(subject.calls).toEqual([
      [
        'launch',
        {
          projectDir: '/r',
          profile: 'personal',
          message: MAKE,
          headless: false,
          ...row.sent,
          cards: ['docs/I1', 'docs/I2'],
        },
      ],
    ]);
    expect(launched).toEqual(['s2']);
  });

  it('ClearAndSend_ClearRejects_SendsNothingAndRejects', async () => {
    const subject = startActions(PLANNED, { clearFails: true });

    await expect(
      subject.actions.run('s1', build('clearAndMake'), null),
    ).rejects.toThrow('fresh process did not start');
    expect(subject.calls).toEqual([['clear', 's1']]);
  });

  it.each([
    {
      name: 'clearAndMake for m1',
      flow: PLANNED,
      action: build('clearAndMake'),
      clearFails: false,
      run: 'resolves',
      timeline: [
        ['reviewActed', 's1', 'm1'],
        ['clear', 's1'],
        ['send', 's1', SENT_MAKE],
        ['settled', true],
      ],
    },
    {
      name: 'clearAndMake for m1 whose clear rejects',
      flow: PLANNED,
      action: build('clearAndMake'),
      clearFails: true,
      run: 'rejects',
      timeline: [
        ['reviewActed', 's1', 'm1'],
        ['clear', 's1'],
        ['settled', false],
      ],
    },
    {
      name: 'cancelCountdown',
      flow: PLANNED,
      action: CANCEL_COUNTDOWN_ACTION,
      clearFails: false,
      run: 'resolves',
      timeline: [['cancelCountdown', 's1']],
    },
    {
      name: 'a clearAndMake not enabled',
      flow: { ...PLANNED, turnRunning: true },
      action: build('clearAndMake'),
      clearFails: false,
      run: 'resolves',
      timeline: [],
    },
  ])(
    'Run_ReviewActedBeforeAMainRunAction_WithTheCaller: $name',
    async ({ flow, action, clearFails, run, timeline }) => {
      const subject = startActions(flow, { clearFails });

      const settled = await subject.actions.run('s1', action, 'm1').then(
        () => 'resolves',
        () => 'rejects',
      );

      expect(settled).toBe(run);
      expect(subject.timeline).toEqual(timeline);
    },
  );

  it.each([
    {
      name: 'while the new session launches',
      action: build('makeInNewSession'),
      options: { stopsDuringLaunch: true },
      calls: 1,
    },
    {
      name: 'while the session clears',
      action: build('clearAndMake'),
      options: { stopsDuringClear: true },
      calls: 1,
    },
  ])(
    'Run_PartStops $name, runs nothing after',
    async ({ action, options, calls }) => {
      const subject = startActions(PLANNED, options);

      await subject.actions.run('s1', action, null);

      expect(subject.calls).toHaveLength(calls);
      expect(subject.signals).toEqual([]);
    },
  );
});
