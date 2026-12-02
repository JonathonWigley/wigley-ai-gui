import type { CommandSessions } from '../../../contracts/commands';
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
import {
  chatControlsSlot,
  chatPageKey,
  chatSessionSlot,
} from '../../chat/contract';
import { formsHeldSlot, type HeldRound } from '../../forms/contract';
import {
  editableTitle,
  NEEDS_YOU_ACTIVITY,
  type RowActivity,
  type RowTag,
  type SessionPart,
  type SessionRow,
  sessionsActiveSlot,
  sessionsActivitySlot,
  sessionsPageKey,
  sessionsRowsSlot,
} from '../../sessions/contract';
import { usageSnapshotSlot } from '../../usage/contract';
import { workflowPageKey } from '../../workflow/contract';
import {
  EMPTY_MANAGERS_STATE,
  type Initiative,
  type ManagersChannel,
  type ManagersReleased,
  type ManagersState,
  managersInitiativesSlot,
  managersStateSlot,
} from '../contract';
import defaultLayout from '../layouts/default/layout.js';
import defaultStylesheet from '../layouts/default/layout.css?url';
import type { CompleteLayout, Layout, ManagersPart } from '../layouts/layout';
import { managersManifest } from '../manifest';
import { registerDemoSteps } from './demo-steps';
import { createHubSections, type HubFoldId } from './hub-sections';
import { readManagersLayout } from './layout/read-managers-layout';
import { managerFoot, topActivity, workersText } from './manager-foot';
import { workerLineFacts, workerLineText } from './worker-line';

type ManagersApi = PageApi<typeof managersManifest, ManagersChannel>;

const SECTION_ID = 'managers';
const MANAGER_TAG_SOURCE = 'managers';
const ANSWERS_TAG_SOURCE = 'managers.answers';
const ACTIVITY_SOURCE = 'managers';
const MANAGER_TAG: RowTag = { text: 'Manager', tone: 'accent-outline' };
const ANSWERS_TAG: RowTag = { text: 'Answers forms', tone: 'accent-outline' };
// A worker whose form waits on its manager's review: over chat's `working` (20), which the worker's waiting
// `ask_round` holds, under `error` (30) and `needs you` (40). An idle tone draws as quiet text; nothing waits on the
// user.
const AT_MANAGER_ACTIVITY: RowActivity = {
  word: 'at manager',
  tone: 'idle',
  rank: 25,
};
// Before chat's `chat.rowProfile` (-1) on the row's foot line.
const ROW_PART_ORDER = '-2';
const LINE_TICK_MS = 1000;
// The `attach` argument that detaches the row; `''` opens the picker.
const DETACH_ARG = 'none';
const PICKER_TITLE = 'Pick a manager';
const NO_MANAGER_LABEL = 'No manager';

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

// A wrapper sessions handed a row part or a nested line, and the part drawn into it last.
interface HeldWrapper {
  wrapper: HTMLElement;
  drawn: DrawnPart<ManagersPart> | null;
}

function isHubFoldId(arg: string): arg is HubFoldId {
  return arg === 'parked' || arg === 'done';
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

// `Manager`, `Manager, Answers forms`, or `none` for a row that is no manager.
function tagsText(state: ManagersState, rowId: string): string {
  if (!Object.hasOwn(state.managers, rowId)) {
    return 'none';
  }
  return state.managers[rowId].answersForms
    ? `${MANAGER_TAG.text}, ${ANSWERS_TAG.text}`
    : MANAGER_TAG.text;
}

// Draws the Managers section at the top of the side bar: each manager, with its workers nested under it, from the
// `managers.state` main slot and `sessions.rows`, adding the section again whenever the managers, the links or which
// of their rows exist change. Tags each manager's row `Manager`, and `Answers forms` while its switch is on; marks a
// worker whose round `forms.held` holds for review `at manager`; and draws a manager's foot line (its workers and their
// states, read from `sessions.activity`) under its row, and a worker's line under its slim row as the section's nested
// line (its model and effort from `chat.controls`, context and spend from `usage.snapshot`, and running time
// from `chat.session`, ticking each second while it runs), through the `managers.layout` layout. The commands act on
// the run's target, else its caller's session, else the row in focus, through main, toasting a refusal and rejecting
// with it; `attach` with `''` opens the manager picker first. Tells main whether each manager row's top activity in
// `sessions.activity` is Needs you, for its Manager flow stage: every manager at start, a newly tagged one, and each
// change. Toasts a manager's end when it released any worker. Adds the manager hub's Initiatives section through
// chat's `addSidePart` (`hub-sections.ts`), redrawn on each change of the managers, `managers.initiatives`, the rows,
// their activities and the layouts; `toggleHubFold` acts on its run's target, else the focused pane's session
// (`sessions.active`). Logs
// the section's counts, each row's tags, each `at manager` mark, each foot line and each worker line when they change,
// the tick's draws aside. Registers the demo step, whose managers main shows, whose workers show workflow's
// sample flows, and whose first manager's hub shows sample initiatives. Stop clears every tag and activity it set.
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
    const activeSession = api.state.read(sessionsActiveSlot);
    // The demo step's sample initiatives, by its manager's row, shown in place of the slot's.
    const sampleInitiatives = new Map<string, readonly Initiative[]>();

    // Each row the part tagged, by the tag text last logged for it.
    const tagged = new Map<string, string>();
    // Each row marked `at manager`.
    const atManager = new Set<string>();
    const feet = new Map<string, HeldWrapper>();
    const lines = new Map<string, HeldWrapper>();
    // Each manager's foot text last logged.
    const loggedFeet = new Map<string, string>();
    // Each worker's line text last logged.
    const loggedLines = new Map<string, string>();
    // Each manager row's Needs you, as last told to main.
    const reportedWaiting = new Map<string, boolean>();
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

    const isWorking = (rowId: string): boolean =>
      Object.hasOwn(state().workers, rowId) &&
      (chatSessions.get(rowId)?.activeTime.since ?? null) !== null;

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

    // Both tags of a manager with `manager`'s switch, or neither for null.
    const setTags = (rowId: string, manager: ManagerEntry | null) => {
      sessions.setRowTag(
        rowId,
        MANAGER_TAG_SOURCE,
        manager === null ? null : MANAGER_TAG,
      );
      sessions.setRowTag(
        rowId,
        ANSWERS_TAG_SOURCE,
        manager?.answersForms === true ? ANSWERS_TAG : null,
      );
    };

    const followTags = () => {
      const current = state();
      for (const [rowId, manager] of Object.entries(current.managers)) {
        setTags(rowId, manager);
      }
      for (const rowId of [...tagged.keys()]) {
        if (!Object.hasOwn(current.managers, rowId)) {
          setTags(rowId, null);
        }
      }
      const rowIds = new Set([
        ...tagged.keys(),
        ...Object.keys(current.managers),
      ]);
      for (const rowId of rowIds) {
        const text = tagsText(current, rowId);
        if (text === (tagged.get(rowId) ?? 'none')) {
          continue;
        }
        log(`tags ${titleOf(rowId)}: ${text}`);
        if (text === 'none') {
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

    // Tells main each manager row's Needs you that differs from the last report, and forgets a row that is no manager,
    // so a re-tag reports again.
    const followWaiting = () => {
      const current = state();
      for (const rowId of [...reportedWaiting.keys()]) {
        if (!Object.hasOwn(current.managers, rowId)) {
          reportedWaiting.delete(rowId);
        }
      }
      for (const rowId of Object.keys(current.managers)) {
        const top = topActivity(activities.get(rowId) ?? []);
        const isWaiting = top?.word === NEEDS_YOU_ACTIVITY.word;
        if (reportedWaiting.get(rowId) === isWaiting) {
          continue;
        }
        reportedWaiting.set(rowId, isWaiting);
        api.channel
          .invoke('waiting', rowId, isWaiting)
          .catch((error: unknown) => {
            log(`waiting not told for ${titleOf(rowId)}: ${errorText(error)}`);
          });
      }
    };

    // The workers of the manager whose rows `sessions.rows` holds: the rows the section nests under it.
    const presentWorkersOf = (managerId: string): string[] =>
      Object.entries(state().workers)
        .filter(
          ([workerId, linkedTo]) =>
            linkedTo === managerId && rows.get(workerId) !== undefined,
        )
        .map(([workerId]) => workerId);

    const drawFoot = (sessionId: string, holder: HeldWrapper) => {
      clearWrapper(holder);
      if (!Object.hasOwn(state().managers, sessionId)) {
        loggedFeet.delete(sessionId);
        return;
      }
      const input = managerFoot(
        presentWorkersOf(sessionId),
        (rowId) => activities.get(rowId) ?? [],
      );
      holder.drawn = layoutParts.draw(
        'managerFoot',
        holder.wrapper,
        (part, slot, rollback) => part(slot, input, kitFor(rollback)),
      );
      if (loggedFeet.get(sessionId) !== input.text) {
        loggedFeet.set(sessionId, input.text);
        log(`foot ${titleOf(sessionId)}: ${input.text}`);
      }
    };

    const redrawFeet = () => {
      if (!isDisposed) {
        callEach([...feet], ([sessionId, holder]) =>
          drawFoot(sessionId, holder),
        );
      }
    };

    const redrawParts = () => {
      if (isDisposed) {
        return;
      }
      callEach<() => void>(
        [redrawFeet, () => redrawLines([...lines.keys()])],
        (step) => step(),
      );
    };

    const addRowPart = (
      id: string,
      held: Map<string, HeldWrapper>,
      draw: (sessionId: string, holder: HeldWrapper) => void,
    ) =>
      sessions.addRowPart({
        id,
        build(wrapper, sessionId) {
          wrapper.style.order = ROW_PART_ORDER;
          const holder: HeldWrapper = { wrapper, drawn: null };
          held.set(sessionId, holder);
          draw(sessionId, holder);
          return {
            dispose() {
              if (held.get(sessionId) === holder) {
                held.delete(sessionId);
              }
              holder.drawn?.dispose();
              holder.drawn = null;
            },
          };
        },
      });
    addRowPart('managers.foot', feet, drawFoot);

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
      initiativesOf: (managerId) =>
        sampleInitiatives.get(managerId) ?? initiatives.get(managerId) ?? [],
      workersOf: workerRowsOf,
      toneOf: (rowId) =>
        topActivity(activities.get(rowId) ?? [])?.tone ?? 'idle',
      titleOf,
      drawSlimParts: (parent, rowId) => sessions.drawSlimParts(parent, rowId),
      runFor: (id, arg, runSessions) =>
        api.commands.runFor(id, arg, runSessions),
    });
    chat.addSidePart(hub.initiatives);

    const showInitiatives = (
      managerId: string,
      samples: readonly Initiative[],
    ): Disposable => {
      sampleInitiatives.set(managerId, samples);
      hub.changed();
      return {
        dispose() {
          if (sampleInitiatives.get(managerId) === samples) {
            sampleInitiatives.delete(managerId);
            hub.changed();
          }
        },
      };
    };

    followTags();
    followWaiting();
    for (const [ownerId, rounds] of heldRounds.all()) {
      followHeld(ownerId, rounds);
    }

    stateSlot.on(() => {
      followShape();
      followTags();
      followWaiting();
      redrawParts();
      hub.changed();
    });
    rows.on(() => {
      followShape();
      redrawParts();
      hub.changed();
    });
    activities.on(() => {
      followWaiting();
      redrawFeet();
      hub.changed();
    });
    initiatives.on(() => hub.changed());
    chatSessions.on((sessionId) => redrawLines([sessionId]));
    controls.on((sessionId) => redrawLines([sessionId]));
    usage.on(() => redrawLines([...lines.keys()]));
    heldRounds.on((ownerId, rounds) => followHeld(ownerId, rounds));

    api.layouts.show<Layout>({
      defaultLayout,
      defaultStylesheet,
      read: readManagersLayout,
      userLayout: () => api.settings().layout,
      setLayouts(shown) {
        layoutParts.setLayouts(shown);
        redrawParts();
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
    const invoked = async (call: Promise<void>): Promise<void> => {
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
          // The refusal is toasted, and main logs it; the key run that opened the picker has ended.
          attach(rowId, choice.managerId).catch(() => undefined);
        },
      });
    };

    registerDemoSteps(services, {
      showOnly: (sectionId) => sessions.showOnly(sectionId),
      activate: (sessionId) => sessions.activate(sessionId),
      workersOf: presentWorkersOf,
      titleOf,
      showSample: (flow) => workflow.showSample(flow),
      showInitiatives,
      showHubForNow: (sectionId) => chat.showHubForNow(sectionId),
    });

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
          const sessionId =
            run.targetSessionId ?? activeSession.get() ?? null;
          if (sessionId === null) {
            log('no session to act on');
            return;
          }
          if (!isHubFoldId(run.arg)) {
            throw new Error(`no fold ${run.arg}: parked or done`);
          }
          hub.toggleFold(sessionId, run.arg);
        },
        ...listPickerCommands(picker),
      },
      dispose() {
        isDisposed = true;
        lineTick.setNeeded(false);
        sampleInitiatives.clear();
        const taggedRows = [...tagged.keys()];
        const markedRows = [...atManager];
        tagged.clear();
        atManager.clear();
        callEach<() => void>(
          [
            ...taggedRows.map((rowId) => () => setTags(rowId, null)),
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
