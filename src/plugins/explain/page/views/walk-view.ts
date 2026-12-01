import type { PluginLog } from '../../../../contracts/log';
import type { FenceDrawn } from '../fence-view';
import type { ExplainParts } from '../layout/explain-parts';
import { type WalkActions, walkInput } from '../layout/inputs';
import type { WalkModel } from '../model/walk';
import { drawView } from '../view-draw';

// A mechanism walkthrough, opened on its first scenario at step 0. `goTo`
// clamps to the shown scenario's steps and logs `walk step <step>`;
// `selectScenario` shows another scenario from its step 0 and logs
// `walk scenario <index>`. A call that changes nothing draws nothing.
export function createWalkView(
  host: HTMLElement,
  model: WalkModel,
  parts: Pick<ExplainParts, 'walk'>,
  log: PluginLog,
): FenceDrawn {
  let scenario = 0;
  let step = 0;
  const actions: WalkActions = {
    goTo(next) {
      const lastStep = model.scenarios[scenario].steps.length - 1;
      const clamped = Math.min(Math.max(next, 0), lastStep);
      if (clamped === step) {
        return;
      }
      step = clamped;
      view.redraw();
      log(`walk step ${clamped}`);
    },
    selectScenario(index) {
      if (index === scenario) {
        return;
      }
      scenario = index;
      step = 0;
      view.redraw();
      log(`walk scenario ${index}`);
    },
  };
  const view = drawView(() =>
    parts.walk(host, walkInput(model, scenario, step, actions)),
  );
  return view;
}
