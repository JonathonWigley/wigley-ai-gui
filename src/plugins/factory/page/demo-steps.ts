import { MODES_SHOW } from '../../../contracts/commands';
import type { DemoStage } from '../../../contracts/demo';
import type { Disposable } from '../../../contracts/disposable';
import type { PageServices, PluginCommands } from '../../../contracts/plugin';
import {
  FACTORY_FIXTURE_RETRO_TASK_ID,
  FACTORY_MODE_QUALIFIED_ID,
  factoryReviewTaskCommand,
} from '../contract';

export interface FactoryDemoPageDeps {
  commands: Pick<PluginCommands, 'run'>;
}

// The Factory step: Factory mode over the sample week main holds for the
// step, then the walk of Retro weekly's findings.
export function registerDemoSteps(
  services: PageServices,
  deps: FactoryDemoPageDeps,
): Disposable {
  return services.demoSteps.register({
    id: 'factory.mode',
    section: 'modes',
    order: 37,
    title: 'Factory',
    caption:
      "Factory: this week's scheduled agent runs and the changes they propose, decided one by one.",
    files: [
      'src/plugins/factory/page/factory-view.ts',
      'src/plugins/factory/main/start.ts',
      'src/plugins/factory/main/report-run.ts',
    ],
    enter: async () => factoryStage(deps),
  });
}

// Each beat shows the mode first, so it sets its whole state on its own.
function factoryStage(deps: FactoryDemoPageDeps): DemoStage {
  const { commands } = deps;
  const showMode = () => commands.run(MODES_SHOW, FACTORY_MODE_QUALIFIED_ID);
  return {
    beats: [
      {
        name: 'overview',
        async show() {
          await showMode();
          await commands.run('factory.back');
        },
      },
      {
        name: 'walk',
        async show() {
          await showMode();
          await commands.run(factoryReviewTaskCommand, {
            taskId: FACTORY_FIXTURE_RETRO_TASK_ID,
          });
        },
      },
    ],
    dispose: () => undefined,
  };
}
