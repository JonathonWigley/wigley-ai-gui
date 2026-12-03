import type { CommandId, CommandSessions } from '../../../contracts/commands';
import type { ActivityTone } from '../../../contracts/contributions';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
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
import type { LayoutParts } from '../../../shared/page/layout-host/layout-parts';
import { qualify } from '../../../shared/plugin-manifests';
import type { ChatSidePart, ChatSideSection } from '../../chat/contract';
import { sessionsSelectRowCommand } from '../../sessions/contract';
import type { Initiative, ManagerNotification } from '../contract';
import type {
  CompleteLayout,
  HubKit,
  InitiativeFoldInput,
  InitiativesInput,
  InitiativeWaitsKind,
  Layout,
  ManagersPart,
} from '../layouts/layout';
import { managersManifest } from '../manifest';
import { initiativesModel } from './initiatives-model';
import { workerChatModel } from './worker-chat-model';

export type HubFoldId = InitiativeFoldInput['id'];

// What the hub sections read. `isManager` answers whether a session is a tagged manager, the demo's included;
// `initiativesOf` a manager's initiatives in ledger order; `notificationsOf` its notifications, newest first;
// `workersOf` its workers whose rows the side bar holds, in row order, by their titles; `toneOf` the tone of the
// activity a row shows, `idle` for none; `titleOf` a row's title for the log; `now` the time the worker chat's day
// lines read against. `drawSlimParts` is sessions' export, and `runFor` runs a command for a click.
export interface HubSectionsDeps {
  kit: OwnerKitServices;
  layoutParts: Pick<LayoutParts<Layout, CompleteLayout>, 'draw' | 'pick'>;
  log: PluginLog;
  isManager(sessionId: string): boolean;
  initiativesOf(managerId: string): readonly Initiative[];
  notificationsOf(managerId: string): readonly ManagerNotification[];
  workersOf(managerId: string): readonly { rowId: string; title: string }[];
  toneOf(rowId: string): ActivityTone;
  titleOf(rowId: string): string;
  now(): number;
  drawSlimParts(parent: HTMLElement, rowId: string): Disposable;
  runFor(
    id: CommandId,
    arg: unknown,
    sessions: CommandSessions,
  ): Promise<unknown>;
}

// The manager hub's sections, each drawn through the managers layout on a tagged manager's session and nothing on any
// other session, so chat hides it there. `initiatives` draws the manager's initiatives (the `initiatives` part);
// `workerChat` its notifications as a running conversation (the `workerChat` part), folded until the user opens it,
// and nothing for a manager with none. `changed` redraws each built section whose input or layout changed since its
// last draw; `toggleFold` opens or folds one manager session's Parked or Done fold for the app run, and
// `showAllWorkerChat` shows every held message of one manager session's worker chat for the app run, each doing
// nothing on a session that is no manager; `dispose` disposes every draw.
export interface HubSections {
  initiatives: ChatSidePart;
  workerChat: ChatSidePart;
  changed(): void;
  toggleFold(sessionId: string, id: HubFoldId): void;
  showAllWorkerChat(sessionId: string): void;
  dispose(): void;
}

// What one section draws on a manager session: its input as text to compare draws by, the section's summary, the
// counts the log shows, and the draw.
interface SectionDraw {
  inputText: string;
  summary: string | null;
  logText: string;
  draw(parent: HTMLElement): DrawnPart<ManagersPart>;
}

// One section: the layout part it draws with, the word its log lines start with, its summary's tone (left out, chat's
// default), and what it draws on a manager session, null for nothing.
interface SectionKind {
  layoutKey: 'initiatives' | 'workerChat';
  logLabel: string;
  summaryTone?: 'accent';
  drawOf(managerId: string): SectionDraw | null;
}

// A frame chat handed a section's `build` with its session, the part drawn into it last, and the input and layout
// that draw used, `'hidden'` for a session where it draws nothing.
interface HeldSection {
  kind: SectionKind;
  sessionId: string;
  parent: HTMLElement;
  section: ChatSideSection;
  drawn: DrawnPart<ManagersPart> | null;
  drawnInput: string | null;
  drawnLayout: unknown;
}

const HIDDEN_INPUT = 'hidden';
const FOLDS: readonly { id: HubFoldId; title: string }[] = [
  { id: 'parked', title: 'Parked' },
  { id: 'done', title: 'Done' },
];
const GROUP_TITLES: Record<InitiativeWaitsKind, string> = {
  answer: 'Needs your answer',
  review: 'Needs your review',
  input: 'Needs your input',
};
const TOGGLE_HUB_FOLD = qualify(managersManifest.id, 'toggleHubFold');
const SHOW_ALL_WORKER_CHAT = qualify(managersManifest.id, 'showAllWorkerChat');

function needYouOf(input: InitiativesInput): number {
  return input.groups.reduce((sum, { items }) => sum + items.length, 0);
}

// The Initiatives summary: `<n> need you`, n the items across the groups, null at 0.
function initiativesSummary(input: InitiativesInput): string | null {
  const needYou = needYouOf(input);
  return needYou === 0 ? null : `${needYou} need you`;
}

// The Initiatives log text: how many need the user and each fold's count.
function initiativesLogText(input: InitiativesInput): string {
  return [
    `${needYouOf(input)} need you`,
    ...input.folds.map(({ title, count }) => `${count} ${title.toLowerCase()}`),
  ].join(', ');
}

// An initiative's short title, its request when it has none.
function initiativeTitle(initiative: Initiative): string {
  return initiative.title ?? initiative.text;
}

// Draws the manager hub's sections, logging a manager's counts when they change, each fold toggle and each show-all.
export function createHubSections(deps: HubSectionsDeps): HubSections {
  const held = new Set<HeldSection>();
  // Each manager session's open folds.
  const openFolds = new Map<string, Set<HubFoldId>>();
  // Each manager session whose worker chat shows every held message.
  const wholeChats = new Set<string>();
  // Each section's log text, as last logged, by `<log label>|<session>`.
  const loggedTexts = new Map<string, string>();

  const run = (id: CommandId, arg: unknown, sessions: CommandSessions) => {
    deps.runFor(id, arg, sessions).catch((error: unknown) => {
      deps.log(`command ${id} failed: ${errorText(error)}`);
    });
  };

  const hubKitFor = (rollback: RollbackDeps): HubKit => ({
    ...createBaseKit(
      ownerBaseKitDeps(managersManifest, deps.kit, null, rollback),
    ),
    openWorker(element, rowId) {
      element.addEventListener('click', () =>
        run(sessionsSelectRowCommand.id, rowId, {}),
      );
    },
  });

  const initiativesInputOf = (managerId: string): InitiativesInput => {
    const workers = deps.workersOf(managerId);
    const titles = new Map(workers.map(({ rowId, title }) => [rowId, title]));
    const model = initiativesModel(deps.initiativesOf(managerId), workers);
    const isOpen = (id: HubFoldId) =>
      openFolds.get(managerId)?.has(id) ?? false;
    return {
      groups: model.groups.map(({ kind, entries }) => ({
        id: kind,
        title: GROUP_TITLES[kind],
        items: entries.map(({ initiative, workerRowIds }) => ({
          title: initiativeTitle(initiative),
          request: initiative.text,
          waitsText: initiative.waits?.text ?? null,
          workers: workerRowIds.map((rowId) => ({
            rowId,
            title: titles.get(rowId) ?? rowId,
            tone: deps.toneOf(rowId),
          })),
        })),
      })),
      folds: FOLDS.map(({ id, title }) => {
        const items = id === 'parked' ? model.parked : model.done;
        return {
          id,
          title,
          count: items.length,
          open: isOpen(id),
          items: items.map(initiativeTitle),
        };
      }),
    };
  };

  const initiativesKind: SectionKind = {
    layoutKey: 'initiatives',
    logLabel: 'initiatives',
    drawOf(managerId) {
      const input = initiativesInputOf(managerId);
      return {
        inputText: JSON.stringify(input),
        summary: initiativesSummary(input),
        logText: initiativesLogText(input),
        draw: (parent) =>
          deps.layoutParts.draw(
            'initiatives',
            parent,
            (part, slot, rollback) => {
              const hubKit = hubKitFor(rollback);
              return part(slot, input, {
                ...hubKit,
                workerChip(chipParent, rowId) {
                  const holder = hubKit.el(
                    chipParent,
                    'span',
                    'managers-worker-chip',
                  );
                  rollback.recordAnchor(deps.drawSlimParts(holder, rowId));
                  return holder;
                },
                toggleFold(element, id) {
                  element.addEventListener('click', () =>
                    run(TOGGLE_HUB_FOLD, id, { targetSessionId: managerId }),
                  );
                },
              });
            },
          ),
      };
    },
  };

  const workerChatKind: SectionKind = {
    layoutKey: 'workerChat',
    logLabel: 'worker chat',
    summaryTone: 'accent',
    drawOf(managerId) {
      const list = deps.notificationsOf(managerId);
      if (list.length === 0) {
        return null;
      }
      const input = workerChatModel(
        list,
        deps.workersOf(managerId),
        wholeChats.has(managerId),
        deps.now(),
      );
      const notTakenIn = list.filter(({ takenIn }) => !takenIn).length;
      return {
        inputText: JSON.stringify(input),
        summary: notTakenIn === 0 ? null : `${notTakenIn} not taken in`,
        logText: `${list.length} held, ${notTakenIn} not taken in`,
        draw: (parent) =>
          deps.layoutParts.draw('workerChat', parent, (part, slot, rollback) =>
            part(slot, input, {
              ...hubKitFor(rollback),
              showAll(element) {
                element.addEventListener('click', () =>
                  run(SHOW_ALL_WORKER_CHAT, undefined, {
                    targetSessionId: managerId,
                  }),
                );
              },
            }),
          ),
      };
    },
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

  // Logs the section's counts when they changed since its last log; null forgets them, so a later draw logs again.
  const logCounts = (holder: HeldSection, logText: string | null) => {
    const key = `${holder.kind.logLabel}|${holder.sessionId}`;
    if (logText === null) {
      loggedTexts.delete(key);
      return;
    }
    if (loggedTexts.get(key) !== logText) {
      loggedTexts.set(key, logText);
      deps.log(
        `${holder.kind.logLabel} ${deps.titleOf(holder.sessionId)}: ${logText}`,
      );
    }
  };

  const draw = (holder: HeldSection) => {
    const shown = deps.isManager(holder.sessionId)
      ? holder.kind.drawOf(holder.sessionId)
      : null;
    const inputText = shown?.inputText ?? HIDDEN_INPUT;
    const layout = deps.layoutParts.pick(holder.kind.layoutKey).layout;
    const isUnchanged =
      inputText === holder.drawnInput && layout === holder.drawnLayout;
    if (isUnchanged) {
      return;
    }
    clear(holder);
    holder.drawnInput = inputText;
    holder.drawnLayout = layout;
    if (shown === null) {
      logCounts(holder, null);
      holder.section.setSummary(null);
      return;
    }
    holder.drawn = shown.draw(holder.parent);
    holder.section.setSummary(shown.summary, holder.kind.summaryTone);
    logCounts(holder, shown.logText);
  };

  const drawEach = (holders: readonly HeldSection[]) =>
    callEach(holders, (holder) => draw(holder));

  const redrawSession = (sessionId: string) =>
    drawEach([...held].filter((holder) => holder.sessionId === sessionId));

  const buildOf =
    (kind: SectionKind): ChatSidePart['build'] =>
    (parent, sessionId, section) => {
      const holder: HeldSection = {
        kind,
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
    };

  return {
    initiatives: {
      id: 'managers.initiatives',
      title: 'Initiatives',
      order: 21,
      build: buildOf(initiativesKind),
    },
    workerChat: {
      id: 'managers.workerChat',
      title: 'Worker chat',
      order: 22,
      startsCollapsed: true,
      build: buildOf(workerChatKind),
    },
    changed: () => drawEach([...held]),
    toggleFold(sessionId, id) {
      if (!deps.isManager(sessionId)) {
        return;
      }
      const open = openFolds.get(sessionId) ?? new Set<HubFoldId>();
      openFolds.set(sessionId, open);
      const isOpening = !open.has(id);
      if (isOpening) {
        open.add(id);
      } else {
        open.delete(id);
      }
      deps.log(
        `fold ${id} ${isOpening ? 'open' : 'folded'} on ${deps.titleOf(sessionId)}`,
      );
      redrawSession(sessionId);
    },
    showAllWorkerChat(sessionId) {
      if (!deps.isManager(sessionId) || wholeChats.has(sessionId)) {
        return;
      }
      wholeChats.add(sessionId);
      deps.log(`worker chat shown whole on ${deps.titleOf(sessionId)}`);
      redrawSession(sessionId);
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
