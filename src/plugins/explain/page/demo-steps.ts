import type { DemoPageContext } from '../../../contracts/demo';
import type { Disposable } from '../../../contracts/disposable';
import type { PageServices } from '../../../contracts/plugin';
import { createRegistrations } from '../../../shared/registrations';
import type { SessionsPageExports } from '../../sessions/contract';

// The explanations step: one session whose message holds a sample of every
// explain format, its tour stamped on the app's own clone.
export function registerDemoSteps(
  services: PageServices,
  deps: { activate: SessionsPageExports['activate'] },
): Disposable {
  const { activate } = deps;
  const registrations = createRegistrations();
  registrations.track(
    services.demoSteps.register({
      id: 'explain.explanations',
      section: 'sessions',
      order: 115,
      title: 'Explanations',
      caption:
        "An agent's decision lens, proposal compare, mechanism walkthrough and change tour, drawn from the data it writes.",
      files: [
        'src/plugins/explain/page/fence-view.ts',
        'src/plugins/explain/page/views/lens-view.ts',
        'src/plugins/explain/layouts/default/layout.js',
        'src/plugins/explain/sample-explanations.ts',
      ],
      enter: async ({ sessions }: DemoPageContext) => ({
        beats: [
          {
            name: 'explanations',
            show: () => activate(sessions.explanations),
          },
        ],
        dispose() {},
      }),
    }),
  );
  return registrations;
}
