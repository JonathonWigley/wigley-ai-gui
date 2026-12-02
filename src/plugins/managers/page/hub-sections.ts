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
import type { Initiative } from '../contract';
import type {
  CompleteLayout,
  InitiativeFoldInput,
  InitiativesInput,
  InitiativesKit,
  Layout,
  ManagersPart,
} from '../layouts/layout';
import { managersManifest } from '../manifest';
import { initiativesModel } from './initiatives-model';

export type HubFoldId = InitiativeFoldInput['id'];

// What the hub sections read. `isManager` answers whether a session is a tagged manager, the demo's included;
// `initiativesOf` a manager's initiatives in ledger order; `workersOf` its workers whose rows the side bar holds, in
// row order, by their titles; `toneOf` the tone of the activity a row shows, `idle` for none; `titleOf` a row's title
// for the log. `drawSlimParts` is sessions' export, and `runFor` runs a command for a click.
export interface HubSectionsDeps {
  kit: OwnerKitServices;
  layoutParts: Pick<LayoutParts<Layout, CompleteLayout>, 'draw' | 'pick'>;
  log: PluginLog;
  isManager(sessionId: string): boolean;
  initiativesOf(managerId: string): readonly Initiative[];
  workersOf(managerId: string): readonly { rowId: string; title: string }[];
  toneOf(rowId: string): ActivityTone;
  titleOf(rowId: string): string;
  drawSlimParts(parent: HTMLElement, rowId: string): Disposable;
  runFor(
    id: CommandId,
    arg: unknown,
    sessions: CommandSessions,
  ): Promise<unknown>;
}

// The manager hub's sections. `initiatives` draws a tagged manager's initiatives through the managers layout's
// `initiatives` part, and nothing on any other session, so chat hides it there. `changed` redraws each built section
// whose input or layout changed since its last draw; `toggleFold` opens or folds one manager session's Parked or Done
// fold for the app run, doing nothing on a session that is no manager; `dispose` disposes every draw.
export interface HubSections {
  initiatives: ChatSidePart;
  changed(): void;
  toggleFold(sessionId: string, id: HubFoldId): void;
  dispose(): void;
}

// A frame chat handed `initiatives.build` with its session, the part drawn into it last, and the input and layout
// that draw used, `'hidden'` for a session that is no manager.
interface HeldSection {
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
const TOGGLE_HUB_FOLD = qualify(managersManifest.id, 'toggleHubFold');

// The section's summary: `<n> open`, null at 0.
function summaryOf(input: InitiativesInput): string | null {
  return input.open.length === 0 ? null : `${input.open.length} open`;
}

// The log's text for a drawn section: its open count and each fold's.
function logTextOf(input: InitiativesInput): string {
  return [
    `${input.open.length} open`,
    ...input.folds.map(({ title, count }) => `${count} ${title.toLowerCase()}`),
  ].join(', ');
}

// Draws the manager hub's sections, logging a manager's counts when they change and each fold toggle.
export function createHubSections(deps: HubSectionsDeps): HubSections {
  const held = new Set<HeldSection>();
  // Each manager session's open folds.
  const openFolds = new Map<string, Set<HubFoldId>>();
  // Each manager session's log text, as last logged.
  const loggedTexts = new Map<string, string>();

  const run = (id: CommandId, arg: unknown, sessions: CommandSessions) => {
    deps.runFor(id, arg, sessions).catch((error: unknown) => {
      deps.log(`command ${id} failed: ${errorText(error)}`);
    });
  };

  const kitFor = (
    sessionId: string,
    rollback: RollbackDeps,
  ): InitiativesKit => {
    const base = createBaseKit(
      ownerBaseKitDeps(managersManifest, deps.kit, null, rollback),
    );
    return {
      ...base,
      openWorker(element, rowId) {
        element.addEventListener('click', () =>
          run(sessionsSelectRowCommand.id, rowId, {}),
        );
      },
      workerChip(parent, rowId) {
        const holder = base.el(parent, 'span', 'managers-worker-chip');
        rollback.recordAnchor(deps.drawSlimParts(holder, rowId));
        return holder;
      },
      toggleFold(element, id) {
        element.addEventListener('click', () =>
          run(TOGGLE_HUB_FOLD, id, { targetSessionId: sessionId }),
        );
      },
    };
  };

  const inputOf = (managerId: string): InitiativesInput => {
    const workers = deps.workersOf(managerId);
    const titles = new Map(workers.map(({ rowId, title }) => [rowId, title]));
    const model = initiativesModel(deps.initiativesOf(managerId), workers);
    const isOpen = (id: HubFoldId) =>
      openFolds.get(managerId)?.has(id) ?? false;
    return {
      open: model.open.map(({ initiative, workerRowIds }) => ({
        text: initiative.text,
        workers: workerRowIds.map((rowId) => ({
          rowId,
          title: titles.get(rowId) ?? rowId,
          tone: deps.toneOf(rowId),
        })),
      })),
      folds: FOLDS.map(({ id, title }) => {
        const items = id === 'parked' ? model.parked : model.done;
        return {
          id,
          title,
          count: items.length,
          open: isOpen(id),
          items: items.map(({ text }) => text),
        };
      }),
    };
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

  const logCounts = (sessionId: string, input: InitiativesInput) => {
    const text = logTextOf(input);
    if (loggedTexts.get(sessionId) !== text) {
      loggedTexts.set(sessionId, text);
      deps.log(`initiatives ${deps.titleOf(sessionId)}: ${text}`);
    }
  };

  const draw = (holder: HeldSection) => {
    const isManager = deps.isManager(holder.sessionId);
    const input = isManager ? inputOf(holder.sessionId) : null;
    const inputText = input === null ? HIDDEN_INPUT : JSON.stringify(input);
    const layout = deps.layoutParts.pick('initiatives').layout;
    const isUnchanged =
      inputText === holder.drawnInput && layout === holder.drawnLayout;
    if (isUnchanged) {
      return;
    }
    clear(holder);
    holder.drawnInput = inputText;
    holder.drawnLayout = layout;
    if (input === null) {
      loggedTexts.delete(holder.sessionId);
      holder.section.setSummary(null);
      return;
    }
    holder.drawn = deps.layoutParts.draw(
      'initiatives',
      holder.parent,
      (part, slot, rollback) =>
        part(slot, input, kitFor(holder.sessionId, rollback)),
    );
    holder.section.setSummary(summaryOf(input));
    logCounts(holder.sessionId, input);
  };

  const drawEach = (holders: readonly HeldSection[]) =>
    callEach(holders, (holder) => draw(holder));

  return {
    initiatives: {
      id: 'managers.initiatives',
      title: 'Initiatives',
      order: 21,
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
      drawEach([...held].filter((holder) => holder.sessionId === sessionId));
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
