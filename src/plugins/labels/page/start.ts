import '../../../shared/page/markdown.css';
import './labels.css';
import type { ModeHandle, PageApi, PagePart } from '../../../contracts/plugin';
import {
  keyRunner,
  kitCommandsOf,
} from '../../../shared/page/layout-host/base-kit';
import { placeWrites } from '../../../shared/page/place-slot';
import {
  type LabelsChannel,
  type LabelsPlace,
  labelsPlaceSlot,
  labelsStateSlot,
} from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import defaultStylesheet from '../layouts/default/layout.css?url';
import type { LabelsLayout } from '../layouts/layout';
import { labelsManifest } from '../manifest';
import { registerDemoSteps } from './demo-steps';
import { NO_LABELS_STATE } from './labels-state';
import { createLabelsView } from './labels-view';
import { readLabelsLayout } from './layout/read-layout';

type LabelsApi = PageApi<typeof labelsManifest, LabelsChannel>;

const TITLE = 'Labels';

// Labels mode: the criteria pane beside the cursor criterion's examples
// beside the judge view of the cursor example, or, on the Read row, beside
// the Read queue and the read view, drawn with the layout the `layout`
// setting names. `showMode` shows the mode, and does nothing while it shows.
// Each `labels.state` change draws the criteria again; each `changed` message
// reads the cursor's examples and view again, or the queue and the read view.
// The title bar's detail is the cursor criterion, or `Read`. The place (the
// cursor ids, the Read row flag and the filters) goes to `labels.place` on
// each change, and a page load puts the last page's back. The Labels demo
// step holds those writes for its length.
export const labelsPagePart: PagePart<typeof labelsManifest> = {
  manifest: labelsManifest,
  start(api: LabelsApi) {
    const { services } = api;
    let isShown = false;
    // The mode, once added; the view sets the title bar's detail as it is
    // made, before the mode is.
    let modeHandle: ModeHandle | null = null;
    let contextDetail: string | null = null;
    const showContext = () => {
      if (contextDetail !== null) {
        modeHandle?.setContext({ title: TITLE, detail: contextDetail });
      }
    };
    const stateSlot = api.state.read(labelsStateSlot);
    const placeWriter = api.state.publish(labelsPlaceSlot);
    const place = placeWrites<LabelsPlace>((value) => placeWriter.set(value));
    const view = createLabelsView({
      channel: api.channel,
      markdown: services.markdown,
      uiState: services.uiState,
      timers: services.timers,
      log: services.log,
      toast: services.toast,
      keys: api.keys,
      platform: api.platform.os,
      state: api.state.forLayouts,
      commands: kitCommandsOf(api),
      setScope: (scope) => api.keys.setScope(scope),
      setResizeTarget: (target) => api.panes.setResizeTarget(target),
      setFocusTarget: (target) => api.panes.setFocusTarget(target),
      pushScope: (scope) => api.keys.pushScope(scope),
      run: (command) => api.commands.run(command),
      runKey: keyRunner(api.commands, services.log),
      isShown: () => isShown,
      setContext(detail) {
        contextDetail = detail;
        showContext();
      },
      labelsState: () => stateSlot.get() ?? NO_LABELS_STATE,
      savedPlace: placeWriter.get() ?? null,
      placeChanged: (value) => place.write(value),
    });

    // The view reads `mode` only once a key runs, after `add`: Labels mode
    // is never the first mode added.
    const mode = api.modes.add({
      id: 'main',
      title: TITLE,
      icon: 'tag',
      place: { group: 2, order: 5 },
      showCommand: 'showMode',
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
    modeHandle = mode;
    showContext();

    api.layouts.show<LabelsLayout>({
      defaultLayout,
      defaultStylesheet,
      read: readLabelsLayout,
      userLayout: () => api.settings().layout,
      setLayouts: (shown) => view.setLayouts(shown),
    });

    const stateListener = stateSlot.on(() => view.load());
    api.channel.on('changed', () => view.changed());
    view.load();
    registerDemoSteps(services, {
      commands: api.commands,
      holdPlace: () => place.hold(),
      readsSettled: () => view.readsSettled(),
    });

    return {
      commands: {
        showMode() {
          if (!mode.isShown()) {
            mode.show();
          }
        },
        ...view.commands,
        selectCriterion: ({ arg }) => view.selectCriterion(arg),
        selectExample: ({ arg }) => view.selectExample(arg),
        setHomeFilter: ({ arg }) => view.setHomeFilter(arg),
        setStateFilter: ({ arg }) => view.setStateFilter(arg),
        pickBadReason: ({ arg }) => view.pickBadReason(arg),
        goToMoment: ({ arg }) => view.goToMoment(arg),
      },
      dispose() {
        stateListener.dispose();
        view.dispose();
      },
    };
  },
};
