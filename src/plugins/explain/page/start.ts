import type { PageApi, PagePart } from '../../../contracts/plugin';
import type { ExplainChannel } from '../contract';
import { explainManifest } from '../manifest';
import { createExplainFence } from './fence-view';
import { plainFenceViews } from './plain-views';

type ExplainApi = PageApi<typeof explainManifest, ExplainChannel>;

// Adds the four explain fences to the markdown service while it runs; its view
// of the service removes them at the stop, and the dispose disposes every live
// view.
export const explainPagePart: PagePart<typeof explainManifest> = {
  manifest: explainManifest,
  start(api: ExplainApi) {
    const { services } = api;
    const fence = createExplainFence({
      views: plainFenceViews(),
      log: services.log,
    });
    for (const contribution of fence.contributions) {
      services.markdown.addFence(contribution);
    }
    return { commands: {}, dispose: () => fence.dispose() };
  },
};
