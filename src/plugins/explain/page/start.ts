import '../../../shared/page/ui/tabs.css';
import type { PageApi, PagePart } from '../../../contracts/plugin';
import { callEach } from '../../../shared/call-each';
import { ownerKitServicesOf } from '../../../shared/page/layout-host/owner-show';
import { sessionsPageKey } from '../../sessions/contract';
import type { ExplainChannel } from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import defaultStylesheet from '../layouts/default/layout.css?url';
import type { Layout } from '../layouts/layout';
import { explainManifest } from '../manifest';
import { explainSampleMarkdown } from '../sample-explanations';
import { registerDemoSteps } from './demo-steps';
import { createExplainFence } from './fence-view';
import { createExplainParts, layoutViews } from './layout/explain-parts';
import { readExplainLayout } from './layout/read-explain-layout';
import { createExplainPreview } from './preview';
import { createFormatViews } from './views/format-views';
import { createTourReads } from './views/tour-view';

type ExplainApi = PageApi<typeof explainManifest, ExplainChannel>;

// Adds the four explain fences to the markdown service while it runs, each
// drawing its card, its error view and its format through the `explain.layout`
// layout, a tour's lines read from git once per page through the channel; and
// the preview, which `preview` toggles and `closePreview` closes. Every live
// view and the open preview draw again on each layouts set. Registers the
// explanations demo step, which shows its session through sessions'
// `activate`. The dispose closes the preview and disposes every live view.
export const explainPagePart: PagePart<typeof explainManifest> = {
  manifest: explainManifest,
  start(api: ExplainApi) {
    const { services } = api;
    const parts = createExplainParts({
      defaultLayout,
      kit: ownerKitServicesOf(api),
      log: services.log,
    });
    const reads = createTourReads({
      status: (request) => api.channel.invoke('tourStatus', request),
      lines: (request) => api.channel.invoke('tourLines', request),
    });
    const fence = createExplainFence({
      views: {
        ...layoutViews(parts),
        format: createFormatViews({ parts, reads, log: services.log }),
      },
      log: services.log,
    });
    for (const contribution of fence.contributions) {
      services.markdown.addFence(contribution);
    }
    const preview = createExplainPreview({
      overlay: api.areas.overlay,
      pushScope: () => api.keys.pushScope('preview'),
      parts,
      sample: async () =>
        explainSampleMarkdown(
          await api.channel.invoke('sampleTour').catch(() => null),
          null,
        ),
      log: services.log,
    });
    const sessions = api.dependency(sessionsPageKey);
    registerDemoSteps(services, {
      activate: (sessionId) => sessions.activate(sessionId),
    });
    api.layouts.show<Layout>({
      defaultLayout,
      defaultStylesheet,
      read: readExplainLayout,
      userLayout: () => api.settings().layout,
      setLayouts(shown) {
        parts.setLayouts(shown);
        fence.redraw();
        preview.redraw();
      },
    });
    return {
      commands: {
        preview: () => preview.toggle(),
        closePreview: () => preview.close(),
      },
      dispose() {
        callEach<() => void>(
          [() => preview.close(), () => fence.dispose()],
          (step) => step(),
        );
      },
    };
  },
};
