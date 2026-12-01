import { element } from '../../../shared/page/dom';
import type { FenceDrawn, FenceViews } from './fence-view';

// The fence's views in plain DOM, with no layout: the drawing card as a line
// of text, each error as a `<path>: <message>` line above the source, and the
// format as its model's JSON. Each `redraw` does nothing.
export function plainFenceViews(): FenceViews {
  return {
    card(host) {
      return drawNodes(host, [
        element('p', 'explain-plain', 'drawing explanation…'),
      ]);
    },
    error(host, _language, source, errors) {
      return drawNodes(host, [
        ...errors.map((error) =>
          element('p', 'explain-plain', `${error.path}: ${error.message}`),
        ),
        element('pre', '', source),
      ]);
    },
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
