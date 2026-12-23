import type { FactoryContribution } from '../../../contracts/contributions';
import {
  coreModeSlot,
  coreWindowFocusedSlot,
} from '../../../contracts/core-state';
import type { Disposable } from '../../../contracts/disposable';
import { isMissingFile } from '../../../contracts/files';
import type {
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import { callEach } from '../../../shared/call-each';
import { errorText, isStoppedRun } from '../../../shared/error-text';
import { isSameJson } from '../../../shared/json';
import { writtenBy } from '../../../shared/written-by';
import {
  type ChatMainEvents,
  chatMainKey,
  chatSessionSlot,
} from '../../chat/contract';
import {
  contributionsMainKey,
  pickProblemText,
  pickStrategy,
  type Strategy,
} from '../../contributions/contract';
import {
  type ScheduledTaskView,
  schedulingStateSlot,
} from '../../scheduling/contract';
import { sessionsMainKey, sessionsRowsSlot } from '../../sessions/contract';
import {
  FACTORY_MODE_QUALIFIED_ID,
  type FactoryChannel,
  type FactoryDecisionsFile,
  type FactoryReport,
  type FactoryState,
  factoryStateSlot,
} from '../contract';
import layoutTypes from '../layouts/layout.d.ts?raw';
import { factoryManifest } from '../manifest';
import {
  decide as decideFinding,
  decisionsFile,
  finishApply,
  pruneDecisions,
  recordStep,
  startApply,
  undecide as undecideFinding,
} from './decisions';
import { registerDemoSteps } from './demo-steps';
import { DECISIONS_PLACEHOLDER, factoryReader } from './factory-reader';
import {
  createFactoryStore,
  EMPTY_FACTORY_STORE,
  type FactoryStore,
} from './factory-store';
import { type ReportOutcome, runReport } from './report-run';
import {
  type JoinResult,
  joinSchedule,
  nextLocalMidnight,
  toDecideOf,
  weekStartOf,
} from './schedule-join';
import { factorySelfTestScript } from './selftest-script';
import { REPORT_FACTORY_STEP_TOOL, startStepTool } from './step-tool';
import { finishedFactoryRuns, isBatchDone, localDay } from './surfacing';

type FactoryApi = MainApi<
  typeof factoryManifest,
  FactoryChannel,
  Record<never, never>,
  QualifiedEvents<'chat', ChatMainEvents>
>;

// The `apply` step result the finish gives a decision no step reported.
const NO_RESULT = 'no result reported';

// The quiet after the last change under a watched path before the report runs again.
export const WATCH_DEBOUNCE_MS = 2000;

// The detail of each step a held sample's apply finishes.
export const SAMPLE_APPLY_DETAIL = 'sample: nothing applied';

// A sample a demo step or the self-test holds: the state published in place of main's, its decisions, failures and
// apply kept as a store so the decision changes run on it, and its apply's pending finish tick.
interface HeldSample {
  state: FactoryState;
  store: FactoryStore;
  applyTick: number | null;
}

// Registers the `factory` reader with `contributions`, then runs the picked strategy's `report.py report` at each
// pick, on `factory.refresh`, 2 s after the last change under a folder the last good report's `watch` names, and at a
// local midnight that finds no report of this week. Runs are serial, and a pick change, an unbound pick and the stop
// each start a new generation: the run in flight is stopped and its result dropped. Joins the report with
// `scheduling.state` on every change of either and at the next instant a row would change by time alone, and writes
// the whole `factory.state` on each change.
// Keeps the decisions, the apply and the surfacing marks in `store.json` (`createFactoryStore`): every handler reads
// and changes the one in-memory store synchronously, after the load, and each change saves it and joins again. Apply
// writes the decisions file and launches the apply session through chat, which reports each decision through
// `report_factory_step`; the apply finishes on the session's first turn end with no step pending, on a step that
// leaves none pending while the row rests idle, on its close, or on its crash, then runs the report again. Each join
// counts the unseen finished factory runs, marks them seen while Factory mode shows, and once the day's factory runs
// are done publishes the day in `batchToastDay` until a page's `batchToastShown` says it showed the toast; the next
// window focus opens Factory mode when the batch finished unfocused.
// `holdSample`, handed to the demo step and the self-test, publishes a sample state until its dispose: meanwhile no
// report runs, no watch or join publishes, no surfacing acts, and decide, undecide and apply change the sample alone,
// its apply finishing on the next timer tick with nothing written and no session launched. The dispose publishes the
// real state and runs the report.
export const factoryMainPart: MainPart<typeof factoryManifest> = {
  manifest: factoryManifest,
  start(api: FactoryApi) {
    const { services } = api;
    const { log } = services;
    const contributions = api.dependency(contributionsMainKey);
    const readerRegistration = contributions.registerFeature(
      'factory',
      factoryReader,
    );
    const state = api.state.publish(factoryStateSlot);
    const scheduling = api.state.read(schedulingStateSlot);
    const chat = api.dependency(chatMainKey);
    const sessions = api.dependency(sessionsMainKey);
    const chatSessions = api.state.read(chatSessionSlot);
    const sessionRows = api.state.read(sessionsRowsSlot);
    const shownMode = api.state.read(coreModeSlot);
    const windowFocused = api.state.read(coreWindowFocusedSlot);
    const storeFile = createFactoryStore(api.data, log);

    let isDisposed = false;
    let isReady = false;
    let status: FactoryState['status'] = 'loading';
    let error: string | null = null;
    // The last good report of the current pick.
    let report: FactoryReport | null = null;
    let join: JoinResult | null = null;
    // The picked strategy; null while unbound or before contributions are ready.
    let picked: Strategy<FactoryContribution> | null = null;
    // The last pick read, as JSON, so an unchanged pick is not taken again.
    let pickJson: string | null = null;

    // Raised by a pick change, an unbound pick and the stop; a run that ends under an older one is dropped.
    let generation = 0;
    let running: AbortController | null = null;
    let runsAgain = false;

    // The watched folders, sorted, as JSON; null when none is watched.
    let watchedJson: string | null = null;
    let watches: Disposable[] = [];
    let debounceTimer: number | null = null;
    let joinTimer: number | null = null;
    // Whether the armed join timer fires at a local midnight.
    let joinTimerAtMidnight = false;

    // The store as loaded and changed since; `EMPTY_FACTORY_STORE`, never saved, until the load ends.
    let store: FactoryStore = EMPTY_FACTORY_STORE;
    let isStoreLoaded = false;
    // The finished factory runs of the week not marked seen, as of the last join.
    let unseen = 0;
    // The pick's problem while unbound; null while a strategy is picked or before contributions are ready.
    let pickProblem: string | null = null;
    // True while the next-focus `factory.open` runs.
    let isOpening = false;
    // The sample published in place of the real state; null while none is held.
    let held: HeldSample | null = null;

    const write = (current: JoinResult) =>
      state.set({
        status,
        error,
        unseen,
        batchToastDay: store.batchToastDay,
        week: current.week,
        tasks: current.tasks,
        report,
        decisions: store.decisions,
        failures: store.failures,
        apply: {
          phase: store.apply.phase,
          sessionRow: store.apply.sessionRow,
          steps: store.apply.steps,
        },
      });

    const saveStore = (next: FactoryStore) => {
      store = next;
      storeFile
        .save(next)
        .catch((caught: unknown) =>
          log(`store.json not saved: ${errorText(caught)}`),
        );
    };

    // Takes the batch's day: a toast left for a page to show unless the user sees Factory mode now, and the next
    // focus opens the mode when the window is not focused.
    const takeBatch = (next: FactoryStore, today: string): FactoryStore => {
      const isFocused = services.window.isFocused();
      const isModeShown = shownMode.get() === FACTORY_MODE_QUALIFIED_ID;
      const isSeenNow = isModeShown && isFocused;
      return {
        ...next,
        toastedDay: isSeenNow ? today : next.toastedDay,
        batchToastDay: isSeenNow ? null : today,
        openPendingDay: isFocused ? next.openPendingDay : today,
      };
    };

    // Counts the unseen finished factory runs, marks them all seen while Factory mode shows, prunes the seen marks to
    // the week's runs, drops an earlier day's waiting toast, and takes a done batch the day has not taken. Saves the
    // store when it changed. While the report or the scheduling state is missing no row is backed, so no run counts
    // and the seen marks stay as they are.
    const updateSurfacing = (
      current: JoinResult,
      tasks: readonly ScheduledTaskView[],
      now: number,
    ) => {
      const runs = finishedFactoryRuns(tasks, current.tasks, weekStartOf(now));
      const isModeShown = shownMode.get() === FACTORY_MODE_QUALIFIED_ID;
      const isJoinWhole = report !== null && scheduling.get() !== undefined;
      let seenRuns = store.seenRuns;
      if (isJoinWhole) {
        seenRuns = isModeShown
          ? runs
          : store.seenRuns.filter((run) => runs.includes(run));
      }
      unseen = runs.filter((run) => !seenRuns.includes(run)).length;
      const today = localDay(now);
      const isToastStale =
        store.batchToastDay !== null && store.batchToastDay !== today;
      let next: FactoryStore = {
        ...store,
        seenRuns,
        batchToastDay: isToastStale ? null : store.batchToastDay,
      };
      const isBatchTaken =
        store.toastedDay === today || store.batchToastDay === today;
      if (isBatchDone(current.tasks, tasks, now) && !isBatchTaken) {
        next = takeBatch(next, today);
      }
      if (!isSameJson(next, store)) {
        saveStore(next);
      }
    };

    const armJoinTimer = (now: number, nextChangeAt: number | null) => {
      if (joinTimer !== null) {
        services.timers.clear(joinTimer);
        joinTimer = null;
      }
      if (nextChangeAt === null) {
        return;
      }
      joinTimerAtMidnight = nextChangeAt === nextLocalMidnight(now);
      joinTimer = services.timers.set(joinTimerFired, nextChangeAt - now);
    };

    // Joins the report with the scheduled tasks at the clock's now, writes the state and arms the join timer; does
    // nothing while a sample is held, whose dispose joins again.
    const rejoin = () => {
      if (held !== null) {
        return;
      }
      const now = services.clock.now();
      const tasks = scheduling.get()?.tasks ?? [];
      join = joinSchedule({ tasks, report, decisions: store.decisions, now });
      if (isStoreLoaded) {
        updateSurfacing(join, tasks, now);
      }
      write(join);
      armJoinTimer(now, join.nextChangeAt);
    };

    // Saves `next` and joins again, since `toDecide` reads the decisions.
    const change = (next: FactoryStore) => {
      saveStore(next);
      rejoin();
    };

    // Drops the decisions and failures of findings the last good report no longer lists.
    const prune = () => {
      if (!isStoreLoaded || report === null) {
        return;
      }
      const pruned = pruneDecisions(store, report);
      if (!isSameJson(pruned, store)) {
        saveStore(pruned);
      }
    };

    const clearDebounce = () => {
      if (debounceTimer !== null) {
        services.timers.clear(debounceTimer);
        debounceTimer = null;
      }
    };

    const disposeWatches = () => {
      for (const watch of watches) {
        watch.dispose();
      }
      watches = [];
      watchedJson = null;
    };

    // Stops the run in flight and drops any run still to come, so no result of the current generation lands.
    const raiseGeneration = () => {
      generation += 1;
      runsAgain = false;
      running?.abort();
      running = null;
    };

    // Runs the report, or once more after the run in flight; nothing while a sample is held, whose dispose runs it.
    const requestRun = () => {
      if (picked === null || held !== null) {
        return;
      }
      if (running !== null) {
        runsAgain = true;
        return;
      }
      void startRun(picked);
    };

    const changeSeen = () => {
      clearDebounce();
      debounceTimer = services.timers.set(() => {
        debounceTimer = null;
        requestRun();
      }, WATCH_DEBOUNCE_MS);
    };

    const watchFailed = (path: string) => {
      log(`watch failed: ${path}`);
      // The next good report watches every folder again.
      watchedJson = null;
      requestRun();
    };

    const watchFolder = (path: string): Disposable | null => {
      try {
        return services.files.watch(path, changeSeen, {
          recursive: true,
          onMissed: changeSeen,
          onError: () => watchFailed(path),
        });
      } catch (caught) {
        log(`watch failed: ${path}: ${errorText(caught)}`);
        return null;
      }
    };

    // Watches each folder `watched.watch` names, skipping and logging a missing one, and replaces the watch set only
    // when the sorted folder list changed. `files.watch` makes a missing folder, so it is never called on one.
    const watchReport = async (
      watched: FactoryReport,
      runGeneration: number,
    ) => {
      const folders: string[] = [];
      for (const path of [...new Set(watched.watch)].toSorted()) {
        const found = await services.files.stat(path);
        if (found?.isFolder === true) {
          folders.push(path);
        } else {
          log(`not watched (missing): ${path}`);
        }
      }
      const isCurrent = !isDisposed && runGeneration === generation;
      const json = JSON.stringify(folders);
      if (!isCurrent || json === watchedJson) {
        return;
      }
      disposeWatches();
      watchedJson = json;
      watches = folders
        .map(watchFolder)
        .filter((watch): watch is Disposable => watch !== null);
    };

    const landOutcome = (outcome: ReportOutcome, runGeneration: number) => {
      if (outcome.ok) {
        status = 'ready';
        error = null;
        report = outcome.report;
        prune();
        watchReport(outcome.report, runGeneration).catch((caught: unknown) =>
          log(`watch not set: ${errorText(caught)}`),
        );
      } else {
        status = 'error';
        error = outcome.error;
      }
      rejoin();
    };

    const startRun = async (strategy: Strategy<FactoryContribution>) => {
      const runGeneration = generation;
      const controller = new AbortController();
      running = controller;
      const script = services.paths.join(
        strategy.source.root,
        strategy.value.report,
      );
      let outcome: ReportOutcome | null = null;
      try {
        outcome = await runReport(
          {
            files: services.files,
            processes: services.processes,
            log,
            signal: controller.signal,
          },
          script,
        );
      } catch (caught) {
        if (!isStoppedRun(caught)) {
          log(`report.py: ${errorText(caught)}`);
        }
      } finally {
        if (running === controller) {
          running = null;
        }
      }
      if (isDisposed || runGeneration !== generation) {
        return;
      }
      if (outcome !== null) {
        landOutcome(outcome, runGeneration);
      }
      if (runsAgain) {
        runsAgain = false;
        requestRun();
      }
    };

    // Takes the current pick when it changed: a new pick shows `loading` until its first run ends, and no pick shows
    // `unbound` with the pick's problem, running nothing and watching nothing.
    const repick = () => {
      if (!isReady || isDisposed) {
        return;
      }
      const pick = pickStrategy(
        contributions.strategies<FactoryContribution>('factory'),
        api.settings().strategy,
      );
      const json = JSON.stringify(pick);
      if (json === pickJson) {
        return;
      }
      pickJson = json;
      raiseGeneration();
      disposeWatches();
      clearDebounce();
      report = null;
      if (pick.kind === 'picked') {
        picked = pick.strategy;
        status = 'loading';
        error = null;
        pickProblem = null;
      } else {
        picked = null;
        status = 'unbound';
        error = pickProblemText(factoryReader.label, pick);
        pickProblem = error;
      }
      rejoin();
      requestRun();
    };

    // A midnight that finds no report of the week the clock is in runs the report: a report printed in another week,
    // or a first run that failed and so set no watch.
    function joinTimerFired() {
      joinTimer = null;
      const isMidnight = joinTimerAtMidnight;
      rejoin();
      const isStale = report === null || report.week_start !== join?.week.start;
      if (isMidnight && isStale) {
        requestRun();
      }
    }

    const deleteDecisionsFile = (path: string | null) => {
      if (path === null) {
        return;
      }
      api.data.deleteFile(path).catch((caught: unknown) => {
        if (!isMissingFile(caught)) {
          log(`${path} not deleted: ${errorText(caught)}`);
        }
      });
    };

    // Ends the running apply, failing each step still pending with `reason`, and runs the report again.
    const finish = (reason: string) => {
      const path = store.apply.file;
      change(finishApply(store, reason));
      deleteDecisionsFile(path);
      requestRun();
    };

    const isApplyRow = (sessionId: string) =>
      store.apply.phase === 'running' && store.apply.sessionRow === sessionId;
    const hasPendingStep = () =>
      store.apply.steps.some((step) => step.result === 'pending');

    // Finishes the running apply when its row rests idle with every step reported: no turn end is left to finish it.
    const finishWhenIdleAndReported = () => {
      const { phase, sessionRow } = store.apply;
      const isIdle =
        sessionRow !== null &&
        chatSessions.get(sessionRow)?.activity === 'idle';
      if (phase === 'running' && isIdle && !hasPendingStep()) {
        finish(NO_RESULT);
      }
    };

    // A running apply loaded from `store.json`, once chat restored its rows: finished as lost when chat no longer
    // holds its row, finished when its row rests idle with every step reported, else left to wait on its row's events.
    const settleRestoredApply = (restoredFile: string | null) => {
      const { phase, sessionRow, file } = store.apply;
      if (isDisposed || phase !== 'running' || file !== restoredFile) {
        return;
      }
      if (sessionRow === null || chat.profileOf(sessionRow) === null) {
        finish('apply session lost');
        return;
      }
      finishWhenIdleAndReported();
    };

    // Runs `factory.open` for a batch the day finished while the window was not focused, once; a run no page took
    // keeps the mark for the next focus, and a mark of an earlier day is dropped without opening.
    const openOnFocus = () => {
      const pendingDay = store.openPendingDay;
      const isBlocked = !isStoreLoaded || isOpening || held !== null;
      if (isBlocked || pendingDay === null) {
        return;
      }
      if (pendingDay !== localDay(services.clock.now())) {
        saveStore({ ...store, openPendingDay: null });
        return;
      }
      isOpening = true;
      api.commands
        .runFor('factory.open', undefined, {})
        .then(
          (outcome) => outcome === 'ran',
          (caught: unknown) => {
            log(`factory.open not run: ${errorText(caught)}`);
            return false;
          },
        )
        .then((isOpened) => {
          isOpening = false;
          if (isOpened && !isDisposed && store.openPendingDay === pendingDay) {
            saveStore({ ...store, openPendingDay: null });
          }
        });
    };

    // Marks the apply of `file` running, writes the file and launches its session, resetting the apply and sending
    // an error toast when the write or the launch fails.
    const launchApply = async (
      strategy: Strategy<FactoryContribution>,
      file: FactoryDecisionsFile,
      profile: string,
    ) => {
      // `created` without `-`, `:` and the milliseconds: `20261130T091500Z`.
      const stamp = file.created.replace(/\.\d+Z$/, 'Z').replace(/[-:]/g, '');
      const fileName = `decisions-${stamp}.json`;
      const path = `apply/${fileName}`;
      change(startApply(store, file, path));
      const absolutePath = services.paths.join(
        api.dataFolder,
        'apply',
        fileName,
      );
      try {
        await api.data.write(path, `${JSON.stringify(file, null, 2)}\n`);
        const rowId = await chat.launch({
          projectDir: services.paths.expandTilde(
            strategy.value.folder,
            services.homeDir,
          ),
          profile,
          message: {
            text: writtenBy(
              { app: factoryManifest.id },
              strategy.value.apply.replace(
                DECISIONS_PLACEHOLDER,
                () => absolutePath,
              ),
            ),
            images: [],
          },
          unattended: true,
          permissions: 'auto',
        });
        if (!isDisposed && store.apply.file === path) {
          change({ ...store, apply: { ...store.apply, sessionRow: rowId } });
        }
      } catch (caught) {
        if (isDisposed || store.apply.file !== path) {
          return;
        }
        change({ ...store, apply: EMPTY_FACTORY_STORE.apply });
        deleteDecisionsFile(path);
        api.channel.send('toast', {
          text: `Apply did not start: ${errorText(caught)}`,
          tone: 'error',
          offersOpen: false,
        });
      }
    };

    // Publishes `sample` with `next`'s decisions, failures and apply, each row's `toDecide` counted again.
    const changeHeld = (sample: HeldSample, next: FactoryStore) => {
      const sampleReport = sample.state.report;
      sample.store = next;
      sample.state = {
        ...sample.state,
        tasks: sample.state.tasks.map((row) => ({
          ...row,
          toDecide: toDecideOf(sampleReport, row.factory, next.decisions),
        })),
        decisions: next.decisions,
        failures: next.failures,
        apply: {
          phase: next.apply.phase,
          sessionRow: next.apply.sessionRow,
          steps: next.apply.steps,
        },
      };
      state.set(sample.state);
    };

    const clearApplyTick = (sample: HeldSample) => {
      if (sample.applyTick !== null) {
        services.timers.clear(sample.applyTick);
        sample.applyTick = null;
      }
    };

    // Starts the sample's apply of its decisions, refusing as the real apply does, and finishes every step `done` on
    // the next tick. Writes no decisions file and launches no session.
    const applyHeld = (sample: HeldSample) => {
      const sampleReport = sample.state.report;
      if (sampleReport === null) {
        throw new Error('The factory report is not ready.');
      }
      if (sample.store.apply.phase === 'running') {
        throw new Error('An apply is already running.');
      }
      const created = new Date(services.clock.now()).toISOString();
      const file = decisionsFile(sample.store, sampleReport, created);
      if (file.decisions.length === 0) {
        throw new Error('No decisions to apply.');
      }
      const started = startApply(sample.store, file, '');
      changeHeld(sample, {
        ...started,
        apply: { ...started.apply, file: null },
      });
      sample.applyTick = services.timers.set(() => {
        sample.applyTick = null;
        let next = sample.store;
        for (const { factory, slug } of file.decisions) {
          const recorded = recordStep(next, {
            factory,
            slug,
            result: 'done',
            detail: SAMPLE_APPLY_DETAIL,
          });
          if (typeof recorded === 'string') {
            log(`sample step not recorded: ${recorded}`);
          } else {
            next = recorded;
          }
        }
        changeHeld(sample, finishApply(next, NO_RESULT));
      }, 0);
    };

    // Publishes `sample` in place of the real state until the returned dispose, which publishes the real state and
    // runs the report. The start drops the run in flight; a later hold replaces this one, whose dispose then does
    // nothing.
    const holdSample = (sample: FactoryState): Disposable => {
      if (held !== null) {
        clearApplyTick(held);
      }
      raiseGeneration();
      clearDebounce();
      const hold: HeldSample = {
        state: sample,
        store: {
          ...EMPTY_FACTORY_STORE,
          decisions: sample.decisions,
          failures: sample.failures,
          apply: { ...sample.apply, file: null },
        },
        applyTick: null,
      };
      held = hold;
      state.set(sample);
      return {
        dispose() {
          if (held !== hold || isDisposed) {
            return;
          }
          clearApplyTick(hold);
          held = null;
          rejoin();
          requestRun();
        },
      };
    };

    // Factory mode showing clears the unseen count: the held sample's while one is held, else through the join.
    const modeChanged = () => {
      const sample = held;
      if (sample === null) {
        rejoin();
        return;
      }
      if (shownMode.get() === FACTORY_MODE_QUALIFIED_ID) {
        sample.state = { ...sample.state, unseen: 0 };
        state.set(sample.state);
      }
    };

    const loading = storeFile.load().then((loaded) => {
      if (isDisposed) {
        return;
      }
      store = loaded;
      isStoreLoaded = true;
      prune();
      rejoin();
      const restoredFile =
        loaded.apply.phase === 'running' ? loaded.apply.file : null;
      chat.restored().then(() => settleRestoredApply(restoredFile));
    });

    const subscriptions: Disposable[] = [
      scheduling.on(rejoin),
      shownMode.on(modeChanged),
      windowFocused.on((isFocused) => {
        if (isFocused === true) {
          openOnFocus();
        }
      }),
      api.events.on('chat.turnFinished', ({ sessionId }) => {
        if (isApplyRow(sessionId) && !hasPendingStep()) {
          finish(NO_RESULT);
        }
      }),
      api.events.on('chat.sessionClosed', ({ sessionId }) => {
        if (isApplyRow(sessionId)) {
          finish(NO_RESULT);
        }
      }),
      api.events.on('chat.processEnded', ({ sessionId, reason }) => {
        if (isApplyRow(sessionId) && reason === 'crash') {
          finish('apply session crashed');
        }
      }),
      sessions.contributeTools(
        [REPORT_FACTORY_STEP_TOOL],
        startStepTool({
          apply: () => store.apply,
          hostSessionOf: (rowId) =>
            sessionRows.get(rowId)?.hostSessionId ?? null,
          record(step) {
            const recorded = recordStep(store, step);
            if (typeof recorded === 'string') {
              return recorded;
            }
            change(recorded);
            finishWhenIdleAndReported();
            return null;
          },
        }),
        { turnRoles: { [REPORT_FACTORY_STEP_TOOL.name]: 'reports' } },
      ),
      api.channel.handle('batchToastShown', async (day) => {
        await loading;
        if (!isDisposed && store.batchToastDay === day) {
          change({ ...store, batchToastDay: null, toastedDay: day });
        }
      }),
    ];
    const strategiesWatch = contributions.onChanged('factory', repick);
    api.onSettingsChanged(repick);
    rejoin();
    contributions.ready.then(() => {
      isReady = true;
      repick();
    });
    const demoStep = registerDemoSteps(services, { holdSample });
    services.selfTest?.run(factorySelfTestScript({ holdSample }));
    api.layouts.register({ layoutTypes });

    return {
      commands: {
        refresh: () => {
          if (held !== null) {
            log('refresh ignored: sample held');
            return;
          }
          requestRun();
        },
        decide: async ({ arg }) => {
          const sample = held;
          if (sample !== null) {
            changeHeld(
              sample,
              decideFinding(sample.store, sample.state.report, arg),
            );
            return;
          }
          await loading;
          change(decideFinding(store, report, arg));
        },
        undecide: async ({ arg }) => {
          const sample = held;
          if (sample !== null) {
            changeHeld(sample, undecideFinding(sample.store, arg));
            return;
          }
          await loading;
          change(undecideFinding(store, arg));
        },
        apply: async () => {
          const sample = held;
          if (sample !== null) {
            applyHeld(sample);
            return;
          }
          await loading;
          if (picked === null) {
            throw new Error(pickProblem ?? 'Factory is still loading.');
          }
          if (status !== 'ready' || report === null) {
            throw new Error('The factory report is not ready.');
          }
          if (store.apply.phase === 'running') {
            throw new Error('An apply is already running.');
          }
          const created = new Date(services.clock.now()).toISOString();
          const file = decisionsFile(store, report, created);
          if (file.decisions.length === 0) {
            throw new Error('No decisions to apply.');
          }
          const profile = chat.defaultProfile(null);
          if (profile === null) {
            throw new Error('No profile to run the apply session.');
          }
          await launchApply(picked, file, profile);
        },
      },
      async dispose() {
        isDisposed = true;
        if (held !== null) {
          clearApplyTick(held);
        }
        demoStep.dispose();
        raiseGeneration();
        disposeWatches();
        clearDebounce();
        if (joinTimer !== null) {
          services.timers.clear(joinTimer);
          joinTimer = null;
        }
        callEach(subscriptions, (subscription) => subscription.dispose());
        strategiesWatch.dispose();
        readerRegistration.dispose();
        await loading;
        await storeFile.settled();
      },
    };
  },
};
