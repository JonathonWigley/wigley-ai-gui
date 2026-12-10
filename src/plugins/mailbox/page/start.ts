import type { CommandSessions } from '../../../contracts/commands';
import type {
  ChannelShape,
  PageApi,
  PagePart,
} from '../../../contracts/plugin';
import { kitCommandsOf } from '../../../shared/page/layout-host/base-kit';
import { chatPageKey, chatSessionSlot } from '../../chat/contract';
import {
  editableTitle,
  followRows,
  sessionsActiveSlot,
  sessionsPageKey,
  sessionsRowsSlot,
} from '../../sessions/contract';
import { mailboxViewsSlot } from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import defaultStylesheet from '../layouts/default/layout.css?url';
import type { Layout } from '../layouts/layout';
import { mailboxManifest } from '../manifest';
import { createBlockLine } from './block-line';
import { registerDemoSteps } from './demo-steps';
import { readMailboxLayout } from './layout/read-mailbox-layout';
import { notTakenInCount } from './messages-model';
import { createMessagesSection } from './messages-section';

type MailboxApi = PageApi<typeof mailboxManifest, ChannelShape>;

// Draws every session hub's Messages section through chat's side parts and the
// `mailbox.layout` layout, from main's `mailbox.views`: a session's section
// redraws when its view changes, every section when a row's title or the
// layouts change. Draws what blocks a session's turns (`blocked` in
// `chat.session`) under its row, with how many messages wait.
// `toggleMessage` and `showAllMessages` act on their run's target, else the
// focused pane's session (`sessions.active`). Registers the Messages demo
// step's page half.
export const mailboxPagePart: PagePart<typeof mailboxManifest> = {
  manifest: mailboxManifest,
  start(api: MailboxApi) {
    const { services } = api;
    const { log } = services;
    const chat = api.dependency(chatPageKey);
    const sessions = api.dependency(sessionsPageKey);
    const views = api.state.read(mailboxViewsSlot);
    const rows = api.state.read(sessionsRowsSlot);
    const activeSession = api.state.read(sessionsActiveSlot);

    const titleOf = (rowId: string): string | null => {
      const row = rows.get(rowId);
      return row === undefined ? null : editableTitle(row.titles) || row.label;
    };

    const kit = {
      markdown: services.markdown,
      keys: api.keys,
      commands: kitCommandsOf(api),
      platform: api.platform.os,
      state: api.state.forLayouts,
    };
    const section = createMessagesSection({
      kit,
      log,
      view: (sessionId) => views.get(sessionId) ?? null,
      titleOf,
      now: () => services.clock.now(),
      runFor: (id, arg, runSessions) =>
        api.commands.runFor(id, arg, runSessions),
    });
    chat.addSidePart(section.part);

    const chatSessions = api.state.read(chatSessionSlot);
    const blockLine = createBlockLine({
      kit,
      log,
      blockOf: (sessionId) => chatSessions.get(sessionId)?.blocked ?? null,
      waitingOf: (sessionId) =>
        notTakenInCount(views.get(sessionId)?.mail ?? [], sessionId),
      nameOf: (sessionId) => titleOf(sessionId) ?? sessionId,
      now: () => services.clock.now(),
    });
    sessions.addRowPart(blockLine.part);
    chatSessions.on((sessionId) => blockLine.changed(sessionId));
    registerDemoSteps(services, {
      activate: (sessionId) => sessions.activate(sessionId),
      showHubForNow: (sectionId) => chat.showHubForNow(sectionId),
      showSamples: (rowId, view) => section.showSamples(rowId, view),
      titleOf,
      now: () => services.clock.now(),
    });

    views.on((sessionId) => {
      section.viewChanged(sessionId);
      blockLine.changed(sessionId);
    });
    rows.on((rowId) => section.rowChanged(rowId));
    followRows(rows, {
      removed(sessionId) {
        section.forget(sessionId);
        blockLine.forget(sessionId);
      },
    });

    api.layouts.show<Layout>({
      defaultLayout,
      defaultStylesheet,
      read: readMailboxLayout,
      userLayout: () => api.settings().layout,
      setLayouts(shown) {
        section.setLayouts(shown);
        blockLine.setLayouts(shown);
      },
    });

    // The session a Messages command acts on: its run's target, else the
    // focused pane's session.
    const sessionOf = (run: CommandSessions): string | null => {
      const sessionId = run.targetSessionId ?? activeSession.get() ?? null;
      if (sessionId === null) {
        log('no session to act on');
      }
      return sessionId;
    };

    return {
      commands: {
        toggleMessage: (run) => {
          const sessionId = sessionOf(run);
          if (sessionId !== null) {
            section.toggle(sessionId, run.arg);
          }
        },
        showAllMessages: (run) => {
          const sessionId = sessionOf(run);
          if (sessionId !== null) {
            section.showAll(sessionId);
          }
        },
      },
      dispose() {
        section.dispose();
      },
    };
  },
};
