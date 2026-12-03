import './chatroom.css';
import '../../../shared/page/markdown.css';
import { coreAgentHarnessesSlot } from '../../../contracts/core-state';
import type { PageApi, PagePart } from '../../../contracts/plugin';
import { harnessLabel } from '../../../shared/agent-harness-label';
import {
  kitCommandsOf,
  type OwnerKitServices,
} from '../../../shared/page/layout-host/base-kit';
import { createLayoutParts } from '../../../shared/page/layout-host/layout-parts';
import { placeWrites } from '../../../shared/page/place-slot';
import {
  type ChatroomChannel,
  type ChatroomPlace,
  chatroomPlaceSlot,
  chatroomRoomsSlot,
  type RoomView,
} from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import defaultStylesheet from '../layouts/default/layout.css?url';
import type { CompleteLayout, Layout } from '../layouts/layout';
import { chatroomManifest } from '../manifest';
import { roomUnread } from './chatroom-state';
import { createChatroomView } from './chatroom-view';
import { registerDemoSteps } from './demo-steps';
import { readChatroomLayout } from './layout/read-chatroom-layout';

type ChatroomApi = PageApi<typeof chatroomManifest, ChatroomChannel>;

const TITLE = 'Chatroom';

// Chatroom mode: the rooms and their threads in the side bar, and in the sheet
// the shown room's board, the open thread's log and the composer, drawn with
// the layout the `layout` setting names; `showMode` shows the mode, or toggles
// its side bar while it shows. Reads the rooms from `chatroom.rooms`; the open
// thread goes to `chatroom.place`, and a page load opens it again. Logs each
// room's count of the user's unread posts when it changes. Registers the
// Chatroom demo step's page half.
export const chatroomPagePart: PagePart<typeof chatroomManifest> = {
  manifest: chatroomManifest,
  start(api: ChatroomApi) {
    const { services } = api;
    const { log } = services;
    const roomsSlot = api.state.read(chatroomRoomsSlot);
    const harnesses = api.state.read(coreAgentHarnessesSlot);
    const placeWriter = api.state.publish(chatroomPlaceSlot);
    const place = placeWrites<ChatroomPlace>((value) => placeWriter.set(value));
    const kitServices: OwnerKitServices = {
      markdown: services.markdown,
      keys: api.keys,
      commands: kitCommandsOf(api),
      platform: api.platform.os,
      state: api.state.forLayouts,
      log,
    };
    const parts = createLayoutParts<Layout, CompleteLayout>({
      owner: chatroomManifest.id,
      defaultLayout,
      log,
    });
    const rooms = (): RoomView[] => [...roomsSlot.all().values()];
    let isShown = false;

    const view = createChatroomView({
      channel: api.channel,
      log,
      kitServices,
      parts,
      rooms,
      harnessLabel: (id) => harnessLabel(harnesses.all(), id),
      setScope: (scope) => api.keys.setScope(scope),
      setResizeTarget: (target) => api.panes.setResizeTarget(target),
      setFocusTarget: (target) => api.panes.setFocusTarget(target),
      isShown: () => isShown,
      showMode: () => mode.show(),
      picked: () => mode.picked(),
      shownThread: (label) => mode.setContext({ title: TITLE, detail: label }),
      savedPlace: placeWriter.get() ?? null,
      placeChanged: (value) => place.write(value),
    });

    // The view reads `mode` only once a key runs or a read lands, after
    // `add`: Chatroom mode is never the first mode added.
    const mode = api.modes.add({
      id: 'main',
      title: TITLE,
      icon: 'organization',
      place: { group: 2, order: 4 },
      showCommand: 'showMode',
      element: view.sheet,
      sideBar: view.sideBar,
      shown() {
        isShown = true;
        view.shown();
      },
      hidden() {
        isShown = false;
        view.hidden();
      },
      sideBarHidden: () => view.sideBarHidden(),
      sideBarOpenedOver: () => view.sideBarOpenedOver(),
      focusSideBar: () => view.focusSideBar(),
      focusMain: () => view.focusMain(),
    });
    view.restorePlace();

    // Each room's unread count last logged.
    const loggedUnread = new Map<string, number>();
    const logUnread = (room: string) => {
      const held = roomsSlot.get(room);
      if (held === undefined) {
        loggedUnread.delete(room);
        return;
      }
      const count = roomUnread(held);
      if (count === loggedUnread.get(room)) {
        return;
      }
      loggedUnread.set(room, count);
      log(`unread in ${room}: ${count}`);
    };
    for (const room of roomsSlot.all().keys()) {
      logUnread(room);
    }

    roomsSlot.on((room) => {
      view.roomChanged(room);
      logUnread(room);
    });

    api.layouts.show<Layout>({
      defaultLayout,
      defaultStylesheet,
      read: readChatroomLayout,
      userLayout: () => api.settings().layout,
      setLayouts(shown) {
        parts.setLayouts(shown);
        view.redraw();
      },
    });

    // The core logs the side bar's hiding and showing.
    const showMode = () => {
      if (!mode.isShown()) {
        mode.show();
        return;
      }
      mode.toggleSideBar();
    };

    registerDemoSteps(services, {
      commands: api.commands,
      holdPlace: () => place.hold(),
    });

    return {
      commands: {
        showMode,
        preview: () => view.showPreview(),
        ...view.commands,
        openThreadRow: ({ arg }) => view.openThreadRow(arg),
      },
      dispose() {
        view.dispose();
      },
    };
  },
};
