import '../../../shared/page/markdown.css';
import './factory.css';
import type { ModeHandle, PageApi, PagePart } from '../../../contracts/plugin';
import { errorText } from '../../../shared/error-text';
import {
  keyRunner,
  kitCommandsOf,
} from '../../../shared/page/layout-host/base-kit';
import { docsPageKey } from '../../docs/contract';
import {
  FACTORY_MODE_ID,
  type FactoryChannel,
  factoryStateSlot,
} from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import defaultStylesheet from '../layouts/default/layout.css?url';
import type { FactoryLayout } from '../layouts/layout';
import { factoryManifest } from '../manifest';
import { registerDemoSteps } from './demo-steps';
import { createFactoryView } from './factory-view';
import { readFactoryLayout } from './layout/read-layout';

type FactoryApi = PageApi<typeof factoryManifest, FactoryChannel>;

const TITLE = 'Factory';

// Factory mode: the week's scheduled tasks, each factory task's walk of its
// findings, and the apply sheets, drawn with the layout the `layout` setting
// names. `open` shows the mode, and does nothing while it shows. Each
// `factory.state` value goes to the view and sets the activity item's count
// from `unseen`; a `batchToastDay` the page has not shown shows the batch
// toast, unless the mode shows in a focused window, and tells main through
// `batchToastShown`. Main's toast messages show
// as core toasts, with an Open action that runs `factory.open` when the
// message offers one. The demo
// step's page half shows the mode over the sample week main holds.
export const factoryPagePart: PagePart<typeof factoryManifest> = {
  manifest: factoryManifest,
  start(api: FactoryApi) {
    const { services } = api;
    const docs = api.dependency(docsPageKey);
    let isShown = false;
    let count: number | null = null;
    let context = '';
    // The view sets the count and detail as values land, before the mode is
    // added on the first; each waits here until then.
    let addedMode: ModeHandle | null = null;
    const view = createFactoryView({
      markdown: services.markdown,
      paths: services.paths,
      homeDir: services.homeDir,
      clock: services.clock,
      uiState: services.uiState,
      timers: services.timers,
      log: services.log,
      toast: (text, tone, action) => services.toast(text, tone, action),
      keys: api.keys,
      platform: api.platform.os,
      state: api.state.forLayouts,
      commands: kitCommandsOf(api),
      openDoc: (path) => docs.openDoc(path),
      setScope: (scope) => api.keys.setScope(scope),
      setResizeTarget: (target) => api.panes.setResizeTarget(target),
      setFocusTarget: (target) => api.panes.setFocusTarget(target),
      pushScope: (scope) => api.keys.pushScope(scope),
      runKey: keyRunner(api.commands, services.log),
      isShown: () => isShown,
      isWindowFocused: () => document.hasFocus(),
      setContext(detail) {
        context = detail;
        addedMode?.setContext({ title: TITLE, detail });
      },
      setCount(next) {
        count = next;
        addedMode?.setCount(next);
      },
      batchToastShown(day) {
        api.channel
          .invoke('batchToastShown', day)
          .catch((caught: unknown) =>
            services.log(`batchToastShown not sent: ${errorText(caught)}`),
          );
      },
    });

    const mode = api.modes.add({
      id: FACTORY_MODE_ID,
      title: TITLE,
      icon: 'tools',
      place: { group: 2, order: 5 },
      showCommand: 'open',
      element: view.sheet,
      shown() {
        isShown = true;
        view.shown();
      },
      hidden() {
        isShown = false;
      },
      focusMain: () => view.focusMain(),
    });
    addedMode = mode;
    mode.setCount(count);
    if (context !== '') {
      mode.setContext({ title: TITLE, detail: context });
    }

    api.layouts.show<FactoryLayout>({
      defaultLayout,
      defaultStylesheet,
      read: readFactoryLayout,
      userLayout: () => api.settings().layout,
      setLayouts: (shown) => view.setLayouts(shown),
    });

    const slot = api.state.read(factoryStateSlot);
    const first = slot.get();
    if (first !== undefined) {
      view.stateChanged(first);
    }
    const listening = slot.on((state) => {
      if (state !== undefined) {
        view.stateChanged(state);
      }
    });
    api.channel.on('toast', (toast) => view.toastReceived(toast));
    const demoStep = registerDemoSteps(services, { commands: api.commands });

    return {
      commands: {
        open() {
          if (!mode.isShown()) {
            mode.show();
          }
        },
        ...view.commands,
        openReport: ({ arg }) => view.openReport(arg.factory),
        openSession: ({ arg }) => view.openSession(arg.rowId),
        reviewTask: ({ arg }) => view.reviewTask(arg.taskId),
        selectTask: ({ arg }) => view.selectTask(arg),
        selectFinding: ({ arg }) => view.selectFinding(arg),
      },
      dispose() {
        demoStep.dispose();
        listening.dispose();
        view.dispose();
      },
    };
  },
};
