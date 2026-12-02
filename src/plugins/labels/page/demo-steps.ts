import { type CommandKey, MODES_SHOW } from '../../../contracts/commands';
import type { DemoStage } from '../../../contracts/demo';
import type { Disposable } from '../../../contracts/disposable';
import type { PageServices, PluginCommands } from '../../../contracts/plugin';
import {
  type HomeFilter,
  labelsSelectCriterionCommand,
  labelsSelectExampleCommand,
  type StateFilter,
} from '../contract';

// `holdPlace` stops `labels.place` writes until its dispose; `readsSettled`
// resolves once the reads the cursors wait on have landed.
export interface LabelsDemoPageDeps {
  commands: Pick<PluginCommands, 'run'>;
  holdPlace(): Disposable;
  readsSettled(): Promise<void>;
}

const SET_HOME_FILTER: CommandKey<HomeFilter> = { id: 'labels.setHomeFilter' };
const SET_STATE_FILTER: CommandKey<StateFilter> = {
  id: 'labels.setStateFilter',
};
// Esc, `/`, then Esc: closes the box open, which may be the note or drop box,
// so the id filter can open, then opens the id filter and clears it.
const OPEN_FILTER = 'labels.filter';
const CANCEL_BOX = 'labels.boxCancel';
const NEXT_MOMENT = 'labels.nextMoment';
const SELECT_READ = 'labels.selectRead';
const READ_FINE = 'labels.readFine';

// The criterion and example the step puts the cursor on: the sample's first
// criterion and its first to label.
const SAMPLE_CRITERION = 'settles-or-asks';
const SAMPLE_EXAMPLE = 'ex-101';

// The Labels step: Labels mode over the sample main serves from memory while
// the step holds it. It sets the filters so a saved place cannot hide the
// sample's first example, and holds the place so the user's saved one
// outlasts the sample.
export function registerDemoSteps(
  services: PageServices,
  deps: LabelsDemoPageDeps,
): Disposable {
  return services.demoSteps.register({
    id: 'labels.mode',
    section: 'modes',
    order: 37,
    title: 'Labels',
    caption:
      "Labels: label grader examples with keys, each criterion's progress towards calibration beside the text the judge reads, and read examples with no criterion.",
    files: [
      'src/plugins/labels/page/labels-view.ts',
      'src/plugins/labels/main/labels-main.ts',
      'src/plugins/labels/main/doc-trial-cli.ts',
    ],
    enter: async () => labelsStage(deps),
  });
}

function labelsStage(deps: LabelsDemoPageDeps): DemoStage {
  const { commands } = deps;
  const placeHold = deps.holdPlace();
  // Labels mode with every example to label in view, the sample's first
  // criterion under the cursor, out of Read mode.
  const showCriteria = async () => {
    await commands.run(MODES_SHOW, 'labels.main');
    await commands.run(SET_HOME_FILTER, 'all');
    await commands.run(SET_STATE_FILTER, 'toLabel');
    await commands.run(CANCEL_BOX);
    await commands.run(OPEN_FILTER);
    await commands.run(CANCEL_BOX);
    await commands.run(labelsSelectCriterionCommand, SAMPLE_CRITERION);
  };
  // The sample's first example to label under the cursor.
  const showExample = async () => {
    await showCriteria();
    await commands.run(labelsSelectExampleCommand, SAMPLE_EXAMPLE);
  };
  return {
    beats: [
      { name: 'criteria', show: showCriteria },
      { name: 'example', show: showExample },
      {
        name: 'grading',
        async show() {
          await showExample();
          await deps.readsSettled();
          await commands.run(NEXT_MOMENT);
        },
      },
      {
        name: 'read',
        async show() {
          await showCriteria();
          await commands.run(SELECT_READ);
          await deps.readsSettled();
          await commands.run(READ_FINE);
        },
      },
    ],
    dispose: () => placeHold.dispose(),
  };
}
