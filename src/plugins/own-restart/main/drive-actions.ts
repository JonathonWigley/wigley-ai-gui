import type { AgentHarnessRegistry } from '../../../contracts/agent';
import type { DriveHost } from '../../../contracts/plugin';
import { argsObject, optionalBoolean } from '../../../shared/drive-args';
import {
  FAKE_HARNESS_ID,
  isFakeAgentHarness,
} from '../../../shared/fake-agent-harness';
import { STAND_IN_NOTE, STAND_IN_PLAN } from './stand-in';

const FAILED_START = 'own-restart.prepare: this start was set to fail';

export function addDriveActions(
  drive: DriveHost,
  harnesses: Pick<AgentHarnessRegistry, 'get'>,
): void {
  drive.add('prepare', {
    description:
      'Gives the fake harness a restart plan and scripts its next reply as the note; failNextStart also fails the next start, so that swap is undone. Call it once for each restart, after the row’s first turn and before the message, and again after a drive restart, since the fake starts new. The switches in the run’s settings.json are own-restart.workers, for a row that works for a manager, and own-restart.managers; managers.seed makes one of each.',
    args: '{ "failNextStart"?: boolean }',
    async run(rawArgs) {
      const failNextStart = optionalBoolean(
        argsObject(rawArgs),
        'failNextStart',
      );
      const harness = harnesses.get(FAKE_HARNESS_ID);
      if (harness === null || !isFakeAgentHarness(harness)) {
        throw new Error('own-restart.prepare needs the fake harness');
      }
      harness.setRestartPlan(STAND_IN_PLAN);
      harness.scriptReply({ text: STAND_IN_NOTE });
      if (failNextStart === true) {
        harness.failNextStartLate(FAILED_START);
      }
      return { sizes: STAND_IN_PLAN.sizes };
    },
  });
}
