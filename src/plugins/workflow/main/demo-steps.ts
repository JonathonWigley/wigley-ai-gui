import type { Disposable } from '../../../contracts/disposable';
import type { MainServices } from '../../../contracts/plugin';
import { callEach } from '../../../shared/call-each';
import { sampleSessionStep } from '../contract';

// The main halves of the Workflow step and the two sample workflows' steps:
// one demo session each, which opens no flow.
export function registerDemoSteps(services: MainServices): Disposable {
  const registered = [
    sampleSessionStep('workflow.engine', 'Workflow'),
    sampleSessionStep('workflow.build', 'Build workflow'),
    sampleSessionStep('workflow.spike', 'Spike workflow'),
  ].map((step) => services.demoSteps.register(step));
  return {
    dispose: () => callEach(registered, (each) => each.dispose()),
  };
}
