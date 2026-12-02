import { readLayoutParts } from '../../../../shared/page/layout-host/read-layout-module';
import type { Layout } from '../../layouts/layout';

// Every part an explain layout may define.
const LAYOUT_PARTS: Record<keyof Layout, true> = {
  card: true,
  error: true,
  lens: true,
  compare: true,
  walk: true,
  tour: true,
  preview: true,
  text: true,
  diagram: true,
  image: true,
  sources: true,
};

// The explain layout a user's `layout.js` module exports as its default. A
// layout defines only the parts it changes; throws naming the first key that
// is no part, or the first defined part that is not a function.
export function readExplainLayout(module: unknown, name: string): Layout {
  return readLayoutParts<Layout>(module, name, LAYOUT_PARTS);
}
