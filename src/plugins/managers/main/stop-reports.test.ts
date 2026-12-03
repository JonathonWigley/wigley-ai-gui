import { describe, expect, it } from 'vitest';
import {
  type ChatEntry,
  MAIN_AGENT_ID,
  type MessageNotice,
} from '../../../contracts/agent';
import type { KeyedSlotReader, ListSlotReader } from '../../../contracts/state';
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

function listReader<V>(lists: Record<string, readonly V[]>): ListSlotReader<V> {
  return {
    get: (key) => lists[key] ?? [],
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
          heading: 'Docs audit',
          handedOffTurn: null,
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
    const sends: SendCall[] = [];
    const log: string[] = [];
    const titles: Record<string, string> = {
      'row-m': 'Boss',
      'row-w': 'Docs audit',
    };
    const reports = createStopReports({
      state: () => ({
        managers: { 'row-m': { answersForms: false, workerRules: '' } },
        workers: { 'row-w': 'row-m' },
      }),
      chat: {
        sendIntoTurn: async (sessionId, message) => {
          sends.push([sessionId, message.text, 'into', message.notice]);
          return row.intoTurn !== 'not joined';
        },
        send: async (sessionId, message) => {
          sends.push([sessionId, message.text, 'send', message.notice]);
          if (row.sendRejects === true) {
            throw new Error('gone');
          }
        },
      },
      chatSessions: keyedReader({
        'row-m': { running: row.managerRunning ?? true } as ChatSessionInfo,
      }),
      entries: listReader({ 'row-w': [assistant(MAIN_AGENT_ID, 'Done.')] }),
      held: keyedReader(row.held === undefined ? {} : { 'row-w': row.held }),
      flows: keyedReader(
        row.flow === undefined ? {} : { 'row-w': row.flow as SessionFlow },
      ),
      sessions: {
        closeRefusal: () => null,
        project: () => 'wigley-agents',
        presenterOf: () =>
          row.noRoute === true
            ? null
            : {
                presentIn: 'row-m',
                reviews: true,
                hooks: createManagerHooks({ answersForms: () => false }),
              },
      },
      title: (rowId) => titles[rowId] ?? rowId,
      now: () => NOW,
      log: (line) => log.push(line),
    });

    reports.finished(row.event);
    await flush();

    expect({ sends, log }).toEqual({ sends: row.sends, log: row.log });
  });

  // Breaks if two reports in one millisecond share a notice id.
  it('finished_TwoInOneMillisecond_KeepTwoIds', async () => {
    const ids: string[] = [];
    const reports = createStopReports({
      state: () => ({
        managers: { 'row-m': { answersForms: false, workerRules: '' } },
        workers: { 'row-w': 'row-m' },
      }),
      chat: {
        sendIntoTurn: async (_sessionId, message) => {
          ids.push(message.notice?.id ?? '');
          return true;
        },
        send: async () => undefined,
      },
      chatSessions: keyedReader({
        'row-m': { running: true } as ChatSessionInfo,
      }),
      entries: listReader<ChatEntry>({}),
      held: keyedReader<readonly HeldRound[]>({}),
      flows: keyedReader<SessionFlow>({}),
      sessions: {
        closeRefusal: () => null,
        project: () => 'wigley-agents',
        presenterOf: () => null,
      },
      title: (rowId) => rowId,
      now: () => NOW,
      log: () => undefined,
    });

    reports.finished(WORKER_IDLE);
    reports.finished(WORKER_IDLE);
    await flush();

    expect(ids).toEqual([`stop:row-w:${NOW}:0`, `stop:row-w:${NOW}:1`]);
  });
});
