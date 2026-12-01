import type { FenceDrawn } from '../fence-view';
import type { ExplainParts } from '../layout/explain-parts';
import { compareInput } from '../layout/inputs';
import type { CompareModel } from '../model/compare';
import { drawView } from '../view-draw';

// A proposal compare; it holds no state.
export function createCompareView(
  host: HTMLElement,
  model: CompareModel,
  parts: Pick<ExplainParts, 'compare'>,
): FenceDrawn {
  return drawView(() => parts.compare(host, compareInput(model)));
}
