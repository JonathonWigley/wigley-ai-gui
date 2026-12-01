import { element } from '../../../shared/page/dom';
import type { FenceDrawn, FenceViews } from './fence-view';

// The fence's format view in plain DOM, with no layout: the model's JSON. Its
// `redraw` does nothing.
export function plainFenceViews(): Pick<FenceViews, 'format'> {
  return {
    format(host, parsed) {
      return drawNodes(host, [
        element('pre', '', JSON.stringify(parsed.model, null, 2)),
      ]);
    },
  };
}

// Appends `nodes` to `host`; the dispose removes them.
function drawNodes(
  host: HTMLElement,
  nodes: readonly HTMLElement[],
): FenceDrawn {
  host.append(...nodes);
  return {
    redraw: () => undefined,
    dispose() {
      for (const node of nodes) {
        node.remove();
      }
    },
  };
}
