import { readLayoutParts } from '../../../../shared/page/layout-host/read-layout-module';
import type { FactoryLayout } from '../../layouts/layout';

// Every part a Factory layout may define, so a part added to the contract and
// missed here fails to compile.
const LAYOUT_PARTS: Record<keyof FactoryLayout, true> = {
  overview: true,
  header: true,
  empty: true,
  attention: true,
  stats: true,
  columns: true,
  taskRow: true,
  walk: true,
  walkHeader: true,
  findingItem: true,
  card: true,
  evidence: true,
  decision: true,
  summary: true,
  bottomBar: true,
  confirmSheet: true,
  applySheet: true,
};

// The Factory layout a user's `layout.js` module exports as its default. A
// layout defines only the parts it changes; throws as readLayoutParts does.
export function readFactoryLayout(
  module: unknown,
  name: string,
): FactoryLayout {
  return readLayoutParts<FactoryLayout>(module, name, LAYOUT_PARTS);
}
