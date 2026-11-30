import type { FactoryContribution } from '../../../contracts/contributions';
import type { Disposable } from '../../../contracts/disposable';
import type { MainApi, MainPart } from '../../../contracts/plugin';
import { errorText, isStoppedRun } from '../../../shared/error-text';
import {
  contributionsMainKey,
  pickProblemText,
  pickStrategy,
  type Strategy,
} from '../../contributions/contract';
import { schedulingStateSlot } from '../../scheduling/contract';
import {
  type FactoryChannel,
  type FactoryReport,
  type FactoryState,
  factoryStateSlot,
} from '../contract';
import { factoryManifest } from '../manifest';
import { factoryReader } from './factory-reader';
import { type ReportOutcome, runReport } from './report-run';
import {
  type JoinResult,
  joinSchedule,
  nextLocalMidnight,
} from './schedule-join';

type FactoryApi = MainApi<typeof factoryManifest, FactoryChannel>;

// The quiet after the last change under a watched path before the report runs again.
export const WATCH_DEBOUNCE_MS = 2000;

// Registers the `factory` reader with `contributions`, then runs the picked strategy's `report.py report` at each
// pick, on `factory.refresh`, 2 s after the last change under a folder the last good report's `watch` names, and at a
// local midnight that finds no report of this week. Runs are serial, and a pick change, an unbound pick and the stop
// each start a new generation: the run in flight is stopped and its result dropped. Joins the report with
// `scheduling.state` on every change of either and at the next instant a row would change by time alone, and writes
// the whole `factory.state` on each change.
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

    const write = (current: JoinResult) =>
      state.set({
        status,
        error,
        unseen: 0,
        week: current.week,
        tasks: current.tasks,
        report,
        decisions: {},
        failures: {},
        apply: { phase: 'idle', sessionRow: null, steps: [] },
      });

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

    // Joins the report with the scheduled tasks at the clock's now, writes the state and arms the join timer.
    const rejoin = () => {
      const now = services.clock.now();
      join = joinSchedule({
        tasks: scheduling.get()?.tasks ?? [],
        report,
        decisions: {},
        now,
      });
      write(join);
      armJoinTimer(now, join.nextChangeAt);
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

    const requestRun = () => {
      if (picked === null) {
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
      for (const path of [...new Set(watched.watch)].sort()) {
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
      } else {
        picked = null;
        status = 'unbound';
        error = pickProblemText(factoryReader.label, pick);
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

    scheduling.on(rejoin);
    const strategiesWatch = contributions.onChanged('factory', repick);
    api.onSettingsChanged(repick);
    rejoin();
    contributions.ready.then(() => {
      isReady = true;
      repick();
    });

    return {
      commands: {
        refresh: () => requestRun(),
        decide: () => {
          throw new Error('factory.decide has no handler yet');
        },
        undecide: () => {
          throw new Error('factory.undecide has no handler yet');
        },
        apply: () => {
          throw new Error('factory.apply has no handler yet');
        },
      },
      dispose() {
        isDisposed = true;
        raiseGeneration();
        disposeWatches();
        clearDebounce();
        strategiesWatch.dispose();
        readerRegistration.dispose();
      },
    };
  },
};
