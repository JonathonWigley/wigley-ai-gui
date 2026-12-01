import type { PluginLog } from '../../../../contracts/log';
import type { FenceViews } from '../fence-view';
import type { ExplainParts } from '../layout/explain-parts';
import { createCompareView } from './compare-view';
import { createLensView } from './lens-view';
import { type TourReads, createTourView } from './tour-view';
import { createWalkView } from './walk-view';

// The fence's format view: each closed block drawn by its format's view.
export function createFormatViews(deps: {
  parts: ExplainParts;
  reads: TourReads;
  log: PluginLog;
}): FenceViews['format'] {
  const { parts, reads, log } = deps;
  return (host, parsed) => {
    switch (parsed.language) {
      case 'explain-lens':
        return createLensView(host, parsed.model, parts, log);
      case 'explain-compare':
        return createCompareView(host, parsed.model, parts);
      case 'explain-walk':
        return createWalkView(host, parsed.model, parts, log);
      case 'explain-tour':
        return createTourView(host, parsed.model, parts, reads);
    }
  };
}
