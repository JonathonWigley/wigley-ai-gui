import type { Timers } from '../../../contracts/ambient';
import type { CommandId, CommandSessions } from '../../../contracts/commands';
import type { ActivityTone } from '../../../contracts/contributions';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { callEach } from '../../../shared/call-each';
import { isoDayText } from '../../../shared/clock-text';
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
  HeldInput,
  HubKit,
  InitiativeFoldId,
  InitiativesInput,
  InitiativeWorkerInput,
  Layout,
  ManagersPart,
  NextCardInput,
  VerdictInput,
} from '../layouts/layout';
import { managersManifest } from '../manifest';
import {
  initiativesModel,
  type InitiativesModel,
  localMidnightOf,
  type NeedsYouReason,
  nextLocalMidnightOf,
} from '../initiatives-model';

export type HubFoldId = InitiativeFoldId;

// The hub's folds, in the order they draw.
export const HUB_FOLD_IDS: readonly HubFoldId[] = ['next', 'done'];

// How many cards the Next group shows before its fold.
const NEXT_SHOWN = 5;

export function isHubFoldId(arg: string): arg is HubFoldId {
  return (HUB_FOLD_IDS as readonly string[]).includes(arg);
}

// What the hub sections read. `isManager` answers whether a session is a tagged manager, the demo's included;
// `heldOf` how many messages a manager's stop hold keeps, null while none is up; `initiativesOf` a manager's
// initiatives in ledger order; `workersOf` its workers whose rows the side bar holds, in row order, by their titles;
// `managerTitleOf` the title of the manager row whose domains name a ledger, null for none; `toneOf` the tone of the
// activity a row shows, `idle` for none; `titleOf` a row's title for the log. `drawSlimParts` is sessions' export,
// `runFor` runs a command for a click, and `now` and `timers` place the local day Done today shows. `pageShown` calls
// its listener each time the page is shown again, until the dispose.
export interface HubSectionsDeps {
  kit: OwnerKitServices;
  layoutParts: Pick<LayoutParts<Layout, CompleteLayout>, 'draw' | 'pick'>;
  log: PluginLog;
  isManager(sessionId: string): boolean;
  heldOf(managerId: string): number | null;
  initiativesOf(managerId: string): readonly Initiative[];
  workersOf(managerId: string): readonly { rowId: string; title: string }[];
  managerTitleOf(ledger: string): string | null;
  toneOf(rowId: string): ActivityTone;
  titleOf(rowId: string): string;
  drawSlimParts(parent: HTMLElement, rowId: string): Disposable;
  runFor(
    id: CommandId,
    arg: unknown,
    sessions: CommandSessions,
  ): Promise<unknown>;
  now(): number;
  timers: Timers;
  pageShown(listener: () => void): Disposable;
}

// The manager hub's sections, each drawn through the managers layout on a tagged manager's session and nothing on any
// other session, so chat hides it there. `initiatives` draws the manager's initiatives (the `initiatives` part).
// `changed` redraws each built section whose input or layout changed since its last draw, as the page shown again does,
// and local midnight while a drawn Done today fold holds a card; `toggleFold` opens or folds one of a manager session's
// folds for the app run, doing nothing on a session that is no manager; `dispose` disposes every draw.
export interface HubSections {
  initiatives: ChatSidePart;
  changed(): void;
  toggleFold(sessionId: string, id: HubFoldId): void;
  dispose(): void;
}

// What one section draws on a manager session: its input as text to compare draws by, the section's summary, the
// counts the log shows, how many cards its Done today fold holds, and the draw.
interface SectionDraw {
  inputText: string;
  summary: string | null;
  logText: string;
  doneToday: number;
  draw(parent: HTMLElement): DrawnPart<ManagersPart>;
}

// One section: the layout part it draws with, the word its log lines start with, and what it draws on a manager
// session, null for nothing.
interface SectionKind {
  layoutKey: 'initiatives';
  logLabel: string;
  drawOf(managerId: string): SectionDraw | null;
}

// A frame chat handed a section's `build` with its session, the part drawn into it last, the input and layout that
// draw used, `'hidden'` for a session where it draws nothing, and the Done today cards of that input.
interface HeldSection {
  kind: SectionKind;
  sessionId: string;
  parent: HTMLElement;
  section: ChatSideSection;
  drawn: DrawnPart<ManagersPart> | null;
  drawnInput: string | null;
  drawnLayout: unknown;
  doneToday: number;
}

const HIDDEN_INPUT = 'hidden';
const REASON_TEXTS: Record<NeedsYouReason, string> = {
  answer: 'Answer',
  review: 'Review',
  input: 'Input',
  pick: 'Pick now or backlog',
  install: 'Install',
  owed: 'To do',
  unrouted: 'Unrouted',
};
const TOGGLE_HUB_FOLD = qualify(managersManifest.id, 'toggleHubFold');

// The stop hold's input for `waiting` held messages; null while no hold is up.
export function heldInput(waiting: number | null): HeldInput | null {
  if (waiting === null) {
    return null;
  }
  return {
    title: 'Held messages',
    count: waiting,
    summary: `${waiting} ${waiting === 1 ? 'message waits' : 'messages wait'} since your stop`,
    text: 'The manager takes them up once it has dealt with what you stopped',
  };
}

function needYouOf(input: InitiativesInput): number {
  return (input.held === null ? 0 : 1) + input.needsYou.items.length;
}

// The Initiatives summary: `<n> need you`, n the stop hold, counted once, and the Needs you cards; null at 0.
function initiativesSummary(input: InitiativesInput): string | null {
  const needYou = needYouOf(input);
  return needYou === 0 ? null : `${needYou} need you`;
}

// The Initiatives log text: how many need the user, how many are in progress, and each fold's count.
function initiativesLogText(input: InitiativesInput): string {
  return [
    `${needYouOf(input)} need you`,
    `${input.inProgress.items.length} in progress`,
    `${input.next.count} next`,
    ...input.folds.map(({ title, count }) => `${count} ${title.toLowerCase()}`),
  ].join(', ');
}

// An initiative's short title, its request when it has none.
function initiativeTitle(initiative: Initiative): string {
  return initiative.title ?? initiative.text;
}

// The item part of a card id (`I52` of `managers/I52`), the whole id when it has no `/`.
function cardItemId(initiative: Initiative): string {
  return initiative.id.slice(initiative.id.lastIndexOf('/') + 1);
}

// The card's last verdict as the hub draws it, null for none.
export function verdictInputOf(initiative: Initiative): VerdictInput | null {
  const { verdict } = initiative;
  if (verdict === null) {
    return null;
  }
  const day = isoDayText(verdict.at);
  return {
    kind: verdict.kind,
    day,
    measured: verdict.measured,
    source: verdict.source,
    text: `${verdict.kind} ${day}: ${verdict.measured}`,
  };
}

function nextCardOf(initiative: Initiative): NextCardInput {
  return {
    id: cardItemId(initiative),
    title: initiativeTitle(initiative),
    request: initiative.text,
    verdict: verdictInputOf(initiative),
    note: initiative.note,
  };
}

// The titles of the cards an ask card is for, as its one line; null for none.
function waitingCardsOf(initiative: Initiative): string | null {
  const names = initiative.for.flatMap(({ name }) =>
    name === null ? [] : [name],
  );
  return names.length === 0 ? null : `For: ${names.join(', ')}`;
}

// Draws the manager hub's sections, logging a manager's counts when they change and each fold toggle.
export function createHubSections(deps: HubSectionsDeps): HubSections {
  const held = new Set<HeldSection>();
  // Each manager session's open folds.
  const openFolds = new Map<string, Set<HubFoldId>>();
  // Each section's log text, as last logged, by `<log label>|<session>`.
  const loggedTexts = new Map<string, string>();
  // The timer that redraws at local midnight, null while none is pending.
  let midnightTimer: number | null = null;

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

  const fromOf = (initiative: Initiative): string | null => {
    const origin = initiative.origin;
    if (origin === null) {
      return null;
    }
    return `from ${deps.managerTitleOf(origin.ledger) ?? origin.ledger}`;
  };

  const initiativesInputOf = (
    managerId: string,
    model: InitiativesModel,
    titles: ReadonlyMap<string, string>,
  ): InitiativesInput => {
    const workerOf = (rowId: string): InitiativeWorkerInput => ({
      rowId,
      title: titles.get(rowId) ?? rowId,
      tone: deps.toneOf(rowId),
    });
    const isOpen = (id: HubFoldId) =>
      openFolds.get(managerId)?.has(id) ?? false;
    const nextCards = model.next.map(nextCardOf);
    return {
      held: heldInput(deps.heldOf(managerId)),
      needsYou: {
        title: 'Needs you',
        items: model.needsYou.map(({ initiative, reasons }) => ({
          id: cardItemId(initiative),
          title: initiativeTitle(initiative),
          request: initiative.text,
          reasons: reasons.map(({ reason, waits: { text } }) => ({
            reason,
            reasonText: REASON_TEXTS[reason],
            waitsText: initiative.ask === null ? text : null,
          })),
          from: fromOf(initiative),
          verdict: verdictInputOf(initiative),
          waitingCards: waitingCardsOf(initiative),
        })),
      },
      inProgress: {
        title: 'In progress',
        items: model.inProgress.map(({ initiative, workerRowId }) => ({
          id: cardItemId(initiative),
          title: initiativeTitle(initiative),
          request: initiative.text,
          verdict: verdictInputOf(initiative),
          worker: workerOf(workerRowId),
        })),
      },
      next: {
        title: 'Next',
        count: nextCards.length,
        items: nextCards.slice(0, NEXT_SHOWN),
        more:
          nextCards.length > NEXT_SHOWN
            ? { open: isOpen('next'), items: nextCards.slice(NEXT_SHOWN) }
            : null,
      },
      folds: [
        {
          id: 'done',
          title: 'Done today',
          count: model.doneToday.length,
          open: isOpen('done'),
          items: model.doneToday.map(initiativeTitle),
        },
      ],
    };
  };

  const initiativesKind: SectionKind = {
    layoutKey: 'initiatives',
    logLabel: 'initiatives',
    drawOf(managerId) {
      const workers = deps.workersOf(managerId);
      const model = initiativesModel(
        deps.initiativesOf(managerId),
        workers.map(({ rowId }) => rowId),
        localMidnightOf(deps.now()),
        deps.now(),
      );
      const input = initiativesInputOf(
        managerId,
        model,
        new Map(workers.map(({ rowId, title }) => [rowId, title])),
      );
      return {
        inputText: JSON.stringify(input),
        summary: initiativesSummary(input),
        logText: initiativesLogText(input),
        doneToday: model.doneToday.length,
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

  // Arms the midnight redraw while any held section's last draw holds a Done today card, and clears it once none does.
  const rearm = () => {
    const doneToday = [...held].reduce(
      (sum, holder) => sum + holder.doneToday,
      0,
    );
    if (doneToday === 0) {
      if (midnightTimer !== null) {
        deps.timers.clear(midnightTimer);
        midnightTimer = null;
      }
      return;
    }
    if (midnightTimer !== null) {
      return;
    }
    const now = deps.now();
    midnightTimer = deps.timers.set(
      () => {
        midnightTimer = null;
        drawEach([...held]);
      },
      nextLocalMidnightOf(now) - now,
    );
  };

  const drawSection = (holder: HeldSection) => {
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
    holder.doneToday = shown?.doneToday ?? 0;
    if (shown === null) {
      logCounts(holder, null);
      holder.section.setSummary(null);
      return;
    }
    holder.drawn = shown.draw(holder.parent);
    holder.section.setSummary(shown.summary);
    logCounts(holder, shown.logText);
  };

  const draw = (holder: HeldSection) => {
    try {
      drawSection(holder);
    } finally {
      rearm();
    }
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
        doneToday: 0,
      };
      held.add(holder);
      draw(holder);
      return {
        dispose() {
          held.delete(holder);
          const drawn = holder.drawn;
          holder.drawn = null;
          try {
            drawn?.dispose();
          } finally {
            rearm();
          }
        },
      };
    };

  // A midnight timer can fire late after the machine slept.
  const pageShownFollow = deps.pageShown(() => drawEach([...held]));

  return {
    initiatives: {
      id: 'managers.initiatives',
      title: 'Initiatives',
      order: 21,
      build: buildOf(initiativesKind),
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
    dispose() {
      pageShownFollow.dispose();
      const holders = [...held];
      held.clear();
      try {
        callEach(holders, (holder) => {
          const drawn = holder.drawn;
          holder.drawn = null;
          drawn?.dispose();
        });
      } finally {
        rearm();
      }
    },
  };
}
