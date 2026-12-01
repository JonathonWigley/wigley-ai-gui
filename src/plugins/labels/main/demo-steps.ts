import type { Disposable } from '../../../contracts/disposable';
import type { Files } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';
import type { MainServices } from '../../../contracts/plugin';
import type { ProcessRunner } from '../../../contracts/processes';
import { type DocTrialCli, docTrialCli } from './doc-trial-cli';
import { labelsFixtureScript, writeLabelsFixture } from './selftest-fixture';

// `holdSample` makes main read and write through `cli` until its dispose.
export interface LabelsDemoMainDeps {
  files: Files;
  paths: Paths;
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  holdSample(cli: DocTrialCli): Disposable;
}

// The Labels step's main half: the self-test's fake doc-trial and its suite,
// written in their first state into the scratch folder, which main reads and
// writes for the step's length, whatever binds Labels.
export function registerDemoSteps(
  services: MainServices,
  deps: LabelsDemoMainDeps,
): Disposable {
  return services.demoSteps.register({
    id: 'labels.mode',
    async enter(context) {
      await writeLabelsFixture(deps, context.scratchDir);
      const hold = deps.holdSample(
        docTrialCli(deps, labelsFixtureScript(deps.paths, context.scratchDir)),
      );
      return { sessions: {}, dispose: () => hold.dispose() };
    },
  });
}
