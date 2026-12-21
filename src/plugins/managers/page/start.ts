import type { CommandSessions } from '../../../contracts/commands';
import { coreAgentHarnessesSlot } from '../../../contracts/core-state';
import type { Disposable } from '../../../contracts/disposable';
import type { PageApi, PagePart } from '../../../contracts/plugin';
import { claudePluginToolName } from '../../../shared/agent-plugin';
import { callEach } from '../../../shared/call-each';
import { errorText } from '../../../shared/error-text';
import { isSameJson } from '../../../shared/json';
import { compareText } from '../../../shared/key-hints';
import {
  createBaseKit,
  kitCommandsOf,
  type OwnerKitServices,
  ownerBaseKitDeps,
} from '../../../shared/page/layout-host/base-kit';
import type {
  DrawnPart,
  RollbackDeps,
} from '../../../shared/page/layout-host/draw-part';
import { createLayoutParts } from '../../../shared/page/layout-host/layout-parts';
import { listPickerCommands } from '../../../shared/page/list-picker';
import { createPendingTick } from '../../../shared/pending-tick';
import { createRegistrations } from '../../../shared/registrations';
import {
  chatControlsSlot,
  chatPageKey,
  chatSessionSlot,
} from '../../chat/contract';
import { formsHeldSlot, type HeldRound } from '../../forms/contract';
import { mailboxViewsSlot } from '../../mailbox/contract';
import {
  type BriefRow,
  editableTitle,
  type RowActivity,
  type RowTag,
  type SessionPart,
  type SessionRow,
  sessionsActiveSlot,
  sessionsActivitySlot,
  sessionsFoldRowAtCommand,
  sessionsPageKey,
  sessionsRowsSlot,
  topActivity,
} from '../../sessions/contract';
import { usageSnapshotSlot } from '../../usage/contract';
import { workflowPageKey } from '../../workflow/contract';
import {
  EMPTY_MANAGERS_STATE,
  type Initiative,
  type ManagersChannel,
  type ManagersReleased,
  type ManagersState,
  managersDomainPendingSlot,
  managersDomainsSlot,
  managersInitiativesSlot,
  managersStateSlot,
  needYouCount,
  TELL_USER,
} from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import defaultStylesheet from '../layouts/default/layout.css?url';
import type { CompleteLayout, Layout, ManagersPart } from '../layouts/layout';
import { managersManifest } from '../manifest';
import {
  cardTagsText,
  type ManagerCardTags,
  managerCardTags,
} from './card-line';
import { registerDemoSteps } from './demo-steps';
import { createHubSections, HUB_FOLD_IDS, isHubFoldId } from './hub-sections';
import { readManagersLayout } from './layout/read-managers-layout';
import { workerLineFacts, workerLineText } from './worker-line';

type ManagersApi = PageApi<typeof managersManifest, ManagersChannel>;

const SECTION_ID = 'managers';
const ANSWERS_TAG_SOURCE = 'managers.answers';
const ACTIVITY_SOURCE = 'managers';
const ANSWERS_TAG: RowTag = { text: 'Answers forms', tone: 'accent-outline' };
const DOMAIN_TAG_SOURCE = 'managers.domain';
// The hub header's Domain tag of a manager no domain charter names yet.
const DOMAIN_PENDING_TAG: RowTag = {
  text: 'Domain: none yet',
  tone: 'warning',
};
// What the page logs for a row's tags while it has none.
const NO_TAGS_TEXT = 'none';
// A worker whose form waits on its manager's review: over chat's `working` (20), which the worker's waiting
// `ask_round` holds, under `error` (30) and `needs you` (40). An idle tone draws as quiet text; nothing waits on the
// user.
const AT_MANAGER_ACTIVITY: RowActivity = {
  word: 'at manager',
  tone: 'idle',
  rank: 25,
};
const LINE_TICK_MS = 1000;
// The `attach` argument that detaches the row; `''` opens the picker.
const DETACH_ARG = 'none';
const PICKER_TITLE = 'Pick a manager';
const NO_MANAGER_LABEL = 'No manager';
// The row tag source of each of a manager card's title tags, in the order they draw (`orderRowTags`).
const CARD_TAG_SOURCES: Record<keyof ManagerCardTags, string> = {
  headless: 'managers.headless',
  profile: 'managers.profile',
  error: 'managers.error',
  limit: 'managers.limit',
  needsYou: 'managers.needsYou',
};
const NO_CARD_TAGS: ManagerCardTags = {
  headless: null,
  profile: null,
  error: null,
  limit: null,
  needsYou: null,
};

// What the section's `claims` and `parentOf` answer from: the managers, the links, and which of those rows
// `sessions.rows` holds. A change of it adds the section again.
interface SectionShape {
  managers: readonly string[];
  workers: Readonly<Record<string, string>>;
  present: readonly string[];
}

type ManagerEntry = ManagersState['managers'][string];

// One manager picker choice: a manager's row id, or null for none.
interface PickerChoice {
  managerId: string | null;
  label: string;
}

// A wrapper sessions handed a nested line or a card line, and the part drawn into it last.
interface HeldWrapper {
  wrapper: HTMLElement;
  drawn: DrawnPart<ManagersPart> | null;
}

// A card line's wrapper, with the worker rows its card's fold hides at that draw.
interface HeldCard extends HeldWrapper {
  folded: readonly string[];
}

function rowTitle(row: SessionRow): string {
  return editableTitle(row.titles) || row.label;
}

function sectionShape(
  state: ManagersState,
  isPresent: (rowId: string) => boolean,
): SectionShape {
  const managers = Object.keys(state.managers).toSorted();
  const present = [...managers, ...Object.keys(state.workers)]
    .filter(isPresent)
    .toSorted();
  return { managers, workers: state.workers, present };
}

// The worker's manager when the shape holds that manager's row, else null.
function parentIn(shape: SectionShape, rowId: string): string | null {
  if (!Object.hasOwn(shape.workers, rowId)) {
    return null;
  }
  const managerId = shape.workers[rowId];
  return shape.present.includes(managerId) ? managerId : null;
}

function claimsIn(shape: SectionShape, rowId: string): boolean {
  return shape.managers.includes(rowId) || parentIn(shape, rowId) !== null;
}

// The texts of a row's header tags in their order, joined, else `none`.
function tagsText(tags: readonly (RowTag | null)[]): string {
  const texts = tags.flatMap((tag) => (tag === null ? [] : [tag.text]));
  return texts.length === 0 ? NO_TAGS_TEXT : texts.join(', ');
}

// `1 worker` or `<n> workers`.
function workersText(count: number): string {
  return count === 1 ? '1 worker' : `${count} workers`;
}

// Draws the Managers section at the top of the side bar: each manager, with its workers nested under it, from the
// `managers.state` main slot and `sessions.rows`, adding the section again whenever the managers, the links or which of
// their rows exist change; the section draws each manager's row brief (`briefTopRows`), so sessions keeps its card high
// level. Tags each manager card's title line through sessions' row tags (`managerCardTags`: Headless, its profile,
// Error, and Needs you while it is held, its stop hold read from `mailbox.views`, or an initiative needs the user), on
// each change of the managers, the rows, their activities, chat's sessions, `mailbox.views` and `managers.initiatives`;
// and while a card is folded, draws the workers its fold hides under its title as the brief build of the row part
// `managers.cardLine`, each a small card of its title and chip, redrawn on each change of the managers, the rows and
// the layouts. Nothing on the card is clickable. Tags a manager session's hub header `Answers forms` while its switch
// is on, and with its domain: `Domain: <names>` from `managers.domains`, or `Domain: none yet` while
// `managers.domainPending` holds it (chat's `setHeaderTag`); marks a worker whose round `forms.held` holds for review
// `at manager`; and draws a worker's line under its slim row as the section's nested line (its model and effort from
// `chat.controls`, context and spend from `usage.snapshot`, and running time from `chat.session`, ticking each second
// while it runs), through the `managers.layout` layout. The commands act on the run's target, else its caller's
// session, else the row in focus, through main, toasting a refusal and rejecting with it; `attach` with `''` opens the
// manager picker first. Toasts a manager's end when it released any worker. Adds the manager hub's Initiatives section
// through chat's `addSidePart` (`hub-sections.ts`), redrawn on each change of the managers, `managers.initiatives`,
// `managers.domains` (a relayed card's from line names the manager row whose domains hold its origin ledger), the rows,
// their activities and the layouts, and at local midnight while Done today holds a card; `toggleHubFold` acts on its
// run's target, else the focused pane's session (`sessions.active`), and flips one of its folds. Logs the section's
// counts, each manager's tags, each `at manager` mark and each worker line when they change, the tick's draws aside,
// and each card's tags and folded workers when they change. Registers the demo step, whose managers main shows, whose
// workers show workflow's sample flows, and whose first manager's hub shows sample initiatives. Stop clears every tag
// and activity it set.
export const managersPagePart: PagePart<typeof managersManifest> = {
  manifest: managersManifest,
  start(api: ManagersApi) {
    const { services } = api;
    const { log } = services;
    const sessions = api.dependency(sessionsPageKey);
    const workflow = api.dependency(workflowPageKey);
    const chat = api.dependency(chatPageKey);
    const kitServices: OwnerKitServices = {
      markdown: services.markdown,
      keys: api.keys,
      commands: kitCommandsOf(api),
      platform: api.platform.os,
      state: api.state.forLayouts,
    };
    const kitFor = (rollback: Pick<RollbackDeps, 'recordAnchor'>) =>
      createBaseKit(
        ownerBaseKitDeps(managersManifest, kitServices, null, rollback),
      );
    // `duration` names no key, so one kit formats every line's time.
    const { duration } = kitFor({ recordAnchor: () => undefined });
    const layoutParts = createLayoutParts<Layout, CompleteLayout>({
      owner: managersManifest.id,
      defaultLayout,
      log,
    });
    const picker = services.picker.create();

    const stateSlot = api.state.read(managersStateSlot);
    const state = (): ManagersState => stateSlot.get() ?? EMPTY_MANAGERS_STATE;
    const rows = api.state.read(sessionsRowsSlot);
    const activities = api.state.read(sessionsActivitySlot);
    const heldRounds = api.state.read(formsHeldSlot);
    const chatSessions = api.state.read(chatSessionSlot);
    const mailViews = api.state.read(mailboxViewsSlot);
    const controls = api.state.read(chatControlsSlot);
    const usage = api.state.read(usageSnapshotSlot);
    const initiatives = api.state.read(managersInitiativesSlot);
    const domains = api.state.read(managersDomainsSlot);
    const domainPending = api.state.read(managersDomainPendingSlot);
    const activeSession = api.state.read(sessionsActiveSlot);
    // The harnesses' profiles, which name a row's profile by its config folder (`rowProfileName`).
    const harnesses = api.state.read(coreAgentHarnessesSlot);
    sessions.orderRowTags(Object.values(CARD_TAG_SOURCES));
    // The demo step's sample initiatives, by its manager's row, shown in place of the slot's.
    const sampleInitiatives = new Map<string, readonly Initiative[]>();
    // The demo step's sample stop hold counts, by its manager's row, shown in place of the mailbox's.
    const sampleHeld = new Map<string, number>();

    // Each manager row the part keeps header tags for, by the tags text last logged for it.
    const tagged = new Map<string, string>();
    // Each row marked `at manager`.
    const atManager = new Set<string>();
    const lines = new Map<string, HeldWrapper>();
    // Each worker's line text last logged.
    const loggedLines = new Map<string, string>();
    const cards = new Map<string, HeldCard>();
    // Each manager's card line text last logged.
    const loggedCards = new Map<string, string>();
    // Each manager row the part keeps card tags on, by the tags text last logged for it.
    const cardTagged = new Map<string, string>();
    let isDisposed = false;

    const titleOf = (rowId: string): string => {
      const row = rows.get(rowId);
      return row === undefined ? rowId : rowTitle(row);
    };

    const currentShape = () =>
      sectionShape(state(), (rowId) => rows.get(rowId) !== undefined);

    const addSection = (shape: SectionShape): Disposable => {
      const section = sessions.addSection({
        id: SECTION_ID,
        label: 'Managers',
        order: 0,
        placement: 'top',
        claims: (row) => claimsIn(shape, row.sessionId),
        parentOf: (row) => parentIn(shape, row.sessionId),
        nestedLine: workerLinePart,
        briefTopRows: true,
        reorderTopRows: true,
      });
      const managerCount = shape.managers.filter((id) =>
        shape.present.includes(id),
      ).length;
      const workerCount = Object.keys(shape.workers).filter(
        (id) => shape.present.includes(id) && parentIn(shape, id) !== null,
      ).length;
      log(`section: managers ${managerCount}, workers ${workerCount}`);
      return section;
    };

    const clearWrapper = (holder: HeldWrapper) => {
      const drawn = holder.drawn;
      holder.drawn = null;
      try {
        drawn?.dispose();
      } finally {
        holder.wrapper.replaceChildren();
      }
    };

    // Whether the row's chat clock runs: its agent works, or its subagents or background tasks do.
    const isWorkingRow = (rowId: string): boolean =>
      (chatSessions.get(rowId)?.activeTime.since ?? null) !== null;

    const isWorking = (rowId: string): boolean =>
      Object.hasOwn(state().workers, rowId) && isWorkingRow(rowId);

    // Draws the worker's line; a draw that is not the tick logs its text when it changed.
    const drawLine = (
      sessionId: string,
      holder: HeldWrapper,
      isTick: boolean,
    ) => {
      clearWrapper(holder);
      const row = rows.get(sessionId);
      if (row === undefined || !Object.hasOwn(state().workers, sessionId)) {
        loggedLines.delete(sessionId);
        return;
      }
      const facts = workerLineFacts(
        controls.get(sessionId) ?? [],
        usage.get()?.sessions.find((each) => each.sessionId === sessionId)
          ?.usage ?? null,
        chatSessions.get(sessionId)?.activeTime ?? null,
        services.clock.now(),
      );
      const input = { ...facts, text: workerLineText(facts, duration) };
      holder.drawn = layoutParts.draw(
        'workerLine',
        holder.wrapper,
        (part, slot, rollback) => part(slot, input, kitFor(rollback)),
      );
      if (!isTick && loggedLines.get(sessionId) !== input.text) {
        loggedLines.set(sessionId, input.text);
        log(`line ${titleOf(sessionId)}: ${input.text}`);
      }
    };

    // Sets the tick while a held line's worker works and none is pending; clears a pending one once none works.
    const lineTick = createPendingTick(services.timers, LINE_TICK_MS, () =>
      tickLines(),
    );
    const updateLineTick = () =>
      lineTick.setNeeded(!isDisposed && [...lines.keys()].some(isWorking));

    const tickLines = () => {
      try {
        callEach(
          [...lines].filter(([sessionId]) => isWorking(sessionId)),
          ([sessionId, holder]) => drawLine(sessionId, holder, true),
        );
      } finally {
        updateLineTick();
      }
    };

    const redrawLines = (sessionIds: readonly string[]) => {
      if (isDisposed) {
        return;
      }
      try {
        callEach(sessionIds, (sessionId) => {
          const holder = lines.get(sessionId);
          if (holder !== undefined) {
            drawLine(sessionId, holder, false);
          }
        });
      } finally {
        updateLineTick();
      }
    };

    // One part for every add of the section: it holds each wrapper sessions hands it, as a row part does.
    const workerLinePart: SessionPart = {
      id: 'managers.workerLine',
      build(wrapper, sessionId) {
        const holder: HeldWrapper = { wrapper, drawn: null };
        lines.set(sessionId, holder);
        try {
          drawLine(sessionId, holder, false);
        } finally {
          updateLineTick();
        }
        return {
          dispose() {
            if (lines.get(sessionId) === holder) {
              lines.delete(sessionId);
            }
            try {
              holder.drawn?.dispose();
            } finally {
              holder.drawn = null;
              updateLineTick();
            }
          },
        };
      },
    };

    const initiativesOf = (managerId: string): readonly Initiative[] =>
      sampleInitiatives.get(managerId) ?? initiatives.get(managerId) ?? [];
    const heldOf = (managerId: string): number | null =>
      sampleHeld.get(managerId) ?? mailViews.get(managerId)?.held ?? null;

    // Draws the manager's card line: the workers its fold hides, nothing while it hides none; logs them when they
    // changed.
    const drawCard = (sessionId: string, holder: HeldCard) => {
      clearWrapper(holder);
      if (
        rows.get(sessionId) === undefined ||
        !Object.hasOwn(state().managers, sessionId)
      ) {
        loggedCards.delete(sessionId);
        return;
      }
      const workers = holder.folded
        .filter((rowId) => rows.get(rowId) !== undefined)
        .map((rowId) => ({ rowId, title: titleOf(rowId) }));
      if (workers.length > 0) {
        holder.drawn = layoutParts.draw(
          'cardLine',
          holder.wrapper,
          (part, slot, rollback) => {
            const kit = kitFor(rollback);
            return part(
              slot,
              { workers },
              {
                ...kit,
                workerChip(chipParent, rowId) {
                  const chip = kit.el(
                    chipParent,
                    'span',
                    'managers-worker-chip',
                  );
                  rollback.recordAnchor(sessions.drawSlimParts(chip, rowId));
                  return chip;
                },
              },
            );
          },
        );
      }
      const text =
        workers.length === 0
          ? 'open'
          : `folded ${workers.map(({ title }) => title).join(', ')}`;
      if (loggedCards.get(sessionId) !== text) {
        loggedCards.set(sessionId, text);
        log(`card ${titleOf(sessionId)}: ${text}`);
      }
    };

    const setCardTags = (rowId: string, tags: ManagerCardTags) => {
      for (const [key, sourceId] of Object.entries(CARD_TAG_SOURCES)) {
        sessions.setRowTag(rowId, sourceId, tags[key as keyof ManagerCardTags]);
      }
    };

    // Sets each manager card's title tags, takes them off each row that is no manager now, and logs a row's tags when
    // they changed.
    const followCardTags = () => {
      if (isDisposed) {
        return;
      }
      const { managers } = state();
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
      for (const rowId of [...cardTagged.keys()]) {
        if (!Object.hasOwn(managers, rowId)) {
          cardTagged.delete(rowId);
          setCardTags(rowId, NO_CARD_TAGS);
        }
      }
      for (const rowId of Object.keys(managers)) {
        const row = rows.get(rowId);
        if (row === undefined) {
          continue;
        }
        const tags = managerCardTags({
          activities: activities.get(rowId) ?? [],
          marked: row.marked,
          selected: activeSession.get() === rowId,
          session: chatSessions.get(rowId) ?? null,
          held: heldOf(rowId),
          profile: chat.rowProfileName(rowId),
          needYou: needYouCount(initiativesOf(rowId)),
        });
        setCardTags(rowId, tags);
        const text = cardTagsText(tags);
        if (cardTagged.get(rowId) !== text) {
          cardTagged.set(rowId, text);
          log(`card tags ${titleOf(rowId)}: ${text}`);
        }
      }
    };

    const redrawCards = (sessionIds: readonly string[] = [...cards.keys()]) => {
      if (isDisposed) {
        return;
      }
      callEach(sessionIds, (sessionId) => {
        const holder = cards.get(sessionId);
        if (holder !== undefined) {
          drawCard(sessionId, holder);
        }
      });
    };

    // Draws only on a brief card, which only the Managers section's managers draw.
    const cardLinePart: SessionPart = {
      id: 'managers.cardLine',
      build: () => ({}),
      briefBuild(wrapper, sessionId, { folded }: BriefRow) {
        const holder: HeldCard = { wrapper, drawn: null, folded };
        cards.set(sessionId, holder);
        drawCard(sessionId, holder);
        return {
          dispose() {
            if (cards.get(sessionId) === holder) {
              cards.delete(sessionId);
            }
            const drawn = holder.drawn;
            holder.drawn = null;
            drawn?.dispose();
          },
        };
      },
    };
    sessions.addRowPart(cardLinePart);

    let shownShape = currentShape();
    let section = addSection(shownShape);

    // Sessions hears no change of `claims`, so a new shape adds the section again.
    const followShape = () => {
      const next = currentShape();
      if (isSameJson(shownShape, next)) {
        return;
      }
      shownShape = next;
      section.dispose();
      section = addSection(next);
    };

    // The hub header's Domain tag of a manager: `none yet` while it is pending, else its domains; null while it has
    // neither, as before the ledgers are read.
    const domainTagOf = (rowId: string): RowTag | null => {
      if ((domainPending.get() ?? []).includes(rowId)) {
        return DOMAIN_PENDING_TAG;
      }
      const names = domains.get(rowId) ?? [];
      return names.length === 0
        ? null
        : { text: `Domain: ${names.join(', ')}`, tone: 'neutral' };
    };

    // Sets the hub header's tags of a manager with `manager`'s entry, none for null: `Answers forms` while its switch
    // is on, then its Domain tag. Returns their text.
    const setHeaderTags = (
      rowId: string,
      manager: ManagerEntry | null,
    ): string => {
      const answers = manager?.answersForms === true ? ANSWERS_TAG : null;
      const domain = manager === null ? null : domainTagOf(rowId);
      chat.setHeaderTag(rowId, ANSWERS_TAG_SOURCE, answers);
      chat.setHeaderTag(rowId, DOMAIN_TAG_SOURCE, domain);
      return tagsText([answers, domain]);
    };

    // A row's place in `tagged` marks it a manager, its value the text last logged, so a manager with no tag (`none`)
    // logs nothing when it is tagged or untagged.
    const followTags = () => {
      const current = state();
      const rowIds = new Set([
        ...Object.keys(current.managers),
        ...tagged.keys(),
      ]);
      for (const rowId of rowIds) {
        const manager = Object.hasOwn(current.managers, rowId)
          ? current.managers[rowId]
          : null;
        const text = setHeaderTags(rowId, manager);
        if (text !== (tagged.get(rowId) ?? NO_TAGS_TEXT)) {
          log(`tags ${titleOf(rowId)}: ${text}`);
        }
        if (manager === null) {
          tagged.delete(rowId);
        } else {
          tagged.set(rowId, text);
        }
      }
    };

    const followHeld = (
      ownerId: string,
      rounds: readonly HeldRound[] | undefined,
    ) => {
      const isHeld = rounds !== undefined && rounds.length > 0;
      if (isHeld === atManager.has(ownerId)) {
        return;
      }
      if (isHeld) {
        atManager.add(ownerId);
        sessions.setActivity(ownerId, ACTIVITY_SOURCE, AT_MANAGER_ACTIVITY);
        log(`at manager on ${titleOf(ownerId)}`);
      } else {
        atManager.delete(ownerId);
        sessions.setActivity(ownerId, ACTIVITY_SOURCE, null);
        log(`at manager off ${titleOf(ownerId)}`);
      }
    };

    const redrawAllLines = () => redrawLines([...lines.keys()]);

    // The manager's workers whose rows `sessions.rows` holds, in its order.
    const workerRowsOf = (managerId: string) => {
      const links = state().workers;
      return [...rows.all().values()]
        .filter(
          ({ sessionId }) =>
            Object.hasOwn(links, sessionId) && links[sessionId] === managerId,
        )
        .map((row) => ({ rowId: row.sessionId, title: rowTitle(row) }));
    };

    // The title of the first manager row, in row order, whose domains name `ledger`; null for none.
    const managerTitleOf = (ledger: string): string | null => {
      const managerId = [...rows.all().keys()].find(
        (rowId) =>
          Object.hasOwn(state().managers, rowId) &&
          (domains.get(rowId) ?? []).includes(ledger),
      );
      return managerId === undefined ? null : titleOf(managerId);
    };

    const hub = createHubSections({
      kit: kitServices,
      layoutParts,
      log,
      isManager: (sessionId) => Object.hasOwn(state().managers, sessionId),
      heldOf,
      initiativesOf,
      workersOf: workerRowsOf,
      managerTitleOf,
      toneOf: (rowId) =>
        topActivity(activities.get(rowId) ?? [])?.tone ?? 'idle',
      titleOf,
      drawSlimParts: (parent, rowId) => sessions.drawSlimParts(parent, rowId),
      runFor: (id, arg, runSessions) =>
        api.commands.runFor(id, arg, runSessions),
      now: () => services.clock.now(),
      timers: services.timers,
      pageShown: (listener) => {
        // `visibilitychange` bubbles from the document to the window.
        const shown = () => {
          if (document.visibilityState === 'visible') {
            listener();
          }
        };
        window.addEventListener('visibilitychange', shown);
        return {
          dispose: () => window.removeEventListener('visibilitychange', shown),
        };
      },
    });
    chat.addSidePart(hub.initiatives);
    chat.addMessageTool(claudePluginToolName('auri', 'auri', TELL_USER));
    chat.addSlashCommand({
      name: 'restart-all',
      description:
        'Restart every open manager session and load the current rules',
      // Ahead of chat's /restart in a manager row, so Tab on `/rest` restarts
      // every manager rather than this row alone.
      leadsIn: (sessionId) => Object.hasOwn(state().managers, sessionId),
      run: ({ sessionId }) =>
        invoked(api.channel.invoke('restartAll', sessionId)),
    });

    // Shows `samples` in the manager's hub from `byManager` in place of the slot's until the dispose.
    const showSamples = <T>(
      byManager: Map<string, readonly T[]>,
      managerId: string,
      samples: readonly T[],
    ): Disposable => {
      byManager.set(managerId, samples);
      hub.changed();
      followCardTags();
      return {
        dispose() {
          if (byManager.get(managerId) === samples) {
            byManager.delete(managerId);
            hub.changed();
            followCardTags();
          }
        },
      };
    };

    followTags();
    followCardTags();
    for (const [ownerId, rounds] of heldRounds.all()) {
      followHeld(ownerId, rounds);
    }

    stateSlot.on(() => {
      followShape();
      followTags();
      followCardTags();
      redrawAllLines();
      redrawCards();
      hub.changed();
    });
    rows.on(() => {
      followShape();
      followCardTags();
      redrawAllLines();
      redrawCards();
      hub.changed();
    });
    activities.on(() => {
      followCardTags();
      hub.changed();
    });
    initiatives.on(() => {
      followCardTags();
      hub.changed();
    });
    domains.on(() => {
      followTags();
      hub.changed();
    });
    domainPending.on(() => followTags());
    activeSession.on(() => followCardTags());
    harnesses.on(() => followCardTags());
    chatSessions.on((sessionId) => {
      redrawLines([sessionId]);
      followCardTags();
    });
    mailViews.on(() => {
      followCardTags();
      hub.changed();
    });
    controls.on((sessionId) => redrawLines([sessionId]));
    usage.on(redrawAllLines);
    heldRounds.on((ownerId, rounds) => followHeld(ownerId, rounds));

    api.layouts.show<Layout>({
      defaultLayout,
      defaultStylesheet,
      read: readManagersLayout,
      userLayout: () => api.settings().layout,
      setLayouts(shown) {
        layoutParts.setLayouts(shown);
        redrawAllLines();
        redrawCards();
        hub.changed();
      },
    });

    api.channel.on('released', (released: ManagersReleased) => {
      if (released.workers === 0) {
        return;
      }
      const text = `Manager "${released.managerTitle}" ended: ${workersText(released.workers)} back in their projects`;
      services.toast(text, 'info');
      log(`toast: ${text}`);
    });

    // Main's call, its refusal toasted and passed on, so a key run logs it and an agent's run reports it.
    const invoked = async (call: Promise<unknown>): Promise<void> => {
      try {
        await call;
      } catch (error) {
        if (!isDisposed) {
          services.toast(errorText(error), 'error');
        }
        throw error;
      }
    };

    const attach = (rowId: string, managerId: string | null) =>
      invoked(api.channel.invoke('attach', rowId, managerId));

    // An agent's run acts on its own row; a key run carries no caller, so a key acts on the row in focus.
    const rowOf = (run: CommandSessions): string | null => {
      const rowId =
        run.targetSessionId ?? run.callerSessionId ?? sessions.rowInFocus();
      if (rowId === null) {
        log('no session to act on');
      }
      return rowId;
    };

    const openPicker = (rowId: string) => {
      const current = state();
      const managers: PickerChoice[] = Object.keys(current.managers)
        .filter((managerId) => managerId !== rowId)
        .map((managerId) => ({ managerId, label: titleOf(managerId) }))
        .toSorted((a, b) => compareText(a.label, b.label));
      if (managers.length === 0) {
        services.toast('No manager to attach to', 'info');
        return;
      }
      const choices: PickerChoice[] = [
        ...managers,
        { managerId: null, label: NO_MANAGER_LABEL },
      ];
      const currentManager = Object.hasOwn(current.workers, rowId)
        ? current.workers[rowId]
        : null;
      const selected =
        currentManager === null
          ? 0
          : choices.findIndex((choice) => choice.managerId === currentManager);
      picker.open<PickerChoice>({
        title: PICKER_TITLE,
        items: choices,
        label: (choice) => choice.label,
        selected: Math.max(selected, 0),
        chosen: (choice) => {
          // The page toasts a failure, and main logs a refusal; the key run that opened the picker has ended.
          attach(rowId, choice.managerId).catch(() => undefined);
        },
      });
    };

    registerDemoSteps(services, {
      showOnly: (sectionId) => sessions.showOnly(sectionId),
      activate: (sessionId) => sessions.activate(sessionId),
      workersOf: (managerId) =>
        workerRowsOf(managerId).map(({ rowId }) => rowId),
      workersChanged: (listener) => {
        const follows = createRegistrations();
        follows.track(stateSlot.on(listener));
        follows.track(rows.on(listener));
        return follows;
      },
      showSample: (flow) => workflow.showSample(flow),
      showInitiatives: (managerId, samples) =>
        showSamples(sampleInitiatives, managerId, samples),
      showHeld: (managerId, waiting) => {
        sampleHeld.set(managerId, waiting);
        hub.changed();
        followCardTags();
        return {
          dispose() {
            if (sampleHeld.get(managerId) === waiting) {
              sampleHeld.delete(managerId);
              hub.changed();
              followCardTags();
            }
          },
        };
      },
      showHubForNow: (sectionId) => chat.showHubForNow(sectionId),
      toggleFold: (rowId) => {
        api.commands
          .run(sessionsFoldRowAtCommand, rowId)
          .catch((error: unknown) => {
            log(
              `command ${sessionsFoldRowAtCommand.id} failed: ${errorText(error)}`,
            );
          });
      },
    });

    // The session a hub command acts on: its run's target, else the focused pane's session.
    const hubSessionOf = (run: CommandSessions): string | null => {
      const sessionId = run.targetSessionId ?? activeSession.get() ?? null;
      if (sessionId === null) {
        log('no session to act on');
      }
      return sessionId;
    };

    return {
      commands: {
        toggleManager: async (run) => {
          const rowId = rowOf(run);
          if (rowId !== null) {
            await invoked(api.channel.invoke('toggleManager', rowId));
          }
        },
        toggleAnswers: async (run) => {
          const rowId = rowOf(run);
          if (rowId !== null) {
            await invoked(api.channel.invoke('toggleAnswers', rowId));
          }
        },
        moveOn: async (run) => {
          const rowId = rowOf(run);
          if (rowId !== null) {
            await invoked(api.channel.invoke('moveOn', rowId));
          }
        },
        attach: async (run) => {
          const rowId = rowOf(run);
          if (rowId === null) {
            return;
          }
          if (run.arg === '') {
            openPicker(rowId);
            return;
          }
          await attach(rowId, run.arg === DETACH_ARG ? null : run.arg);
        },
        toggleHubFold: (run) => {
          const sessionId = hubSessionOf(run);
          if (sessionId === null) {
            return;
          }
          if (!isHubFoldId(run.arg)) {
            throw new Error(`no fold ${run.arg}: ${HUB_FOLD_IDS.join(', ')}`);
          }
          hub.toggleFold(sessionId, run.arg);
        },
        ...listPickerCommands(picker),
      },
      dispose() {
        isDisposed = true;
        lineTick.setNeeded(false);
        sampleInitiatives.clear();
        sampleHeld.clear();
        const taggedRows = [...tagged.keys()];
        const cardRows = [...cardTagged.keys()];
        const markedRows = [...atManager];
        tagged.clear();
        cardTagged.clear();
        atManager.clear();
        callEach<() => void>(
          [
            ...taggedRows.map((rowId) => () => setHeaderTags(rowId, null)),
            ...cardRows.map((rowId) => () => setCardTags(rowId, NO_CARD_TAGS)),
            ...markedRows.map(
              (rowId) => () =>
                sessions.setActivity(rowId, ACTIVITY_SOURCE, null),
            ),
            () => section.dispose(),
            () => hub.dispose(),
          ],
          (step) => step(),
        );
      },
    };
  },
};
