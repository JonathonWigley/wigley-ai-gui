import { readLayoutParts } from '../../../../shared/page/layout-host/read-layout-module';
import type { LabelsLayout } from '../../layouts/layout';

// Every part a Labels layout may define, so a part added to the contract and
// missed here fails to compile.
const LAYOUT_PARTS: Record<keyof LabelsLayout, true> = {
  criteria: true,
  status: true,
  readRow: true,
  criterionRow: true,
  examples: true,
  filters: true,
  exampleRow: true,
  empty: true,
  queueHeader: true,
  queueRow: true,
  judge: true,
  judgeHead: true,
  gradingBlock: true,
  conversation: true,
  answers: true,
  judgeText: true,
  readAnswers: true,
};

// The Labels layout a user's `layout.js` module exports as its default. A
// layout defines only the parts it changes; throws as readLayoutParts does.
export function readLabelsLayout(module: unknown, name: string): LabelsLayout {
  return readLayoutParts<LabelsLayout>(module, name, LAYOUT_PARTS);
}
