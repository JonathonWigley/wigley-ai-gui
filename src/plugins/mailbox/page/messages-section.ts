import type { CommandId, CommandSessions } from '../../../contracts/commands';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import type { ShownLayouts } from '../../../contracts/plugin';
import { callEach } from '../../../shared/call-each';
import { errorText } from '../../../shared/error-text';
import {
  createBaseKit,
  type OwnerKitServices,
  ownerBaseKitDeps,
} from '../../../shared/page/layout-host/base-kit';
import type {
  DrawnPart,
  RollbackDeps,
} from '../../../shared/page/layout-host/draw-part';
import { createLayoutParts } from '../../../shared/page/layout-host/layout-parts';
import { qualify } from '../../../shared/plugin-manifests';
import type { ChatSidePart, ChatSideSection } from '../../chat/contract';
import { sessionsSelectRowCommand } from '../../sessions/contract';
import type { MailView } from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import type {
  CompleteLayout,
  Layout,
  MailboxPart,
  MessagesInput,
  MessagesKit,
} from '../layouts/layout';
import { mailboxManifest } from '../manifest';
import { messagesModel } from './messages-model';

// What the section reads. `view` is a session's mailbox view, null for none;
// `titleOf` a row's title while the side bar holds it, else null; `now` epoch
// ms for the day lines; `runFor` runs a command for a click.
export interface MessagesSectionDeps {
  kit: OwnerKitServices;
  log: PluginLog;
  view(sessionId: string): MailView | null;
  titleOf(rowId: string): string | null;
  now(): number;
  runFor(
    id: CommandId,
    arg: unknown,
    sessions: CommandSessions,
  ): Promise<unknown>;
}

export interface MessagesSection {
  // Draws nothing for a session whose view holds no message, so chat hides it.
  part: ChatSidePart;
  viewChanged(sessionId: string): void;
  // Redraws every section only when the row's title changed since it last did.
  rowChanged(rowId: string): void;
  // An open message and a show-all last for the app run.
  toggle(sessionId: string, id: number): void;
  showAll(sessionId: string): void;
  // Draws `view` in row `rowId`'s place until its dispose.
  showSamples(rowId: string, view: MailView): Disposable;
  setLayouts(shown: ShownLayouts<Layout>): void;
  forget(sessionId: string): void;
  dispose(): void;
}

// A frame chat handed `part.build` with its session, the part drawn into it
// last, and the input and layout that draw used, `'hidden'` for a session
// where it draws nothing.
interface HeldSection {
  sessionId: string;
  parent: HTMLElement;
  section: ChatSideSection;
  drawn: DrawnPart<MailboxPart> | null;
  drawnInput: string | null;
  drawnLayout: unknown;
}

const HIDDEN_INPUT = 'hidden';
const TOGGLE_MESSAGE = qualify(mailboxManifest.id, 'toggleMessage');
const SHOW_ALL_MESSAGES = qualify(mailboxManifest.id, 'showAllMessages');

function logText(input: MessagesInput): string {
  return `${input.items.length} shown, ${input.notTakenIn} not taken in`;
}

// Draws the Messages section of every session's hub, logging a session's
// counts when they change, and each toggle and show-all.
export function createMessagesSection(
  deps: MessagesSectionDeps,
): MessagesSection {
  const layoutParts = createLayoutParts<Layout, CompleteLayout>({
    owner: mailboxManifest.id,
    defaultLayout,
    log: deps.log,
  });
  const held = new Set<HeldSection>();
  const expanded = new Map<string, number>();
  const shownAll = new Set<string>();
  const samples = new Map<string, MailView>();
  // Each session's counts, as last logged.
  const loggedTexts = new Map<string, string>();
  // Each row's title as the sections last drew it, null once the row is gone.
  const drawnTitles = new Map<string, string | null>();

  const titleText = (sessionId: string) => deps.titleOf(sessionId) ?? sessionId;

  const run = (id: CommandId, arg: unknown, sessions: CommandSessions) => {
    deps.runFor(id, arg, sessions).catch((error: unknown) => {
      deps.log(`command ${id} failed: ${errorText(error)}`);
    });
  };

  const kitFor = (sessionId: string, rollback: RollbackDeps): MessagesKit => ({
    ...createBaseKit(
      ownerBaseKitDeps(mailboxManifest, deps.kit, null, rollback),
    ),
    toggle(element, id) {
      element.addEventListener('click', (event) => {
        // A link click or the end of a text selection inside an open message must leave it open.
        const isOnLink = (event.target as Element).closest('a') !== null;
        const isSelecting = window.getSelection()?.isCollapsed === false;
        if (!isOnLink && !isSelecting) {
          run(TOGGLE_MESSAGE, id, { targetSessionId: sessionId });
        }
      });
    },
    showAll(element) {
      element.addEventListener('click', () =>
        run(SHOW_ALL_MESSAGES, undefined, { targetSessionId: sessionId }),
      );
    },
    openRow(element, rowId) {
      element.addEventListener('click', () =>
        run(sessionsSelectRowCommand.id, rowId, {}),
      );
    },
  });

  const inputOf = (sessionId: string): MessagesInput | null => {
    const view = samples.get(sessionId) ?? deps.view(sessionId);
    if (view === null || view.mail.length === 0) {
      return null;
    }
    return messagesModel({
      rowId: sessionId,
      view,
      titleOf: deps.titleOf,
      expanded: expanded.get(sessionId) ?? null,
      showAll: shownAll.has(sessionId),
      now: deps.now(),
    });
  };

  const clear = (holder: HeldSection) => {
    const drawn = holder.drawn;
    holder.drawn = null;
    try {
      drawn?.dispose();
    } finally {
      holder.parent.replaceChildren();
    }
  };

  // Logs the session's counts when they changed since its last log; null
  // forgets them, so a later draw logs again.
  const logCounts = (sessionId: string, text: string | null) => {
    if (text === null) {
      loggedTexts.delete(sessionId);
      return;
    }
    if (loggedTexts.get(sessionId) !== text) {
      loggedTexts.set(sessionId, text);
      deps.log(`messages ${titleText(sessionId)}: ${text}`);
    }
  };

  const draw = (holder: HeldSection) => {
    const input = inputOf(holder.sessionId);
    const inputText = input === null ? HIDDEN_INPUT : JSON.stringify(input);
    const layout = layoutParts.pick('messages').layout;
    const isUnchanged =
      inputText === holder.drawnInput && layout === holder.drawnLayout;
    if (isUnchanged) {
      return;
    }
    clear(holder);
    holder.drawnInput = inputText;
    holder.drawnLayout = layout;
    if (input === null) {
      logCounts(holder.sessionId, null);
      holder.section.setSummary(null);
      return;
    }
    holder.drawn = layoutParts.draw(
      'messages',
      holder.parent,
      (messages, slot, rollback) =>
        messages(slot, input, kitFor(holder.sessionId, rollback)),
    );
    if (input.notTakenIn === 0) {
      holder.section.setSummary(null);
    } else {
      holder.section.setSummary(String(input.notTakenIn), 'accent');
    }
    logCounts(holder.sessionId, logText(input));
  };

  const drawEach = (holders: readonly HeldSection[]) =>
    callEach(holders, (holder) => draw(holder));

  const redrawSession = (sessionId: string) =>
    drawEach([...held].filter((holder) => holder.sessionId === sessionId));

  return {
    part: {
      id: 'mailbox.messages',
      title: 'Messages',
      order: 22,
      startsCollapsed: true,
      build(parent, sessionId, section) {
        const holder: HeldSection = {
          sessionId,
          parent,
          section,
          drawn: null,
          drawnInput: null,
          drawnLayout: null,
        };
        held.add(holder);
        draw(holder);
        return {
          dispose() {
            held.delete(holder);
            const drawn = holder.drawn;
            holder.drawn = null;
            drawn?.dispose();
          },
        };
      },
    },
    viewChanged: (sessionId) => redrawSession(sessionId),
    rowChanged(rowId) {
      const title = deps.titleOf(rowId);
      const isTitleDrawn =
        drawnTitles.has(rowId) && drawnTitles.get(rowId) === title;
      if (isTitleDrawn) {
        return;
      }
      drawnTitles.set(rowId, title);
      drawEach([...held]);
    },
    toggle(sessionId, id) {
      const isClosing = expanded.get(sessionId) === id;
      if (isClosing) {
        expanded.delete(sessionId);
      } else {
        expanded.set(sessionId, id);
      }
      deps.log(
        `message #${id} ${isClosing ? 'closed' : 'opened'} on ${titleText(sessionId)}`,
      );
      redrawSession(sessionId);
    },
    showAll(sessionId) {
      shownAll.add(sessionId);
      deps.log(`every message shown on ${titleText(sessionId)}`);
      redrawSession(sessionId);
    },
    showSamples(rowId, view) {
      samples.set(rowId, view);
      redrawSession(rowId);
      return {
        dispose() {
          if (samples.get(rowId) === view) {
            samples.delete(rowId);
            redrawSession(rowId);
          }
        },
      };
    },
    setLayouts(shown) {
      layoutParts.setLayouts(shown);
      drawEach([...held]);
    },
    forget(sessionId) {
      expanded.delete(sessionId);
      shownAll.delete(sessionId);
      loggedTexts.delete(sessionId);
      drawnTitles.delete(sessionId);
    },
    dispose() {
      const holders = [...held];
      held.clear();
      callEach(holders, (holder) => {
        const drawn = holder.drawn;
        holder.drawn = null;
        drawn?.dispose();
      });
    },
  };
}
