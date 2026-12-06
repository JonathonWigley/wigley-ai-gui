import type { Disposable } from '../../../contracts/disposable';
import type { MainServices } from '../../../contracts/plugin';
import type { ManagersState } from '../contract';

export interface ManagersDemoDeps {
  setDemoState(state: ManagersState | null): void;
  // The demo's domain pending manager rows, published in place of the real ones; null returns the real ones.
  setDemoDomainPending(rows: readonly string[] | null): void;
}

// The demo sessions, launched in this order: two managers, each followed by its workers.
const BOSS = 'Auri Build Master';
const BOSS_WORKERS = [
  'Auri 1.1 Remove TUI',
  'Auri 1.6 Transport',
  'ACP Adapter',
];
const AUDIT = 'Agent Docs Audit';
const AUDIT_WORKERS = ['Audit the skills folder'];

// The main half of step `managers.section`: launches six demo sessions and shows two managers over them through
// `setDemoState`, `Auri Build Master` with three workers and its answers switch off, `Agent Docs Audit` with one
// worker, its switch on and its domain pending (`setDemoDomainPending`), until the stage is disposed.
export function registerDemoSteps(
  services: MainServices,
  deps: ManagersDemoDeps,
): Disposable {
  return services.demoSteps.register({
    id: 'managers.section',
    async enter(context) {
      const boss = await context.launchSession(BOSS);
      const bossWorkers: string[] = [];
      for (const title of BOSS_WORKERS) {
        bossWorkers.push(await context.launchSession(title));
      }
      const audit = await context.launchSession(AUDIT);
      const auditWorkers: string[] = [];
      for (const title of AUDIT_WORKERS) {
        auditWorkers.push(await context.launchSession(title));
      }
      deps.setDemoState({
        managers: {
          [boss]: { answersForms: false },
          [audit]: { answersForms: true },
        },
        workers: Object.fromEntries([
          ...bossWorkers.map((workerId) => [workerId, boss]),
          ...auditWorkers.map((workerId) => [workerId, audit]),
        ]),
        ended: {},
      });
      deps.setDemoDomainPending([audit]);
      return {
        sessions: { boss, audit },
        dispose: () => {
          deps.setDemoState(null);
          deps.setDemoDomainPending(null);
        },
      };
    },
  });
}
