import type { Clock, Timers } from '../../../contracts/ambient';
import {
  type ChatEntry,
  type ChatEntryKind,
  MAIN_AGENT_ID,
} from '../../../contracts/agent';
import type { PluginLog } from '../../../contracts/log';
import type { ContentScroll, ScrollStep } from '../../../contracts/editor';
import type { ToastTone } from '../../../contracts/plugin';
import { callEach } from '../../../shared/call-each';
import { errorText } from '../../../shared/error-text';
import { mailSubject, stillOwedLine } from '../../../shared/mail-envelope';
import { readAppNotes } from '../../../shared/app-note';
import {
  readNotesAhead,
  splitWritten,
  withoutMark,
} from '../../../shared/message-parts';
import type { TextWriter } from '../../../shared/written-by';
import { isSameJson } from '../../../shared/json';
import { element } from '../../../shared/page/dom';
import {
  type DrawnPart,
  drawPart,
} from '../../../shared/page/layout-host/draw-part';
import { textLineHeightPx } from '../../../shared/page/text-line';
import { isScrolledToEnd, scrollContent } from '../../../shared/content-scroll';
import {
  carriesMail,
  type ChatPlace,
  type EntryFocus,
  type QueuedMessage,
} from '../contract';
import { chatCommand, chatScope } from '../ids';
import { canPullBack } from './chat-state';
import { mailIdsIn, mailTurnEntryIds, readMail } from '../mail-turns';
import defaultLayout from '../layouts/default/layout.js';
import type {
  ActivityInput,
  AnyEntryKind,
  ChatLayout,
  EntryBuilder,
  EntryInput,
  EntryView,
  InjectedRowInput,
  MailRowInput,
  PartView,
  QueuedMessageInput,
} from '../layouts/layout';
import type { BaseKit } from '../../../shared/page/layout-host/kit';
import {
  cursorStops,
  isCursorRow,
  isStep,
  isStepsChanged,
  type ListRow,
  type ListStop,
  listRows,
  rowStops,
  stepDurationMs,
} from './activity-runs';
import {
  createEntryKit,
  type EntryKit,
  type Expander,
  type Expanders,
  type KitDeps,
  type ToggleResult,
} from './chat-kit';
import {
  type ChatLayouts,
  type ChatPartDraws,
  chatPartDraws,
  DEFAULT_ENTRY_PICK,
  defaultBuilderKind,
  type EntryDrawPick,
  isActivityInTranscript,
  isSameEntryDraw,
  pickEntryDraw,
  surfaceBaseKit,
} from './chat-layouts';
import {
  blockStopId,
  clearAnchor,
  entryIdOfStop,
  focusAfterChange,
  focusAfterClose,
  focusAfterScroll,
  focusAfterScrollEvent,
  focusFirst,
  focusLatest,
  focusStop,
  isAtLastStop,
  moveFocus,
  moveToMessage,
  nearestVisibleStop,
  rangeStops,
  START_FOCUS,
  toggleAnchor,
} from './entry-focus';
import type { EntryRenderers } from './entry-renderers';
import { messageToolText } from './message-tools';
import { resultStepCount } from './working-turn';

// `layouts` are the ones every session's entries, activity lines and pending
// rows are built with, and say whether runs, steps and results show at all;
// `renderers` the plugins' entry renderers, which draw an entry whose kind
// the user's layout does not name, ahead of `default`; `toastedKinds` the
// kinds whose failed draw has toasted since they were shown, shared by every
// session's list. `timers` and `clock` tick a live activity line's time. A
// click calls `pullBack` on a pending row with its message's id, `runClicked`
// on an activity line with its run's id, and `stopClicked` with the stop it
// lands on, unless it is one the cursor leaves (see `EntryList`). `turnLine`
// is the element the list keeps as its row after the last entry; its owner
// draws and hides it. `placeChanged` hears each change of `place()` once: the
// cursor, a run, or an expander as the list reads it at its entry's draw or
// toggle. `focusChanged` hears each change of the focused
// stop at once, inside the call that moved it. `isMessageTool` is whether a
// tool entry calls a tool whose calls draw as messages (`shownEntry`).
export interface EntryListDeps {
  layouts: ChatLayouts;
  renderers: Pick<EntryRenderers, 'pick'>;
  toastedKinds: Set<ChatEntryKind>;
  kit: KitDeps;
  log: PluginLog;
  toast(text: string, tone: ToastTone): void;
  timers: Timers;
  clock: Clock;
  pullBack(queuedId: string): void;
  runClicked(runId: string): void;
  stopClicked(stopId: string): void;
  turnLine: HTMLElement;
  placeChanged(): void;
  focusChanged(): void;
  isMessageTool(entry: ChatEntry): boolean;
  restartText(entryId: string): Promise<string | null>;
}

// The part of a Chat tab's place the list holds.
export type EntryListPlace = Pick<
  ChatPlace,
  'focus' | 'openRuns' | 'openExpanders'
>;

// What the entry cursor is on: an entry (for a block stop, the entry holding the
// block), a run's activity line, or a pending row.
export type EntryListStop =
  | ListStop
  | { kind: 'queued'; message: QueuedMessage };

// A scroll, and whether the list follows the latest entry after it.
export interface TranscriptScroll extends ContentScroll {
  following: boolean;
}

// One session's entries, one slot per entry in the session's order, each run
// of steps also drawn as one activity line slot right before its first step's
// slot; a closed run's step slots are hidden. Each slot carries
// `data-chat-entry` with its id: the entry's, the run's, or the pending row's
// stop id. While the shown layouts leave
// activity out of the transcript, steps get no slot, so no run or step is drawn
// or stopped on; the flag is read when the list is created and at each rebuild.
// The turn line follows the last entry and is no stop; the session's queued
// messages follow it as pending rows, oldest first. The cursor stops on each block a user or assistant entry drew (its
// `[data-md-lines]` elements, read as the slot builds and redraws), on any other
// entry but a turn or compaction divider, on each activity line, on each step of
// an open run, then on each pending row; the focused block, else the focused
// stop's slot, is marked `is-cursor`. A range opens at an anchor and runs to the
// cursor, each of its stops marked `is-range`, and can cross messages. A following
// focus moves to the latest stop as the list changes, except one on the last
// row's activity line, which stays on it while the run is open and grows, no
// pending row follows it and the line stays on screen. After every change, and
// whenever the list's own box or any slot's box resizes, a following focus
// scrolls the list to its bottom;
// a hidden list does not scroll, so its tab calls `scrollToFocus` each time it
// shows. Any scroll of a shown list (wheel, trackpad, scrollbar or keys) that
// comes to rest off the bottom stops following, and one that lands on the
// bottom follows again; a cursor it leaves outside the visible band (the list's
// box less its bottom scroll padding) moves to the nearest stop inside it, a
// stop being inside once it lies wholly in the band, or overlaps a band it is
// too tall to fit, and with no such stop to the nearest that overlaps the band.
// So a run that overflows moves a following cursor off its line. `latest` and
// `scrollToFocus` make the same move, since a list already at its bottom fires
// no scroll. A plain click hands `stopClicked` the block or slot under it,
// which `moveFocusTo` moves the cursor to without scrolling; a click ending a
// text selection, on a link, control or pending row, or on what has no slot
// hands it nothing.
// While the session works on its turn, the live run's line time ticks once a
// second.
export interface EntryList {
  element: HTMLOListElement;
  // Builds an entry new to the list that shows, or redraws the one holding
  // its id; a user put also redraws other user entries whose input changed.
  // `entries` is the session's list after the change.
  put(entry: ChatEntry, entries: readonly ChatEntry[]): void;
  // Reads whether the shown layouts put activity in the transcript, and builds
  // every entry that shows and every pending row again with the shown layouts,
  // keeping the focus, each entry's open expanders by id and each run's open
  // state. The new draw moves the slots, so it scrolls as `scrollToFocus` does,
  // or puts a held `restorePlace` value back.
  rebuild(entries: readonly ChatEntry[]): void;
  // Draws one pending row per message after the last entry, in order,
  // updating a row whose message it already holds and removing the rest.
  setQueued(queued: readonly QueuedMessage[]): void;
  setRestarting(restarting: boolean): void;
  setDrawing(drawing: boolean): void;
  // Whether the session works on its turn: only then is a last run live.
  setWorking(working: boolean): void;
  // Whether the row is chat-only: `shownEntries` draws the entries, and a
  // pending row whose message carries mail draws only while false. A change
  // rebuilds the list from the entries last given; before any, it is only kept.
  setChatOnly(chatOnly: boolean): void;
  // Rebuilds the list from the entries last given, after `isMessageTool`'s
  // answers changed; before any entries, does nothing.
  messageToolsChanged(): void;
  // Moves one stop, a block being a stop of its own; the focused stop after the
  // move, null with no stops. A move onto the last stop scrolls to the bottom and
  // follows, unless the stop is too tall for the visible band: then it scrolls
  // to its nearest edge and follows only if that rests on the bottom; a
  // following cursor on such a stop with the list at its bottom stays at the
  // bottom and follows.
  move(step: 1 | -1): EntryListStop | null;
  // Moves to the first stop of the next or previous user or assistant message;
  // the focused stop after the move, unchanged at the first or last message,
  // null with no stops.
  moveToMessage(step: 1 | -1): EntryListStop | null;
  // Whether `move(1)` has no stop left to move to: no stops, or the focus on
  // the last stop in cursor order (the newest pending row, else the last row's
  // last stop: an entry's last block, or an open last run's last step).
  isAtLastStop(): boolean;
  // Follows the last row, the newest pending row, else an entry's last block,
  // an entry, or a run's line whether the run is open or not, and scrolls to
  // the bottom; a cursor that leaves off screen moves into the visible band as
  // after any scroll, whether or not the scroll moved. An open range stays open.
  latest(): void;
  // Focuses the first stop and scrolls to the top; the focused stop, null
  // with no stops. An open range stays open.
  first(): EntryListStop | null;
  // Opens a range at the cursor, or closes the open one; false with no cursor,
  // which changes nothing.
  toggleRange(): boolean;
  isRangeOpen(): boolean;
  // Closes the open range; true when one was open.
  cancelRange(): boolean;
  // The source of the range, else of the cursor's stop: a block's own lines, a
  // user, assistant or notice entry's text, a pending row's message, one blank
  // line between parts; `blockCount` counts the parts. Null when no part remains,
  // as on an activity line, a step or a permission card.
  selectedSource(): { text: string; blockCount: number } | null;
  // Scrolls to the bottom while following, else leaves the scroll alone.
  followBottom(): void;
  // Scrolls to the bottom while following and moves a cursor left off screen
  // into the visible band, as `latest` does; else brings the focused stop into
  // view.
  scrollToFocus(): void;
  // Scrolls the list by `step`. Scrolling up off the bottom
  // stops following, so entries that arrive leave the scroll alone; scrolling
  // down onto the bottom (within 1px) follows the latest stop again. The
  // focused stop stays until the list's scroll event finds it out of view.
  scrollBy(step: ScrollStep, direction: 1 | -1): TranscriptScroll;
  // The focused stop, the entry holding it for a block stop; null with no
  // focused stop.
  focused(): EntryListStop | null;
  // The focused stop's id (`<entryId>#<n>` for a block stop); null with no
  // focused stop.
  focusedStopId(): string | null;
  // On an activity line, opens the run when it is closed, else closes it. On
  // an entry, opens every expander when any is closed, else closes them all.
  // Null with no focused stop, or on a pending row, which toggles nothing.
  toggleFocused(): { stop: ListStop; result: ToggleResult } | null;
  // Opens or closes the first expander, in document order, of the cursor's
  // block: the block itself when it is a `details`, a `details` inside it, or
  // one of its kit's expanders inside it. Null when the cursor has no block or
  // its block holds no expander.
  toggleFocusedBlock(): {
    entry: ChatEntry;
    result: 'expanded' | 'collapsed';
  } | null;
  // Opens run `runId`'s activity line when closed, else closes it, moving a
  // focus on one of its steps to its line; `nothing` for a run the list does
  // not hold.
  toggleRun(runId: string): ToggleResult;
  // Toggles entry `entryId`'s expander at creation-order `place`; `nothing`
  // for an entry with no slot or a place no expander holds.
  toggleExpander(entryId: string, place: number): ToggleResult;
  // Moves the cursor to `stopId` without scrolling; false, the focus left as
  // it was, when `stopId` is no stop now, as a slot whose blocks are its stops.
  moveFocusTo(stopId: string): boolean;
  // Stops following the list's size, scrolls, clicks and the tick, disposes every
  // entry's kit, every activity line and every pending row, and forgets the open
  // runs; the list's owner calls it when it drops the list.
  dispose(): void;
  // The cursor, the open runs and each entry's open expanders, by entry id
  // (entries with none open left out); a held `restorePlace` value until it
  // applies. Built once per change of it, so reads between changes cost nothing.
  place(): EntryListPlace;
  // Puts the last page's place back once the list holds entries: now, or at
  // the rebuild that brings them. A saved stop the list does not hold leaves
  // the cursor at its start, on the latest stop, and the place stays held: each
  // rebuild tries it again, as one whose layouts draw runs and steps, until a
  // stop holds it or the user changes the place: moves the cursor, opens or
  // closes a range, stops or starts following (by a scroll too), or toggles a
  // run or an expander.
  restorePlace(place: EntryListPlace): void;
}

// One entry as drawn into its slot: the view the layout returned (null for
// the bare line), the kit made for it, and the dispose of what the draw
// recorded, which disposes the kit. `isDefaultView` holds while the view is
// a `default` layout's (the bundled or a live one) or the bare line;
// `isBundledView` while it is the bundled default layout's or the bare line;
// `isBareLine` while it is the bare line.
interface DrawnEntry {
  view: EntryView<AnyEntryKind> | null;
  kit: EntryKit;
  isDefaultView: boolean;
  isBundledView: boolean;
  isBareLine: boolean;
  dispose(): void;
}

// One drawn entry and its slot. `picked` is what `pickEntryDraw` last picked
// for the entry. `drawsWithDefault` holds once an update of a layout or
// renderer other than the bundled default has thrown, and the slot is drawn
// with the bundled default layout from then on. `blocks` are the cursor's
// block elements as last read from the drawn entry. `input` is what the slot
// last drew or updated with.
interface Slot extends DrawnEntry {
  element: HTMLLIElement;
  entry: ChatEntry;
  input: EntryInput<AnyEntryKind>;
  picked: EntryDrawPick;
  drawsWithDefault: boolean;
  blocks: HTMLElement[];
}

// What a builder's draw returns to `drawPart`.
interface BuiltEntry {
  element: HTMLElement;
  view: EntryView<AnyEntryKind>;
  kit: EntryKit;
}

type AnyBuilder = EntryBuilder<AnyEntryKind>;

// Who changed the list's place: the user, or the list itself (following the
// latest stop, drawing an entry, putting the last page's place back).
type PlaceChange = 'user' | 'list';

type RunRow = Extract<ListRow, { kind: 'run' }>;

// The parts a list slot of its own draws, by the input each takes.
interface SlotPartInputs {
  activity: ActivityInput;
  queuedMessage: QueuedMessageInput;
}

type SlotPartName = keyof SlotPartInputs;

type SlotPartBuilder<K extends SlotPartName> = (
  parent: HTMLElement,
  input: SlotPartInputs[K],
  kit: BaseKit,
) => PartView<SlotPartInputs[K]>;

type BuiltSlotPart<K extends SlotPartName> = {
  element: HTMLElement;
  view: PartView<SlotPartInputs[K]>;
};

// A slot drawn by one layout part: the input its part last drew or updated
// with, and the drawn part, null while the slot holds the bare line.
interface PartSlot<K extends SlotPartName> {
  element: HTMLLIElement;
  input: SlotPartInputs[K];
  drawn: DrawnPart<BuiltSlotPart<K>> | null;
}

// One run's activity line slot, with the run as last listed.
interface RunSlot extends PartSlot<'activity'> {
  row: RunRow;
}

// One pending row's slot, with the message it shows.
interface QueuedSlot extends PartSlot<'queuedMessage'> {
  message: QueuedMessage;
}

// What drawing a part into a slot needs from the list.
interface SlotPartDraws<K extends SlotPartName> {
  part: K;
  draws: ChatPartDraws<K>;
  deps: EntryListDeps;
}

const TICK_MS = 1000;

const BLOCK_SELECTOR = '[data-md-lines]';

// What a click acts on by itself, so it leaves the cursor.
const CLICK_CONTROLS =
  'a, button, summary, input, textarea, .md-fence, .chat-queued-slot';

// How far past a band edge a stop may reach and still lie inside the band: rects
// are fractional, so a `block: 'nearest'` scroll can leave a stop just past it.
const BAND_EDGE_TOLERANCE_PX = 1;

export function createEntryList(deps: EntryListDeps): EntryList {
  const list = element('ol', 'chat-entries');
  const slots = new Map<string, Slot>();
  const runSlots = new Map<string, RunSlot>();
  // Each slot's block count by entry id, as last read.
  const blockCounts = new Map<string, number>();
  // Each pending row's slot by its stop id, oldest first.
  let queuedSlots = new Map<string, QueuedSlot>();
  const openRuns = new Set<string>();
  const activity: SlotPartDraws<'activity'> = {
    part: 'activity',
    draws: chatPartDraws(deps.layouts, 'activity', deps.log),
    deps,
  };
  const queuedPart: SlotPartDraws<'queuedMessage'> = {
    part: 'queuedMessage',
    draws: chatPartDraws(deps.layouts, 'queuedMessage', deps.log),
    deps,
  };
  let activityInTranscript = isActivityInTranscript(deps.layouts.shown());
  // The session's entries that get a slot, as `shownEntries` draws them.
  let entries: readonly ChatEntry[] = [];
  // The ids of the entries of the turns mail alone started that the last
  // `put` or `rebuild` left out.
  let leftOutTurnIds: ReadonlySet<string> = new Set();
  // The session's whole list as the last `put` or `rebuild` gave it; null
  // before either.
  let lastEntries: readonly ChatEntry[] | null = null;
  // The pending messages as last given, those drawn no row included.
  let queuedMessages: readonly QueuedMessage[] = [];
  let chatOnly = false;
  let isDrawing = true;
  let isStale = false;
  let restarting = false;
  let working = false;
  let rows: ListRow[] = [];
  let order: string[] = [];
  let focus: EntryFocus = START_FOCUS;
  // The last page's place, held until a stop of the list holds its cursor or the
  // user changes the place.
  let savedPlace: EntryListPlace | null = null;
  // Each entry's expander states as last read, by entry id; entries with none
  // open left out.
  const openExpanders = new Map<string, boolean[]>();
  // `place()`'s value since the last change of it; null until the next read.
  let livePlace: EntryListPlace | null = null;
  // Whether the place changed since the owner last heard.
  let isPlaceUntold = false;
  let tick: number | null = null;
  // The elements carrying `is-cursor` or `is-range`.
  const markedElements: HTMLElement[] = [];
  let lastScrollTop = list.scrollTop;
  // Where the last scroll to the bottom landed.
  let followedTop: number | null = null;

  const slotElement = (id: string) =>
    slots.get(id)?.element ??
    runSlots.get(id)?.element ??
    queuedSlots.get(id)?.element;

  // The slot a stop belongs to: its own, or that of the entry holding its block.
  const slotOfStop = (stopId: string) =>
    slotElement(stopId) ?? slotElement(entryIdOfStop(stopId));

  // The block element of `stopId`; undefined on a stop with no blocks.
  const blockOfStop = (stopId: string) => {
    const slot = slots.get(entryIdOfStop(stopId));
    return slot?.blocks.find(
      (_block, index) => blockStopId(slot.entry.id, index) === stopId,
    );
  };

  // The element a stop draws on: its block, else its slot.
  const stopElement = (stopId: string) =>
    blockOfStop(stopId) ?? slotOfStop(stopId);

  // Every change of the cursor, the open runs or an expander comes here:
  // `place()` builds its value again at its next read, the owner hears at the
  // next `tellPlace`, and a change by the user wins over a saved place still
  // waiting for its stop.
  const placeMoved = (by: PlaceChange) => {
    livePlace = null;
    isPlaceUntold = true;
    if (by === 'user') {
      savedPlace = null;
    }
  };

  // Tells the owner of a change of the place since it last heard.
  const tellPlace = () => {
    if (isPlaceUntold) {
      isPlaceUntold = false;
      deps.placeChanged();
    }
  };

  // The one writer of the focus: a stop, range or following that differs is a
  // change of the place, and another stop a change of the focus.
  const setFocus = (next: EntryFocus, by: PlaceChange) => {
    if (isSameJson(next, focus)) {
      return;
    }
    const isOtherStop = next.stopId !== focus.stopId;
    focus = next;
    placeMoved(by);
    if (isOtherStop) {
      deps.focusChanged();
    }
  };

  // Reads `slot`'s expander states into the place.
  const readExpanders = (slot: Slot, by: PlaceChange) => {
    const states = slot.kit.expanders.openStates();
    const next = states.includes(true) ? states : undefined;
    const { id } = slot.entry;
    if (isSameJson(next, openExpanders.get(id))) {
      return;
    }
    if (next === undefined) {
      openExpanders.delete(id);
    } else {
      openExpanders.set(id, next);
    }
    placeMoved(by);
  };

  // Reads a built or redrawn slot's blocks and expanders.
  const readSlot = (slot: Slot) => {
    slot.blocks = readBlocks(slot.element, slot.entry);
    blockCounts.set(slot.entry.id, slot.blocks.length);
    readExpanders(slot, 'list');
  };

  // Redraws each user entry of `next` whose slot's input holds another delivery
  // or latest flag than its input now would.
  const redrawChangedUserEntries = (next: readonly ChatEntry[]) => {
    for (const [index, entry] of next.entries()) {
      const slot = slots.get(entry.id);
      if (slot === undefined || entry.kind !== 'user') {
        continue;
      }
      const input = entryInput(entry, next, index, deps);
      if (isDeliveryChanged(slot.input, input)) {
        redrawSlot(slot, entry, input, deps);
        readSlot(slot);
      }
    }
  };

  // Redraws each step slot whose input holds no duration yet when `next` now
  // holds the entry that ends its step.
  const redrawEndedSteps = (next: readonly ChatEntry[]) => {
    for (const [index, entry] of next.entries()) {
      const slot = slots.get(entry.id);
      if (slot === undefined || !isUnendedStep(slot.input)) {
        continue;
      }
      const input = entryInput(entry, next, index, deps);
      const hasEnded = !isUnendedStep(input);
      if (hasEnded) {
        redrawSlot(slot, entry, input, deps);
        readSlot(slot);
      }
    }
  };

  // The stop the list ends on: the newest pending row, else the last row's.
  const lastStopId = () =>
    [...queuedSlots.keys()].at(-1) ?? lastRowId(rows, blockCounts);

  const markStop = (stopId: string, mark: 'is-cursor' | 'is-range') => {
    const marked = stopElement(stopId);
    if (marked !== undefined) {
      marked.classList.add(mark);
      markedElements.push(marked);
    }
  };

  const drawMarks = () => {
    for (const marked of markedElements) {
      marked.classList.remove('is-cursor', 'is-range');
    }
    markedElements.length = 0;
    if (focus.anchorId !== null) {
      for (const stopId of rangeStops(focus, order)) {
        markStop(stopId, 'is-range');
      }
    }
    if (focus.stopId !== null) {
      markStop(focus.stopId, 'is-cursor');
    }
  };

  const scrollToBottom = () => {
    list.scrollTop = list.scrollHeight;
    followedTop = list.scrollTop;
  };

  // Whether a `slot` scroll shows the stop itself, rather than the list's bottom.
  const scrollsToStop = (stop: HTMLElement) =>
    !focus.following ||
    (isTallerThanBand(stop.getBoundingClientRect(), visibleBand(list)) &&
      !isScrolledToEnd(list, 1));

  const scrollFocus = (scroll: 'follow' | 'slot' | 'bottom' | 'top') => {
    const stop = focus.stopId === null ? undefined : stopElement(focus.stopId);
    if (scroll === 'top') {
      list.scrollTop = 0;
    } else if (scroll === 'slot' && stop !== undefined && scrollsToStop(stop)) {
      stop.scrollIntoView({ block: 'nearest' });
      // `nearest` leaves a stop filling the view where it is, and fires no scroll.
      setFocus(
        focusAfterScrollEvent(
          focus,
          focus.following && isScrolledToEnd(list, 1),
        ),
        'list',
      );
    } else if (scroll === 'bottom' || focus.following) {
      scrollToBottom();
    }
  };

  // Draws the marks, scrolls by `scroll` (`marks` leaves the scroll), and tells
  // the owner of a change of the place.
  const drawFocus = (
    scroll: 'follow' | 'slot' | 'bottom' | 'top' | 'marks',
  ) => {
    drawMarks();
    if (scroll !== 'marks') {
      scrollFocus(scroll);
    }
    tellPlace();
  };

  // A list already at its bottom fires no scroll, so a following cursor is
  // settled into the band here, as `latest` does.
  const scrollToFocus = () => {
    drawFocus(focus.following ? 'bottom' : 'slot');
    if (focus.following && !isListHidden()) {
      settleInBand(1, true, 'list');
    }
  };

  // Runs the live run's part update with the time now, and arms the next tick.
  const runTick = () => {
    tick = null;
    const now = deps.clock.now();
    const live = liveRunSlot(runSlots);
    if (live !== undefined && live.drawn !== null) {
      updatePartSlot(live, { ...live.input, now }, activity);
    }
    tick = deps.timers.set(runTick, TICK_MS);
  };

  // Arms the tick while the session works on its turn, and clears it after.
  const followWorking = () => {
    if (working && tick === null) {
      tick = deps.timers.set(runTick, TICK_MS);
    } else if (!working && tick !== null) {
      deps.timers.clear(tick);
      tick = null;
    }
  };

  const changed = () => {
    rows = listRows(entries, working);
    for (const row of rows) {
      if (row.kind === 'run') {
        putRun(row);
      }
    }
    order = [
      ...cursorStops(rows, openRuns, blockCounts),
      ...queuedSlots.keys(),
    ];
    setFocus(focusAfterChange(focus, order, lastStopId()), 'list');
    drawFocus('follow');
    followWorking();
  };

  // Opens the saved runs and expanders, then puts the cursor on the saved stop
  // and lets the saved place go when a stop holds it, else puts the cursor at
  // its start and keeps the place for the next rebuild, whose layouts may draw
  // the stop; nothing while no entry is held.
  const applySavedPlace = () => {
    if (savedPlace === null || entries.length === 0) {
      return;
    }
    const saved = savedPlace;
    for (const runId of saved.openRuns) {
      openRuns.add(runId);
    }
    for (const [entryId, states] of Object.entries(saved.openExpanders)) {
      const slot = slots.get(entryId);
      slot?.kit.expanders.restore(states);
      if (slot !== undefined) {
        readExpanders(slot, 'list');
      }
    }
    placeMoved('list');
    changed();
    const { stopId } = saved.focus;
    const isStopHeld = stopId === null || order.includes(stopId);
    if (isStopHeld) {
      savedPlace = null;
    }
    setFocus(
      focusAfterChange(
        isStopHeld ? saved.focus : START_FOCUS,
        order,
        lastStopId(),
      ),
      'list',
    );
    scrollToFocus();
  };

  // Draws `messages` as the pending rows, in order, after the entries, each as
  // `chatOnlyQueued` gives it on a chat-only row.
  const putQueued = (messages: readonly QueuedMessage[]) => {
    queuedMessages = messages;
    const next = new Map<string, QueuedSlot>();
    const skipKey =
      deps.kit.keys.keysFor(chatCommand('interruptShown'), chatScope('chat')) ??
      '';
    const drawn = chatOnly
      ? messages.flatMap((message) => chatOnlyQueued(message) ?? [])
      : messages;
    for (const message of drawn) {
      const id = queuedStopId(message.id);
      const input = queuedInput(message, skipKey, restarting);
      const held = queuedSlots.get(id);
      if (held === undefined) {
        const created = buildQueuedSlot(message, input, queuedPart);
        observeSlot(created.element);
        next.set(id, created);
      } else {
        if (isQueuedChanged(held.input, input)) {
          updatePartSlot(held, input, queuedPart);
        }
        held.message = message;
        next.set(id, held);
      }
    }
    for (const [id, gone] of queuedSlots) {
      if (!next.has(id)) {
        gone.drawn?.dispose();
        slotSizes.unobserve(gone.element);
        gone.element.remove();
      }
    }
    queuedSlots = next;
    list.append(...[...next.values()].map((slot) => slot.element));
  };

  // Draws a run new to the list before its first step's slot, or updates its
  // line when what it shows changed, and shows its step slots while it is
  // open.
  const putRun = (row: RunRow) => {
    const open = openRuns.has(row.runId);
    const input = activityInput(row, open, deps.clock.now());
    const held = runSlots.get(row.runId);
    if (held === undefined) {
      const created = buildRunSlot(row, input, activity, () =>
        deps.runClicked(row.runId),
      );
      runSlots.set(row.runId, created);
      observeSlot(created.element);
      list.insertBefore(created.element, slotElement(row.steps[0].id) ?? null);
    } else {
      if (isActivityChanged(held.input, input)) {
        updatePartSlot(held, input, activity);
      }
      held.row = row;
    }
    for (const step of row.steps) {
      const stepSlot = slots.get(step.id)?.element;
      stepSlot?.classList.add('chat-step-slot');
      if (stepSlot !== undefined) {
        stepSlot.hidden = !open;
      }
    }
  };

  // Opens run `runId` when closed, else closes it, moving a focus on one of
  // its steps to its line.
  const toggleRun = (runId: string): ToggleResult => {
    const opens = !openRuns.has(runId);
    if (opens) {
      openRuns.add(runId);
    } else {
      openRuns.delete(runId);
      const run = runSlots.get(runId);
      const stepIds = run?.row.steps.map((step) => step.id) ?? [];
      setFocus(focusAfterClose(focus, runId, stepIds), 'user');
    }
    placeMoved('user');
    changed();
    return opens ? 'expanded' : 'collapsed';
  };

  const stopAt = (stopId: string): EntryListStop | null => {
    const slot = slots.get(stopId) ?? slots.get(entryIdOfStop(stopId));
    if (slot !== undefined) {
      return { kind: 'entry', entry: slot.entry };
    }
    const run = runSlots.get(stopId);
    if (run !== undefined) {
      return { kind: 'activity', runId: run.row.runId, steps: run.row.steps };
    }
    const queued = queuedSlots.get(stopId);
    return queued === undefined
      ? null
      : { kind: 'queued', message: queued.message };
  };

  const focusedStop = () =>
    focus.stopId === null ? null : stopAt(focus.stopId);

  const followBottom = () => {
    if (focus.following) {
      scrollToBottom();
    }
  };

  // The stop nearest the cursor inside the list's visible band, else, with no
  // stop inside, nearest it overlapping the band; null when the cursor needs no
  // move, or no stop shows.
  const nearestStopInBand = (direction: 1 | -1) => {
    const { stopId } = focus;
    if (stopId === null) {
      return null;
    }
    const band = visibleBand(list);
    const stopsWhere =
      (isInBand: (box: DOMRect, band: Band) => boolean) => (id: string) => {
        const stop = stopElement(id);
        return (
          stop !== undefined && isInBand(stop.getBoundingClientRect(), band)
        );
      };
    return (
      nearestVisibleStop(order, stopId, direction, stopsWhere(isInsideBand)) ??
      nearestVisibleStop(order, stopId, direction, stopsWhere(overlapsBand))
    );
  };

  const isListHidden = () => list.clientHeight === 0;

  // Moves a cursor outside the visible band into it, and follows only at the
  // bottom. A cursor already inside stays, so running it twice moves nothing.
  const settleInBand = (
    direction: 1 | -1,
    isAtBottom: boolean,
    by: PlaceChange,
  ) => {
    const nearest = nearestStopInBand(direction);
    if (nearest !== null) {
      setFocus(focusStop(focus, order, nearest), by);
    }
    setFocus(focusAfterScrollEvent(focus, isAtBottom), by);
    drawFocus('marks');
  };

  const onListScroll = () => {
    const { scrollTop } = list;
    if (isListHidden() || scrollTop === lastScrollTop) {
      return;
    }
    const direction = scrollTop > lastScrollTop ? 1 : -1;
    lastScrollTop = scrollTop;
    const isAtBottom = isScrolledToEnd(list, 1);
    // A scroll event fires a frame after its scroll, so a visual that took its
    // height in between has left the bottom behind with no scroll of the user's.
    const isFollowOvertaken =
      focus.following && scrollTop === followedTop && !isAtBottom;
    if (isFollowOvertaken) {
      scrollToBottom();
      return;
    }
    settleInBand(direction, isAtBottom, 'user');
  };
  list.addEventListener('scroll', onListScroll);

  // The stop a click on `target` lands on: its block, else its slot; a slot with
  // blocks has no stop of its own, so `moveFocusTo` refuses its padding.
  const stopIdOfTarget = (target: Element) => {
    const hit = target.closest('.chat-entry-slot');
    const slotId = [...slots, ...runSlots].find(
      ([, slot]) => slot.element === hit,
    )?.[0];
    if (slotId === undefined) {
      return null;
    }
    const block = target.closest<HTMLElement>(BLOCK_SELECTOR);
    const blockIndex =
      block === null ? -1 : (slots.get(slotId)?.blocks.indexOf(block) ?? -1);
    return blockIndex < 0 ? slotId : blockStopId(slotId, blockIndex);
  };

  const onListClick = (event: MouseEvent) => {
    const target = event.target as Element;
    const isSelecting = window.getSelection()?.isCollapsed === false;
    const isOnControl = target.closest(CLICK_CONTROLS) !== null;
    if (isSelecting || isOnControl) {
      return;
    }
    const stopId = stopIdOfTarget(target);
    if (stopId !== null) {
      deps.stopClicked(stopId);
    }
  };
  list.addEventListener('click', onListClick);

  const listSize = followListSize(list, followBottom);
  const slotSizes = new ResizeObserver(followBottom);
  const observeSlot = (slot: HTMLElement) =>
    slotSizes.observe(slot, { box: 'border-box' });
  list.append(deps.turnLine);
  observeSlot(deps.turnLine);

  const rebuild = (next: readonly ChatEntry[]) => {
    lastEntries = next;
    isStale = !isDrawing;
    if (isStale) {
      return;
    }
    activityInTranscript = isActivityInTranscript(deps.layouts.shown());
    leftOutTurnIds = leftOutTurnIdsOf(next, chatOnly, deps.isMessageTool);
    const shown = shownEntries(
      next,
      chatOnly,
      leftOutTurnIds,
      deps.isMessageTool,
    );
    entries = transcriptEntries(shown, activityInTranscript);
    const openStates = new Map(
      [...slots].map(([id, slot]) => [id, slot.kit.expanders.openStates()]),
    );
    disposeSlots(slots);
    slots.clear();
    blockCounts.clear();
    openExpanders.clear();
    placeMoved('list');
    disposePartSlots(runSlots);
    runSlots.clear();
    disposePartSlots(queuedSlots);
    queuedSlots.clear();
    slotSizes.disconnect();
    list.replaceChildren();
    for (const [index, entry] of shown.entries()) {
      if (!isInTranscript(entry, activityInTranscript)) {
        continue;
      }
      const created = buildSlot(
        entry,
        entryInput(entry, shown, index, deps),
        deps,
      );
      created.kit.expanders.restore(openStates.get(entry.id) ?? []);
      readSlot(created);
      slots.set(entry.id, created);
      observeSlot(created.element);
      list.append(created.element);
    }
    list.append(deps.turnLine);
    observeSlot(deps.turnLine);
    putQueued(queuedMessages);
    changed();
    if (savedPlace === null) {
      scrollToFocus();
    } else {
      applySavedPlace();
    }
  };

  return {
    element: list,
    setDrawing(next) {
      isDrawing = next;
      if (isDrawing && isStale) {
        rebuild(lastEntries!);
      }
    },
    put(entry, next) {
      if (!isDrawing) {
        lastEntries = next;
        isStale = true;
        return;
      }
      const leftOutBefore = leftOutTurnIds;
      const heldBefore = lastEntries ?? [];
      const leftOutNow = leftOutTurnIdsOf(next, chatOnly, deps.isMessageTool);
      // A message of the user's joining a turn mail started shows the
      // whole turn, and a turn can come to be left out: either redraws.
      const isATurnShownOrHidden = heldBefore.some(
        (held) => leftOutBefore.has(held.id) !== leftOutNow.has(held.id),
      );
      // A call turning into a message, or back into a step, moves between
      // the runs and the messages: it redraws too.
      const isHeldMessage = (held: ChatEntry) =>
        messageToolText(held, deps.isMessageTool) !== null;
      const before = heldBefore.find((held) => held.id === entry.id);
      const isMessageTurned =
        before !== undefined && isHeldMessage(before) !== isHeldMessage(entry);
      if (isATurnShownOrHidden || isMessageTurned) {
        rebuild(next);
        return;
      }
      lastEntries = next;
      leftOutTurnIds = leftOutNow;
      const shown = shownEntries(
        next,
        chatOnly,
        leftOutNow,
        deps.isMessageTool,
      );
      entries = transcriptEntries(shown, activityInTranscript);
      const drawn = shown.find((held) => held.id === entry.id) ?? null;
      const slot = slots.get(entry.id);
      const index = shown.findIndex((held) => held.id === entry.id);
      const isNewSlot =
        slot === undefined &&
        drawn !== null &&
        isInTranscript(drawn, activityInTranscript);
      if (isNewSlot) {
        const created = buildSlot(
          drawn,
          entryInput(drawn, shown, index, deps),
          deps,
        );
        readSlot(created);
        slots.set(entry.id, created);
        observeSlot(created.element);
        list.insertBefore(created.element, deps.turnLine);
      } else if (slot !== undefined && drawn !== null) {
        redrawSlot(slot, drawn, entryInput(drawn, shown, index, deps), deps);
        readSlot(slot);
      }
      if (entry.kind === 'user') {
        redrawChangedUserEntries(shown);
      }
      // An entry with no slot before this put is new to the list, or one the
      // transcript leaves out, either of which may end a drawn step.
      const mayEndAStep = activityInTranscript && slot === undefined;
      if (mayEndAStep) {
        redrawEndedSteps(shown);
      }
      changed();
    },
    rebuild,
    setChatOnly(next) {
      if (next === chatOnly) {
        return;
      }
      chatOnly = next;
      if (lastEntries !== null) {
        rebuild(lastEntries);
      }
    },
    messageToolsChanged() {
      if (lastEntries !== null) {
        rebuild(lastEntries);
      }
    },
    setQueued(queued) {
      putQueued(queued);
      changed();
    },
    setRestarting(next) {
      restarting = next;
      putQueued(queuedMessages);
      changed();
    },
    setWorking(next) {
      working = next;
      changed();
    },
    move(step) {
      setFocus(moveFocus(focus, order, step), 'user');
      drawFocus('slot');
      return focusedStop();
    },
    moveToMessage(step) {
      setFocus(moveToMessage(focus, order, messageIds(rows), step), 'user');
      drawFocus('slot');
      return focusedStop();
    },
    isAtLastStop: () => isAtLastStop(focus, order),
    latest() {
      setFocus(focusLatest(lastStopId(), focus.anchorId), 'user');
      drawFocus('bottom');
      if (!isListHidden()) {
        settleInBand(1, true, 'user');
      }
    },
    first() {
      setFocus(focusFirst(order, focus.anchorId), 'user');
      drawFocus('top');
      return focusedStop();
    },
    toggleRange() {
      setFocus(toggleAnchor(focus), 'user');
      drawFocus('marks');
      return focus.stopId !== null;
    },
    isRangeOpen: () => focus.anchorId !== null,
    cancelRange() {
      const wasOpen = focus.anchorId !== null;
      setFocus(clearAnchor(focus), 'user');
      drawFocus('marks');
      return wasOpen;
    },
    selectedSource() {
      const parts: string[] = [];
      const wholeEntries = new Set<string>();
      for (const stopId of rangeStops(focus, order)) {
        const stop = stopAt(stopId);
        const text = stop === null ? null : stopText(stop);
        const block = blockOfStop(stopId);
        const entryId = entryIdOfStop(stopId);
        if (text === null) {
          continue;
        }
        if (block === undefined) {
          parts.push(copiedText(stop!, text));
        } else if (
          !isDrawnInRows(text) &&
          !isAnyBlockPastText(slots.get(entryId)!.blocks, text)
        ) {
          const [start, end] = linesOfBlock(block);
          parts.push(sourceOfLines(text, start, end));
        } else if (!wholeEntries.has(entryId)) {
          wholeEntries.add(entryId);
          parts.push(copiedText(stop!, text));
        }
      }
      const kept = parts.filter((part) => part.trim() !== '');
      return kept.length === 0
        ? null
        : { text: kept.join('\n\n'), blockCount: kept.length };
    },
    followBottom,
    scrollToFocus,
    scrollBy(step, direction) {
      const scroll = scrollContent(
        list,
        step,
        direction,
        textLineHeightPx(list),
      );
      setFocus(
        focusAfterScroll(focus, direction, isScrolledToEnd(list, 1)),
        'user',
      );
      drawFocus('follow');
      return { ...scroll, following: focus.following };
    },
    focused: focusedStop,
    focusedStopId: () => focus.stopId,
    toggleFocused() {
      const stop = focusedStop();
      if (stop === null || stop.kind === 'queued') {
        return null;
      }
      if (stop.kind === 'activity') {
        return { stop, result: toggleRun(stop.runId) };
      }
      const slot = slots.get(stop.entry.id)!;
      const { expanders } = slot.kit;
      if (expanders.count() === 0) {
        return { stop, result: 'nothing' };
      }
      const opens = expanders.isAnyClosed();
      expanders.setAllOpen(opens);
      readExpanders(slot, 'user');
      tellPlace();
      return { stop, result: opens ? 'expanded' : 'collapsed' };
    },
    toggleFocusedBlock() {
      const { stopId } = focus;
      const block = stopId === null ? undefined : blockOfStop(stopId);
      if (stopId === null || block === undefined) {
        return null;
      }
      const slot = slots.get(entryIdOfStop(stopId))!;
      const target = firstExpanderIn(block, slot.kit.expanders);
      if (target === null) {
        return null;
      }
      const opens = !target.isOpen();
      target.setOpen(opens);
      readExpanders(slot, 'user');
      tellPlace();
      return { entry: slot.entry, result: opens ? 'expanded' : 'collapsed' };
    },
    toggleRun(runId) {
      if (!runSlots.has(runId)) {
        return 'nothing';
      }
      return toggleRun(runId);
    },
    toggleExpander(entryId, place) {
      const slot = slots.get(entryId);
      const result = slot?.kit.expanders.toggle(place) ?? 'nothing';
      if (slot !== undefined) {
        readExpanders(slot, 'user');
        tellPlace();
      }
      return result;
    },
    moveFocusTo(stopId) {
      if (!order.includes(stopId)) {
        return false;
      }
      setFocus(focusStop(focus, order, stopId), 'user');
      drawFocus('marks');
      return true;
    },
    dispose() {
      list.removeEventListener('scroll', onListScroll);
      list.removeEventListener('click', onListClick);
      listSize.disconnect();
      slotSizes.disconnect();
      if (tick !== null) {
        deps.timers.clear(tick);
        tick = null;
      }
      callEach<() => void>(
        [
          () => disposeSlots(slots),
          () => disposePartSlots(runSlots),
          () => disposePartSlots(queuedSlots),
          () => openRuns.clear(),
        ],
        (step) => step(),
      );
    },
    place() {
      if (savedPlace !== null) {
        return savedPlace;
      }
      livePlace ??= {
        focus,
        openRuns: [...openRuns],
        openExpanders: Object.fromEntries(openExpanders),
      };
      return livePlace;
    },
    restorePlace({ focus: savedFocus, openRuns: runs, openExpanders: states }) {
      savedPlace = { focus: savedFocus, openRuns: runs, openExpanders: states };
      placeMoved('list');
      applySavedPlace();
    },
  };
}

// Calls `followBottom` each time the list's border box resizes: the window, or
// its tab showing again. A height of 0 is the tab hidden.
function followListSize(
  list: HTMLElement,
  followBottom: () => void,
): ResizeObserver {
  const observer = new ResizeObserver(([observed]) => {
    if (observed.borderBoxSize[0].blockSize === 0) {
      return;
    }
    followBottom();
  });
  observer.observe(list, { box: 'border-box' });
  return observer;
}

function disposeSlots(slots: Map<string, Slot>) {
  callEach([...slots.values()], (slot) => slot.dispose());
}

function disposePartSlots(partSlots: Map<string, PartSlot<SlotPartName>>) {
  callEach([...partSlots.values()], (slot) => slot.drawn?.dispose());
}

// Whether `entry` gets a slot: steps only while activity shows in the
// transcript, and a subagent's text and thinking never.
function isInTranscript(
  entry: ChatEntry,
  activityInTranscript: boolean,
): boolean {
  const isSubagentText =
    (entry.kind === 'assistant' || entry.kind === 'thinking') &&
    entry.agentId !== MAIN_AGENT_ID;
  return !isSubagentText && (activityInTranscript || !isStep(entry));
}

function transcriptEntries(
  entries: readonly ChatEntry[],
  activityInTranscript: boolean,
): readonly ChatEntry[] {
  return entries.filter((entry) => isInTranscript(entry, activityInTranscript));
}

// `entry` as the list draws it. A message tool entry (`messageToolText`) draws
// on every row as the main agent's message holding its text, under its own id.
// A user entry holding mail loses it on a chat-only row, and is null when no
// text or image is left. Every other entry, and every entry on any other row,
// is as is.
export function shownEntry(
  entry: ChatEntry,
  chatOnly: boolean,
  isMessageTool: (entry: ChatEntry) => boolean,
): ChatEntry | null {
  const messageText = messageToolText(entry, isMessageTool);
  if (messageText !== null) {
    return {
      kind: 'assistant',
      id: entry.id,
      at: entry.at,
      agentId: MAIN_AGENT_ID,
      text: messageText,
      streaming: false,
      raw: entry.raw,
    };
  }
  if (entry.kind !== 'user' || !chatOnly) {
    return entry;
  }
  const shownText = readNotesAhead(entry.text).rest;
  const { rest } = readMail(shownText);
  if (mailIdsIn(shownText).length === 0 && shownText === entry.text) {
    return entry;
  }
  const isLeftEmpty = rest === '' && entry.images.length === 0;
  return isLeftEmpty ? null : { ...entry, text: rest };
}

// The ids of the entries a chat-only row leaves out with the turn
// mail alone started them in, a message tool entry kept; none on any other
// row.
function leftOutTurnIdsOf(
  entries: readonly ChatEntry[],
  chatOnly: boolean,
  isMessageTool: (entry: ChatEntry) => boolean,
): ReadonlySet<string> {
  return chatOnly
    ? mailTurnEntryIds(
        entries,
        (entry) => messageToolText(entry, isMessageTool) !== null,
      )
    : new Set();
}

function injectedRow(
  writer: TextWriter,
  kind: InjectedRowInput['kind'],
  body: string,
): InjectedRowInput {
  const isApp = 'app' in writer;
  return {
    from: isApp ? `app:${writer.app}` : writer.session,
    kind,
    subject: mailSubject(body),
    body,
    event: isApp,
  };
}

// The rows of `text` (one per app note, one per message of mail, and one for
// text a written-by mark names, each kind in order) and the text a layout draws
// under them: `text` itself when it holds none of those, led by the line naming
// mail still to act on when there is one.
function messageRowsOf(text: string): {
  mail: MailRowInput[];
  injected: InjectedRowInput[];
  text: string;
} {
  const { ahead, writer, written } = splitWritten(text);
  const { notes, rest: noteless } = readAppNotes(ahead);
  const unnoted = notes.length === 0 ? ahead : noteless;
  const { stillOwed, mail, rest } = readMail(unnoted);
  const holdsNoMail = mail.length === 0 && stillOwed.length === 0;
  const typed = holdsNoMail ? unnoted : rest;
  const injected = notes.map((note) =>
    injectedRow({ app: note.plugin }, 'note', note.text),
  );
  if (writer !== null) {
    injected.push(injectedRow(writer, 'brief', written));
  }
  const rows = mail.map(({ header, body }) => ({
    id: header.id,
    from: header.from,
    to: header.copy && header.to.length > 0 ? header.to.join(', ') : null,
    kind: header.kind,
    subject: mailSubject(body),
    body,
    copy: header.copy,
    event: header.app,
  }));
  const owedLine = stillOwed.length > 0 ? stillOwedLine(stillOwed) : '';
  const shownText = [owedLine, typed].filter((part) => part !== '');
  return { mail: rows, injected, text: shownText.join('\n\n') };
}

// `message` as a chat-only row's pending rows draw it, without its app notes;
// null when it carries mail, or notes with no text or image besides.
function chatOnlyQueued(message: QueuedMessage): QueuedMessage | null {
  if (carriesMail(message)) {
    return null;
  }
  const { notes, rest } = readNotesAhead(message.text);
  if (notes.length === 0) {
    return message;
  }
  const isLeftEmpty = rest === '' && message.images.length === 0;
  return isLeftEmpty ? null : { ...message, text: rest };
}

// `entries` as `shownEntry` draws them, those it draws as null and those of
// `leftOutTurnIds` left out.
function shownEntries(
  entries: readonly ChatEntry[],
  chatOnly: boolean,
  leftOutTurnIds: ReadonlySet<string>,
  isMessageTool: (entry: ChatEntry) => boolean,
): ChatEntry[] {
  return entries.flatMap((entry) => {
    if (leftOutTurnIds.has(entry.id)) {
      return [];
    }
    const shown = shownEntry(entry, chatOnly, isMessageTool);
    return shown === null ? [] : [shown];
  });
}

// What a layout draws `entry` from: the entry, a harness kind's included; a
// result with its turn's step count from the session's `entries`, steps out of
// the transcript included; a tool or thinking step with its duration, `index`
// being its place in `entries`; a user entry with whether it is the latest
// delivery entry, and with the rows it holds (`messageRowsOf`); a restart
// without its `path`, with the read of its carried text.
function entryInput(
  entry: ChatEntry,
  entries: readonly ChatEntry[],
  index: number,
  deps: Pick<EntryListDeps, 'restartText'>,
): EntryInput<AnyEntryKind> {
  if (entry.kind === 'result') {
    return { ...entry, stepCount: resultStepCount(entries, entry.id) };
  }
  if (entry.kind === 'tool' || entry.kind === 'thinking') {
    return { ...entry, durationMs: stepDurationMs(entries, index) };
  }
  if (entry.kind === 'user') {
    return {
      ...entry,
      ...messageRowsOf(entry.text),
      isLatestDelivery: isLatestDeliveryEntry(entry, entries),
    };
  }
  if (entry.kind === 'restart') {
    return {
      kind: entry.kind,
      id: entry.id,
      at: entry.at,
      beforeTokens: entry.beforeTokens,
      afterTokens: entry.afterTokens,
      reason: entry.reason,
      durationMs: entry.durationMs,
      raw: entry.raw,
      text: () => deps.restartText(entry.id),
    };
  }
  return entry;
}

// Whether `input` is a tool or thinking step's with no duration yet.
function isUnendedStep(input: EntryInput<AnyEntryKind>): boolean {
  return (
    (input.kind === 'tool' || input.kind === 'thinking') &&
    input.durationMs === null
  );
}

// Whether `entry` is the last user entry of `entries` holding a delivery.
function isLatestDeliveryEntry(
  entry: ChatEntry,
  entries: readonly ChatEntry[],
): boolean {
  const latest = entries.findLast(
    (held) => held.kind === 'user' && held.delivery !== null,
  );
  return latest?.id === entry.id;
}

function isDeliveryChanged(
  last: EntryInput<AnyEntryKind>,
  next: EntryInput<AnyEntryKind>,
): boolean {
  return (
    last.kind === 'user' &&
    next.kind === 'user' &&
    (last.delivery !== next.delivery ||
      last.isLatestDelivery !== next.isLatestDelivery)
  );
}

// The last stop of the last row the cursor can stop on; a divider after it has
// no stop.
function lastRowId(
  rows: readonly ListRow[],
  blockCounts: ReadonlyMap<string, number>,
): string | null {
  const last = rows.findLast(isCursorRow);
  return last === undefined
    ? null
    : (rowStops(last, blockCounts).at(-1) ?? null);
}

// The ids of the user and assistant entries of `rows`.
function messageIds(rows: readonly ListRow[]): string[] {
  return rows.flatMap((row) =>
    row.kind === 'entry' && isMessage(row.entry) ? [row.entry.id] : [],
  );
}

function isMessage(entry: ChatEntry): boolean {
  return entry.kind === 'user' || entry.kind === 'assistant';
}

// The block's first expander in document order, so the outermost and topmost
// wins: the block when it is a `details`, a `details` inside it, or one of the
// kit's `expanders` inside it; null with none.
function firstExpanderIn(
  block: HTMLElement,
  expanders: Expanders,
): Expander | null {
  const details = [
    ...(block.tagName === 'DETAILS' ? [block] : []),
    ...block.querySelectorAll<HTMLElement>('details'),
  ] as HTMLDetailsElement[];
  const candidates = [
    ...details.map(detailsExpander),
    ...expanders.inside(block),
  ];
  return candidates.reduce<Expander | null>(
    (first, next) =>
      first === null || isBefore(next.element, first.element) ? next : first,
    null,
  );
}

function detailsExpander(details: HTMLDetailsElement): Expander {
  return {
    element: details,
    isOpen: () => details.open,
    setOpen: (open) => {
      details.open = open;
    },
  };
}

function isBefore(node: HTMLElement, other: HTMLElement): boolean {
  return (
    (other.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING) !==
    0
  );
}

// The cursor's blocks of `entry` as drawn into `slot`, in document order; only a
// message has any.
function readBlocks(slot: HTMLElement, entry: ChatEntry): HTMLElement[] {
  return isMessage(entry)
    ? [...slot.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)]
    : [];
}

interface Band {
  top: number;
  bottom: number;
}

// The part of the list's box that shows entries: the composer floats over its
// bottom scroll padding.
function visibleBand(list: HTMLElement): Band {
  const box = list.getBoundingClientRect();
  const padding = parseFloat(getComputedStyle(list).scrollPaddingBottom) || 0;
  return { top: box.top, bottom: box.bottom - padding };
}

function overlapsBand(box: DOMRect, band: Band): boolean {
  return box.bottom > band.top && box.top < band.bottom;
}

function isTallerThanBand(box: DOMRect, band: Band): boolean {
  return box.height > band.bottom - band.top;
}

// Whether a stop shows: wholly in the band, or, too tall to fit, any of it.
function isInsideBand(box: DOMRect, band: Band): boolean {
  if (isTallerThanBand(box, band)) {
    return overlapsBand(box, band);
  }
  return (
    box.top >= band.top - BAND_EDGE_TOLERANCE_PX &&
    box.bottom <= band.bottom + BAND_EDGE_TOLERANCE_PX
  );
}

// The text a copy reads from a stop: a message's or notice's, or a pending row's
// message, mail with its envelope lines; null on a stop that gives nothing.
function stopText(stop: EntryListStop): string | null {
  if (stop.kind === 'queued') {
    return stop.message.text;
  }
  if (stop.kind === 'activity') {
    return null;
  }
  const { entry } = stop;
  if (entry.kind === 'user') {
    return entry.text;
  }
  return entry.kind === 'assistant' || entry.kind === 'notice'
    ? entry.text
    : null;
}

// A whole stop's `text` as a copy takes it: a message without its written-by
// mark, so pasted text draws as the user's.
function copiedText(stop: EntryListStop, text: string): string {
  const isUserMessage =
    stop.kind === 'queued' ||
    (stop.kind === 'entry' && stop.entry.kind === 'user');
  return isUserMessage ? withoutMark(text) : text;
}

// A block's source lines from its mark: zero-based, `end` exclusive.
function linesOfBlock(block: HTMLElement): [start: number, end: number] {
  const [start, end] = block.dataset.mdLines!.split(',').map(Number);
  return [start, end];
}

// Whether `text` holds or names mail, an app note or a written-by mark, whose
// drawn blocks do not map onto its lines.
function isDrawnInRows(text: string): boolean {
  return (
    mailIdsIn(text).length > 0 ||
    readNotesAhead(text).notes.length > 0 ||
    splitWritten(text).writer !== null
  );
}

// Whether a block's lines end past `text`, as when a layout drew a longer text.
function isAnyBlockPastText(
  blocks: readonly HTMLElement[],
  text: string,
): boolean {
  const lineCount = text.split('\n').length;
  return blocks.some((block) => linesOfBlock(block)[1] > lineCount);
}

// The lines `[start, end)` of `text`, less trailing blank lines.
export function sourceOfLines(
  text: string,
  start: number,
  end: number,
): string {
  const lines = text.split('\n').slice(start, end);
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop();
  }
  return lines.join('\n');
}

function liveRunSlot(runSlots: Map<string, RunSlot>): RunSlot | undefined {
  return [...runSlots.values()].find((run) => run.row.live);
}

function activityInput(row: RunRow, open: boolean, now: number): ActivityInput {
  return {
    steps: row.steps,
    current: row.steps[row.steps.length - 1],
    live: row.live,
    open,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    now,
  };
}

// Whether a line drawn with `last` shows something else with `next`: any
// step replaced, added or gone, or the run's state or times. `now` changes
// only on a tick.
function isActivityChanged(last: ActivityInput, next: ActivityInput): boolean {
  return (
    isStepsChanged(last.steps, next.steps) ||
    last.live !== next.live ||
    last.open !== next.open ||
    last.startedAt !== next.startedAt ||
    last.endedAt !== next.endedAt
  );
}

// A run's slot, its line drawn, a click on it running `toggle`.
function buildRunSlot(
  row: RunRow,
  input: ActivityInput,
  activity: SlotPartDraws<'activity'>,
  toggle: () => void,
): RunSlot {
  const slot = element('li', 'chat-entry-slot chat-activity-slot');
  slot.dataset.chatEntry = row.runId;
  slot.addEventListener('click', toggle);
  return {
    element: slot,
    row,
    input,
    drawn: drawSlotPart(slot, input, activity),
  };
}

// The cursor stop a pending row is drawn as.
function queuedStopId(queuedId: string): string {
  return `queued:${queuedId}`;
}

function queuedInput(
  message: QueuedMessage,
  skipKey: string,
  restarting: boolean,
): QueuedMessageInput {
  return {
    ...messageRowsOf(message.text),
    imageCount: message.images.length,
    sent: message.sentEntryId !== null,
    holdReason: message.holdReason,
    skipKey,
    restarting,
    pullsBack: canPullBack(message),
  };
}

function isQueuedChanged(
  last: QueuedMessageInput,
  next: QueuedMessageInput,
): boolean {
  return (
    !isSameJson(last.mail, next.mail) ||
    !isSameJson(last.injected, next.injected) ||
    last.text !== next.text ||
    last.imageCount !== next.imageCount ||
    last.sent !== next.sent ||
    last.holdReason !== next.holdReason ||
    last.skipKey !== next.skipKey ||
    last.restarting !== next.restarting ||
    last.pullsBack !== next.pullsBack
  );
}

// A pending row's slot, its row drawn, a click on it asking to pull the
// message back (the command decides, see `pullBackQueued`). A row that does
// not pull back is marked `is-kept`, which draws no pointer.
function buildQueuedSlot(
  message: QueuedMessage,
  input: QueuedMessageInput,
  queuedPart: SlotPartDraws<'queuedMessage'>,
): QueuedSlot {
  const slot = element('li', 'chat-entry-slot chat-queued-slot');
  slot.dataset.chatEntry = queuedStopId(message.id);
  slot.classList.toggle('is-kept', !input.pullsBack);
  const queued: QueuedSlot = {
    element: slot,
    message,
    input,
    drawn: drawSlotPart(slot, input, queuedPart),
  };
  slot.addEventListener('click', () => queuedPart.deps.pullBack(message.id));
  return queued;
}

// Runs the slot's part update with `input`; a slot whose part has no update,
// or whose update threw, or that holds the bare line, is drawn again.
function updatePartSlot<K extends SlotPartName>(
  slot: PartSlot<K>,
  input: SlotPartInputs[K],
  part: SlotPartDraws<K>,
) {
  slot.input = input;
  const result =
    slot.drawn === null ? 'none' : part.draws.update(slot.drawn, input);
  if (result === 'ran') {
    return;
  }
  slot.drawn?.dispose();
  slot.element.replaceChildren();
  slot.drawn = drawSlotPart(slot.element, input, part);
}

// The part drawn into `slot` with the user's layout when it defines the
// part, else with `default`; a default that fails is logged and leaves a
// bare line naming the part, null.
function drawSlotPart<K extends SlotPartName>(
  slot: HTMLElement,
  input: SlotPartInputs[K],
  { part, draws, deps }: SlotPartDraws<K>,
): DrawnPart<BuiltSlotPart<K>> | null {
  try {
    return draws.draw(slot, (builder, parent, rollback) => {
      const kit = surfaceBaseKit(deps.kit, 'chat', rollback);
      // TypeScript cannot narrow the builder to the part's own input.
      const build = builder as SlotPartBuilder<K>;
      const view = build(parent, input, kit);
      return { element: view.element, view };
    });
  } catch (error) {
    deps.log(`default layout ${part} failed: ${errorText(error)}`);
    slot.append(element('div', 'chat-entry chat-raw', part));
    return null;
  }
}

function buildSlot(
  entry: ChatEntry,
  input: EntryInput<AnyEntryKind>,
  deps: EntryListDeps,
): Slot {
  const slot = element('li', 'chat-entry-slot');
  slot.dataset.chatEntry = entry.id;
  const picked = pickEntryDraw(deps.layouts.shown(), deps.renderers, input);
  return {
    element: slot,
    entry,
    input,
    picked,
    ...drawEntry(slot, entry, input, deps, picked, false),
    drawsWithDefault: false,
    blocks: [],
  };
}

// The entry's draw is picked again unless the slot draws with the bundled
// default; a pick that changed draws the entry anew with the new one. Else a
// view with an update runs it after the kit's own parts updated, then the
// entry parts' updates; a view with none is drawn again, its new expanders
// opening as the old ones were and its old kit disposed, its entry parts
// with it, before they are built anew. An update that throws from a user
// layout, a renderer or a live default is logged under the name of what the
// slot drew with, and the slot is drawn with the bundled default layout from
// then on; the bundled default's is logged and the entry drawn again.
function redrawSlot(
  slot: Slot,
  entry: ChatEntry,
  input: EntryInput<AnyEntryKind>,
  deps: EntryListDeps,
) {
  slot.entry = entry;
  slot.input = input;
  slot.kit.update(entry);
  const picked = slot.drawsWithDefault
    ? slot.picked
    : pickEntryDraw(deps.layouts.shown(), deps.renderers, input);
  const { view } = slot;
  if (view?.update !== undefined && isSameEntryDraw(picked, slot.picked)) {
    try {
      view.update(input);
      slot.kit.updateParts(input);
      return;
    } catch (error) {
      if (slot.isBundledView) {
        deps.log(
          `default layout ${entry.kind} entry update failed: ${errorText(error)}`,
        );
      } else {
        deps.log(
          `layout ${slot.picked.pick.name} ${entry.kind} entry update failed: ${errorText(error)}`,
        );
        slot.drawsWithDefault = true;
      }
    }
  }
  slot.picked = picked;
  const openStates = slot.kit.expanders.openStates();
  slot.dispose();
  slot.element.replaceChildren();
  const drawn = drawEntry(
    slot.element,
    entry,
    input,
    deps,
    picked,
    slot.drawsWithDefault,
  );
  drawn.kit.expanders.restore(openStates);
  slot.view = drawn.view;
  slot.kit = drawn.kit;
  slot.isDefaultView = drawn.isDefaultView;
  slot.isBundledView = drawn.isBundledView;
  slot.isBareLine = drawn.isBareLine;
  slot.dispose = drawn.dispose;
}

// The entry drawn into `slot` with `picked`, or with the bundled default when
// `drawsWithDefault`, and, when the pick did not draw it, a toast once per
// kind naming the pick and what drew it: the default layout, or a bare line.
function drawEntry(
  slot: HTMLElement,
  entry: ChatEntry,
  input: EntryInput<AnyEntryKind>,
  deps: EntryListDeps,
  picked: EntryDrawPick,
  drawsWithDefault: boolean,
): DrawnEntry {
  const draw: EntryDrawPick = drawsWithDefault
    ? {
        pick: DEFAULT_ENTRY_PICK,
        builderKind: defaultBuilderKind(entry.kind),
        source: 'layout',
      }
    : picked;
  const drawn = buildEntry(slot, entry, input, deps, draw);
  const { name } = picked.pick;
  const source =
    picked.source === 'renderer'
      ? 'Chat entry renderer'
      : `Chat layout ${name}`;
  const isFallback = name !== DEFAULT_ENTRY_PICK.name && drawn.isDefaultView;
  if (drawn.isBareLine) {
    toastKindOnce(
      entry.kind,
      deps,
      `${source}: ${entry.kind} entries drawn as bare lines`,
    );
  } else if (isFallback) {
    toastKindOnce(
      entry.kind,
      deps,
      `${source}: ${entry.kind} entries drawn with default`,
    );
  }
  return drawn;
}

// The entry drawn into `slot` through the page host with `draw`'s pick and
// builder; the host logs a user builder's or a renderer's failure and draws
// with the default layout, whose `raw` builder draws a harness kind. A default
// builder that fails is logged and leaves a bare line naming the kind.
function buildEntry(
  slot: HTMLElement,
  entry: ChatEntry,
  input: EntryInput<AnyEntryKind>,
  deps: EntryListDeps,
  draw: EntryDrawPick,
): DrawnEntry {
  const { pick, builderKind } = draw;
  const defaultKind = defaultBuilderKind(entry.kind);
  try {
    const drawn = drawPart<ChatLayout, AnyBuilder, BuiltEntry>({
      owner: 'chat',
      parent: slot,
      pick,
      defaultLayout,
      // TypeScript cannot narrow the builder to the entry's own kind.
      part: (layout) =>
        layout.entries?.[
          layout === defaultLayout ? defaultKind : builderKind
        ] as AnyBuilder | undefined,
      build(builder, parent, rollback) {
        const kit = createEntryKit(entry, input, deps.kit);
        rollback.recordBox(() => kit.dispose());
        const view = builder(parent, input, kit.kit);
        return { element: view.element, view, kit };
      },
      log: deps.log,
      partName: `${entry.kind} entry`,
    });
    return {
      view: drawn.built.view,
      kit: drawn.built.kit,
      isDefaultView: drawn.layoutName === DEFAULT_ENTRY_PICK.name,
      isBundledView: drawn.drewBundled,
      isBareLine: false,
      dispose: drawn.dispose,
    };
  } catch (error) {
    deps.log(`default layout ${entry.kind} entry failed: ${errorText(error)}`);
    slot.append(element('div', 'chat-entry chat-raw', entry.kind));
    const kit = createEntryKit(entry, input, deps.kit);
    return {
      view: null,
      kit,
      isDefaultView: true,
      isBundledView: true,
      isBareLine: true,
      dispose: () => kit.dispose(),
    };
  }
}

function toastKindOnce(
  kind: ChatEntryKind,
  deps: Pick<EntryListDeps, 'toastedKinds' | 'toast'>,
  text: string,
) {
  if (!deps.toastedKinds.has(kind)) {
    deps.toastedKinds.add(kind);
    deps.toast(text, 'error');
  }
}
