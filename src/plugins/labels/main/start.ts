import type { LabelsContribution } from '../../../contracts/contributions';
import type { Disposable } from '../../../contracts/disposable';
import type {
  MainApi,
  MainPart,
  MainServices,
} from '../../../contracts/plugin';
import { errorText } from '../../../shared/error-text';
import {
  contributionsMainKey,
  pickProblemText,
  pickStrategy,
} from '../../contributions/contract';
import { type LabelsChannel, labelsStateSlot } from '../contract';
import layoutTypes from '../layouts/layout.d.ts?raw';
import { labelsManifest } from '../manifest';
import { registerDemoSteps } from './demo-steps';
import { type DocTrialCli, docTrialCli } from './doc-trial-cli';
import { addDriveActions } from './drive-actions';
import { createLabelsMain, type LabelsBinding } from './labels-main';
import { labelsReader } from './labels-reader';
import {
  hasLabelsFixture,
  LABELS_FIXTURE_CONTRIBUTION,
  writeLabelsFixture,
} from './selftest-fixture';
import { labelsSelfTestScript } from './selftest-script';

type LabelsApi = MainApi<typeof labelsManifest, LabelsChannel>;

// The binding a demo step's held sample reads as.
const SAMPLE_BINDING: LabelsBinding = { script: 'demo' };

// Registers the `labels` reader with `contributions` and runs the picked
// strategy's doc-trial script, the only place the app spawns doc-trial. It
// publishes `labels.state` from `labels criteria`, read once contributions
// are ready, on each change of the pick, on `labels.refresh`, after a write
// the watch does not cover, and 2 s after a change under a folder the reply's
// `watch` names. The page
// reads examples and the Read pass's queue, shows one and writes through
// `LabelsChannel`: the writes run one at a time, `changed` tells the page
// after each and after each read, and this sitting's answers stack in memory
// for `undo`, its read notes for `undoRead`. No example text
// reaches a slot, a log or plugin data. Outside a live run it binds the
// fixture's fake doc-trial, which it writes into the temp home at start
// before the first read, and hands the self-test script; a drive run gets
// `labels.seed` and `labels.bindScript`. While a demo step holds its sample,
// the fixture's fake doc-trial in the step's scratch folder, main reads and
// writes the sample, in every run mode.
export const labelsMainPart: MainPart<typeof labelsManifest> = {
  manifest: labelsManifest,
  start(api: LabelsApi) {
    api.layouts.register({ layoutTypes });
    const { services, channel } = api;
    const contributions = api.dependency(contributionsMainKey);
    const readerRegistration = contributions.registerFeature(
      'labels',
      labelsReader,
    );
    const state = api.state.publish(labelsStateSlot);
    const isLive = services.runMode === 'live';
    const fixture = startFixture(services);
    fixture.catch((error: unknown) =>
      services.log(`fixture not written: ${errorText(error)}`),
    );
    // A demo step's sample, which wins over every other binding while held.
    let heldSample: DocTrialCli | null = null;
    // A drive run's `bindScript`, until `seed` drops it.
    let driveBinding: LabelsBinding | null = null;
    const currentBinding = (): LabelsBinding => {
      if (heldSample !== null) {
        return SAMPLE_BINDING;
      }
      if (driveBinding !== null) {
        return driveBinding;
      }
      if (!isLive) {
        return { script: LABELS_FIXTURE_CONTRIBUTION.script };
      }
      const pick = pickStrategy(
        contributions.strategies<LabelsContribution>('labels'),
        api.settings().strategy,
      );
      return pick.kind === 'picked'
        ? { script: pick.strategy.value.script }
        : { problem: pickProblemText(labelsReader.label, pick) ?? '' };
    };
    const cliFor = (script: string): DocTrialCli =>
      heldSample ??
      docTrialCli(
        { processes: services.processes, files: services.files },
        services.paths.expandTilde(script, services.homeDir),
      );
    const main = createLabelsMain({
      binding: currentBinding,
      cliFor,
      files: services.files,
      timers: services.timers,
      log: services.log,
      publish: (next) => state.set(next),
      sendChanged: () => channel.send('changed', {}),
    });
    // Until contributions are ready `strategies` is empty, which would
    // publish a false `unbound`; outside a live run the first read also waits
    // for the fixture's write, whether it lands or fails.
    let isReady = false;
    let isStopped = false;
    const rebindWhenReady = () => {
      if (isReady) {
        main.rebind();
      }
    };
    const reloadWhenReady = () => {
      if (isReady) {
        main.reload();
      }
    };
    const strategiesListener = contributions.onChanged(
      'labels',
      rebindWhenReady,
    );
    const settingsListener = api.onSettingsChanged(rebindWhenReady);
    const firstRead = isLive
      ? contributions.ready
      : Promise.all([contributions.ready, fixture.catch(() => undefined)]);
    void firstRead.then(() => {
      if (!isStopped) {
        isReady = true;
        main.rebind();
      }
    });

    const holdSample = (cli: DocTrialCli): Disposable => {
      if (heldSample !== null) {
        throw new Error('Labels already serves a sample');
      }
      heldSample = cli;
      reloadWhenReady();
      return {
        dispose() {
          if (heldSample !== cli) {
            return;
          }
          heldSample = null;
          reloadWhenReady();
        },
      };
    };
    registerDemoSteps(services, {
      files: services.files,
      paths: services.paths,
      processes: services.processes,
      holdSample,
    });

    if (api.drive !== null) {
      addDriveActions(api.drive, {
        async seed() {
          driveBinding = null;
          await writeLabelsFixture(services, services.homeDir);
          reloadWhenReady();
        },
        bindScript(script) {
          driveBinding =
            script === null
              ? {
                  problem:
                    pickProblemText(labelsReader.label, { kind: 'none' }) ?? '',
                }
              : { script };
          reloadWhenReady();
        },
      });
    }

    channel.handle('examples', (criterion) =>
      main.handlers.examples(criterion),
    );
    channel.handle('show', (criterion, example) =>
      main.handlers.show(criterion, example),
    );
    channel.handle('answer', (criterion, example, value, note) =>
      main.handlers.answer(criterion, example, value, note),
    );
    channel.handle('answerBad', (criterion, example, reason, note) =>
      main.handlers.answerBad(criterion, example, reason, note),
    );
    channel.handle('keep', (criterion, example) =>
      main.handlers.keep(criterion, example),
    );
    channel.handle('undo', () => main.handlers.undo());
    channel.handle('drop', (example, reason) =>
      main.handlers.drop(example, reason),
    );
    channel.handle('undrop', (example) => main.handlers.undrop(example));
    channel.handle('readQueue', () => main.handlers.readQueue());
    channel.handle('readShow', (example) => main.handlers.readShow(example));
    channel.handle('readNote', (example, verdict, note) =>
      main.handlers.readNote(example, verdict, note),
    );
    channel.handle('undoRead', () => main.handlers.undoRead());

    services.selfTest?.run(
      labelsSelfTestScript({
        files: services.files,
        paths: services.paths,
        homeDir: services.homeDir,
        started: fixture,
        reload: () => main.reload(),
      }),
    );

    return {
      commands: { refresh: () => main.refresh() },
      dispose: () => {
        isStopped = true;
        readerRegistration.dispose();
        strategiesListener.dispose();
        settingsListener.dispose();
        return main.dispose();
      },
    };
  },
};

// Writes the fixture into a self-test or drive run's home that has none yet;
// a drive run's restart keeps the home, and its fixture.
async function startFixture(
  services: Pick<MainServices, 'files' | 'paths' | 'homeDir' | 'runMode'>,
): Promise<void> {
  if (services.runMode === 'live') {
    return;
  }
  if (!(await hasLabelsFixture(services, services.homeDir))) {
    await writeLabelsFixture(services, services.homeDir);
  }
}
