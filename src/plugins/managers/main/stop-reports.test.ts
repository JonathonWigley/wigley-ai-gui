import { describe, expect, it } from 'vitest';
import {
  type ChatEntry,
  MAIN_AGENT_ID,
  type MessageNotice,
} from '../../../contracts/agent';
import type { KeyedSlotReader } from '../../../contracts/state';
import type { ChatSessionInfo } from '../../chat/contract';
import type { HeldRound } from '../../forms/contract';
import type { SessionFlow } from '../../workflow/contract';
import { createManagerHooks } from './hooks';
import {
  createStopReports,
  lastReplyLines,
  stopReportText,
} from './stop-reports';

const flush = () => new Promise<void>((settle) => setImmediate(settle));

function assistant(agentId: string, text: string): ChatEntry {
  return {
    kind: 'assistant',
    id: `${agentId}-${text.length}`,
    at: 0,
    agentId,
    text,
    streaming: false,
    raw: [],
  };
}

function user(text: string): ChatEntry {
  return {
    kind: 'user',
    id: `user-${text.length}`,
    at: 0,
    text,
    images: [],
    delivery: null,
    raw: [],
  };
}

function keyedReader<V>(values: Record<string, V>): KeyedSlotReader<V> {
  return {
    get: (key) => values[key],
    all: () => new Map(Object.entries(values)),
    on: () => ({ dispose: () => undefined }),
  };
}

const NOTE_LINE =
  'Load auri:managing-workers first. Then nudge the worker with run_command chat.sendTo, arg { sessionId: "row-w", text }, or ask the user with your own form.';

describe('lastReplyLines', () => {
  it.each([
    {
      given: 'no assistant entry',
      entries: [user('hello')],
      lines: [],
    },
    {
      given: 'blank and trailing white space',
      entries: [assistant(MAIN_AGENT_ID, 'a\n\nb  \n')],
      lines: ['a', 'b'],
    },
    {
      given: "a subagent's text after the main reply",
      entries: [
        assistant(MAIN_AGENT_ID, 'main one\nmain two'),
        assistant('agent-7', 'sub text'),
      ],
      lines: ['main one', 'main two'],
    },
    {
      given: 'eight lines with blank lines between',
      entries: [
        assistant(
          MAIN_AGENT_ID,
          ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8'].join('\n\n'),
        ),
      ],
      lines: ['l3', 'l4', 'l5', 'l6', 'l7', 'l8'],
    },
    {
      given: 'a line of 250 code points',
      entries: [assistant(MAIN_AGENT_ID, 'x'.repeat(250))],
      lines: [`${'x'.repeat(199)}…`],
    },
  ])('lastReplyLines_PicksTheMainReply: $given', ({ entries, lines }) => {
    expect(lastReplyLines(entries, 6)).toEqual(lines);
  });
});

describe('stopReportText', () => {
  it.each([
    {
      given: 'a finished turn with lines',
      how: 'idle' as const,
      flow: null,
      lines: ['Done.', 'Tests pass.'],
      text: `Worker "Docs audit" (row row-w, project wigley-agents) finished its turn.\nIts last reply ends:\n> Done.\n> Tests pass.\n${NOTE_LINE}`,
    },
    {
      given: 'an ended process with no lines',
      how: 'rested' as const,
      flow: null,
      lines: [],
      text: `Worker "Docs audit" (row row-w, project wigley-agents) its process ended.\nIts last reply holds no text.\n${NOTE_LINE}`,
    },
    {
      given: 'a worker with a flow',
      how: 'idle' as const,
      flow: { workflow: 'p:large', stage: 'planReady' },
      lines: ['Plan ready.'],
      text: `Worker "Docs audit" (row row-w, project wigley-agents) finished its turn.\nIts workflow is p:large at stage planReady.\nIts last reply ends:\n> Plan ready.\n${NOTE_LINE}`,
    },
  ])('stopReportText_HowAndLines: $given', ({ how, flow, lines, text }) => {
    expect(
      stopReportText({
        workerTitle: 'Docs audit',
        workerId: 'row-w',
        project: 'wigley-agents',
        how,
        flow,
        lines,
        hookLines: [NOTE_LINE],
      }),
    ).toBe(text);
  });
});

// A send, as [row id, text, the call that took it, its notice].
type SendCall = [string, string, 'into' | 'send', MessageNotice | undefined];

// The fake clock's reading.
const NOW = 1_700_000_000_000;

// The notice of the stop report's first send, made at `NOW`.
function stopNotice(summary: string): MessageNotice {
  return {
    id: `stop:row-w:${NOW}:0`,
    from: 'Docs audit',
    kind: 'stopped',
    summary,
  };
}

const IDLE_NOTICE = stopNotice('finished its turn');

interface FinishedRow {
  given: string;
  event: { sessionId: string; how: 'idle' | 'rested' };
  managerRunning?: boolean;
  held?: readonly HeldRound[];
  // The worker's presenter route is gone.
  noRoute?: true;
  flow?: Pick<SessionFlow, 'workflow' | 'stage'>;
  intoTurn?: 'joined' | 'not joined';
  sendRejects?: boolean;
  // The worker's running subagents and background tasks.
  background?: number;
  sends: SendCall[];
  log: string[];
}

const REPORT = stopReportText({
  workerTitle: 'Docs audit',
  workerId: 'row-w',
  project: 'wigley-agents',
  how: 'idle',
  flow: null,
  lines: ['Done.'],
  hookLines: [NOTE_LINE],
});

const UNROUTED_REPORT = stopReportText({
  workerTitle: 'Docs audit',
  workerId: 'row-w',
  project: 'wigley-agents',
  how: 'idle',
  flow: null,
  lines: ['Done.'],
  hookLines: [],
});

const FLOW_REPORT = stopReportText({
  workerTitle: 'Docs audit',
  workerId: 'row-w',
  project: 'wigley-agents',
  how: 'idle',
  flow: { workflow: 'p:large', stage: 'planReady' },
  lines: ['Done.'],
  hookLines: [NOTE_LINE],
});

const RESTED_REPORT = stopReportText({
  workerTitle: 'Docs audit',
  workerId: 'row-w',
  project: 'wigley-agents',
  how: 'rested',
  flow: null,
  lines: ['Done.'],
  hookLines: [NOTE_LINE],
});

const WORKER_IDLE = { sessionId: 'row-w', how: 'idle' } as const;

// A stop reports module over fakes the test can change between calls: the worker's running subagents and tasks, its
// entries, the stall minutes, and timers that run only when the test fires them.
function reportsFixture(
  options: {
    managerRunning?: boolean;
    held?: readonly HeldRound[];
    noRoute?: true;
    flow?: Pick<SessionFlow, 'workflow' | 'stage'>;
    intoTurn?: 'joined' | 'not joined';
    sendRejects?: boolean;
  } = {},
) {
  const sends: SendCall[] = [];
  const log: string[] = [];
  const titles: Record<string, string> = {
    'row-m': 'Boss',
    'row-w': 'Docs audit',
  };
  const fake = {
    background: 0,
    entries: [assistant(MAIN_AGENT_ID, 'Done.')] as ChatEntry[],
    stallMinutes: 30,
    // Each set timer not yet cleared or fired, by handle.
    timers: new Map<number, { run: () => void; ms: number }>(),
  };
  let nextHandle = 1;
  const reports = createStopReports({
    state: () => ({
      managers: { 'row-m': { answersForms: false, workerRules: '' } },
      workers: { 'row-w': 'row-m' },
    }),
    chat: {
      sendIntoTurn: async (sessionId, message) => {
        sends.push([sessionId, message.text, 'into', message.notice]);
        return options.intoTurn !== 'not joined';
      },
      send: async (sessionId, message) => {
        sends.push([sessionId, message.text, 'send', message.notice]);
        if (options.sendRejects === true) {
          throw new Error('gone');
        }
      },
    },
    chatSessions: {
      get: (key) => {
        if (key === 'row-m') {
          return {
            running: options.managerRunning ?? true,
          } as ChatSessionInfo;
        }
        return key === 'row-w'
          ? ({ running: true, background: fake.background } as ChatSessionInfo)
          : undefined;
      },
      all: () => new Map(),
      on: () => ({ dispose: () => undefined }),
    },
    entries: {
      get: (key) => (key === 'row-w' ? fake.entries : []),
      on: () => ({ dispose: () => undefined }),
    },
    held: keyedReader(
      options.held === undefined ? {} : { 'row-w': options.held },
    ),
    flows: keyedReader(
      options.flow === undefined
        ? {}
        : { 'row-w': options.flow as SessionFlow },
    ),
    sessions: {
      closeRefusal: () => null,
      project: () => 'wigley-agents',
      presenterOf: () =>
        options.noRoute === true
          ? null
          : {
              presentIn: 'row-m',
              reviews: true,
              hooks: createManagerHooks({ answersForms: () => false }),
            },
    },
    title: (rowId) => titles[rowId] ?? rowId,
    now: () => NOW,
    timers: {
      set: (run, ms) => {
        const handle = nextHandle++;
        fake.timers.set(handle, { run, ms });
        return handle;
      },
      clear: (handle) => {
        fake.timers.delete(handle);
      },
    },
    stallMinutes: () => fake.stallMinutes,
    log: (line) => log.push(line),
  });
  // Runs every pending timer once, as if its time came.
  const fireTimers = (): void => {
    const pending = [...fake.timers];
    fake.timers.clear();
    for (const [, timer] of pending) {
      timer.run();
    }
  };
  return { reports, sends, log, fake, fireTimers };
}

const HELD_LINE =
  'stop report held: Docs audit waits on 2 subagents or background tasks of its own';

const NOTHING_NEW_LINE =
  'stop report skipped: Docs audit wrote nothing new since its last report';

describe('createStopReports', () => {
  it.each<FinishedRow>([
    {
      given: 'a row that is no worker',
      event: { sessionId: 'row-x', how: 'idle' },
      sends: [],
      log: [],
    },
    {
      given: 'a manager not running',
      event: WORKER_IDLE,
      managerRunning: false,
      sends: [],
      log: ['stop report skipped: Boss is not running'],
    },
    {
      given: 'a round held for review',
      event: WORKER_IDLE,
      held: [
        {
          roundId: 'round-1',
          presentIn: 'row-m',
          stop: 'before-user' as const,
        },
      ],
      sends: [],
      log: ['stop report skipped: Docs audit owns an open form'],
    },
    {
      given: 'the turn joined',
      event: WORKER_IDLE,
      sends: [['row-m', REPORT, 'into', IDLE_NOTICE]],
      log: ['stop report: Docs audit → Boss'],
    },
    {
      given: 'a send that rejects',
      event: WORKER_IDLE,
      intoTurn: 'not joined',
      sendRejects: true,
      sends: [
        ['row-m', REPORT, 'into', IDLE_NOTICE],
        ['row-m', REPORT, 'send', IDLE_NOTICE],
      ],
      log: [
        'stop report: Docs audit → Boss',
        'stop report not sent to Boss: gone',
      ],
    },
    {
      given: 'an ended process',
      event: { sessionId: 'row-w', how: 'rested' },
      sends: [
        ['row-m', RESTED_REPORT, 'into', stopNotice('its process ended')],
      ],
      log: ['stop report: Docs audit → Boss'],
    },
    {
      given: 'an ended process while its own work ran',
      event: { sessionId: 'row-w', how: 'rested' },
      background: 2,
      sends: [
        ['row-m', RESTED_REPORT, 'into', stopNotice('its process ended')],
      ],
      log: ['stop report: Docs audit → Boss'],
    },
    {
      given: 'a finished turn while its own work runs',
      event: WORKER_IDLE,
      background: 2,
      sends: [],
      log: [HELD_LINE],
    },
    {
      given: 'a worker with a flow',
      event: WORKER_IDLE,
      flow: { workflow: 'p:large', stage: 'planReady' },
      sends: [['row-m', FLOW_REPORT, 'into', IDLE_NOTICE]],
      log: ['stop report: Docs audit → Boss'],
    },
    {
      given: 'no presenter route',
      event: WORKER_IDLE,
      noRoute: true,
      sends: [['row-m', UNROUTED_REPORT, 'into', IDLE_NOTICE]],
      log: ['stop report: Docs audit → Boss'],
    },
  ])('finished_SkipsOrSends: $given', async (row) => {
    const { reports, sends, log, fake } = reportsFixture(row);
    fake.background = row.background ?? 0;

    reports.finished(row.event);
    await flush();

    expect({ sends, log }).toEqual({ sends: row.sends, log: row.log });
  });

  // Breaks if two reports in one millisecond share a notice id.
  it('finished_TwoInOneMillisecond_KeepTwoIds', async () => {
    const { reports, sends } = reportsFixture();

    reports.finished(WORKER_IDLE);
    reports.finished({ sessionId: 'row-w', how: 'rested' });
    await flush();

    expect(sends.map(([, , , notice]) => notice?.id)).toEqual([
      `stop:row-w:${NOW}:0`,
      `stop:row-w:${NOW}:1`,
    ]);
  });

  // Breaks if a worker's turn that wrote no new reply sends its manager the same report again.
  it.each([
    {
      given: 'no new reply',
      newReply: false,
      sent: 1,
      log: ['stop report: Docs audit → Boss', NOTHING_NEW_LINE],
    },
    {
      given: 'a new reply with the same text',
      newReply: true,
      sent: 2,
      log: ['stop report: Docs audit → Boss', 'stop report: Docs audit → Boss'],
    },
  ])('finished_Again_SendsOnlyANewReport: $given', async (row) => {
    const { reports, sends, log, fake } = reportsFixture();

    reports.finished(WORKER_IDLE);
    if (row.newReply) {
      fake.entries = [{ ...assistant(MAIN_AGENT_ID, 'Done.'), id: 'next' }];
    }
    reports.finished(WORKER_IDLE);
    await flush();

    expect({ sent: sends.length, log }).toEqual({
      sent: row.sent,
      log: row.log,
    });
  });

  // Breaks if a forgotten worker's next report is taken for a repeat.
  it('forget_ThenTheSameStop_SendsAgain', async () => {
    const { reports, sends } = reportsFixture();

    reports.finished(WORKER_IDLE);
    reports.forget('row-w');
    reports.finished(WORKER_IDLE);
    await flush();

    expect(sends.length).toBe(2);
  });

  // Breaks if a held turn end arms no stall timer, the wrong one, or one when the setting turns stall reports off.
  it.each([
    { given: 'the default 30 minutes', stallMinutes: 30, timers: [1_800_000] },
    { given: 'stall reports off', stallMinutes: 0, timers: [] },
  ])('finished_WhileItsOwnWorkRuns_ArmsTheStallTimer: $given', (row) => {
    const { reports, fake } = reportsFixture();
    fake.background = 2;
    fake.stallMinutes = row.stallMinutes;

    reports.finished(WORKER_IDLE);

    expect([...fake.timers.values()].map((timer) => timer.ms)).toEqual(
      row.timers,
    );
  });

  // Breaks if the stall time sends the wrong report, or one after the worker's next turn started or its process
  // ended.
  it.each([
    {
      given: 'the worker still waits',
      backgroundAtStallTime: 1,
      before: 'nothing',
      sends: [
        [
          'row-m',
          stopReportText({
            workerTitle: 'Docs audit',
            workerId: 'row-w',
            project: 'wigley-agents',
            how: 'stalled',
            stall: { minutes: 30, running: 1 },
            flow: null,
            lines: ['Done.'],
            hookLines: [NOTE_LINE],
          }),
          'into',
          stopNotice('waits past the stall time'),
        ],
      ] as SendCall[],
    },
    {
      given: 'its wait ended with no turn after it',
      backgroundAtStallTime: 0,
      before: 'nothing',
      sends: [['row-m', REPORT, 'into', IDLE_NOTICE]] as SendCall[],
    },
    {
      given: 'its next turn started',
      backgroundAtStallTime: 1,
      before: 'turn started',
      sends: [] as SendCall[],
    },
    {
      given: 'it was forgotten',
      backgroundAtStallTime: 1,
      before: 'forgotten',
      sends: [] as SendCall[],
    },
  ])('stallTime_SendsWhatTheWaitCameTo: $given', async (row) => {
    const { reports, sends, fake, fireTimers } = reportsFixture();
    fake.background = 2;
    reports.finished(WORKER_IDLE);
    if (row.before === 'turn started') {
      reports.turnStarted('row-w');
    }
    if (row.before === 'forgotten') {
      reports.forget('row-w');
    }
    fake.background = row.backgroundAtStallTime;

    fireTimers();
    await flush();

    expect(sends).toEqual(row.sends);
  });

  // Breaks if a turn end after a held one leaves the first wait's timer armed.
  it('finished_AfterAHeldEnd_ClearsItsStallTimer', () => {
    const { reports, fake } = reportsFixture();
    fake.background = 2;
    reports.finished(WORKER_IDLE);
    fake.background = 0;

    reports.finished(WORKER_IDLE);

    expect(fake.timers.size).toBe(0);
  });
});
