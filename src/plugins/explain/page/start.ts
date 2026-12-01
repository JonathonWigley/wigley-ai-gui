import '../../../shared/page/ui/tabs.css';
import type { PageApi, PagePart } from '../../../contracts/plugin';
import { ownerKitServicesOf } from '../../../shared/page/layout-host/owner-show';
import type { ExplainChannel } from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import defaultStylesheet from '../layouts/default/layout.css?url';
import type { Layout } from '../layouts/layout';
import { explainManifest } from '../manifest';
import { createExplainFence } from './fence-view';
import { createExplainParts, layoutViews } from './layout/explain-parts';
import { readExplainLayout } from './layout/read-explain-layout';
import { plainFenceViews } from './plain-views';

type ExplainApi = PageApi<typeof explainManifest, ExplainChannel>;

// Adds the four explain fences to the markdown service while it runs, each
// drawing its card and error view through the `explain.layout` layout; every
// live view draws again on each layouts set. Its view of the service removes
// the fences at the stop, and the dispose disposes every live view.
export const explainPagePart: PagePart<typeof explainManifest> = {
  manifest: explainManifest,
  start(api: ExplainApi) {
    const { services } = api;
    const parts = createExplainParts({
      defaultLayout,
      kit: ownerKitServicesOf(api),
      log: services.log,
    });
    const fence = createExplainFence({
      views: { ...plainFenceViews(), ...layoutViews(parts) },
      log: services.log,
    });
    for (const contribution of fence.contributions) {
      services.markdown.addFence(contribution);
    }
    api.layouts.show<Layout>({
      defaultLayout,
      defaultStylesheet,
      read: readExplainLayout,
      userLayout: () => api.settings().layout,
      setLayouts(shown) {
        parts.setLayouts(shown);
        fence.redraw();
      },
    });
    return { commands: {}, dispose: () => fence.dispose() };
  },
};
