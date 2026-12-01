import type { LabelsContribution } from '../../../contracts/contributions';
import type { MainApi, MainPart } from '../../../contracts/plugin';
import {
  contributionsMainKey,
  pickProblemText,
  pickStrategy,
} from '../../contributions/contract';
import { type LabelsChannel, labelsStateSlot } from '../contract';
import layoutTypes from '../layouts/layout.d.ts?raw';
import { labelsManifest } from '../manifest';
import { type DocTrialCli, docTrialCli } from './doc-trial-cli';
import { createLabelsMain, type LabelsBinding } from './labels-main';
import { labelsReader } from './labels-reader';

type LabelsApi = MainApi<typeof labelsManifest, LabelsChannel>;

// Registers the `labels` reader with `contributions` and runs the picked
// strategy's doc-trial script, the only place the app spawns doc-trial. It
// publishes `labels.state` from `labels criteria`, read once contributions
// are ready, on each change of the pick, on `labels.refresh`, after a write
// the watch does not cover, and 2 s after a change under a folder the reply's
// `watch` names. The page
// reads examples, shows one and writes through `LabelsChannel`: the writes
// run one at a time, `changed` tells the page after each and after each read,
// and this sitting's answers stack in memory for `undo`. No example text
// reaches a slot, a log or plugin data.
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
    const currentBinding = (): LabelsBinding => {
      const pick = pickStrategy(
        contributions.strategies<LabelsContribution>('labels'),
        api.settings().strategy,
      );
      return pick.kind === 'picked'
        ? { script: pick.strategy.value.script }
        : { problem: pickProblemText(labelsReader.label, pick) ?? '' };
    };
    const cliFor = (script: string): DocTrialCli =>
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
    // publish a false `unbound`.
    let isReady = false;
    let isStopped = false;
    const rebindWhenReady = () => {
      if (isReady) {
        main.rebind();
      }
    };
    const strategiesListener = contributions.onChanged(
      'labels',
      rebindWhenReady,
    );
    const settingsListener = api.onSettingsChanged(rebindWhenReady);
    void contributions.ready.then(() => {
      if (!isStopped) {
        isReady = true;
        main.rebind();
      }
    });

    channel.handle('examples', (criterion) =>
      main.handlers.examples(criterion),
    );
    channel.handle('show', (criterion, example) =>
      main.handlers.show(criterion, example),
    );
    channel.handle('answer', (criterion, example, value, note) =>
      main.handlers.answer(criterion, example, value, note),
    );
    channel.handle('undo', () => main.handlers.undo());
    channel.handle('drop', (example, reason) =>
      main.handlers.drop(example, reason),
    );
    channel.handle('undrop', (example) => main.handlers.undrop(example));

    return {
      commands: { refresh: () => main.refresh() },
      dispose: () => {
        isStopped = true;
        main.dispose();
        readerRegistration.dispose();
        strategiesListener.dispose();
        settingsListener.dispose();
      },
    };
  },
};
