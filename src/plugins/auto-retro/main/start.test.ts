import { describe, expect, it, vi } from 'vitest';
import {
  type ChatEntry,
  MAIN_AGENT_ID,
  type ProcessActivity,
} from '../../../contracts/agent';
import type {
  FeatureKey,
  RetroContribution,
} from '../../../contracts/contributions';
import { coreAgentHarnessesSlot } from '../../../contracts/core-state';
import type { DemoMainStep } from '../../../contracts/demo';
import { readIfPresent } from '../../../contracts/files';
import type { RunMode } from '../../../contracts/plugin';
import type { SlotWriter } from '../../../contracts/state';
import { harnessInfo } from '../../../shared/agent-harness-registry.test-support';
import { createDemoStepRegistry } from '../../../shared/demo-step-registry';
import { createSlotStore } from '../../../shared/state/slot-store';
import {
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import {
  type ChatMainEvents,
  type ChatSessionInfo,
  chatEntriesSlot,
  chatMainKey,
  chatSessionSlot,
  type HistoryLoad,
  type LaunchRequest,
  type SessionCloseReason,
  type SessionOrigin,
} from '../../chat/contract';
import {
  contributionsMainKey,
  type FeatureReader,
  type Strategy,
} from '../../contributions/contract';
import { fakeStrategies } from '../../contributions/contract.test-support';
import { mailboxMainKey, type RowMail } from '../../mailbox/contract';
import {
  type ScheduledTaskView,
  type SchedulingState,
  schedulingStateSlot,
} from '../../scheduling/contract';
import {
  EMPTY_MANAGERS_STATE,
  type ManagersState,
  managersEveryRowSlot,
} from '../../managers/contract';
import {
  type SessionRow,
  sessionsMainKey,
  sessionsRowsSlot,
  type TitleSource,
} from '../../sessions/contract';
import { sessionRow } from '../../sessions/contract.test-support';
import { autoRetroStateSlot } from '../contract';
import { DEMO_QUEUED } from './demo-steps';
import { QUEUE_FILE } from './queue-file';
import type { RetroRequest } from './request-file';
import { DEFAULT_SETTLE_SECONDS, RESTORE_WAIT_MS } from './retro-done';
import type { RetroQueue } from './retro-queue';
import { retroReader } from './retro-reader';
import { RUNS_FILE } from './run-log';
import { autoRetroMainPart } from './start';

const QUEUE_PATH = `/data/auto-retro/${QUEUE_FILE}`;
const REQUESTS_PATH = '/data/auto-retro/requests';
const RUNS_PATH = `/data/auto-retro/${RUNS_FILE}`;
const SETTLE_MS = DEFAULT_SETTLE_SECONDS * 1000;
const RETRO_MARK = '\n\n[written by app:auto-retro]';

const settled = () => new Promise((settle) => setImmediate(settle));

type RetroStrategy = Strategy<RetroContribution>;

function retroStrategy(id: string, value: RetroContribution): RetroStrategy {
  return {
    id,
    label: id,
    source: {
      pluginName: id,
      pluginKey: `${id}@market`,
      version: '1.0.0',
      root: `/plugins/${id}`,
      harnessId: 'claude',
    },
    value,
  };
}

const WIGLEY = retroStrategy('wigley', {
  command: '/wigley:retro auto {sessions}',
  folder: '~/wigley-agents',
  on: ['close', 'clear'],
});

// The strategy that passes a request file and queues on every trigger.
const REQUESTING = retroStrategy('wigley', {
  command: '/wigley:retro auto {sessions} --request {request}',
  folder: '~/wigley-agents',
  on: ['close', 'clear', 'managerCompaction', 'asked'],
});

const ACME = retroStrategy('acme', {
  command: '/acme:retro {sessions}',
  folder: '~/retros',
  on: ['close'],
});

const SETTINGS = {
  strategy: '',
  layout: 'default',
  settleSeconds: DEFAULT_SETTLE_SECONDS,
  batchLeadMinutes: 60,
};

const notQueuedLines = (messages: string[]) =>
  messages.filter((message) => message.startsWith('retro not queued:'));

const heldLines = (messages: string[]) =>
  messages.filter((message) => message.startsWith('retro batch held:'));

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// The local `HH:MM` the harness clock, which starts at 0, reads `ms` later, so a schedule holds in any timezone.
function timeOfDayAt(ms: number): string {
  const at = new Date(ms);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

// A daily task named `Retro daily` at `time` whose prompt is `prompt`.
function retroTask(
  time: string,
  fields: { paused?: boolean; prompt?: string; id?: string } = {},
): ScheduledTaskView {
  return {
    task: {
      id: fields.id ?? 'a1b2c3d4',
      name: 'Retro daily',
      target: { projectDir: '/home/me/wigley-agents' },
      profile: 'work',
      prompt: fields.prompt ?? '/wigley:retro',
      schedule: { kind: 'daily', time },
      controls: {},
      paused: fields.paused ?? false,
      attended: false,
      updatedAt: 0,
    },
    nextRun: null,
    history: [],
  };
}

function schedulingState(tasks: ScheduledTaskView[]): SchedulingState {
  return {
    tasks,
    fileError: null,
    fires: true,
    loginStart: null,
    runRows: [],
    unviewedRows: [],
  };
}

// The due batch's scheduled retro runs 30 minutes after the start, so its batch time has passed then, and the batch
// last served the occurrence one day before.
const DUE_TIME = timeOfDayAt(30 * MINUTE);
const DUE_SERVED = 30 * MINUTE - DAY;

// The text of a `queue.json` holding no retro, its batch served up to `served`.
function servedQueueText(served: number): string {
  const queue: RetroQueue = {
    queued: [],
    running: null,
    launched: [],
    served: new Date(served).toISOString(),
  };
  return JSON.stringify(queue);
}

function rowOf(sessionId: string, hostSessionId: string): SessionRow {
  return sessionRow(sessionId, {
    label: sessionId,
    project: 'wigley-agents',
    projectDir: '/home/me/wigley-agents',
    hostSessionId,
  });
}

function closedEvent(
  hostSessionId: string,
  reason: SessionCloseReason = 'user',
): ChatMainEvents['sessionClosed'] {
  return {
    sessionId: `row-${hostSessionId}`,
    hostSessionId,
    projectDir: '/home/me/project',
    profile: 'work',
    titles: { user: 'Fix login', agent: null, firstMessage: 'hi' },
    sent: true,
    headless: false,
    reason,
  };
}

function clearedEvent(
  oldHost: string,
  newHost: string,
  sent: boolean,
): ChatMainEvents['sessionCleared'] {
  return {
    sessionId: `row-${newHost}`,
    oldHostSessionId: oldHost,
    newHostSessionId: newHost,
    projectDir: '/home/me/project',
    profile: 'work',
    titles: { user: 'Fix login', agent: null, firstMessage: 'hi' },
    sent,
  };
}

const CARRIED_AT = 3000;

function carriedEvent(
  sessionId: string,
  fromHostSessionId: string,
  toHostSessionId: string,
): ChatMainEvents['conversationCarried'] {
  return {
    sessionId,
    fromHostSessionId,
    toHostSessionId,
    projectDir: '/home/me/project',
    profile: 'work',
    titles: { user: 'Fix login', agent: null, firstMessage: 'hi' },
    sent: true,
    at: CARRIED_AT,
  };
}

function sessionInfo(
  sessionId: string,
  activity: ProcessActivity,
): ChatSessionInfo {
  return {
    sessionId,
    projectDir: '/home/me/wigley-agents',
    harness: 'fake',
    profile: 'work',
    activity,
    background: 0,
    activeTime: { totalMs: 0, since: null },
    running: true,
    pid: null,
    compaction: null,
    repo: 'wigley-agents',
    branch: 'main',
    worktrees: [],
    headless: false,
    userStopped: false,
    endedTurn: false,
    blocked: null,
    chatOnly: false,
    replaying: false,
  };
}

// A row resting with no process: not attached yet, or its process exited.
function restingInfo(sessionId: string): ChatSessionInfo {
  return { ...sessionInfo(sessionId, 'idle'), running: false };
}

function processEndedEvent(
  sessionId: string,
  hostSessionId: string,
): ChatMainEvents['processEnded'] {
  return { sessionId, hostSessionId, reason: 'clean', code: 0, error: null };
}

const USER_ENTRY: ChatEntry = {
  kind: 'user',
  id: 'history-user',
  at: 1000,
  text: '/wigley:retro auto h1',
  images: [],
  delivery: null,
  raw: [],
};

// A restored retro row's history once its retro ran.
const RETRO_HISTORY: readonly ChatEntry[] = [
  USER_ENTRY,
  {
    kind: 'assistant',
    id: 'history-assistant',
    at: 2000,
    agentId: MAIN_AGENT_ID,
    text: 'Retro written.',
    streaming: false,
    raw: [],
  },
];

// The part on the harness, over a chat whose `launch` answers through
// `answerLaunch` (by default: row `retro-<n>` with host `retro-host-<n>` set in
// `sessions.rows`, then that row id) and records each launch and close, and a
// sessions that records each title set, and a contributions that serves `strategies` (by default the wigley strategy
// alone), holds each registered reader in `features` and tells `onChanged` listeners on `setStrategies`. Every fake
// lives across a restart. `enterDemoStep` enters the registered `auto-retro.section` step, its demo session `row-demo`.
// Chat's `loadHistory` puts the row's `histories` entries ahead of its `chat.entries` and resolves `read`; while
// `holdsHistory` is true each read waits for `settleHistory`, which settles the row's oldest held read: it writes and
// resolves `read`, or rejects with its error, as chat holds a row that cannot read yet until its cause clears (a
// harness wait, a missing profile, a refused host list); while `resolvesWith` is set a read writes nothing and
// resolves it, as chat does for a row it can never read (`unreadable`) or no longer holds (`gone`).
// `holdRestore` keeps the next start's `chat.restored()` pending. Chat's `profileOf` reads `profiles`. The mailbox's
// `messagesOf` records each call in `messageReads` and answers through `answerMessages` (by default none).
// `managers` writes `managers.everyRow`, set to `options.managers` before the start, and `agentHarnesses` writes
// `core.agentHarnesses`. `setTasks` writes `scheduling.state`'s tasks, `options.tasks` before the start; left out, no
// `scheduling.state` is published.
function startPart(
  options: {
    runMode?: RunMode;
    settings?: typeof SETTINGS;
    strategies?: RetroStrategy[];
    managers?: ManagersState;
    tasks?: ScheduledTaskView[];
  } = {},
) {
  const launches: LaunchRequest[] = [];
  const closes: [string, SessionCloseReason][] = [];
  const titles: [string, TitleSource, string | null][] = [];
  const features = new Map<FeatureKey, FeatureReader<unknown>>();
  const strategyListeners = new Set<
    (strategies: readonly Strategy<unknown>[]) => void
  >();
  const settings = options.settings ?? SETTINGS;
  let strategies = options.strategies ?? [WIGLEY];
  let restored: Promise<void> = Promise.resolve();
  const histories = new Map<string, readonly ChatEntry[]>();
  const heldHistories = new Map<string, ((error: Error | null) => void)[]>();
  const demoSteps = createDemoStepRegistry<DemoMainStep>();
  const state = createSlotStore(() => undefined);
  const agentHarnesses = state.publish(coreAgentHarnessesSlot);
  agentHarnesses.set(
    'claude',
    harnessInfo({
      profiles: [{ name: 'work', configDir: '~/.claude-work' }],
    }),
  );
  const managers = state.publish(managersEveryRowSlot);
  managers.set(options.managers ?? EMPTY_MANAGERS_STATE);
  let schedulingWriter: SlotWriter<SchedulingState> | null = null;
  const setTasks = (tasks: ScheduledTaskView[]) => {
    schedulingWriter ??= state.publish(schedulingStateSlot);
    schedulingWriter.set(schedulingState(tasks));
  };
  if (options.tasks !== undefined) {
    setTasks(options.tasks);
  }
  const profiles = new Map<string, string>();
  const messageReads: [string, number][] = [];
  const harness = startMainPart(autoRetroMainPart, {
    settings,
    state,
    services: {
      runMode: options.runMode ?? 'live',
      homeDir: '/home/me',
      demoSteps,
    },
    dependencies: [
      fakeDependency(chatMainKey, () => ({
        launch(request: LaunchRequest): Promise<string> {
          launches.push(request);
          return part.answerLaunch(request);
        },
        close(sessionId: string, reason: SessionCloseReason) {
          closes.push([sessionId, reason]);
          return Promise.resolve();
        },
        restored: () => restored,
        loadHistory: (sessionId: string): Promise<HistoryLoad> =>
          part.loadHistory(sessionId),
        profileOf: (sessionId: string) => profiles.get(sessionId) ?? null,
      })),
      fakeDependency(mailboxMainKey, () => ({
        messagesOf(
          rowId: string,
          untilMs: number,
        ): Promise<readonly RowMail[]> {
          messageReads.push([rowId, untilMs]);
          return part.answerMessages(rowId, untilMs);
        },
      })),
      fakeDependency(sessionsMainKey, () => ({
        setTitle(sessionId: string, source: TitleSource, title: string | null) {
          titles.push([sessionId, source, title]);
        },
      })),
      fakeDependency(contributionsMainKey, () => ({
        registerFeature(key: FeatureKey, reader: FeatureReader<unknown>) {
          features.set(key, reader);
          return {
            dispose() {
              features.delete(key);
            },
          };
        },
        strategies: fakeStrategies(() => strategies),
        onChanged(
          _key: FeatureKey,
          listener: (strategies: readonly Strategy<unknown>[]) => void,
        ) {
          strategyListeners.add(listener);
          return {
            dispose() {
              strategyListeners.delete(listener);
            },
          };
        },
        ready: Promise.resolve(),
      })),
    ],
  });
  const rows = harness.state.publish(sessionsRowsSlot);
  const sessions = harness.state.publish(chatSessionSlot);
  const entries = harness.state.publish(chatEntriesSlot);
  const readHistory = (sessionId: string) =>
    entries.replace(sessionId, [
      ...(histories.get(sessionId) ?? []),
      ...entries.get(sessionId),
    ]);
  const part = {
    harness,
    launches,
    closes,
    titles,
    managers,
    agentHarnesses,
    setTasks,
    profiles,
    messageReads,
    answerMessages: (
      _rowId: string,
      _untilMs: number,
    ): Promise<readonly RowMail[]> => Promise.resolve([]),
    async requestFile(hostId: string): Promise<RetroRequest | null> {
      const text = await readIfPresent(
        harness.files,
        `${REQUESTS_PATH}/${hostId}.json`,
      );
      return text === null ? null : (JSON.parse(text) as RetroRequest);
    },
    async requestFiles(): Promise<string[]> {
      const requestFiles = await harness.files.list(REQUESTS_PATH);
      return requestFiles.map((entry) => entry.path).toSorted();
    },
    rows,
    sessions,
    entries,
    histories,
    holdsHistory: false,
    resolvesWith: null as HistoryLoad | null,
    loadHistory(sessionId: string): Promise<HistoryLoad> {
      if (part.resolvesWith !== null) {
        return Promise.resolve(part.resolvesWith);
      }
      if (!part.holdsHistory) {
        readHistory(sessionId);
        return Promise.resolve({ kind: 'read' });
      }
      return new Promise((resolve, reject) => {
        const held = heldHistories.get(sessionId) ?? [];
        heldHistories.set(sessionId, held);
        held.push((error) => {
          if (error !== null) {
            reject(error);
            return;
          }
          readHistory(sessionId);
          resolve({ kind: 'read' });
        });
      });
    },
    settleHistory(sessionId: string, error: Error | null = null) {
      const settle = heldHistories.get(sessionId)?.shift();
      settle?.(error);
    },
    holdRestore() {
      restored = new Promise(() => undefined);
    },
    features,
    setStrategies(next: RetroStrategy[]) {
      strategies = next;
      for (const listener of strategyListeners) {
        listener(next);
      }
    },
    answerLaunch: (_request: LaunchRequest): Promise<string> => {
      const n = launches.length;
      rows.set(`retro-${n}`, rowOf(`retro-${n}`, `retro-host-${n}`));
      return Promise.resolve(`retro-${n}`);
    },
    state: () => harness.state.read(autoRetroStateSlot, 'test').get(),
    messages: () => harness.logs.map((line) => line.message),
    texts: () =>
      launches.map((request) => request.message.text.replace(RETRO_MARK, '')),
    async queueFile(): Promise<RetroQueue | null> {
      const text = await readIfPresent(harness.files, QUEUE_PATH);
      return text === null ? null : (JSON.parse(text) as RetroQueue);
    },
    async close(host: string, reason: SessionCloseReason = 'user') {
      harness.emit('chat.sessionClosed', closedEvent(host, reason));
      await settled();
    },
    async clear(oldHost: string, newHost: string, sent: boolean) {
      harness.emit('chat.sessionCleared', clearedEvent(oldHost, newHost, sent));
      await settled();
    },
    enterDemoStep() {
      const step = demoSteps
        .list()
        .find(({ id }) => id === 'auto-retro.section');
      if (step === undefined) {
        throw new Error('auto-retro registered no auto-retro.section step');
      }
      return step.enter({
        scratchDir: '/scratch',
        launchSession: async () => 'row-demo',
        processEvents: () => {
          throw new Error('no process events');
        },
      });
    },
    // Starts the launched row's first turn and reads it done.
    async startedThenIdle(sessionId: string) {
      harness.emit('chat.turnStarted', { sessionId });
      await settled();
      sessions.set(sessionId, sessionInfo(sessionId, 'idle'));
    },
  };
  return part;
}

// The part restarted over `queueText` as `queue.json`, by default unreadable, and none of whose rows the queue knows,
// with a restored row `retro-9` (host `retro-host-9`) whose first message is `firstMessage` and whose history is
// `history`.
async function restartWithQueueLost(
  firstMessage: string,
  history: readonly ChatEntry[] = RETRO_HISTORY,
  queueText = '{',
) {
  const part = startPart();
  await settled();
  await part.harness.files.write(QUEUE_PATH, queueText);
  part.histories.set('retro-9', history);
  part.rows.set(
    'retro-9',
    sessionRow('retro-9', {
      hostSessionId: 'retro-host-9',
      titles: { user: null, agent: null, firstMessage },
    }),
  );
  await part.harness.restart();
  await settled();
  return part;
}

// The part restarted over an unreadable `queue.json`, then row `retro-9` (host
// `retro-host-9`, history `RETRO_HISTORY`) opened as chat's restore opens one: the row joins with no
// titles, takes `firstMessage`, and `sessionOpened` fires with `origin`.
async function restartThenReopenWithQueueLost(
  firstMessage: string,
  origin: SessionOrigin = 'restored',
  options: Parameters<typeof startPart>[0] = {},
) {
  const part = startPart(options);
  await settled();
  await part.harness.files.write(QUEUE_PATH, '{');
  part.histories.set('retro-9', RETRO_HISTORY);
  await part.harness.restart();
  await settled();
  const row = sessionRow('retro-9', { hostSessionId: 'retro-host-9' });
  part.rows.set('retro-9', row);
  part.rows.set('retro-9', {
    ...row,
    titles: { user: null, agent: null, firstMessage },
  });
  part.harness.emit('chat.sessionOpened', {
    sessionId: 'retro-9',
    profileDir: '~/.claude-work',
    hostSessionId: 'retro-host-9',
    projectDir: '/home/me/wigley-agents',
    profile: 'work',
    origin,
  });
  await settled();
  return part;
}

// `part` restarted over a `queue.json` holding no retro, its batch served up to `served`.
async function seedServed(part: ReturnType<typeof startPart>, served: number) {
  await settled();
  await part.harness.files.write(QUEUE_PATH, servedQueueText(served));
  await part.harness.restart();
  await settled();
}

// Publishes an active daily task at `DUE_TIME` for the wigley and the acme command once the first retro queues: a due
// batch with nothing queued marks its occurrence served at once, so the batch turns due with a retro queued.
function publishDueOnFirstQueued(part: ReturnType<typeof startPart>) {
  const watch = part.harness.state
    .read(autoRetroStateSlot, 'test')
    .on((state) => {
      if (state === undefined || state.queued === 0) {
        return;
      }
      watch.dispose();
      part.setTasks([
        retroTask(DUE_TIME),
        retroTask(DUE_TIME, { prompt: '/acme:retro', id: 'b1b2c3d4' }),
      ]);
    });
}

// `part` with a due batch, served up to `DUE_SERVED`: every retro queued launches as it would at its batch time.
async function withDueBatch(part: ReturnType<typeof startPart>) {
  await seedServed(part, DUE_SERVED);
  publishDueOnFirstQueued(part);
  return part;
}

// `part` a day on, past the next occurrence's batch time: a retro queued after the due batch launched runs now.
async function nextBatch(part: ReturnType<typeof startPart>) {
  part.harness.advance(DAY);
  await settled();
}

describe('autoRetroMainPart', () => {
  it('sessionClosed_UserClose_LaunchesUnattendedAndTitlesTheRow', async () => {
    const part = await withDueBatch(startPart());

    await part.close('h1');

    expect(part.launches).toEqual([
      {
        projectDir: '/home/me/wigley-agents',
        profile: 'work',
        message: {
          text: '/wigley:retro auto h1\n\n[written by app:auto-retro]',
          images: [],
        },
        unattended: true,
      },
    ]);
    expect(part.titles).toEqual([['retro-1', 'user', 'Fix login']]);
    expect(part.state()).toEqual({ rows: ['retro-1'], queued: 0 });
    expect((await part.queueFile())?.launched).toEqual(['retro-host-1']);
    expect(part.messages()).toContain('launched retro retro-1 for h1');
  });

  // Breaks: a retro queued during the batch's run launched the same day, so a session is retro'd twice in one day.
  it('sessionClosed_SecondCloseDuringTheRun_WaitsForTheNextBatch', async () => {
    const part = await withDueBatch(startPart());
    let resolveFirst = (_rowId: string) => undefined as void;
    part.answerLaunch = () => {
      part.rows.set('retro-1', rowOf('retro-1', 'retro-host-1'));
      return new Promise((resolve) => {
        resolveFirst = resolve;
      });
    };

    await part.close('h1');
    await part.close('h2');

    expect(part.launches).toHaveLength(1);
    expect(part.state()?.queued).toBe(1);

    resolveFirst('retro-1');
    await settled();
    await part.close('retro-host-1', 'finished');

    expect(part.texts()).toEqual(['/wigley:retro auto h1']);
    expect(part.state()?.queued).toBe(1);

    await nextBatch(part);

    expect(part.texts()).toEqual([
      '/wigley:retro auto h1',
      '/wigley:retro auto h2',
    ]);
    expect((await part.queueFile())?.launched).not.toContain('retro-host-1');
  });

  it('doneRow_AfterTheSettle_ClosesFinished', async () => {
    const part = await withDueBatch(startPart());
    await part.close('h1');
    await part.close('h2');
    await part.startedThenIdle('retro-1');

    part.harness.advance(3000);
    part.sessions.set('retro-1', sessionInfo('retro-1', 'idle'));
    part.harness.advance(SETTLE_MS - 3000 - 1);

    expect(part.closes).toEqual([]);

    part.harness.advance(1);

    expect(part.closes).toEqual([['retro-1', 'finished']]);

    await part.close('retro-host-1', 'finished');
    await nextBatch(part);
    await part.startedThenIdle('retro-2');
    part.harness.advance(3000);
    part.sessions.set('retro-2', sessionInfo('retro-2', 'working'));
    part.sessions.set('retro-2', sessionInfo('retro-2', 'idle'));
    part.harness.advance(SETTLE_MS - 1);

    expect(part.closes).toHaveLength(1);

    part.harness.advance(1);

    expect(part.closes).toEqual([
      ['retro-1', 'finished'],
      ['retro-2', 'finished'],
    ]);
  });

  // `inSettle` closes the row after it reads done, inside the settle wait; else it closes while working. Each
  // close deletes the row's `chat.session` entry right after the emit, as chat does; `rowDropped` deletes its
  // sessions row instead, as chat's `endClosed` does for a session that is not running.
  it.each([
    { reason: 'user', inSettle: false, rowDropped: false, logsLostRetro: true },
    {
      reason: 'project-closed',
      inSettle: false,
      rowDropped: false,
      logsLostRetro: true,
    },
    {
      reason: 'finished',
      inSettle: false,
      rowDropped: false,
      logsLostRetro: false,
    },
    { reason: 'user', inSettle: true, rowDropped: false, logsLostRetro: false },
    { reason: 'user', inSettle: true, rowDropped: true, logsLostRetro: false },
  ] satisfies {
    reason: SessionCloseReason;
    inSettle: boolean;
    rowDropped: boolean;
    logsLostRetro: boolean;
  }[])(
    'logs the lost retro only when the running row closes before done ($reason, in settle: $inSettle, row dropped: $rowDropped) → logs: $logsLostRetro',
    async ({ reason, inSettle, rowDropped, logsLostRetro }) => {
      const part = await withDueBatch(startPart());
      await part.close('h1');
      await part.close('h2');
      if (inSettle) {
        await part.startedThenIdle('retro-1');
        part.harness.advance(SETTLE_MS - 1);
      } else {
        part.sessions.set('retro-1', sessionInfo('retro-1', 'working'));
      }

      part.harness.emit('chat.sessionClosed', {
        ...closedEvent('retro-host-1', reason),
        sessionId: 'retro-1',
      });
      if (rowDropped) {
        part.rows.delete('retro-1');
      } else {
        part.sessions.delete('retro-1');
      }
      await settled();

      const lostRetroLogs = part
        .messages()
        .filter((message) => message.includes('closed before done'));
      expect(lostRetroLogs).toEqual(
        logsLostRetro
          ? ['retro retro-1 closed before done; h1 not analyzed']
          : [],
      );
      await nextBatch(part);
      expect(part.texts()).toEqual([
        '/wigley:retro auto h1',
        '/wigley:retro auto h2',
      ]);
    },
  );

  it('restart_LaunchCutShort_LaunchesAgain', async () => {
    const part = await withDueBatch(startPart());
    part.answerLaunch = () => new Promise(() => undefined);
    await part.close('h1');

    part.answerLaunch = () => new Promise(() => undefined);
    await part.harness.restart();
    await settled();

    expect(part.texts()).toEqual([
      '/wigley:retro auto h1',
      '/wigley:retro auto h1',
    ]);
  });

  it('restart_RestoredRetroRow_IsClaimedAndClosingItQueuesNothing', async () => {
    const part = await withDueBatch(startPart());
    await part.close('h1');
    part.rows.delete('retro-1');
    part.rows.set('retro-9', rowOf('retro-9', 'retro-host-1'));
    part.histories.set('retro-9', RETRO_HISTORY);

    await part.harness.restart();
    await settled();

    expect(part.state()?.rows).toEqual(['retro-9']);

    part.harness.advance(RESTORE_WAIT_MS);
    await settled();

    expect(
      part.messages().some((message) => message.startsWith('dropped retro')),
    ).toBe(false);
    expect(part.state()?.rows).toEqual(['retro-9']);

    part.sessions.set('retro-9', sessionInfo('retro-9', 'idle'));
    part.harness.advance(SETTLE_MS);

    expect(part.closes).toEqual([['retro-9', 'finished']]);

    await part.close('retro-host-1');

    expect(part.launches).toHaveLength(1);
    expect(part.state()?.queued).toBe(0);
  });

  it('restart_RestoredRowWithAgentEntries_ClosesFinished', async () => {
    const part = await withDueBatch(startPart());
    await part.close('h1');
    part.rows.delete('retro-1');
    part.rows.set('retro-9', rowOf('retro-9', 'retro-host-1'));
    part.histories.set('retro-9', RETRO_HISTORY);
    part.sessions.set('retro-9', sessionInfo('retro-9', 'idle'));

    await part.harness.restart();
    await settled();
    part.harness.advance(SETTLE_MS - 1);

    expect(part.closes).toEqual([]);

    part.harness.advance(1);

    expect(part.closes).toEqual([['retro-9', 'finished']]);
  });

  // `reopened` opens the row after the start, titles after the row, as chat's restore does.
  it.each([
    { arrival: 'present at the start', join: restartWithQueueLost },
    { arrival: 'reopened by chat', join: restartThenReopenWithQueueLost },
  ])(
    'claims a restored retro row the queue lost and closes it once done ($arrival)',
    async ({ join }) => {
      const part = await join('/wigley:retro auto h1');

      expect(part.state()?.rows).toEqual(['retro-9']);

      part.sessions.set('retro-9', sessionInfo('retro-9', 'idle'));
      part.harness.advance(SETTLE_MS);

      expect(part.closes).toEqual([['retro-9', 'finished']]);

      part.harness.emit('chat.sessionClosed', {
        ...closedEvent('retro-host-9', 'user'),
        sessionId: 'retro-9',
        titles: {
          user: null,
          agent: null,
          firstMessage: '/wigley:retro auto h1',
        },
      });
      await settled();

      expect(part.launches).toEqual([]);
    },
  );

  // Breaks if a row is claimed by its first message alone, when a resumed or
  // hand-started retro would be closed as finished.
  it.each([
    {
      row: 'a restored row that is not a retro',
      join: async () => restartWithQueueLost('hi'),
    },
    {
      row: 'a resumed retro row',
      join: async () =>
        restartThenReopenWithQueueLost('/wigley:retro auto h1', 'resumed'),
    },
    {
      row: 'a retro row added after start',
      join: async () => {
        const part = startPart();
        await settled();
        part.rows.set(
          'retro-9',
          sessionRow('retro-9', {
            hostSessionId: 'retro-host-9',
            titles: {
              user: null,
              agent: null,
              firstMessage: '/wigley:retro auto h1',
            },
          }),
        );
        await settled();
        return part;
      },
    },
  ])('leaves $row unclaimed', async ({ join }) => {
    const part = await join();

    expect(part.state()?.rows).toEqual([]);
  });

  it('closes two claimed rows that settle together', async () => {
    const part = await restartWithQueueLost(
      '/wigley:retro auto h1',
      RETRO_HISTORY,
      servedQueueText(DUE_SERVED),
    );
    publishDueOnFirstQueued(part);
    part.sessions.set('retro-9', sessionInfo('retro-9', 'idle'));
    await part.close('h1');
    await part.startedThenIdle('retro-1');

    part.harness.advance(SETTLE_MS);

    expect(part.closes.toSorted(([a], [b]) => a.localeCompare(b))).toEqual([
      ['retro-1', 'finished'],
      ['retro-9', 'finished'],
    ]);
  });

  it('keeps one claimed row settling when another reads not done', async () => {
    const part = await restartWithQueueLost(
      '/wigley:retro auto h1',
      RETRO_HISTORY,
      servedQueueText(DUE_SERVED),
    );
    publishDueOnFirstQueued(part);
    part.sessions.set('retro-9', sessionInfo('retro-9', 'idle'));
    await part.close('h1');
    await part.startedThenIdle('retro-1');

    part.sessions.set('retro-1', sessionInfo('retro-1', 'working'));
    part.harness.advance(SETTLE_MS);

    expect(part.closes).toEqual([['retro-9', 'finished']]);
  });

  it('restart_RunningRowNeverRestored_IsDroppedAfter30s', async () => {
    const part = await withDueBatch(startPart());
    await part.close('h1');
    await part.close('h2');
    part.rows.delete('retro-1');

    await part.harness.restart();
    await settled();
    part.harness.advance(RESTORE_WAIT_MS - 1);
    await settled();

    expect(part.launches).toHaveLength(1);

    part.harness.advance(1);
    await settled();

    expect(part.messages()).toContain(
      'dropped retro retro-host-1: its row did not come back',
    );
    await nextBatch(part);
    expect(part.texts()).toEqual([
      '/wigley:retro auto h1',
      '/wigley:retro auto h2',
    ]);
  });

  // Breaks: a row whose process ended before its first turn read busy forever, holding the queue.
  it('processEnded_BeforeFirstTurn_ClosesStartFailedAndLaunchesTheNext', async () => {
    const part = await withDueBatch(startPart());
    await part.close('h1');
    await part.close('h2');
    part.sessions.set('retro-1', restingInfo('retro-1'));

    part.harness.emit(
      'chat.processEnded',
      processEndedEvent('retro-1', 'retro-host-1'),
    );
    await settled();
    part.harness.advance(SETTLE_MS);

    expect(part.closes).toEqual([['retro-1', 'start-failed']]);

    part.harness.emit('chat.sessionClosed', {
      ...closedEvent('retro-host-1', 'start-failed'),
      sessionId: 'retro-1',
    });
    await settled();

    expect(part.messages()).toEqual(
      expect.arrayContaining([
        'retro retro-1 ended before its first turn; closing it',
        'retro retro-1 closed before done; h1 not analyzed',
      ]),
    );
    await nextBatch(part);
    expect(part.texts()).toEqual([
      '/wigley:retro auto h1',
      '/wigley:retro auto h2',
    ]);
  });

  // Breaks: the exit recorded only once the row joined, so an exit before the launch resolved was lost.
  it('processEnded_BeforeTheLaunchResolves_StillClosesTheRow', async () => {
    const part = await withDueBatch(startPart());
    part.answerLaunch = () => {
      part.rows.set('retro-1', rowOf('retro-1', 'retro-host-1'));
      part.sessions.set('retro-1', restingInfo('retro-1'));
      part.harness.emit(
        'chat.processEnded',
        processEndedEvent('retro-1', 'retro-host-1'),
      );
      return Promise.resolve('retro-1');
    };
    await part.close('h1');

    part.harness.advance(SETTLE_MS);

    expect(part.closes).toEqual([['retro-1', 'start-failed']]);
  });

  // Breaks: an older host's exit after a `/clear` read as the row's own.
  it('processEnded_OfTheOldHostAfterAClear_IsIgnored', async () => {
    const part = await withDueBatch(startPart());
    await part.close('h1');
    part.rows.set('retro-1', rowOf('retro-1', 'retro-host-1-cleared'));
    part.sessions.set('retro-1', sessionInfo('retro-1', 'idle'));

    part.harness.emit(
      'chat.processEnded',
      processEndedEvent('retro-1', 'retro-host-1'),
    );
    await settled();
    part.harness.advance(SETTLE_MS);

    expect(part.closes).toEqual([]);
  });

  // Breaks: a launched row resting before its process attaches read lost.
  it('launchedRow_NotYetAttached_IsNotClosed', async () => {
    const part = await withDueBatch(startPart());
    await part.close('h1');

    part.sessions.set('retro-1', restingInfo('retro-1'));
    part.harness.advance(SETTLE_MS);

    expect(part.closes).toEqual([]);
  });

  // Breaks: a restored row read as started at the claim, closing a retro that never ran as finished.
  it('restart_RestoredRowWithNoAgentEntry_ClosesStartFailed', async () => {
    const part = await restartWithQueueLost('/wigley:retro auto h1', [
      USER_ENTRY,
    ]);

    part.sessions.set('retro-9', restingInfo('retro-9'));
    part.harness.advance(SETTLE_MS);

    expect(part.closes).toEqual([['retro-9', 'start-failed']]);
    expect(part.messages()).toContain(
      'retro retro-9 ended before its first turn; closing it',
    );
  });

  // The part restarted with row `retro-9` (host `retro-host-9`) present, opening with the retro command, its history
  // `RETRO_HISTORY` held until `settleHistory`.
  async function restartWithHistoryHeld() {
    const part = startPart();
    await settled();
    part.histories.set('retro-9', RETRO_HISTORY);
    part.rows.set(
      'retro-9',
      sessionRow('retro-9', {
        hostSessionId: 'retro-host-9',
        titles: {
          user: null,
          agent: null,
          firstMessage: '/wigley:retro auto h1',
        },
      }),
    );
    part.holdsHistory = true;
    return part;
  }

  // Breaks: the entries read at the claim, before the history load wrote them.
  it('restart_RestoredRowEntriesArriveWithTheHistory_ClosesFinished', async () => {
    const part = await restartWithHistoryHeld();
    await part.harness.restart();
    await settled();
    part.sessions.set('retro-9', restingInfo('retro-9'));

    part.harness.advance(SETTLE_MS);

    expect(part.closes).toEqual([]);

    part.settleHistory('retro-9');
    await settled();
    part.harness.advance(SETTLE_MS);

    expect(part.closes).toEqual([['retro-9', 'finished']]);
  });

  // Breaks: a restored row whose process ended before its history was read reading lost, closing it start-failed.
  it('restart_ProcessEndedWhileHistoryIsUnread_ClosesFinishedOnceRead', async () => {
    const part = await restartWithHistoryHeld();
    await part.harness.restart();
    await settled();
    part.sessions.set('retro-9', restingInfo('retro-9'));
    part.harness.emit(
      'chat.processEnded',
      processEndedEvent('retro-9', 'retro-host-9'),
    );
    await settled();

    part.harness.advance(SETTLE_MS);

    expect(part.closes).toEqual([]);

    part.settleHistory('retro-9');
    await settled();
    part.harness.advance(SETTLE_MS);

    expect(part.closes).toEqual([['retro-9', 'finished']]);
  });

  // The part with retro `retro-1` (host `retro-host-1`) running for h1 and h2 queued, before a restart.
  async function runningRetroBeforeRestart() {
    const part = await withDueBatch(startPart());
    await part.close('h1');
    await part.close('h2');
    return part;
  }

  const RUNS_ELSEWHERE: HistoryLoad = {
    kind: 'unreadable',
    reason: 'its process runs in another app version',
  };

  // Breaks: a running retro whose history chat can never read holding the queue forever, or closed under a guess; a
  // running retro whose host listing failed (transient: chat keeps waiting) dropped, so the next retro launches beside
  // it; a row chat can never read, or no longer holds, closed; a stale claim's load acting on the row claimed again.
  // `start` builds the part before the restart, `act` runs after it; every row's history load leaves it unclosed.
  it.each([
    {
      given: 'a running row chat can never read',
      start: async () => {
        const part = await runningRetroBeforeRestart();
        part.resolvesWith = RUNS_ELSEWHERE;
        return part;
      },
      act: (part: ReturnType<typeof startPart>) =>
        part.sessions.set('retro-1', restingInfo('retro-1')),
      historyLogs: [
        'dropped retro retro-host-1: its history cannot be read (its process runs in another app version); row retro-1 left open',
      ],
      texts: ['/wigley:retro auto h1', '/wigley:retro auto h2'],
    },
    {
      given: 'a running row whose host listing failed',
      start: async () => {
        const part = await runningRetroBeforeRestart();
        part.holdsHistory = true;
        return part;
      },
      act: (part: ReturnType<typeof startPart>) =>
        part.sessions.set('retro-1', restingInfo('retro-1')),
      historyLogs: [],
      texts: ['/wigley:retro auto h1'],
    },
    {
      given: 'a row that is not running and chat can never read',
      start: async () => {
        const part = await restartWithHistoryHeld();
        part.holdsHistory = false;
        part.resolvesWith = RUNS_ELSEWHERE;
        return part;
      },
      act: (part: ReturnType<typeof startPart>) =>
        part.sessions.set('retro-9', restingInfo('retro-9')),
      historyLogs: [
        'retro retro-9 left open: its history cannot be read (its process runs in another app version)',
      ],
      texts: [],
    },
    {
      given: 'a row chat no longer holds',
      start: async () => {
        const part = await restartWithHistoryHeld();
        part.holdsHistory = false;
        part.resolvesWith = { kind: 'gone' };
        return part;
      },
      act: (part: ReturnType<typeof startPart>) =>
        part.sessions.set('retro-9', restingInfo('retro-9')),
      historyLogs: [],
      texts: [],
    },
    {
      given: 'a row left and claimed again, whose first claim then reads',
      start: restartWithHistoryHeld,
      act: async (part: ReturnType<typeof startPart>) => {
        const row = part.rows.get('retro-9');
        part.rows.delete('retro-9');
        part.sessions.delete('retro-9');
        part.entries.delete('retro-9');
        await settled();
        if (row !== undefined) {
          part.rows.set('retro-9', row);
        }
        part.harness.emit('chat.sessionOpened', {
          sessionId: 'retro-9',
          profileDir: '~/.claude-work',
          hostSessionId: 'retro-host-9',
          projectDir: '/home/me/wigley-agents',
          profile: 'work',
          origin: 'restored',
        });
        await settled();
        part.sessions.set('retro-9', restingInfo('retro-9'));
        part.settleHistory('retro-9');
        await settled();
      },
      historyLogs: [],
      texts: [],
    },
  ])(
    'restart_RestoredRowHistoryLoad_LeavesTheRowOpen given $given',
    async ({ start, act, historyLogs, texts }) => {
      const part = await start();

      await part.harness.restart();
      await settled();
      await act(part);
      part.harness.advance(SETTLE_MS);
      await settled();
      await nextBatch(part);

      expect(
        part.messages().filter((message) => message.includes('left open')),
      ).toEqual(historyLogs);
      expect(part.texts()).toEqual(texts);
      expect(part.closes).toEqual([]);
    },
  );

  // Breaks: rule 4 applied to a live retro still attaching while chat's restore runs.
  it('restart_RestoredRowBeforeRestoreEnds_IsNotClosed', async () => {
    const part = await restartWithHistoryHeld();
    part.holdRestore();
    await part.harness.restart();
    await settled();
    part.sessions.set('retro-9', restingInfo('retro-9'));

    part.harness.advance(SETTLE_MS);

    expect(part.closes).toEqual([]);
  });

  it('restart_HistoryReadRejects_LogsAndReadsTheEntriesAsTheyAre', async () => {
    const part = await restartWithHistoryHeld();
    await part.harness.restart();
    await settled();
    part.sessions.set('retro-9', restingInfo('retro-9'));

    part.settleHistory('retro-9', new Error('transcript missing'));
    await settled();
    part.harness.advance(SETTLE_MS);

    expect(part.messages()).toContain(
      'retro retro-9 history not read: transcript missing',
    );
    expect(part.closes).toEqual([['retro-9', 'start-failed']]);
  });

  // Breaks: a stale `endedRows` or `restoredRows` entry closing the next row with the same id before its history is
  // read.
  it('leaveRow_ThenTheSameIdRestored_StartsClean', async () => {
    const part = startPart();
    await settled();
    const reopen = async () => {
      part.rows.set(
        'retro-9',
        sessionRow('retro-9', {
          hostSessionId: 'retro-host-9',
          titles: {
            user: null,
            agent: null,
            firstMessage: '/wigley:retro auto h1',
          },
        }),
      );
      part.harness.emit('chat.sessionOpened', {
        sessionId: 'retro-9',
        profileDir: '~/.claude-work',
        hostSessionId: 'retro-host-9',
        projectDir: '/home/me/wigley-agents',
        profile: 'work',
        origin: 'restored',
      });
      await settled();
      part.sessions.set('retro-9', restingInfo('retro-9'));
    };
    part.histories.set('retro-9', [USER_ENTRY]);
    await reopen();
    part.harness.emit(
      'chat.processEnded',
      processEndedEvent('retro-9', 'retro-host-9'),
    );
    await settled();
    part.harness.advance(SETTLE_MS);
    part.rows.delete('retro-9');
    part.sessions.delete('retro-9');
    part.entries.delete('retro-9');
    await settled();

    part.histories.set('retro-9', RETRO_HISTORY);
    part.holdsHistory = true;
    await reopen();
    part.harness.advance(SETTLE_MS);

    expect(part.closes).toEqual([['retro-9', 'start-failed']]);

    part.settleHistory('retro-9');
    await settled();
    part.harness.advance(SETTLE_MS);

    expect(part.closes).toEqual([
      ['retro-9', 'start-failed'],
      ['retro-9', 'finished'],
    ]);
  });

  it('doneRow_IdleBeforeFirstTurn_IsNotClosed', async () => {
    const part = await withDueBatch(startPart());
    await part.close('h1');

    part.sessions.set('retro-1', sessionInfo('retro-1', 'idle'));
    part.harness.advance(10_000);

    expect(part.closes).toEqual([]);

    await part.startedThenIdle('retro-1');
    part.harness.advance(SETTLE_MS - 1);

    expect(part.closes).toEqual([]);

    part.harness.advance(1);

    expect(part.closes).toEqual([['retro-1', 'finished']]);
  });

  it('doneRow_SettleSecondsZero_ClosesAtOnce', async () => {
    const part = await withDueBatch(
      startPart({ settings: { ...SETTINGS, settleSeconds: 0 } }),
    );
    await part.close('h1');
    await part.startedThenIdle('retro-1');

    part.harness.advance(0);

    expect(part.closes).toEqual([['retro-1', 'finished']]);
  });

  it('sessionCleared_SentConversation_LaunchesItsRetroAtTheClear', async () => {
    const part = await withDueBatch(startPart());

    await part.clear('h0', 'h1', true);

    expect(part.texts()).toEqual(['/wigley:retro auto h0']);
    expect(part.messages()).toContain('queued retro of h0 (1 queued)');
  });

  it('sessionCleared_UnsentConversation_LaunchesNothing', async () => {
    const part = await withDueBatch(startPart());

    await part.clear('h0', 'h1', false);

    expect(part.texts()).toEqual([]);
  });

  it('sessionClosed_NoStrategy_LaunchesNothingAndLogsOnce', async () => {
    const part = startPart({ strategies: [] });
    await settled();

    await part.close('h1');
    await part.close('h2');

    expect(part.launches).toEqual([]);
    expect(part.state()?.queued).toBe(0);
    expect(notQueuedLines(part.messages())).toHaveLength(1);
  });

  it('sessionClosed_TwoStrategiesAutomatic_LaunchesNothing', async () => {
    const part = startPart({ strategies: [WIGLEY, ACME] });
    await settled();

    await part.close('h1');

    expect(part.launches).toEqual([]);
    expect(part.state()?.queued).toBe(0);
  });

  it('sessionClosed_PickedStrategy_LaunchesItsCommandInItsFolder', async () => {
    const part = await withDueBatch(
      startPart({
        strategies: [WIGLEY, ACME],
        settings: { ...SETTINGS, strategy: 'acme' },
      }),
    );

    await part.close('h1');

    expect(part.launches).toEqual([
      {
        projectDir: '/home/me/retros',
        profile: 'work',
        message: {
          text: '/acme:retro h1\n\n[written by app:auto-retro]',
          images: [],
        },
        unattended: true,
      },
    ]);
  });

  // A retro runs for h1 and h2 waits queued when a second strategy installs and the automatic pick turns `choose`;
  // then h1's retro ends.
  async function queueThenUnbind() {
    const part = await withDueBatch(startPart());
    await part.close('h1');
    await part.close('h2');
    part.setStrategies([WIGLEY, ACME]);
    await settled();
    await part.close('retro-host-1', 'finished');
    return part;
  }

  it('queuedThenUnbound_StaysQueuedNotRunning', async () => {
    const part = await queueThenUnbind();

    const saved = await part.queueFile();
    expect({ queued: saved?.queued, running: saved?.running }).toEqual({
      queued: [
        {
          hostIds: ['h2'],
          profile: 'work',
          title: 'Fix login',
          rowId: 'row-h2',
          trigger: 'close',
          until: new Date(0).toISOString(),
        },
      ],
      running: null,
    });
    expect(part.texts()).toEqual(['/wigley:retro auto h1']);
  });

  it('queuedThenUnbound_PickRestored_Launches', async () => {
    const part = await queueThenUnbind();

    part.harness.pushSettings({ ...SETTINGS, strategy: 'acme' });
    await settled();
    part.harness.pushSettings({ ...SETTINGS, strategy: 'acme' });
    await settled();
    await nextBatch(part);

    expect(part.texts()).toEqual(['/wigley:retro auto h1', '/acme:retro h2']);
    expect(part.state()?.queued).toBe(0);
  });

  it('start_RegistersTheRetroReaderInSelfTestMode', async () => {
    const part = startPart({ runMode: 'selfTest' });
    await settled();

    expect(part.features.get('retro')).toBe(retroReader);
  });

  it('restoredSessionOpened_OtherStrategysPrefix_ClaimedAsRetroRow', async () => {
    const part = await restartThenReopenWithQueueLost(
      '/acme:retro h1',
      'restored',
      {
        strategies: [WIGLEY, ACME],
        settings: { ...SETTINGS, strategy: 'wigley' },
      },
    );

    expect(part.state()?.rows).toEqual(['retro-9']);

    part.harness.emit('chat.sessionClosed', {
      ...closedEvent('retro-host-9', 'user'),
      sessionId: 'retro-9',
      titles: { user: null, agent: null, firstMessage: '/acme:retro h1' },
    });
    await settled();

    expect(part.launches).toEqual([]);
    expect(part.state()?.queued).toBe(0);
  });

  it('selfTestRunMode_UserClose_LaunchesNothing', async () => {
    const part = startPart({ runMode: 'selfTest' });
    await settled();

    await part.close('h1');

    expect(part.launches).toEqual([]);
    expect(part.state()).toEqual({ rows: [], queued: 0 });
  });

  // h1's launch rejects once h2 is queued; h2, queued after the batch launched, runs in the next batch.
  it('launchRejected_LogsAndLaunchesTheNext', async () => {
    const part = await withDueBatch(startPart());
    const autoRow = part.answerLaunch;
    let rejectFirst = (_error: Error) => undefined as void;
    part.answerLaunch = (request) =>
      request.message.text.replace(RETRO_MARK, '').endsWith(' h1')
        ? new Promise((_resolve, reject) => {
            rejectFirst = reject;
          })
        : autoRow(request);

    await part.close('h1');
    await part.close('h2');
    rejectFirst(new Error('unknown profile'));
    await settled();
    await nextBatch(part);

    expect(part.messages()).toContain(
      'retro launch failed for h1: unknown profile',
    );
    expect(part.texts()).toEqual([
      '/wigley:retro auto h1',
      '/wigley:retro auto h2',
    ]);
  });

  it('unreadableQueueFile_IsNeverOverwritten', async () => {
    const part = startPart();
    await settled();
    await part.harness.files.write(QUEUE_PATH, '{');

    await part.harness.restart();
    await settled();
    await part.close('h1');

    expect(await readIfPresent(part.harness.files, QUEUE_PATH)).toBe('{');
    expect(
      part
        .messages()
        .some((message) => message.startsWith('queue.json not read:')),
    ).toBe(true);
  });

  // No row is set for `row-h1`: a user close removes the row before chat fires the event.
  it.each([
    {
      event: 'close',
      qualified: 'chat.sessionClosed',
      payload: { ...closedEvent('h1'), ephemeral: true },
    },
    {
      event: 'clear',
      qualified: 'chat.sessionCleared',
      payload: { ...clearedEvent('h0', 'h1', true), ephemeral: true },
    },
    {
      event: 'carry',
      qualified: 'chat.conversationCarried',
      payload: { ...carriedEvent('row-h1', 'h0', 'h1'), ephemeral: true },
    },
  ])('demoSession_$event_QueuesNoRetro', async ({ qualified, payload }) => {
    const part = startPart();
    await settled();

    part.harness.emit(qualified, payload);
    await settled();

    expect({
      launches: part.launches,
      queued: part.state()?.queued,
      ignored: part.messages().includes('ignored demo session row-h1'),
    }).toEqual({ launches: [], queued: 0, ignored: true });
  });

  it('demoStep_OverlaysTheRowAndCount_AndLeavingShowsTheRealState', async () => {
    const part = await withDueBatch(startPart());
    await part.close('h1');
    const real = part.state();
    expect(real).toEqual({ rows: ['retro-1'], queued: 0 });

    const stage = await part.enterDemoStep();
    expect(part.state()).toEqual({
      rows: ['retro-1', 'row-demo'],
      queued: DEMO_QUEUED,
    });
    expect(JSON.stringify(await part.queueFile())).not.toContain('row-demo');

    stage.dispose();
    expect(part.state()).toEqual(real);
  });

  // Breaks: the slot keeping the demo overlay after the part stopped mid-step.
  it('demoStep_StopMidStep_ShowsTheRealState', async () => {
    const part = await withDueBatch(startPart());
    await part.close('h1');
    const real = part.state();
    await part.enterDemoStep();

    await part.harness.stop();

    expect(part.state()).toEqual(real);
  });

  // Breaks: a stage left after a restart dropping the new part's overlay.
  it('demoStep_LeftAfterARestart_LeavesTheNewStagesOverlay', async () => {
    const part = startPart();
    await settled();
    const stale = await part.enterDemoStep();
    await part.harness.restart();
    await settled();
    await part.enterDemoStep();

    stale.dispose();

    expect(part.state()).toEqual({ rows: ['row-demo'], queued: DEMO_QUEUED });
  });

  const COMPACTED_AT = 7000;

  // The part with the `REQUESTING` strategy, manager row `m` (host `hm`, title `Docs`, profile `work`) and worker row
  // `row-hw` (host `hw`) linked to it.
  async function startWithManager(
    options: Parameters<typeof startPart>[0] = {},
  ) {
    const part = startPart({
      strategies: [REQUESTING],
      managers: {
        managers: { m: { answersForms: false } },
        workers: { 'row-hw': 'm' },
        ended: {},
      },
      ...options,
    });
    part.rows.set(
      'm',
      sessionRow('m', {
        hostSessionId: 'hm',
        titles: { user: 'Docs', agent: null, firstMessage: 'plan the docs' },
      }),
    );
    part.profiles.set('m', 'work');
    await settled();
    return part;
  }

  function compactionEnded(
    sessionId: string,
    hostSessionId: string,
    fields: {
      outcome?: 'done' | 'failed' | 'interrupted';
      replayed?: boolean;
    } = {},
  ): ChatMainEvents['agentEvent'] {
    return {
      sessionId,
      profileDir: '~/.claude-work',
      hostSessionId,
      replayed: fields.replayed ?? false,
      event: {
        type: 'compactionEnded',
        at: COMPACTED_AT,
        trigger: 'harness',
        outcome: fields.outcome ?? 'done',
        beforeTokens: null,
        durationMs: null,
      },
    };
  }

  const WORKER_QUESTION: RowMail = {
    message: {
      id: 1,
      at: 6000,
      from: { agent: { rowId: 'row-hw', agentId: null, title: 'Fix login' } },
      to: ['m'],
      toTitles: ['Docs'],
      copies: [],
      kind: 'question',
      subject: 'run the tests first?',
      body: 'run the tests first?',
      refs: [],
      important: false,
      replyTo: null,
      forwardOf: null,
      answerBy: null,
      onNoAnswer: null,
      key: null,
      data: null,
    },
    receipts: [
      {
        messageId: 1,
        rowId: 'm',
        state: 'delivered',
        at: 6500,
        turn: 2,
        copy: false,
        reason: null,
      },
    ],
  };

  // Breaks: the trigger not wired, a wrong or unquoted request path, or the row's messages left out of the file.
  it('compactionEnded_LiveManager_LaunchesAStretchWithItsRequest', async () => {
    const part = await withDueBatch(await startWithManager());
    part.answerMessages = async () => [WORKER_QUESTION];

    part.harness.emit('chat.agentEvent', compactionEnded('m', 'hm'));
    await settled();

    expect(part.texts()).toEqual([
      '/wigley:retro auto hm --request "/data/auto-retro/requests/hm.json"',
    ]);
    expect(part.messageReads).toEqual([['m', COMPACTED_AT]]);
    expect((await part.requestFile('hm'))?.sessions).toEqual([
      {
        hostId: 'hm',
        until: new Date(COMPACTED_AT).toISOString(),
        trigger: 'managerCompaction',
        note: null,
        manager: null,
        messages: [
          {
            id: 1,
            at: new Date(6000).toISOString(),
            from: 'Fix login',
            fromRow: 'row-hw',
            fromAgent: null,
            to: ['Docs'],
            toRows: ['m'],
            copy: false,
            kind: 'question',
            subject: 'run the tests first?',
            body: 'run the tests first?',
            important: false,
            replyTo: null,
            forwardOf: null,
            refs: [],
            data: null,
            receipts: [
              {
                row: 'm',
                state: 'delivered',
                at: new Date(6500).toISOString(),
                turn: 2,
                copy: false,
                reason: null,
              },
            ],
          },
        ],
      },
    ]);
  });

  // Breaks: a restored row's replayed history, a compaction that did not finish or a non-manager's queuing a retro.
  it.each([
    { case: 'replayed', event: compactionEnded('m', 'hm', { replayed: true }) },
    {
      case: 'outcome failed',
      event: compactionEnded('m', 'hm', { outcome: 'failed' }),
    },
    {
      case: 'outcome interrupted',
      event: compactionEnded('m', 'hm', { outcome: 'interrupted' }),
    },
    { case: 'a row that is not a manager', event: compactionEnded('x', 'hx') },
  ])('compactionEnded_NotQueued: $case', async ({ event }) => {
    const part = await withDueBatch(await startWithManager());
    part.rows.set('x', rowOf('x', 'hx'));
    part.profiles.set('x', 'work');

    part.harness.emit('chat.agentEvent', event);
    await settled();

    expect(part.launches).toEqual([]);
  });

  it.each([
    {
      role: 'worker',
      sessionId: 'row-hw',
      host: 'hw',
      trigger: 'clear',
      until: null,
    },
    {
      role: 'manager',
      sessionId: 'm',
      host: 'hm',
      trigger: 'managerCompaction',
      until: new Date(CARRIED_AT).toISOString(),
    },
  ])(
    'conversationCarried_QueuesByItsRules: $role',
    async ({ sessionId, host, trigger, until }) => {
      const part = await withDueBatch(await startWithManager());

      part.harness.emit(
        'chat.conversationCarried',
        carriedEvent(sessionId, host, `${host}-new`),
      );
      await settled();

      expect(part.texts()).toEqual([
        `/wigley:retro auto ${host} --request "/data/auto-retro/requests/${host}.json"`,
      ]);
      expect((await part.requestFile(host))?.sessions).toMatchObject([
        { hostId: host, trigger, until },
      ]);
    },
  );

  it('conversationCarried_RunningRetroRow_StillClosesDone', async () => {
    const part = await withDueBatch(startPart());
    await part.close('h1');
    part.rows.set('retro-1', rowOf('retro-1', 'retro-host-1-carried'));

    part.harness.emit(
      'chat.conversationCarried',
      carriedEvent('retro-1', 'retro-host-1', 'retro-host-1-carried'),
    );
    await settled();
    part.harness.emit('chat.sessionClosed', {
      ...closedEvent('retro-host-1-carried', 'finished'),
      sessionId: 'retro-1',
    });
    await settled();

    expect(await part.queueFile()).toMatchObject({
      running: null,
      launched: [],
      queued: [],
    });
    expect(part.launches).toHaveLength(1);
  });

  it('undoneSwap_QueuesNoRetro', async () => {
    const part = await withDueBatch(startPart());
    const rowId = 'row-h1';
    const moveTo = (hostSessionId: string) => {
      part.rows.set(rowId, rowOf(rowId, hostSessionId));
      part.harness.emit('sessions.hostSessionChanged', {
        id: rowId,
        info: {
          sessionId: hostSessionId,
          projectDir: '/home/me/wigley-agents',
          harness: 'claude',
          rowId,
        },
        carried: true,
      });
    };
    part.rows.set(rowId, rowOf(rowId, 'h1'));
    await settled();

    moveTo('h2');
    part.harness.emit('chat.contextReset', {
      sessionId: rowId,
      isNewConversation: false,
    });
    part.harness.emit('chat.processStarted', { sessionId: rowId });
    moveTo('h1');
    part.harness.emit('chat.processStarted', { sessionId: rowId });
    await settled();
    const afterUndo = {
      texts: part.texts(),
      queue: await part.queueFile(),
    };
    await part.close('h1');

    expect(afterUndo).toMatchObject({
      texts: [],
      queue: { queued: [], launched: [] },
    });
    expect(part.texts()).toEqual(['/wigley:retro auto h1']);
    expect(
      part
        .messages()
        .filter((message) => message.startsWith('queued retro of')),
    ).toEqual(['queued retro of h1 (1 queued)']);
  });

  const runRetroNow = async (
    part: ReturnType<typeof startPart>,
    callerSessionId: string | undefined,
    note: string,
  ) =>
    part.harness
      .started()
      .commands.retroNow({ arg: { note }, callerSessionId });

  // Breaks: the command not registered, not reading `callerSessionId`, an asked retro launched ahead of the batch, or
  // its note lost on the way to the batch's request.
  it('retroNow_Caller_WaitsForTheBatchAndRunsWithItsNote', async () => {
    const part = await startWithManager();
    await seedServed(part, DUE_SERVED);

    await runRetroNow(part, 'm', '  user said: always run the tests ');
    await settled();

    expect(part.launches).toEqual([]);

    part.setTasks([retroTask(DUE_TIME)]);
    await settled();

    expect(part.texts()).toEqual([
      '/wigley:retro auto hm --request "/data/auto-retro/requests/hm.json"',
    ]);
    expect((await part.requestFile('hm'))?.sessions[0]).toMatchObject({
      trigger: 'asked',
      note: 'user said: always run the tests',
    });
  });

  // Rows `np` (host `hnp`, no profile) and `retro-row` (host `hr`, a retro command's first message) join the
  // manager's part.
  it.each<{
    case: string;
    caller: string | undefined;
    note: string;
    strategies?: RetroStrategy[];
    error: string;
  }>([
    {
      case: 'no calling session',
      caller: undefined,
      note: 'a note',
      error: 'auto-retro.retroNow needs a calling session',
    },
    {
      case: 'a caller with no row',
      caller: 'gone',
      note: 'a note',
      error: 'the calling session has no host session id yet',
    },
    {
      case: 'a blank note',
      caller: 'm',
      note: '  ',
      error: 'note: one line of text, not empty',
    },
    {
      case: 'a note of two lines',
      caller: 'm',
      note: 'first\nsecond',
      error: 'note: one line of text, not empty',
    },
    {
      case: 'a caller with no profile',
      caller: 'np',
      note: 'a note',
      error: 'the calling session has no profile',
    },
    {
      case: 'no strategy picked',
      caller: 'm',
      note: 'a note',
      strategies: [],
      error: 'no retro strategy is picked: ',
    },
    {
      case: 'a strategy that does not queue asked retros',
      caller: 'm',
      note: 'a note',
      strategies: [WIGLEY],
      error: 'the picked retro strategy does not queue asked retros',
    },
    {
      case: 'a retro session',
      caller: 'retro-row',
      note: 'a note',
      error: 'a retro session asks for no retro',
    },
  ])('retroNow_Refuses: $case', async ({ caller, note, strategies, error }) => {
    const part = await startWithManager(
      strategies === undefined ? {} : { strategies },
    );
    part.rows.set('np', rowOf('np', 'hnp'));
    part.rows.set(
      'retro-row',
      sessionRow('retro-row', {
        hostSessionId: 'hr',
        titles: {
          user: null,
          agent: null,
          firstMessage: '/wigley:retro auto h1',
        },
      }),
    );
    part.profiles.set('retro-row', 'work');

    await expect(runRetroNow(part, caller, note)).rejects.toThrow(error);
    await settled();

    expect(part.launches).toEqual([]);
  });

  const WORKER_CLOSED = {
    workerRowId: 'row-hw',
    managerRowId: 'm',
    managerTitle: 'Docs',
  };

  const unlinkWorker = (part: ReturnType<typeof startPart>) =>
    part.managers.set({
      managers: { m: { answersForms: false } },
      workers: {},
      ended: {},
    });

  // Breaks: either order of the worker's close and `managers.workerClosed` losing the manager. The first order queues
  // the worker's item behind a running retro, so only `workerClosed` joining the queued item names its manager.
  it.each([
    {
      order: 'the unlinked close, then managers.workerClosed',
      arrive: async (part: ReturnType<typeof startPart>) => {
        await part.close('h1');
        unlinkWorker(part);
        await part.close('hw');
        part.harness.emit('managers.workerClosed', WORKER_CLOSED);
        await settled();
        await part.close('retro-host-1', 'finished');
        await nextBatch(part);
      },
    },
    {
      order: 'managers.workerClosed, the slot unlinked, then the close',
      arrive: async (part: ReturnType<typeof startPart>) => {
        part.harness.emit('managers.workerClosed', WORKER_CLOSED);
        unlinkWorker(part);
        await part.close('hw');
      },
    },
  ])('workerClose_ManagerJoined: $order', async ({ arrive }) => {
    const part = await withDueBatch(await startWithManager());

    await arrive(part);

    expect((await part.requestFile('hw'))?.sessions[0]?.manager).toEqual({
      hostId: 'hm',
      title: 'Docs',
    });
  });

  // Breaks: a manager row with no title of its own naming the worker's manager with an empty title.
  it.each([
    {
      case: 'a titled manager row takes its title',
      titles: { user: 'Docs', agent: null, firstMessage: 'plan the docs' },
      title: 'Docs',
    },
    {
      case: 'a manager row with no titles takes its label',
      titles: { user: null, agent: null, firstMessage: null },
      title: 'label m',
    },
  ])('workerClose_ManagerFromTheSlotLink: $case', async ({ titles, title }) => {
    const part = await withDueBatch(await startWithManager());
    part.rows.set('m', sessionRow('m', { hostSessionId: 'hm', titles }));

    await part.close('hw');

    expect((await part.requestFile('hw'))?.sessions[0]?.manager).toEqual({
      hostId: 'hm',
      title,
    });
  });

  // Breaks: a request file written after the part is disposed.
  it('dispose_WaitsForTheRequestWriteAndLaunchesNothing', async () => {
    const part = await withDueBatch(await startWithManager());
    const write = part.harness.files.write.bind(part.harness.files);
    let releaseWrite = () => {};
    const held = new Promise<void>((release) => {
      releaseWrite = release;
    });
    vi.spyOn(part.harness.files, 'write').mockImplementation(
      async (path, text) => {
        if (path.endsWith('requests/h1.json')) {
          await held;
        }
        return write(path, text);
      },
    );
    await part.close('h1');
    let isStopped = false;

    const stopping = part.harness.stop().then(() => {
      isStopped = true;
    });
    await settled();

    expect(isStopped).toBe(false);

    releaseWrite();
    await stopping;

    expect(part.texts()).toEqual([]);
  });

  // Breaks: a request file left behind by a run that closed.
  it.each(['finished', 'user', 'start-failed'] satisfies SessionCloseReason[])(
    'requestFile_DeletedWhenTheRunCloses: %s',
    async (reason) => {
      const part = await withDueBatch(await startWithManager());
      await part.close('h1');
      await part.close('h2');

      expect(await part.requestFiles()).toEqual(['h1.json']);

      part.harness.emit('chat.sessionClosed', {
        ...closedEvent('retro-host-1', reason),
        sessionId: 'retro-1',
      });
      await settled();
      await nextBatch(part);

      expect(part.texts()).toHaveLength(2);
      expect(await part.requestFiles()).toEqual(['h2.json']);
    },
  );

  // Breaks: a launch that points at a request file that was never written. h1's write fails once h2 is queued; h2,
  // queued after the batch launched, runs in the next batch.
  it('requestFile_WriteFails_DropsTheItemAndLaunchesTheNext', async () => {
    const part = await withDueBatch(await startWithManager());
    const write = part.harness.files.write.bind(part.harness.files);
    let failWrite = () => {};
    const held = new Promise<void>((release) => {
      failWrite = release;
    });
    vi.spyOn(part.harness.files, 'write').mockImplementation(
      async (path, text) => {
        if (path.endsWith('requests/h1.json')) {
          await held;
          throw new Error('disk full');
        }
        return write(path, text);
      },
    );

    await part.close('h1');
    await part.close('h2');
    failWrite();
    await settled();
    await nextBatch(part);

    expect(part.messages()).toContain(
      'retro request not written for h1: disk full',
    );
    expect(part.texts()).toEqual([
      '/wigley:retro auto h2 --request "/data/auto-retro/requests/h2.json"',
    ]);
  });

  // Breaks: a request file left behind by a launch that never ran.
  it('requestFile_LaunchFailed_DeletesTheWrittenFile', async () => {
    const part = await withDueBatch(await startWithManager());
    part.answerLaunch = () => Promise.reject(new Error('unknown profile'));

    await part.close('h1');

    expect(part.texts()).toHaveLength(1);
    expect(await part.requestFiles()).toEqual([]);
  });

  // Breaks: a file kept for a restored run the queue dropped, or the start's sweep deleting the running run's file.
  it('requestFile_RestoreMissed_DropsTheRunningItemsFile', async () => {
    const part = await withDueBatch(await startWithManager());
    await part.close('h1');
    part.rows.delete('retro-1');

    await part.harness.restart();
    await settled();

    expect(await part.requestFiles()).toEqual(['h1.json']);

    part.harness.advance(RESTORE_WAIT_MS);
    await settled();

    expect(await part.requestFiles()).toEqual([]);
  });

  // Breaks: a file kept for an item the start dropped for its gone profile.
  it('requestFile_Started_DropsTheRunningItemsFile', async () => {
    const part = await withDueBatch(await startWithManager());
    await part.close('h1');
    part.agentHarnesses.set(
      'claude',
      harnessInfo({
        profiles: [{ name: 'other', configDir: '~/.claude-other' }],
      }),
    );

    await part.harness.restart();
    await settled();

    expect(await part.requestFiles()).toEqual([]);
  });

  // Breaks: a run held back by a mailbox that cannot answer.
  it('requestFile_MessagesRejected_LaunchesWithNoMessages', async () => {
    const part = await withDueBatch(await startWithManager());
    part.answerMessages = () => Promise.reject(new Error('store closed'));

    part.harness.emit('chat.agentEvent', compactionEnded('m', 'hm'));
    await settled();

    expect(part.messages()).toContain(
      'retro request of hm: mailbox messages not read: store closed',
    );
    expect(part.texts()).toHaveLength(1);
    expect((await part.requestFile('hm'))?.sessions[0]?.messages).toEqual([]);
  });

  // Breaks: an orphan left by a quit kept, or the running run's file deleted.
  it('requestFile_StartSweep_KeepsOnlyTheRunningItemsFile', async () => {
    const part = await withDueBatch(await startWithManager());
    await part.close('h1');
    await part.harness.files.write(`${REQUESTS_PATH}/h0.json`, '{}');

    await part.harness.restart();
    await settled();

    expect(await part.requestFiles()).toEqual(['h1.json']);
  });

  // Breaks: a request file written for a command with no `{request}`.
  it('commandWithoutRequest_WritesNoFile', async () => {
    const part = await withDueBatch(startPart());

    await part.close('h1');

    expect(part.texts()).toEqual(['/wigley:retro auto h1']);
    expect(await part.requestFiles()).toEqual([]);
  });

  const HELD_NO_TASK = 'retro batch held: no scheduled task runs /wigley:retro';
  const HELD_PAUSED =
    'retro batch held: the scheduled retro "Retro daily" is paused';

  // Breaks: a close launched at once, the batch time missed or off, an item left out of the batch, the request's mail
  // paired with the wrong item, or the batch's row titled by one item.
  it('batch_AtItsBatchTime_LaunchesEveryQueuedRetroAsOneRow', async () => {
    const part = startPart({ strategies: [REQUESTING] });
    await seedServed(part, 2 * HOUR - DAY);
    part.setTasks([retroTask(timeOfDayAt(2 * HOUR))]);
    part.answerMessages = async (rowId) => [
      {
        ...WORKER_QUESTION,
        message: { ...WORKER_QUESTION.message, subject: rowId },
      },
    ];
    await settled();
    await part.close('h1');
    await part.close('h2');
    await part.close('h3');

    part.harness.advance(HOUR - 1);
    await settled();

    expect(part.launches).toEqual([]);

    part.harness.advance(1);
    await settled();

    expect(part.texts()).toEqual([
      '/wigley:retro auto h1 h2 h3 --request "/data/auto-retro/requests/h1.json"',
    ]);
    const sessions = (await part.requestFile('h1'))?.sessions ?? [];
    expect(
      sessions.map(({ hostId, messages }) => [hostId, messages[0]?.subject]),
    ).toEqual([
      ['h1', 'row-h1'],
      ['h2', 'row-h2'],
      ['h3', 'row-h3'],
    ]);
    expect(part.titles).toEqual([['retro-1', 'user', 'Retro: 3 sessions']]);
  });

  // The batch is otherwise due. Breaks: a paused task, a task of another command or no scheduling state read as
  // due, or the held line logged at every close.
  it.each([
    {
      case: 'the scheduled retro is paused',
      tasks: [retroTask(DUE_TIME, { paused: true })],
      line: HELD_PAUSED,
    },
    {
      case: "no task runs the command's first word",
      tasks: [retroTask(DUE_TIME, { prompt: '/acme:retro' })],
      line: HELD_NO_TASK,
    },
    { case: 'no scheduling.state', tasks: undefined, line: HELD_NO_TASK },
  ])(
    'batch_Held_LaunchesNothingAndLogsOnce: $case',
    async ({ tasks, line }) => {
      const part = startPart({ tasks });
      await seedServed(part, DUE_SERVED);

      await part.close('h1');
      await part.close('h2');

      expect(part.launches).toEqual([]);
      expect(heldLines(part.messages())).toEqual([line]);
    },
  );

  // Breaks: a resume not heard from `scheduling.state`, or a batch time passed while paused never coming due.
  it('batch_ResumedAfterItsBatchTime_LaunchesAtOnce', async () => {
    const time = timeOfDayAt(2 * HOUR);
    const part = startPart({ tasks: [retroTask(time, { paused: true })] });
    await seedServed(part, 2 * HOUR - DAY);
    await part.close('h1');
    part.harness.advance(2 * HOUR);
    await settled();

    expect(part.launches).toEqual([]);

    part.setTasks([retroTask(time)]);
    await settled();

    expect(part.texts()).toEqual(['/wigley:retro auto h1']);
  });

  // Breaks: an asked retro run past a held batch or apart from it, or a run's triggers not kept once its row and
  // request file are gone.
  it('retroNow_WhileTheBatchIsHeld_RunsWithTheBatchAndRecordsTriggers', async () => {
    const part = await startWithManager({
      tasks: [retroTask(DUE_TIME, { paused: true })],
    });
    await seedServed(part, DUE_SERVED);
    await part.close('h1');
    await runRetroNow(part, 'm', 'user said: always run the tests');
    await settled();

    expect(part.launches).toEqual([]);

    part.setTasks([retroTask(DUE_TIME)]);
    await settled();

    expect(part.texts()).toEqual([
      '/wigley:retro auto h1 hm --request "/data/auto-retro/requests/h1.json"',
    ]);

    await part.close('retro-host-1', 'finished');
    const runs = await readIfPresent(part.harness.files, RUNS_PATH);

    expect(await part.requestFile('h1')).toBeNull();
    expect(
      runs
        ?.split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
    ).toEqual([
      {
        at: expect.any(String),
        retroHostId: 'retro-host-1',
        profile: 'work',
        sessions: [
          { hostId: 'h1', trigger: 'close', asked: false },
          { hostId: 'hm', trigger: 'asked', asked: true },
        ],
      },
    ]);
  });

  const runRemoveQueued = async (
    part: ReturnType<typeof startPart>,
    entries: string,
  ) => part.harness.started().commands.removeQueued({ arg: { entries } });

  const heldWithTwoQueued = async () => {
    const part = startPart({
      tasks: [retroTask(DUE_TIME, { paused: true })],
    });
    await seedServed(part, DUE_SERVED);
    await part.close('h1');
    await part.close('h2');
    return part;
  };

  it('removeQueued_WhileTheBatchIsHeld_DropsTheNamedSavesAndLaunchesNothing', async () => {
    const part = await heldWithTwoQueued();
    const until = (await part.queueFile())?.queued[0].until;

    await runRemoveQueued(
      part,
      JSON.stringify([
        { hostId: 'h1', until },
        { hostId: 'h2', until: null },
      ]),
    );

    expect(
      (await part.queueFile())?.queued.map((item) => item.hostIds),
    ).toEqual([['h2']]);
    expect(part.state()?.queued).toBe(1);
    expect(part.launches).toEqual([]);
    expect(part.messages()).toContain(
      'removed 1 queued retros; 1 of the named entries were not queued as named',
    );
    expect(part.messages()).toContain(
      `removed queued retro of h1 up to ${until}: Fix login`,
    );
  });

  const removalOfH1 = async (part: ReturnType<typeof startPart>) =>
    JSON.stringify([
      { hostId: 'h1', until: (await part.queueFile())?.queued[0].until },
    ]);

  it('removeQueued_SaveFails_RejectsAndRunningAgainWrites', async () => {
    const part = await heldWithTwoQueued();
    const entries = await removalOfH1(part);
    vi.spyOn(part.harness.files, 'write').mockRejectedValueOnce(
      new Error('disk full'),
    );

    await expect(runRemoveQueued(part, entries)).rejects.toThrow(
      'queue.json was not written (disk full): the items left the running queue, so run the command again',
    );
    expect((await part.queueFile())?.queued).toHaveLength(2);
    expect(part.state()?.queued).toBe(1);

    await runRemoveQueued(part, entries);

    expect(
      (await part.queueFile())?.queued.map((item) => item.hostIds),
    ).toEqual([['h2']]);
  });

  it('removeQueued_WhileDisposing_Rejects', async () => {
    const part = await heldWithTwoQueued();
    const entries = await removalOfH1(part);
    const { commands } = part.harness.started();

    const stopping = part.harness.stop();

    await expect(commands.removeQueued({ arg: { entries } })).rejects.toThrow(
      'the part stopped before the removal ran, so nothing was removed',
    );
    await stopping;
    expect((await part.queueFile())?.queued).toHaveLength(2);
  });

  it.each([
    'h1',
    '{"hostId":"h1","until":null}',
    '[]',
    '["h1"]',
    '[{"hostId":"h1"}]',
    '[{"hostId":1,"until":null}]',
    '[{"hostId":"h1","until":null},{"hostId":"h2","until":2}]',
  ])('removeQueued_BadText_ThrowsAndChangesNothing: %s', async (entries) => {
    const part = await heldWithTwoQueued();
    const before = await part.queueFile();

    await expect(runRemoveQueued(part, entries)).rejects.toThrow(
      'entries: a JSON array of { "hostId": string, "until": string | null }, not empty',
    );
    expect(await part.queueFile()).toEqual(before);
  });

  it('removeQueued_QueueFileUnreadAtStart_Throws', async () => {
    const part = startPart();
    await settled();
    await part.harness.files.write(QUEUE_PATH, '{');
    await part.harness.restart();

    await expect(
      runRemoveQueued(part, '[{"hostId":"h1","until":null}]'),
    ).rejects.toThrow('queue.json was not read at start');
    expect(await readIfPresent(part.harness.files, QUEUE_PATH)).toBe('{');
  });

  // Breaks: a batch mixing profiles, the second profile's batch never launching once its occurrence is served, or
  // `served` left behind once the batch launched.
  it('batch_TwoProfiles_MarksServedAtLaunchAndLaunchesOneRowPerProfile', async () => {
    const part = startPart();
    await seedServed(part, DUE_SERVED);
    await part.close('h1');
    part.harness.emit('chat.sessionClosed', {
      ...closedEvent('h2'),
      profile: 'home',
    });
    await settled();
    await part.close('h3');
    const runs = () =>
      part.launches.map(({ profile, message }) => [
        profile,
        message.text.replace(RETRO_MARK, ''),
      ]);

    part.setTasks([retroTask(DUE_TIME)]);
    await settled();

    expect(runs()).toEqual([['work', '/wigley:retro auto h1 h3']]);
    expect((await part.queueFile())?.served).toBe(
      new Date(30 * MINUTE).toISOString(),
    );

    await part.close('retro-host-1', 'finished');

    expect(runs()).toEqual([
      ['work', '/wigley:retro auto h1 h3'],
      ['home', '/wigley:retro auto h2'],
    ]);
  });

  // Breaks: a due batch with nothing queued left unserved, so the next close launches at once, or `served` not saved.
  it('batch_DueWithNothingQueued_MarksServedAndTheNextCloseWaits', async () => {
    const part = startPart({ tasks: [retroTask(timeOfDayAt(-8 * HOUR))] });
    await seedServed(part, -8 * HOUR - 3 * DAY);

    expect((await part.queueFile())?.served).toBe(
      new Date(-8 * HOUR).toISOString(),
    );

    await part.close('h1');
    part.harness.advance(15 * HOUR - 1);
    await settled();

    expect(part.launches).toEqual([]);

    part.harness.advance(1);
    await settled();

    expect(part.texts()).toEqual(['/wigley:retro auto h1']);
  });

  // Breaks: `served` started only once the task is active, or not saved by a commit with nothing queued.
  it('batch_FirstFoundPaused_SavesTheLatestPassedOccurrenceAsServed', async () => {
    const part = startPart({
      tasks: [retroTask(DUE_TIME, { paused: true })],
    });
    await settled();

    expect((await part.queueFile())?.served).toBe(
      new Date(30 * MINUTE).toISOString(),
    );
  });

  // Breaks: the batch timer set again without clearing the one before.
  it('batch_ReTimed_KeepsOneTimer', async () => {
    const part = startPart();
    await seedServed(part, 2 * HOUR - DAY);
    part.setTasks([retroTask(timeOfDayAt(2 * HOUR))]);
    await settled();
    await part.close('h1');
    await part.close('h2');

    expect(part.harness.counts().timers).toBe(1);

    part.harness.advance(HOUR);
    await settled();

    expect(part.texts()).toEqual(['/wigley:retro auto h1 h2']);
  });

  // `steps` are the scheduled tasks in turn, null for no `scheduling.state`; h1 is queued after the first. Breaks: a
  // reason logged again while it holds, or not logged again once the batch was not held between.
  it.each([
    {
      case: 'paused, resumed, then paused again',
      steps: [
        [retroTask(timeOfDayAt(2 * HOUR), { paused: true })],
        [retroTask(timeOfDayAt(2 * HOUR))],
        [retroTask(timeOfDayAt(2 * HOUR), { paused: true })],
      ],
      lines: [HELD_PAUSED, HELD_PAUSED],
    },
    {
      case: 'no task, then paused',
      steps: [null, [retroTask(timeOfDayAt(2 * HOUR), { paused: true })]],
      lines: [HELD_NO_TASK, HELD_PAUSED],
    },
  ])(
    'batch_HeldLine_LoggedOncePerReasonChange: $case',
    async ({ steps, lines }) => {
      const [first, ...rest] = steps;
      const part = startPart({ tasks: first ?? undefined });
      await settled();
      await part.close('h1');

      for (const tasks of rest) {
        part.setTasks(tasks ?? []);
        await settled();
      }

      expect(heldLines(part.messages())).toEqual(lines);
    },
  );

  // Breaks: a negative lead taken as is, or a lead change that leaves the timer at the old batch time.
  it.each([
    {
      case: 'a negative lead reads as 60',
      lead: -5,
      pushedLead: null,
      launchesAt: 2 * HOUR,
    },
    {
      case: 'a lead changed to 120',
      lead: 60,
      pushedLead: 120,
      launchesAt: HOUR,
    },
  ])(
    'batchLeadMinutes_SetsTheBatchTime: $case',
    async ({ lead, pushedLead, launchesAt }) => {
      const part = startPart({
        settings: { ...SETTINGS, batchLeadMinutes: lead },
      });
      await seedServed(part, 3 * HOUR - DAY);
      part.setTasks([retroTask(timeOfDayAt(3 * HOUR))]);
      await settled();
      await part.close('h1');
      if (pushedLead !== null) {
        part.harness.pushSettings({
          ...SETTINGS,
          batchLeadMinutes: pushedLead,
        });
        await settled();
      }

      part.harness.advance(launchesAt - 1);
      await settled();

      expect(part.launches).toEqual([]);

      part.harness.advance(1);
      await settled();

      expect(part.texts()).toEqual(['/wigley:retro auto h1']);
    },
  );

  // A batch [h1, h2] whose launch a quit cut short; scheduling then holds the batch so the start launches nothing.
  // Breaks: the cut-short batch's items lost or reordered, or its request file kept.
  it('restart_BatchLaunchCutShort_QueuesItsItemsAndRemovesItsRequest', async () => {
    const part = startPart({ strategies: [REQUESTING] });
    await seedServed(part, DUE_SERVED);
    part.answerLaunch = () => new Promise(() => undefined);
    await part.close('h1');
    await part.close('h2');
    part.setTasks([retroTask(DUE_TIME)]);
    await settled();

    expect(await part.requestFiles()).toEqual(['h1.json']);

    part.setTasks([]);
    await part.harness.restart();
    await settled();

    const saved = await part.queueFile();
    expect({
      queued: saved?.queued.map((item) => item.hostIds),
      running: saved?.running,
    }).toEqual({ queued: [['h1'], ['h2']], running: null });
    expect(await part.requestFiles()).toEqual([]);
  });

  // Breaks: a failed batch launch dropping only its first item, or leaving the run in place.
  it('launchRejected_ABatchOfTwo_DropsBothItems', async () => {
    const part = startPart();
    await seedServed(part, DUE_SERVED);
    part.answerLaunch = () => Promise.reject(new Error('unknown profile'));
    await part.close('h1');
    await part.close('h2');

    part.setTasks([retroTask(DUE_TIME)]);
    await settled();

    expect(part.messages()).toContain(
      'retro launch failed for h1 h2: unknown profile',
    );
    expect(await readIfPresent(part.harness.files, RUNS_PATH)).toBeNull();
    const saved = await part.queueFile();
    expect({ queued: saved?.queued, running: saved?.running }).toEqual({
      queued: [],
      running: null,
    });
    expect(part.launches).toHaveLength(1);
  });
});
