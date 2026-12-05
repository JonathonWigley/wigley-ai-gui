import type { CommandSessions } from '../../../contracts/commands';
import { coreAgentHarnessesSlot } from '../../../contracts/core-state';
import type { Disposable } from '../../../contracts/disposable';
import type { PageApi, PagePart } from '../../../contracts/plugin';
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
import { qualify } from '../../../shared/plugin-manifests';
import {
  chatControlsSlot,
  chatPageKey,
  chatSessionSlot,
} from '../../chat/contract';
import { formsHeldSlot, type HeldRound } from '../../forms/contract';
import {
  editableTitle,
  type RowActivity,
  type RowTag,
  type SessionPart,
  type SessionRow,
  sessionsActiveSlot,
  sessionsActivitySlot,
  sessionsPageKey,
  sessionsRowsSlot,
  topActivity,
} from '../../sessions/contract';
import { usageSnapshotSlot } from '../../usage/contract';
import { workflowPageKey } from '../../workflow/contract';
import {
  EMPTY_MANAGERS_STATE,
  type Initiative,
  type ManagerNotification,
  type ManagersChannel,
  type ManagersReleased,
  type ManagersState,
  managersInitiativesSlot,
  managersNotificationsSlot,
  managersStateSlot,
  needYouCount,
  reviewsHeldRound,
} from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import defaultStylesheet from '../layouts/default/layout.css?url';
import type { CompleteLayout, Layout, ManagersPart } from '../layouts/layout';
import { managersManifest } from '../manifest';
import { managerCardLine } from './card-line';
import { registerDemoSteps } from './demo-steps';
import { type HandOffChoice, handOffChoices } from './hand-off';
import { createHubSections, type HubFoldId } from './hub-sections';
import { readManagersLayout } from './layout/read-managers-layout';
import { workerLineFacts, workerLineText } from './worker-line';

type ManagersApi = PageApi<typeof managersManifest, ManagersChannel>;

const SECTION_ID = 'managers';
const ANSWERS_TAG_SOURCE = 'managers.answers';
const ACTIVITY_SOURCE = 'managers';
const ANSWERS_TAG: RowTag = { text: 'Answers forms', tone: 'accent-outline' };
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
const MOVE_ON_COMMAND = qualify(managersManifest.id, 'moveOn');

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

function isHubFoldId(arg: string): arg is HubFoldId {
  return arg === 'parked';
}

function rowTitle(row: SessionRow): string {
  return editableTitle(row.titles) || row.label;
}

function sectionShape(
  state: ManagersState,
  isPresent: (rowId: string) => boolean,
): SectionShape {
  const managers = Object.keys(state.managers).sort();
  const present = [...managers, ...Object.keys(state.workers)]
    .filter(isPresent)
    .sort();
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

// `Answers forms` for a manager whose switch is on, else `none`.
function tagsText(state: ManagersState, rowId: string): string {
  const answersForms =
    Object.hasOwn(state.managers, rowId) && state.managers[rowId].answersForms;
  return answersForms ? ANSWERS_TAG.text : NO_TAGS_TEXT;
}

// `1 worker` or `<n> workers`.
function workersText(count: number): string {
  return count === 1 ? '1 worker' : `${count} workers`;
}

// Draws the Managers section at the top of the side bar: each manager, with its workers nested under it, from the
// `managers.state` main slot and `sessions.rows`, adding the section again whenever the managers, the links or which of
// their rows exist change; the section draws each manager's row brief (`briefTopRows`), so sessions keeps its card high
// level, and draws each manager card's line under its title as the brief build of the row part `managers.cardLine`
// (what the manager is doing, `compacting` first even while its row shows Needs you, else left out while it does, and
// how many of its initiatives need the user; nothing while both are left out), redrawn on each change of the managers,
// the rows, their activities, the held rounds, chat's sessions, `managers.initiatives` and the layouts. Tags a manager
// session's hub header `Answers forms` while its switch is on (chat's `setHeaderTag`); marks a worker whose round
// `forms.held` holds for review `at manager`; and draws a worker's line under its slim row as the section's nested line
// (its model and effort from `chat.controls`, context and spend from `usage.snapshot`, and running time from
// `chat.session`, ticking each second while it runs), through the `managers.layout` layout. The commands act on the
// run's target, else its caller's session, else the row in focus, through main, toasting a refusal and rejecting with
// it; `attach` with `''` opens the manager picker first, and `handOff` opens the hand-off picker over
// `core.agentHarnesses`' listed profiles, the row's own first, whose pick asks main to launch the successor. Toasts a
// manager's end when it released any worker. Adds the manager hub's Initiatives and Worker chat sections through chat's
// `addSidePart` (`hub-sections.ts`), redrawn on each change of the managers, `managers.initiatives`,
// `managers.notifications`, the rows, their activities and the layouts; `toggleHubFold` and `showAllWorkerChat` act on
// their run's target, else the focused pane's session (`sessions.active`). Logs the section's counts, each manager's
// tags, each `at manager` mark and each worker line when they change, the tick's draws aside, and each card line's text
// when it changes. Registers the demo step, whose managers main shows, whose workers show workflow's sample flows, and
// whose first manager's hub shows sample initiatives and notifications. Stop clears every tag and activity it set.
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
    const controls = api.state.read(chatControlsSlot);
    const usage = api.state.read(usageSnapshotSlot);
    const initiatives = api.state.read(managersInitiativesSlot);
    const notifications = api.state.read(managersNotificationsSlot);
    const activeSession = api.state.read(sessionsActiveSlot);
    const harnesses = api.state.read(coreAgentHarnessesSlot);
    // The demo step's sample initiatives and notifications, by its manager's row, shown in place of the slots'.
    const sampleInitiatives = new Map<string, readonly Initiative[]>();
    const sampleNotifications = new Map<
      string,
      readonly ManagerNotification[]
    >();

    // Each manager row the part keeps header tags for, by the tags text last logged for it.
    const tagged = new Map<string, string>();
    // Each row marked `at manager`.
    const atManager = new Set<string>();
    const lines = new Map<string, HeldWrapper>();
    // Each worker's line text last logged.
    const loggedLines = new Map<string, string>();
    const cards = new Map<string, HeldWrapper>();
    // Each manager's card line text last logged.
    const loggedCards = new Map<string, string>();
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

    // Draws the manager's card line, nothing while its text is empty; logs its text when it changed.
    const drawCard = (sessionId: string, holder: HeldWrapper) => {
      clearWrapper(holder);
      if (
        rows.get(sessionId) === undefined ||
        !Object.hasOwn(state().managers, sessionId)
      ) {
        loggedCards.delete(sessionId);
        return;
      }
      const held = chatSessions.get(sessionId)?.held ?? null;
      const input = managerCardLine({
        activities: activities.get(sessionId) ?? [],
        marked: rows.get(sessionId)?.marked ?? false,
        held: held?.map(({ summary }) => summary) ?? null,
        reviewing: reviewsHeldRound(heldRounds.all().values(), sessionId),
        working: isWorkingRow(sessionId),
        compacting: (chatSessions.get(sessionId)?.compaction ?? null) !== null,
        needYou: needYouCount(initiativesOf(sessionId)),
      });
      if (input.text !== '') {
        holder.drawn = layoutParts.draw(
          'cardLine',
          holder.wrapper,
          (part, slot, rollback) =>
            part(slot, input, {
              ...kitFor(rollback),
              moveOn(element) {
                element.addEventListener('mousedown', (event) =>
                  event.preventDefault(),
                );
                element.addEventListener('click', (event) => {
                  event.stopPropagation();
                  api.commands
                    .runFor(MOVE_ON_COMMAND, undefined, {
                      targetSessionId: sessionId,
                    })
                    .catch((error: unknown) => {
                      log(
                        `command ${MOVE_ON_COMMAND} failed: ${errorText(error)}`,
                      );
                    });
                });
              },
            }),
        );
      }
      if (loggedCards.get(sessionId) !== input.text) {
        loggedCards.set(sessionId, input.text);
        log(`card ${titleOf(sessionId)}: ${input.text || 'nothing'}`);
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
      briefBuild(wrapper, sessionId) {
        const holder: HeldWrapper = { wrapper, drawn: null };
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

    // The hub header's `Answers forms` tag of a manager with `manager`'s switch on, none for null or the switch off.
    const setAnswersTag = (rowId: string, manager: ManagerEntry | null) =>
      chat.setHeaderTag(
        rowId,
        ANSWERS_TAG_SOURCE,
        manager?.answersForms === true ? ANSWERS_TAG : null,
      );

    // A row's place in `tagged` marks it a manager, its value the text last logged, so a manager with no tag (`none`)
    // logs nothing when it is tagged or untagged.
    const followTags = () => {
      const current = state();
      for (const [rowId, manager] of Object.entries(current.managers)) {
        setAnswersTag(rowId, manager);
      }
      for (const rowId of [...tagged.keys()]) {
        if (!Object.hasOwn(current.managers, rowId)) {
          setAnswersTag(rowId, null);
        }
      }
      const rowIds = new Set([
        ...tagged.keys(),
        ...Object.keys(current.managers),
      ]);
      for (const rowId of rowIds) {
        const text = tagsText(current, rowId);
        if (text !== (tagged.get(rowId) ?? NO_TAGS_TEXT)) {
          log(`tags ${titleOf(rowId)}: ${text}`);
        }
        if (Object.hasOwn(current.managers, rowId)) {
          tagged.set(rowId, text);
        } else {
          tagged.delete(rowId);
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

    const hub = createHubSections({
      kit: kitServices,
      layoutParts,
      log,
      isManager: (sessionId) => Object.hasOwn(state().managers, sessionId),
      initiativesOf,
      notificationsOf: (managerId) =>
        sampleNotifications.get(managerId) ??
        notifications.get(managerId) ??
        [],
      workersOf: workerRowsOf,
      toneOf: (rowId) =>
        topActivity(activities.get(rowId) ?? [])?.tone ?? 'idle',
      titleOf,
      now: () => services.clock.now(),
      drawSlimParts: (parent, rowId) => sessions.drawSlimParts(parent, rowId),
      runFor: (id, arg, runSessions) =>
        api.commands.runFor(id, arg, runSessions),
    });
    chat.addSidePart(hub.initiatives);
    chat.addSidePart(hub.workerChat);

    // Shows `samples` in the manager's hub from `byManager` in place of the slot's until the dispose.
    const showSamples = <T>(
      byManager: Map<string, readonly T[]>,
      managerId: string,
      samples: readonly T[],
    ): Disposable => {
      byManager.set(managerId, samples);
      hub.changed();
      redrawCards();
      return {
        dispose() {
          if (byManager.get(managerId) === samples) {
            byManager.delete(managerId);
            hub.changed();
            redrawCards();
          }
        },
      };
    };

    followTags();
    for (const [ownerId, rounds] of heldRounds.all()) {
      followHeld(ownerId, rounds);
    }

    stateSlot.on(() => {
      followShape();
      followTags();
      redrawAllLines();
      redrawCards();
      hub.changed();
    });
    rows.on(() => {
      followShape();
      redrawAllLines();
      redrawCards();
      hub.changed();
    });
    activities.on(() => {
      redrawCards();
      hub.changed();
    });
    initiatives.on(() => {
      redrawCards();
      hub.changed();
    });
    notifications.on(() => hub.changed());
    chatSessions.on((sessionId) => {
      redrawLines([sessionId]);
      redrawCards([sessionId]);
    });
    controls.on((sessionId) => redrawLines([sessionId]));
    usage.on(redrawAllLines);
    heldRounds.on((ownerId, rounds) => {
      followHeld(ownerId, rounds);
      redrawCards();
    });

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
        .sort((a, b) => compareText(a.label, b.label));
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

    // Refuses a row that is no manager, toasting it; with no listed profile, toasts that and opens nothing.
    const openHandOffPicker = (rowId: string) => {
      const title = titleOf(rowId);
      if (!Object.hasOwn(state().managers, rowId)) {
        const text = `${title} is not a manager`;
        services.toast(text, 'error');
        throw new Error(text);
      }
      const ownProfile = chatSessions.get(rowId)?.profile ?? null;
      const choices = handOffChoices(harnesses.all().values(), ownProfile);
      if (choices.length === 0) {
        services.toast('No profile to hand off to', 'info');
        return;
      }
      picker.open<HandOffChoice>({
        title: `Hand off "${title}" to`,
        items: choices,
        label: (choice) => choice.label,
        chosen: (choice) => {
          // The page toasts a failure, and main logs a refusal; the run that opened the picker has ended.
          invoked(api.channel.invoke('handOff', rowId, choice.profile)).catch(
            () => undefined,
          );
        },
      });
    };

    registerDemoSteps(services, {
      showOnly: (sectionId) => sessions.showOnly(sectionId),
      activate: (sessionId) => sessions.activate(sessionId),
      workersOf: (managerId) =>
        workerRowsOf(managerId).map(({ rowId }) => rowId),
      titleOf,
      showSample: (flow) => workflow.showSample(flow),
      showInitiatives: (managerId, samples) =>
        showSamples(sampleInitiatives, managerId, samples),
      showNotifications: (managerId, samples) =>
        showSamples(sampleNotifications, managerId, samples),
      showHubForNow: (sectionId) => chat.showHubForNow(sectionId),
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
        handOff: (run) => {
          const rowId = rowOf(run);
          if (rowId !== null) {
            openHandOffPicker(rowId);
          }
        },
        toggleHubFold: (run) => {
          const sessionId = hubSessionOf(run);
          if (sessionId === null) {
            return;
          }
          if (!isHubFoldId(run.arg)) {
            throw new Error(`no fold ${run.arg}: parked`);
          }
          hub.toggleFold(sessionId, run.arg);
        },
        showAllWorkerChat: (run) => {
          const sessionId = hubSessionOf(run);
          if (sessionId !== null) {
            hub.showAllWorkerChat(sessionId);
          }
        },
        ...listPickerCommands(picker),
      },
      dispose() {
        isDisposed = true;
        lineTick.setNeeded(false);
        sampleInitiatives.clear();
        sampleNotifications.clear();
        const taggedRows = [...tagged.keys()];
        const markedRows = [...atManager];
        tagged.clear();
        atManager.clear();
        callEach<() => void>(
          [
            ...taggedRows.map((rowId) => () => setAnswersTag(rowId, null)),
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
