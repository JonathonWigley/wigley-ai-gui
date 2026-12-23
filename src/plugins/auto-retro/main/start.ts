import type { ChatEntry } from '../../../contracts/agent';
import {
  RETRO_TRIGGERS,
  type RetroContribution,
} from '../../../contracts/contributions';
import { coreAgentHarnessesSlot } from '../../../contracts/core-state';
import type {
  ChannelShape,
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import { errorText } from '../../../shared/error-text';
import { registeredProfiles } from '../../../shared/harness-profiles';
import { writtenBy } from '../../../shared/written-by';
import {
  type ChatMainEvents,
  type ChatSessionInfo,
  type HistoryLoad,
  chatEntriesSlot,
  chatMainKey,
  chatSessionSlot,
} from '../../chat/contract';
import {
  contributionsMainKey,
  pickProblemText,
  pickStrategy,
  type Strategy,
  type StrategyPick,
} from '../../contributions/contract';
import { mailboxMainKey, type RowMail } from '../../mailbox/contract';
import {
  type ManagersMainEvents,
  managersEveryRowSlot,
} from '../../managers/contract';
import { schedulingStateSlot } from '../../scheduling/contract';
import {
  editableTitle,
  followRows,
  sessionsMainKey,
  sessionsRowsSlot,
} from '../../sessions/contract';
import { type AutoRetroState, autoRetroStateSlot } from '../contract';
import layoutTypes from '../layouts/layout.d.ts?raw';
import { autoRetroManifest } from '../manifest';
import { type BatchState, batchState, findRetroTask } from './batch-time';
import { registerDemoSteps } from './demo-steps';
import { createQueueFile } from './queue-file';
import {
  DEFAULT_SETTLE_SECONDS,
  RESTORE_WAIT_MS,
  type RetroRowState,
  retroRowState,
} from './retro-done';
import { createRequestFiles, requestFilePath } from './request-file';
import {
  commandPrefix,
  EMPTY_QUEUE,
  type ManagerRef,
  namesItem,
  nextQueue,
  nextQueueStep,
  opensWithRetroCommand,
  parseRemovals,
  type QueueEvent,
  type QueueRemoval,
  REQUEST_PLACEHOLDER,
  type RetroItem,
  type RetroPolicy,
  type RetroQueue,
  retroCommandText,
  stretchRefusal,
} from './retro-queue';
import { retroReader } from './retro-reader';
import { appendRunRecord, runRecord } from './run-log';

type AutoRetroApi = MainApi<
  typeof autoRetroManifest,
  ChannelShape,
  Record<never, never>,
  QualifiedEvents<'chat', ChatMainEvents> &
    QualifiedEvents<'managers', ManagersMainEvents>
>;

// The settle wait in ms: `settleSeconds` when it is a whole number of 0 or more, else the default.
function settleMs(settleSeconds: unknown): number {
  const isWholeSeconds =
    typeof settleSeconds === 'number' &&
    Number.isInteger(settleSeconds) &&
    settleSeconds >= 0;
  return (isWholeSeconds ? settleSeconds : DEFAULT_SETTLE_SECONDS) * 1000;
}

// The batch lead in ms: `batchLeadMinutes` when it is a number of 0 or more, else the manifest's default.
function batchLeadMs(batchLeadMinutes: unknown): number {
  const isLeadMinutes =
    typeof batchLeadMinutes === 'number' && batchLeadMinutes >= 0;
  return (
    (isLeadMinutes
      ? batchLeadMinutes
      : autoRetroManifest.settings.batchLeadMinutes) * 60_000
  );
}

function hostIdsText(items: readonly RetroItem[]): string {
  return items.flatMap((item) => item.hostIds).join(' ');
}

// `queue` with `served` at `at` (epoch ms) through the `served` event; `queue` itself when `at` is null or already
// its `served`.
function withServed(
  queue: RetroQueue,
  at: number | null,
  policy: RetroPolicy,
): RetroQueue {
  const isServedAlready =
    at === null || (queue.served !== null && Date.parse(queue.served) === at);
  return isServedAlready
    ? queue
    : nextQueue(queue, { kind: 'served', at }, policy);
}

// An entry the agent wrote: a reply, its thinking or a tool call.
function isAgentEntry(entry: ChatEntry): boolean {
  return (
    entry.kind === 'assistant' ||
    entry.kind === 'thinking' ||
    entry.kind === 'tool'
  );
}

type RetroPick = StrategyPick<RetroContribution>;

// Registers the `retro` reader with `contributions`, then queues a retro for each session the user closes, and each
// conversation a `/clear` ends, after it sent a message, each finished live compaction of a row `managers.everyRow` lists
// as a manager, each conversation chat carries on under a new host id (a worker's or plain row's as a `/clear` ends
// one, a manager's as its compaction does), and each `retroNow` run, when the picked retro strategy's `on` holds that
// trigger, in `queue.json` in the plugin data. A closing worker's item carries its manager, from
// `managers.workerClosed` or the link in
// `managers.everyRow`, whichever the close finds. It launches one unattended row at a time, in the picked strategy's
// folder with its command: the queued items, asked ones included, as one row per profile once the batch is due,
// `batchLeadMinutes` before the scheduled retro task in `scheduling.state` runs, held while that task is paused or
// missing. A timer wakes it at the next batch time. It first writes the run's request file in `requests/` when the
// command holds `{request}`; the file is deleted when its run closes or is dropped, and every other one at start.
// Each launched run appends its retro host id and each session's trigger and asked mark to `runs.jsonl`, kept past
// the run. It
// claims each retro row (launched, or restored with any installed strategy's command as its first message),
// and closes it `settleSeconds` after it reads done (`finished`) or lost, resting with no first turn run
// (`start-failed`). With no pick it queues nothing and logs why once per pick; a queued retro waits at the head until
// a pick returns. Every event, launch result, change of pick or of `scheduling.state`, batch time and `removeQueued`
// removal applies in one serial chain that starts once the queue is loaded and the strategies are read. Writes the retro
// rows and the queued count to `auto-retro.state`. A `queue.json` it cannot read is never written during that start. In
// the self-test it registers its layouts and reader, queues nothing and refuses `retroNow` and `removeQueued`.
// A demo session (`ephemeral` on chat's event) queues no retro. While the demo step is entered, the slot shows its
// row after the real rows and its queued count in place of the real one; the queue and `queue.json` never hold it.
export const autoRetroMainPart: MainPart<typeof autoRetroManifest> = {
  manifest: autoRetroManifest,
  start(api: AutoRetroApi) {
    const { services } = api;
    const { log } = services;
    api.layouts.register({ layoutTypes });
    const state = api.state.publish(autoRetroStateSlot);
    // The state the queue gives, last written, and the demo step's row and count shown over it.
    let real: AutoRetroState = { rows: [], queued: 0 };
    let demo: { rowId: string; queued: number } | null = null;
    // Set once the part is disposed, after which the demo step writes nothing.
    let isDisposed = false;
    const write = (next: AutoRetroState) => {
      real = next;
      state.set(
        demo === null
          ? next
          : { rows: [...next.rows, demo.rowId], queued: demo.queued },
      );
    };
    registerDemoSteps(services, {
      setDemo(next) {
        if (isDisposed) {
          return;
        }
        demo = next;
        write(real);
      },
    });
    const contributions = api.dependency(contributionsMainKey);
    const readerRegistration = contributions.registerFeature(
      'retro',
      retroReader,
    );
    if (services.runMode === 'selfTest') {
      write({ rows: [], queued: 0 });
      return {
        commands: {
          retroNow() {
            throw new Error('auto-retro queues no retro in the self-test');
          },
          removeQueued() {
            throw new Error('auto-retro removes no retro in the self-test');
          },
        },
        dispose() {
          readerRegistration.dispose();
        },
      };
    }
    const chat = api.dependency(chatMainKey);
    const sessions = api.dependency(sessionsMainKey);
    const rowsSlot = api.state.read(sessionsRowsSlot);
    const sessionSlot = api.state.read(chatSessionSlot);
    const entriesSlot = api.state.read(chatEntriesSlot);
    const harnessSlot = api.state.read(coreAgentHarnessesSlot);
    const file = createQueueFile(api.data);
    const requests = createRequestFiles(api.data, log);
    // The running launch's preparation (its request file's write), so `dispose` waits for it.
    let preparing: Promise<unknown> = Promise.resolve();
    const mailbox = api.dependency(mailboxMainKey);
    const managersSlot = api.state.read(managersEveryRowSlot);
    const schedulingSlot = api.state.read(schedulingStateSlot);
    // The timer that wakes the queue at the batch's next batch time; null while none is set.
    let batchTimer: number | null = null;
    // Each worker's manager `managers.workerClosed` named, by the worker's row id, until that row's close takes it.
    const workerManagers = new Map<string, ManagerRef>();

    let queue: RetroQueue = EMPTY_QUEUE;
    let isFileWritable = true;
    // True until chat's restore of the saved rows ends: only a row present or restored by then is claimed.
    let isRestoring = true;
    // The slot's rows, in join order.
    const rows: string[] = [];
    // Row ids whose first turn began, kept until the row leaves the side bar.
    const startedRows = new Set<string>();
    // Row ids whose current host's process exited, kept until the row leaves the side bar.
    const endedRows = new Set<string>();
    // Restored row ids whose history was read once chat's restore ended, kept until the row leaves the side bar.
    const restoredRows = new Set<string>();
    // Restored row ids whose history is not yet read, from the claim until chat reads it, to the token of the claim's
    // `loadHistory` call, so a call from an earlier claim of the same id acts on nothing. Such a row reads busy, since
    // its entries cannot yet say whether its retro ran; one chat can never read stays here, left open.
    const pendingHistoryRows = new Map<string, object>();
    // Each claimed row in its settle wait, to its timer.
    const settles = new Map<string, number>();

    // The unbound pick the last `retro not queued` line named, as JSON; null until one is logged and after a pick
    // binds again.
    let loggedUnboundPick: string | null = null;
    // The reason the last `retro batch held` line named; null until one is logged and once the batch is not held or
    // nothing waits for it.
    let loggedHeldReason: string | null = null;

    const retroStrategies = () =>
      contributions.strategies<RetroContribution>('retro');
    const retroPick = (): RetroPick =>
      pickStrategy(retroStrategies(), api.settings().strategy);
    // Every installed strategy's prefix, not the pick's alone, so a row an earlier pick launched still reads as a
    // retro row.
    const installedPrefixes = () =>
      retroStrategies().map((strategy) =>
        commandPrefix(strategy.value.command),
      );
    const policyOf = (pick: RetroPick): RetroPolicy => ({
      prefixes: installedPrefixes(),
      on: pick.kind === 'picked' ? pick.strategy.value.on : [],
    });

    const logNotQueued = (pick: Exclude<RetroPick, { kind: 'picked' }>) => {
      const pickJson = JSON.stringify(pick);
      if (pickJson === loggedUnboundPick) {
        return;
      }
      loggedUnboundPick = pickJson;
      log(`retro not queued: ${pickProblemText(retroReader.label, pick)}`);
    };

    const publish = () =>
      write({ rows: [...rows], queued: queue.queued.length });

    const clearSettle = (rowId: string) => {
      const timer = settles.get(rowId);
      if (timer !== undefined) {
        services.timers.clear(timer);
        settles.delete(rowId);
      }
    };

    // The transcript a restored row reads holds the turns run while the app was closed.
    const hasStarted = (rowId: string) =>
      startedRows.has(rowId) ||
      (restoredRows.has(rowId) && entriesSlot.get(rowId).some(isAgentEntry));

    const rowState = (
      rowId: string,
      info: ChatSessionInfo | undefined,
    ): RetroRowState =>
      pendingHistoryRows.has(rowId)
        ? 'busy'
        : retroRowState(info, {
            hasStarted: hasStarted(rowId),
            hasEnded: endedRows.has(rowId),
            isRestored: restoredRows.has(rowId),
          });

    const closeIfStillSettled = (rowId: string) => {
      settles.delete(rowId);
      const settledState = rowState(rowId, sessionSlot.get(rowId));
      if (settledState === 'busy') {
        return;
      }
      const isDone = settledState === 'done';
      log(
        isDone
          ? `retro ${rowId} finished`
          : `retro ${rowId} ended before its first turn; closing it`,
      );
      chat
        .close(rowId, isDone ? 'finished' : 'start-failed')
        .catch((error: unknown) =>
          log(`retro ${rowId} not closed: ${errorText(error)}`),
        );
    };

    // Starts a claimed row's settle wait when it turns done or lost, and drops that wait when it reads busy.
    const checkDone = (rowId: string, info: ChatSessionInfo | undefined) => {
      if (!rows.includes(rowId)) {
        return;
      }
      if (rowState(rowId, info) === 'busy') {
        clearSettle(rowId);
        return;
      }
      if (settles.has(rowId)) {
        return;
      }
      settles.set(
        rowId,
        services.timers.set(
          () => closeIfStillSettled(rowId),
          settleMs(api.settings().settleSeconds),
        ),
      );
    };

    const markStarted = (rowId: string) => {
      if (startedRows.has(rowId)) {
        return;
      }
      startedRows.add(rowId);
      checkDone(rowId, sessionSlot.get(rowId));
    };

    const joinRow = (rowId: string) => {
      if (!rows.includes(rowId)) {
        rows.push(rowId);
      }
    };

    // Reads a claimed restored row again once its history is read: its entries now say whether its retro ran.
    const historyRead = (rowId: string) => {
      pendingHistoryRows.delete(rowId);
      if (!rows.includes(rowId)) {
        return;
      }
      restoredRows.add(rowId);
      checkDone(rowId, sessionSlot.get(rowId));
    };

    // A row whose history chat can never read (its process runs in another app version) stays busy and open, never
    // closed under a guess; when it is the running retro, the queue drops the run as a missed restore does, and the
    // next queued item launches.
    const historyUnreadable = (rowId: string, reason: string) => {
      const host = rowsSlot.get(rowId)?.hostSessionId ?? null;
      const isRunningRow =
        host !== null && queue.running?.hostSessionId === host;
      if (!isRunningRow) {
        log(`retro ${rowId} left open: its history cannot be read (${reason})`);
        return;
      }
      log(
        `dropped retro ${host}: its history cannot be read (${reason}); row ${rowId} left open`,
      );
      return dropRunning();
    };

    // What chat's wait for a pending row's history came to, unless the row left or was claimed again since the call.
    const historyLoaded = (rowId: string, token: object, load: HistoryLoad) => {
      if (pendingHistoryRows.get(rowId) !== token) {
        return;
      }
      switch (load.kind) {
        case 'read':
          historyRead(rowId);
          return;
        case 'unreadable':
          return historyUnreadable(rowId, load.reason);
        case 'gone':
          return;
      }
    };

    // Asks chat for a pending row's history, outside the serial chain so a slow read holds no other event. Chat
    // resolves once it has read the history, waiting through chat's restore, the row's attach, a harness wait, a
    // missing harness or profile and a host list the session host refused; or once it never can
    // (`historyUnreadable`); or once the row is gone. A rejected read reads the entries as they are.
    const readHistory = (rowId: string) => {
      const token = {};
      pendingHistoryRows.set(rowId, token);
      chat.loadHistory(rowId).then(
        (load) => serial(() => historyLoaded(rowId, token, load)),
        (error: unknown) =>
          serial(() => {
            if (pendingHistoryRows.get(rowId) !== token) {
              return;
            }
            log(`retro ${rowId} history not read: ${errorText(error)}`);
            historyRead(rowId);
          }),
      );
    };

    // Claims a restored retro row and reads its history.
    const claimRestored = (rowId: string) => {
      if (rows.includes(rowId)) {
        return;
      }
      rows.push(rowId);
      readHistory(rowId);
      publish();
      checkDone(rowId, sessionSlot.get(rowId));
    };

    const leaveRow = (rowId: string) => {
      startedRows.delete(rowId);
      endedRows.delete(rowId);
      restoredRows.delete(rowId);
      pendingHistoryRows.delete(rowId);
      clearSettle(rowId);
      const index = rows.indexOf(rowId);
      if (index !== -1) {
        rows.splice(index, 1);
        publish();
      }
    };

    // Runs `step` after every earlier step settled, so each applies to the state the last one left.
    let chain: Promise<unknown> = Promise.resolve();
    const serial = (step: () => unknown) => {
      chain = chain
        .then(() => (isDisposed ? undefined : step()))
        .catch((error: unknown) =>
          log(`retro step failed: ${errorText(error)}`),
        );
    };

    const save = async (): Promise<string | null> => {
      if (!isFileWritable) {
        return null;
      }
      try {
        await file.save(queue);
        return null;
      } catch (error) {
        log(`queue.json not written: ${errorText(error)}`);
        return errorText(error);
      }
    };

    // The batch state of the scheduled retro that runs `command`'s first word, given `served`; no
    // `scheduling.state` reads as no task.
    const batchStateOf = (served: string | null, command: string): BatchState =>
      batchState({
        task: findRetroTask(schedulingSlot.get()?.tasks ?? [], command),
        command,
        served: served === null ? null : Date.parse(served),
        leadMs: batchLeadMs(api.settings().batchLeadMinutes),
        now: services.clock.now(),
      });

    const clearBatchTimer = () => {
      if (batchTimer !== null) {
        services.timers.clear(batchTimer);
        batchTimer = null;
      }
    };

    const setBatchTimer = (batch: BatchState) => {
      if (batch.kind !== 'waits') {
        return;
      }
      batchTimer = services.timers.set(() => {
        batchTimer = null;
        serial(() => commit(queue));
      }, batch.at - services.clock.now());
    };

    // Logs `retro batch held: <reason>` once per reason while `next` holds an item that waits for the batch.
    const logBatchHeld = (batch: BatchState, next: RetroQueue) => {
      const reason =
        batch.kind === 'held' && next.queued.length > 0 ? batch.reason : null;
      if (reason !== null && reason !== loggedHeldReason) {
        log(`retro batch held: ${reason}`);
      }
      loggedHeldReason = reason;
    };

    // `next` under `pick`: its `served` saved and, when none runs, the next run moved from the queue. A due batch with
    // no run going launches every queued retro and marks its occurrence served at that launch, so a retro queued
    // during the batch's run waits for the next batch and no session is retro'd twice in one day. Logs a held batch
    // and sets the batch timer.
    const launchingQueue = (
      next: RetroQueue,
      pick: Extract<RetroPick, { kind: 'picked' }>,
    ): RetroQueue => {
      const policy = policyOf(pick);
      const { command } = pick.strategy.value;
      const currentBatch = batchStateOf(next.served, command);
      const withStateServed = withServed(next, currentBatch.served, policy);
      const launching = nextQueue(
        withStateServed,
        { kind: 'launching', batch: currentBatch.kind },
        policy,
      );
      const servesOccurrence =
        currentBatch.kind === 'due' && withStateServed.running === null;
      const served = servesOccurrence
        ? withServed(launching, currentBatch.occurrence, policy)
        : launching;
      const batch = servesOccurrence
        ? batchStateOf(served.served, command)
        : currentBatch;
      logBatchHeld(batch, served);
      setBatchTimer(batch);
      return served;
    };

    // Takes `next` as the queue and, while a strategy is picked, keeps the batch's `served` and moves the next run to
    // running when none runs; then saves, writes the slot and launches the new run with the picked strategy. With no
    // pick nothing is queued to run and no batch timer is set.
    const commit = async (next: RetroQueue) => {
      clearBatchTimer();
      const pick = retroPick();
      queue = pick.kind === 'picked' ? launchingQueue(next, pick) : next;
      const isNewRun = next.running === null && queue.running !== null;
      const saveError = await save();
      publish();
      if (isNewRun && queue.running !== null && pick.kind === 'picked') {
        void launch(queue.running.items, pick.strategy);
      }
      return saveError;
    };

    const apply = (event: QueueEvent) =>
      commit(nextQueue(queue, event, policyOf(retroPick())));

    // Drops the running retro as a missed restore, deleting its request file first.
    const dropRunning = async () => {
      const { running } = queue;
      if (running !== null) {
        await requests.remove(running.items);
      }
      return apply({ kind: 'restoreMissed' });
    };

    // Whether `event` would queue a new retro under a pick whose `on` holds every trigger.
    const wouldQueueUnderAPick = (event: QueueEvent) =>
      nextQueueStep(queue, event, {
        prefixes: installedPrefixes(),
        on: RETRO_TRIGGERS,
      }).added?.kind === 'queued';

    // `apply`, logging the item `event` queued or the queued item it merged into, or why a trigger that would queue
    // one under a pick queued none.
    const applyLoggingQueued = (event: QueueEvent) => {
      const pick = retroPick();
      const { queue: next, added } = nextQueueStep(
        queue,
        event,
        policyOf(pick),
      );
      if (added?.kind === 'queued') {
        log(
          `queued retro of ${hostIdsText([added.item])} (${next.queued.length} queued)`,
        );
      } else if (added?.kind === 'merged') {
        log(
          `merged into the queued retro of ${hostIdsText([added.item])}, now ${added.item.trigger ?? 'close'} up to ${added.item.until ?? 'its end'} (${next.queued.length} queued)`,
        );
      } else if (pick.kind !== 'picked' && wouldQueueUnderAPick(event)) {
        logNotQueued(pick);
      }
      return commit(next);
    };

    // The mail `item`'s row sent, was sent or was copied up to its `until`; none for an item with no row or range, or
    // when the mailbox read fails.
    const requestMessages = async (
      item: RetroItem,
    ): Promise<readonly RowMail[]> => {
      if (item.rowId === undefined || item.until === undefined) {
        return [];
      }
      try {
        return await mailbox.messagesOf(item.rowId, Date.parse(item.until));
      } catch (error) {
        log(
          `retro request of ${hostIdsText([item])}: mailbox messages not read: ${errorText(error)}`,
        );
        return [];
      }
    };

    // Writes the request file of the run of `items`, with each item's mail; false, logged, when the write fails.
    const writeRequest = async (
      items: readonly RetroItem[],
    ): Promise<boolean> =>
      requests.write(items, await Promise.all(items.map(requestMessages)));

    // A run of one item takes its title; a batch of several, `Retro: <n> sessions`. Each launched run is recorded in
    // `runs.jsonl`, which outlives its request file.
    const launched = async (items: readonly RetroItem[], rowId: string) => {
      const host = rowsSlot.get(rowId)?.hostSessionId ?? null;
      if (host === null) {
        log(`retro row ${rowId} gone at launch`);
        await requests.remove(items);
        await apply({ kind: 'launchFailed' });
        return;
      }
      joinRow(rowId);
      await apply({ kind: 'launched', hostSessionId: host });
      await appendRunRecord(
        api.data,
        log,
        runRecord(items, host, services.clock.now()),
      );
      const title =
        items.length === 1 ? items[0].title : `Retro: ${items.length} sessions`;
      if (title !== null) {
        sessions.setTitle(rowId, 'user', title);
      }
      log(`launched retro ${rowId} for ${hostIdsText(items)}`);
      checkDone(rowId, sessionSlot.get(rowId));
    };

    // Launches the run of `items` outside the serial chain, under the first item's profile, which every item shares.
    // A command holding `{request}` first writes the run's request file and names its full path; a write that fails
    // drops the run as a failed launch does, and the next one launches. `dispose` waits for the write, and a launch
    // whose write ends after it launches nothing.
    const launch = async (
      items: readonly RetroItem[],
      strategy: Strategy<RetroContribution>,
    ) => {
      const { command } = strategy.value;
      const hasRequest = command.includes(REQUEST_PLACEHOLDER);
      if (hasRequest) {
        const written = writeRequest(items);
        preparing = written;
        if (!(await written)) {
          serial(() => apply({ kind: 'launchFailed' }));
          return;
        }
      }
      if (isDisposed) {
        return;
      }
      const requestPath = hasRequest
        ? services.paths.join(api.dataFolder, requestFilePath(items))
        : null;
      chat
        .launch({
          projectDir: services.paths.expandTilde(
            strategy.value.folder,
            services.homeDir,
          ),
          profile: items[0].profile,
          message: {
            text: writtenBy(
              { app: autoRetroManifest.id },
              retroCommandText(
                command,
                items.flatMap((item) => item.hostIds),
                requestPath,
              ),
            ),
            images: [],
          },
          unattended: true,
        })
        .then(
          (rowId) => serial(() => launched(items, rowId)),
          (error: unknown) =>
            serial(async () => {
              log(
                `retro launch failed for ${hostIdsText(items)}: ${errorText(error)}`,
              );
              await requests.remove(items);
              return apply({ kind: 'launchFailed' });
            }),
        );
    };

    // A close of the running row deletes its request file and logs the lost retro unless the row already read done:
    // closed `finished`, or in its settle wait when the close was emitted (`isSettling`). `at` and `manager` are read
    // at the emit.
    const closed = async (
      event: ChatMainEvents['sessionClosed'],
      isSettling: boolean,
      at: number,
      manager: ManagerRef | null,
    ) => {
      const { running } = queue;
      const isRunningRow = running?.hostSessionId === event.hostSessionId;
      const isDone = event.reason === 'finished' || isSettling;
      if (running !== null && isRunningRow) {
        if (!isDone) {
          log(
            `retro ${event.sessionId} closed before done; ${hostIdsText(running.items)} not analyzed`,
          );
        }
        await requests.remove(running.items);
      }
      return applyLoggingQueued({ kind: 'closed', ...event, at, manager });
    };

    // The manager of row `rowId` at its close: the one `managers.workerClosed` kept, else the row's link in
    // `managers.everyRow`, which the managers part drops only after that event; null for a row no manager holds. Its
    // title is the manager row's editable title, else its label, as the managers part titles it.
    const managerAtClose = (rowId: string): ManagerRef | null => {
      const kept = workerManagers.get(rowId);
      if (kept !== undefined) {
        workerManagers.delete(rowId);
        return kept;
      }
      const managerRowId = managersSlot.get()?.workers[rowId];
      const managerRow =
        managerRowId === undefined ? undefined : rowsSlot.get(managerRowId);
      const hostId = managerRow?.hostSessionId ?? null;
      if (managerRow === undefined || hostId === null) {
        return null;
      }
      return {
        hostId,
        title: editableTitle(managerRow.titles) || managerRow.label,
      };
    };

    const watchRestore = (host: string) => {
      services.timers.set(
        () =>
          serial(() => {
            const isStillRunning = queue.running?.hostSessionId === host;
            const hasRow = [...rowsSlot.all().values()].some(
              (row) => row.hostSessionId === host,
            );
            if (!isStillRunning || hasRow) {
              return;
            }
            log(`dropped retro ${host}: its row did not come back`);
            return dropRunning();
          }),
        RESTORE_WAIT_MS,
      );
    };

    const begin = async () => {
      await contributions.ready;
      const before = queue.running;
      queue = nextQueue(
        queue,
        {
          kind: 'started',
          profiles: registeredProfiles(harnessSlot.all()).map(
            (profile) => profile.name,
          ),
        },
        policyOf(retroPick()),
      );
      if (before?.hostSessionId != null && queue.running === null) {
        log(
          `dropped retro ${before.hostSessionId}: profile ${before.items[0].profile} is gone`,
        );
      }
      // Also deletes the file of a run the start just dropped or put back in the queue.
      await requests.sweep(queue.running?.items ?? null);
      // Claims a retro row present at start or restored before chat's restore ends — one `launched` holds, or one
      // the queue lost that opens with an installed strategy's command. A row that joins later, a resumed or
      // hand-started retro included, is left alone; a launch claims its own row in `launched`. A row chat restores
      // joins before its titles are set, so its first message is read at its `sessionOpened` instead.
      followRows(rowsSlot, {
        added(row) {
          if (!isRestoring) {
            return;
          }
          const isLaunchedRow =
            row.hostSessionId !== null &&
            queue.launched.includes(row.hostSessionId);
          if (
            isLaunchedRow ||
            opensWithRetroCommand(row.titles, installedPrefixes())
          ) {
            claimRestored(row.sessionId);
          }
        },
        removed: leaveRow,
      });
      await commit(queue);
      const host = queue.running?.hostSessionId ?? null;
      if (host !== null) {
        watchRestore(host);
      }
    };

    // True, logged, for a demo session's event. Its row is gone before chat fires its close, so the event's
    // `ephemeral` tells it apart.
    const skipsDemoSession = (event: {
      sessionId: string;
      ephemeral?: true;
    }) => {
      if (event.ephemeral !== true) {
        return false;
      }
      log(`ignored demo session ${event.sessionId}`);
      return true;
    };

    const isManagerRow = (rowId: string) =>
      managersSlot.get()?.managers[rowId] !== undefined;

    // Read at the emit: before the step runs, chat deletes the row's `chat.session` entry right after the emit, and
    // `endClosed` ends a session that is not running at once, dropping its sessions row; either clears the wait.
    // The manager is read here too: the managers part drops the link from `managers.everyRow` in its own step.
    api.events.on('chat.sessionClosed', (event) => {
      if (skipsDemoSession(event)) {
        return;
      }
      const isSettling = settles.has(event.sessionId);
      const at = services.clock.now();
      const manager = managerAtClose(event.sessionId);
      serial(() => closed(event, isSettling, at, manager));
    });
    // Kept for the worker's close, which may come before or after this event, and joined onto a close item already
    // queued.
    api.events.on('managers.workerClosed', (event) => {
      const hostId = rowsSlot.get(event.managerRowId)?.hostSessionId ?? null;
      if (hostId === null) {
        log(`manager of ${event.workerRowId} not kept: no host id`);
        return;
      }
      const manager: ManagerRef = { hostId, title: event.managerTitle };
      workerManagers.set(event.workerRowId, manager);
      serial(() =>
        apply({ kind: 'workerClosed', sessionId: event.workerRowId, manager }),
      );
    });
    // Read at the emit: a restored row's replayed history emits with `replayed` true.
    api.events.on(
      'chat.agentEvent',
      ({ sessionId, hostSessionId, event, replayed }) => {
        if (replayed || event.type !== 'compactionEnded') {
          return;
        }
        if (event.outcome !== 'done' || !isManagerRow(sessionId)) {
          return;
        }
        const row = rowsSlot.get(sessionId);
        const profile = chat.profileOf(sessionId);
        if (row === undefined || profile === null) {
          log(
            `retro of manager ${sessionId} not queued: ${row === undefined ? 'no row' : 'no profile'}`,
          );
          return;
        }
        const { at } = event;
        serial(() =>
          applyLoggingQueued({
            kind: 'managerCompacted',
            sessionId,
            hostSessionId,
            at,
            profile,
            titles: row.titles,
          }),
        );
      },
    );
    // Chat's restore opens a row, sets its titles, then emits this, so a restored row's first message is known here
    // and not at its `added`. A resumed or launched row is left to its own path.
    api.events.on('chat.sessionOpened', ({ sessionId, origin }) => {
      if (origin !== 'restored') {
        return;
      }
      serial(() => {
        const row = rowsSlot.get(sessionId);
        const isRetroRow =
          row !== undefined &&
          opensWithRetroCommand(row.titles, installedPrefixes());
        if (isRetroRow) {
          claimRestored(sessionId);
        }
      });
    });
    api.events.on('chat.sessionCleared', (event) => {
      if (skipsDemoSession(event)) {
        return;
      }
      const at = services.clock.now();
      serial(() =>
        applyLoggingQueued({
          kind: 'cleared',
          sessionId: event.sessionId,
          oldHostSessionId: event.oldHostSessionId,
          newHostSessionId: event.newHostSessionId,
          profile: event.profile,
          titles: event.titles,
          sent: event.sent,
          at,
        }),
      );
    });
    api.events.on('chat.conversationCarried', (event) => {
      if (skipsDemoSession(event)) {
        return;
      }
      const isManager = isManagerRow(event.sessionId);
      serial(() =>
        applyLoggingQueued({
          kind: 'carried',
          sessionId: event.sessionId,
          fromHostSessionId: event.fromHostSessionId,
          toHostSessionId: event.toHostSessionId,
          profile: event.profile,
          titles: event.titles,
          sent: event.sent,
          at: event.at,
          isManager,
        }),
      );
    });
    api.events.on('chat.turnStarted', ({ sessionId }) =>
      serial(() => markStarted(sessionId)),
    );
    // Recorded at the emit, so an exit before `launched` joins the row is still known; an older host's exit after a
    // `/clear` is not the row's.
    api.events.on('chat.processEnded', (event) => {
      if (event.ephemeral === true) {
        return;
      }
      const isCurrentHost =
        rowsSlot.get(event.sessionId)?.hostSessionId === event.hostSessionId;
      if (isCurrentHost) {
        endedRows.add(event.sessionId);
      }
      serial(() =>
        checkDone(event.sessionId, sessionSlot.get(event.sessionId)),
      );
    });
    sessionSlot.on((sessionId, info) => {
      if (!rows.includes(sessionId)) {
        return;
      }
      if (info !== undefined && info.activity !== 'idle') {
        startedRows.add(sessionId);
      }
      checkDone(sessionId, info);
    });
    // A change of strategies or of a setting may change the pick, and one of a setting or of `scheduling.state` the
    // batch; `commit` then launches a retro queued while none was picked or the batch was not due. A pick that binds
    // again lets the next unbound pick log.
    const repick = () =>
      serial(() => {
        if (retroPick().kind === 'picked') {
          loggedUnboundPick = null;
        }
        return commit(queue);
      });
    const strategiesWatch = contributions.onChanged('retro', repick);
    const schedulingWatch = schedulingSlot.on(repick);
    api.onSettingsChanged(repick);

    // Queues an asked retro of the calling session up to now, with `note`, or throws why it will not. It returns
    // before the queue step runs.
    const queueAskedRetro = (
      callerSessionId: string | undefined,
      note: string,
    ) => {
      if (callerSessionId === undefined) {
        throw new Error('auto-retro.retroNow needs a calling session');
      }
      const row = rowsSlot.get(callerSessionId);
      const host = row?.hostSessionId ?? null;
      if (row === undefined || host === null) {
        throw new Error('the calling session has no host session id yet');
      }
      const line = note.trim();
      const isOneLine = line !== '' && !/[\n\r]/.test(line);
      if (!isOneLine) {
        throw new Error('note: one line of text, not empty');
      }
      const profile = chat.profileOf(callerSessionId);
      if (profile === null) {
        throw new Error('the calling session has no profile');
      }
      const pick = retroPick();
      if (pick.kind !== 'picked') {
        throw new Error(
          `no retro strategy is picked: ${pickProblemText(retroReader.label, pick)}`,
        );
      }
      const refusal = stretchRefusal(
        queue,
        policyOf(pick),
        'asked',
        host,
        row.titles,
      );
      if (refusal !== null) {
        throw new Error(refusal);
      }
      const at = services.clock.now();
      serial(() =>
        applyLoggingQueued({
          kind: 'asked',
          sessionId: callerSessionId,
          hostSessionId: host,
          at,
          note: line,
          profile,
          titles: row.titles,
        }),
      );
    };

    const removeNamed = (entries: readonly QueueRemoval[]) => {
      const event: QueueEvent = { kind: 'removed', entries };
      const next = nextQueue(queue, event, policyOf(retroPick()));
      const removed = queue.queued.filter(
        (item) => !next.queued.includes(item),
      );
      const unmatched = entries.filter(
        (entry) => !queue.queued.some((item) => namesItem(entry, item)),
      );
      log(
        `removed ${removed.length} queued retros; ${unmatched.length} of the named entries were not queued as named`,
      );
      for (const item of removed) {
        log(
          `removed queued retro of ${hostIdsText([item])} up to ${item.until ?? 'its end'}: ${item.title ?? 'untitled'}`,
        );
      }
      return commit(next);
    };

    const loading = file.load().then(
      (loaded) => {
        queue = loaded;
      },
      (error: unknown) => {
        isFileWritable = false;
        log(`queue.json not read: ${errorText(error)}`);
      },
    );

    const removeQueued = async (text: string) => {
      const entries = parseRemovals(text);
      await loading;
      if (!isFileWritable) {
        throw new Error(
          'queue.json was not read at start, so no queued retro is removed',
        );
      }
      let failure: Error | null = new Error(
        'the part stopped before the removal ran, so nothing was removed',
      );
      serial(async () => {
        try {
          const saveError = await removeNamed(entries);
          failure =
            saveError === null
              ? null
              : new Error(
                  `queue.json was not written (${saveError}): the items left the running queue, so run the command again`,
                );
        } catch (error) {
          failure = new Error(`the removal failed: ${errorText(error)}`);
          throw error;
        }
      });
      await chain;
      if (failure !== null) {
        throw failure;
      }
    };

    chain = loading;
    serial(begin);
    chat.restored().then(() =>
      serial(() => {
        isRestoring = false;
      }),
    );

    return {
      commands: {
        retroNow: ({ arg, callerSessionId }) =>
          queueAskedRetro(callerSessionId, arg.note),
        removeQueued: ({ arg }) => removeQueued(arg.entries),
      },
      async dispose() {
        await chain;
        isDisposed = true;
        await preparing;
        clearBatchTimer();
        strategiesWatch.dispose();
        schedulingWatch.dispose();
        readerRegistration.dispose();
        if (demo !== null) {
          demo = null;
          state.set(real);
        }
        await file.settled();
      },
    };
  },
};
