import './visual.css';
import type {
  PageApi,
  PageCommandContext,
  PagePart,
} from '../../../contracts/plugin';
import { callEach } from '../../../shared/call-each';
import { chatFocusSlot } from '../../chat/contract';
import {
  type VisualChannel,
  visualExpandCommand,
  type VisualPageEvents,
} from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import defaultStylesheet from '../layouts/default/layout.css?url';
import type { Layout } from '../layouts/layout';
import { visualManifest } from '../manifest';
import { sessionsPageKey } from '../../sessions/contract';
import { registerDemoSteps } from './demo-steps';
import { createHtmlFence } from './html-fence';
import { readVisualLayout } from './layout/read-visual-layout';
import { createVisualParts } from './layout/visual-parts';
import { listenToPictureClicks } from './picture';
import { createVisualCommands } from './visual-commands';
import { createVisualOverlay } from './visual-overlay';
import { createVisualRegistry } from './visual-registry';
import { kitCommandsOf } from '../../../shared/page/layout-host/base-kit';

type VisualApi = PageApi<
  typeof visualManifest,
  VisualChannel,
  VisualPageEvents
>;

// Contributes the live `html` fence to the markdown service while it runs, so
// every markdown owner draws an agent's html block as a visual through the
// `visual.layout` layout, and the full-size overlay, which `v` opens on the
// visuals and pictures of the entry `chat.focus` names, each visual's expand
// control on that visual and a click on any drawn picture on that picture, and `w` and each visual's widen control flip a visual's width;
// each live view and the open overlay draw again on each layouts set. A stop
// closes the overlay and disposes every live view. Registers the visuals' demo
// step, which shows its session through sessions' `activate`.
export const visualPagePart: PagePart<typeof visualManifest> = {
  manifest: visualManifest,
  start(api: VisualApi) {
    const { services } = api;
    const focusSlot = api.state.read(chatFocusSlot);
    const layoutsChanged: (() => void)[] = [];
    const registry = createVisualRegistry();
    const parts = createVisualParts({
      defaultLayout,
      kit: {
        markdown: services.markdown,
        keys: api.keys,
        commands: kitCommandsOf(api),
        platform: api.platform.os,
        state: api.state.forLayouts,
      },
      log: services.log,
    });
    const overlay = createVisualOverlay({
      overlay: api.areas.overlay,
      pushScope: () => api.keys.pushScope('overlay'),
      frames: services.visualFrames,
      parts,
      log: services.log,
      onLayoutsChanged: (listener) => layoutsChanged.push(listener),
      opened: (count, index) =>
        api.events.emit('visualOpened', { count, index }),
    });
    const fence = createHtmlFence({
      frames: services.visualFrames,
      parts,
      registry,
      log: services.log,
      readPage: (path) => api.channel.invoke('readPage', path),
      expand: (source) => void api.commands.run(visualExpandCommand, source),
    });
    services.markdown.addFence(fence.contribution);
    const pictureClicks = listenToPictureClicks(
      document,
      (source) => void api.commands.run(visualExpandCommand, source),
    );
    const sessions = api.dependency(sessionsPageKey);
    registerDemoSteps(services, {
      activate: (sessionId) => sessions.activate(sessionId),
    });

    api.layouts.show<Layout>({
      defaultLayout,
      defaultStylesheet,
      read: readVisualLayout,
      userLayout: () => api.settings().layout,
      setLayouts(shown) {
        parts.setLayouts(shown);
        fence.redraw();
        for (const listener of layoutsChanged) {
          listener();
        }
      },
    });

    return {
      commands: {
        ...createVisualCommands({
          focus: () => focusSlot.get() ?? null,
          registry,
          overlay,
          page: document,
          log: services.log,
        }),
        expand: ({ arg }: PageCommandContext<string>) => overlay.open([arg], 0),
      },
      dispose() {
        callEach<() => void>(
          [
            () => pictureClicks.dispose(),
            () => overlay.close(),
            () => fence.dispose(),
          ],
          (step) => step(),
        );
      },
    };
  },
};
