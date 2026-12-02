import type { Disposable } from '../../../contracts/disposable';
import type { PageServices } from '../../../contracts/plugin';

export interface ManagersPageDemoDeps {
  // sessions.showOnly
  showOnly(sectionId: string): Disposable;
  // sessions.activate
  activate(sessionId: string): void;
}

// Step `managers.section`: shows the Managers section alone for the step's length, holding main's demo managers and
// their workers, and the beat shows the first manager.
export function registerDemoSteps(
  services: PageServices,
  deps: ManagersPageDemoDeps,
): Disposable {
  return services.demoSteps.register({
    id: 'managers.section',
    section: 'sessions',
    order: 25,
    title: 'Managers',
    caption:
      'Manager sessions hold their workers in the Managers section, each worker nested under its manager.',
    files: [
      'src/plugins/managers/page/start.ts',
      'src/plugins/managers/page/manager-foot.ts',
      'src/plugins/managers/main/start.ts',
      'src/plugins/managers/main/managers-state.ts',
      'src/plugins/managers/layouts/default/layout.js',
    ],
    async enter(context) {
      const boss = context.sessions.boss;
      if (boss === undefined) {
        throw new Error('managers.section: no demo session');
      }
      const hold = deps.showOnly('managers');
      return {
        beats: [
          { name: 'Managers and workers', show: () => deps.activate(boss) },
        ],
        dispose: () => hold.dispose(),
      };
    },
  });
}
