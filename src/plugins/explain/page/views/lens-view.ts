import type { PluginLog } from '../../../../contracts/log';
import type { FenceDrawn } from '../fence-view';
import type { ExplainParts } from '../layout/explain-parts';
import { lensFirstTab, lensInput } from '../layout/inputs';
import type { LensModel } from '../model/lens';
import { drawView } from '../view-draw';

// A decision lens, opened on the recommended option's tab. A click on another
// tab shows it and logs `lens tab <index>`; a click on the shown tab does
// nothing.
export function createLensView(
  host: HTMLElement,
  model: LensModel,
  parts: Pick<ExplainParts, 'lens'>,
  log: PluginLog,
): FenceDrawn {
  let selected = lensFirstTab(model);
  const select = (index: number) => {
    if (index === selected) {
      return;
    }
    selected = index;
    view.redraw();
    log(`lens tab ${index}`);
  };
  const view = drawView(() =>
    parts.lens(host, lensInput(model, selected, select)),
  );
  return view;
}
