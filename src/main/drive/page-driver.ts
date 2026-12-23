import type { Log } from '../../contracts/log';
import type { PageDrag } from '../../contracts/plugin';
import {
  type Chord,
  CHORD_NOTATION_RULE,
  isChordToken,
  parseChord,
} from '../../shared/chord-notation';
import { errorText } from '../../shared/error-text';
import {
  type Box,
  type DrivenWindow,
  type HeldButton,
  type Modifier,
  PageNavigatedError,
} from './driven-window';

// Drives the page through a `DrivenWindow`, as the self-test and a drive run
// both do: presses keys and types text, clicks and drags, reads the page's
// log, waits for its lines and frames, resizes and captures it, and lists what
// it cuts off at a given width.

const KEY_CODES: Record<string, string> = { ' ': 'Space' };
// The Electron accelerator key code of each chord key whose `Chord.key` is not
// one; `sendInputEvent`'s `keyCode` takes only accelerator names.
const CHORD_KEY_CODES: Partial<Record<string, string>> = {
  ...KEY_CODES,
  '+': 'Plus',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
};
export const STEP_TIMEOUT_MS = 5000;
// The longest `waitFor` waits on one check before polling again.
const CHECK_TIMEOUT_MS = 2000;
// The gap between `waitFor`'s checks.
const POLL_GAP_MS = 50;
// The gap between typed keys, and between a drag's moves.
const KEY_GAP_MS = 30;
const DRAG_MOVES = 10;

// Resolves after `ms` on the global timer, which a test's fake timers drive.
function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// A chord sends no `char`: its modifiers make it a command, not typed text. A
// shifted symbol (`?`) adds no Shift, since Electron sets Shift for it.
function pressChord(window: DrivenWindow, chord: Chord) {
  const keyCode = CHORD_KEY_CODES[chord.key] ?? chord.key;
  const modifiers: Modifier[] = [
    ...(chord.ctrl ? ['control' as const] : []),
    ...(chord.alt ? ['alt' as const] : []),
    ...(chord.shift ? ['shift' as const] : []),
    ...(chord.meta ? ['meta' as const] : []),
  ];
  window.sendInput({ type: 'keyDown', keyCode, modifiers });
  window.sendInput({ type: 'keyUp', keyCode, modifiers });
}

// Presses a KeyboardEvent.key value, or a chord in the page keymap's notation;
// throws on a chord token that does not fit the notation.
export function press(window: DrivenWindow, key: string): void {
  if (isChordToken(key)) {
    const chord = parseChord(key);
    if (!chord) {
      throw new Error(
        `Cannot press the malformed chord ${key}: ${CHORD_NOTATION_RULE}`,
      );
    }
    pressChord(window, chord);
    return;
  }
  const keyCode = KEY_CODES[key] ?? key;
  // A capital letter's key event says Shift, as the keyboard's does.
  const modifiers: Modifier[] = /^[A-Z]$/.test(key) ? ['shift'] : [];
  window.sendInput({ type: 'keyDown', keyCode, modifiers });
  if (key.length === 1) {
    window.sendInput({ type: 'char', keyCode: key });
  }
  window.sendInput({ type: 'keyUp', keyCode, modifiers });
}

// Presses each character of `text` in turn, waiting the key gap after each.
export async function typeText(
  window: DrivenWindow,
  text: string,
): Promise<void> {
  for (const character of text) {
    press(window, character);
    await wait(KEY_GAP_MS);
  }
}

// The button-held modifier a press of `button` carries until its release.
const HELD_BUTTONS: Record<'left' | 'right', HeldButton> = {
  left: 'leftbuttondown',
  right: 'rightbuttondown',
};

// Where a press on the first element `selector` matches lands: its box's
// centre, moved by `(offsetX, offsetY)`. Throws when nothing matches, when the
// match has no size (it is not shown), when that point lies outside the window,
// or when another element covers it, naming the cover, since the press would
// reach that element instead.
async function pressPointOf(
  window: DrivenWindow,
  selector: string,
  offsetX = 0,
  offsetY = 0,
): Promise<{ x: number; y: number }> {
  const target = await window.run<{
    x: number;
    y: number;
    isShown: boolean;
    isInWindow: boolean;
    cover: string | null;
  } | null>(`(() => {
  const node = document.querySelector(${JSON.stringify(selector)});
  if (node === null) return null;
  const { x, y, width, height } = node.getBoundingClientRect();
  const point = { x: x + width / 2 + ${offsetX}, y: y + height / 2 + ${offsetY} };
  const hit = document.elementFromPoint(point.x, point.y);
  const isCovered = hit !== null && !node.contains(hit);
  return {
    ...point,
    isShown: width > 0 || height > 0,
    isInWindow: hit !== null,
    cover: isCovered ? [hit.tagName.toLowerCase(), ...hit.classList].join('.') : null,
  };
})()`);
  if (target === null) {
    throw new Error(`No element matches ${selector}`);
  }
  if (!target.isShown) {
    throw new Error(`${selector} has no size: it is not shown`);
  }
  const isAtCentre = offsetX === 0 && offsetY === 0;
  const pointName = isAtCentre ? 'centre' : 'press point';
  if (!target.isInWindow) {
    throw new Error(`The ${pointName} of ${selector} lies outside the window`);
  }
  if (target.cover !== null) {
    throw new Error(
      `${selector} is covered at its ${pointName} by ${target.cover}`,
    );
  }
  return { x: target.x, y: target.y };
}

// Moves the mouse to the centre of the first element `selector` matches and
// presses and releases `button` there, `count` being the click count (2 for a
// double click); throws as `pressPointOf` does before sending anything.
export async function click(
  window: DrivenWindow,
  selector: string,
  button: 'left' | 'right',
  count: number,
): Promise<void> {
  const { x, y } = await pressPointOf(window, selector);
  const pointer = { x, y, button, clickCount: count };
  window.sendInput({ type: 'mouseMove', ...pointer, modifiers: [] });
  window.sendInput({
    type: 'mouseDown',
    ...pointer,
    modifiers: [HELD_BUTTONS[button]],
  });
  window.sendInput({ type: 'mouseUp', ...pointer, modifiers: [] });
}

// The pointer fields every input of a left-button drag carries.
const DRAG_POINTER = { button: 'left' as const, clickCount: 1 };

// Holds the HTML5 drags the page starts, so a drag carries them; a window that
// cannot hold one still drags, as a plain press and moves, and the failure to
// start holding is logged.
async function tryHoldDrags(
  window: DrivenWindow,
  enabled: boolean,
  log: Log,
): Promise<void> {
  try {
    await window.holdDrags(enabled);
  } catch (error) {
    // The drag still presses and moves; only an HTML5 drop is lost.
    if (enabled) {
      log(
        'main',
        `drag: the page's HTML5 drags could not be held, so they never drop: ${errorText(error)}`,
      );
    }
  }
}

// Presses the left button at the centre of the first element `selector`
// matches, moved by `(offsetX, offsetY)`, and moves by `(dx, dy)` in ten even
// steps a key gap apart with the button held, leaving it held; resolves to the end point, where `release`
// lifts it. An HTML5 drag the press starts moves with the pointer, its
// `dragenter` and `dragover` at each move after it began, as an OS drag
// session would send them; one that begins on the last move enters at the end
// point. Throws as `pressPointOf` does before sending anything; a later throw
// lifts the button first.
export async function dragAndHold(
  window: DrivenWindow,
  { selector, dx, dy, offsetX, offsetY }: PageDrag,
  log: Log,
): Promise<{ x: number; y: number }> {
  const start = await pressPointOf(window, selector, offsetX, offsetY);
  const end = { x: start.x + dx, y: start.y + dy };
  await tryHoldDrags(window, true, log);
  const held: HeldButton[] = [HELD_BUTTONS.left];
  window.sendInput({
    type: 'mouseDown',
    ...start,
    ...DRAG_POINTER,
    modifiers: held,
  });
  let hasEntered = false;
  // Moves a held drag to `at`, entering the page first.
  const carryTo = async (at: { x: number; y: number }) => {
    if (!hasEntered) {
      await window.sendDrag('dragEnter', at);
      hasEntered = true;
    }
    await window.sendDrag('dragOver', at);
  };
  let lastAt = start;
  try {
    for (let move = 1; move <= DRAG_MOVES; move++) {
      await wait(KEY_GAP_MS);
      lastAt = {
        x: start.x + (dx * move) / DRAG_MOVES,
        y: start.y + (dy * move) / DRAG_MOVES,
      };
      if (window.hasHeldDrag()) {
        await carryTo(lastAt);
      } else {
        window.sendInput({
          type: 'mouseMove',
          ...lastAt,
          ...DRAG_POINTER,
          modifiers: held,
        });
      }
    }
    // The page hears of a drag the last move started only after it.
    await wait(KEY_GAP_MS);
    if (window.hasHeldDrag() && !hasEntered) {
      await carryTo(end);
    }
  } catch (error) {
    await liftButton(window, lastAt, log);
    throw error;
  }
  return end;
}

// Lifts the left button and stops holding drags.
async function liftButton(
  window: DrivenWindow,
  at: { x: number; y: number },
  log: Log,
): Promise<void> {
  window.sendInput({ type: 'mouseUp', ...at, ...DRAG_POINTER, modifiers: [] });
  await tryHoldDrags(window, false, log);
}

// Lifts the left button a `dragAndHold` left held, at `at`, dropping there the
// HTML5 drag it carried; the button lifts even when the drop throws.
export async function release(
  window: DrivenWindow,
  at: { x: number; y: number },
  log: Log,
): Promise<void> {
  try {
    if (window.hasHeldDrag()) {
      await window.sendDrag('drop', at);
    }
  } finally {
    await liftButton(window, at, log);
  }
}

// Drags as `dragAndHold` does and releases the button at the end point.
export async function drag(
  window: DrivenWindow,
  pageDrag: PageDrag,
  log: Log,
): Promise<void> {
  await release(window, await dragAndHold(window, pageDrag, log), log);
}

// The bounding box of the first element `selector` matches, or null when
// none does.
export function boxOf(
  window: DrivenWindow,
  selector: string,
): Promise<Box | null> {
  return window.run(`(() => {
  const node = document.querySelector(${JSON.stringify(selector)});
  if (node === null) return null;
  const { x, y, width, height } = node.getBoundingClientRect();
  return { x, y, width, height };
})()`);
}

// The page's log lines, newest first, as the page holds them.
export function readLog(window: DrivenWindow): Promise<string[]> {
  return window.run(
    `[...document.querySelectorAll('#log li')].map((li) => li.textContent)`,
  );
}

// Whether the page has drawn since its navigation and says it is ready.
export async function isReadyForKeys(window: DrivenWindow): Promise<boolean> {
  return (
    window.hasPaintedSinceNavigation() &&
    (await window.run<boolean>(`document.body.dataset.ready === 'true'`))
  );
}

// The error the page's start failed with, or null while it has not failed.
export function readStartFailure(window: DrivenWindow): Promise<string | null> {
  return window.run(`document.body.dataset.startFailed ?? null`);
}

// The core shell's elements the fit check leaves alone in every script: one that
// clips its own text with an ellipsis, and the side bar's handle, which holds its
// resize prompt past its box.
const CORE_SCROLLS_ITSELF = ['.title-bar-context', '.shell-side-bar-handle'];

// The design primitives' parts that clip their text with an ellipsis or scroll
// their content on purpose, and a split handle, whose resize prompt overflows
// it by design, which the fit check lets clip in every script.
export const PRIMITIVE_CLIPPING_SELECTORS: readonly string[] = [
  '.ui-row-label',
  '.ui-row-detail',
  '.ui-tabs--scroll',
  '.ui-tab-label',
  '.ui-collapsible-summary',
  '.ui-h-scroller-track',
  '.ui-split-handle',
  '.ui-tool-row-input',
  '.ui-tool-row-result',
  '.ui-finding-card-diff',
];

// A script's `scrollsItself` followed by each primitive clipping selector it
// does not already hold.
export function withPrimitiveClipping(
  scrollsItself: readonly string[],
): string[] {
  return [
    ...scrollsItself,
    ...PRIMITIVE_CLIPPING_SELECTORS.filter(
      (selector) => !scrollsItself.includes(selector),
    ),
  ];
}

// A screenshot name: lowercase letters and digits in words joined by `-`.
export const SCREENSHOT_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Lists what the page cuts off on the right: an element whose content is wider
// than its box, or that ends past the window, skipping the elements the
// `scrollsItself` selectors and the core's own match, and everything inside
// them, unless such an element holding text has shrunk to no width.
function cutOffScript(scrollsItself: string[]): string {
  return `(() => {
  const scrollsItself = ${JSON.stringify([...CORE_SCROLLS_ITSELF, ...scrollsItself])};
  const isScroller = (node) => scrollsItself.some((selector) => node.matches(selector));
  const name = (node) => [node.tagName.toLowerCase(), ...node.classList].join('.');
  const problems = [];
  const page = document.documentElement;
  if (page.scrollWidth > innerWidth) {
    problems.push('page is ' + page.scrollWidth + 'px wide');
  }
  for (const node of document.querySelectorAll('#app *')) {
    const right = node.getBoundingClientRect().right;
    const isInScroller = scrollsItself.some(
      (selector) => node.parentElement.closest(selector) !== null,
    );
    if (isInScroller || node.getClientRects().length === 0) {
      continue;
    }
    if (isScroller(node) && node.getBoundingClientRect().width < 1 && node.textContent.trim() !== '') {
      problems.push(name(node) + ' shows its text in 0px');
      continue;
    }
    const isOverfull =
      node.clientWidth > 0 &&
      node.scrollWidth > node.clientWidth + 1 &&
      !isScroller(node);
    if (isOverfull) {
      problems.push(name(node) + ' holds ' + node.scrollWidth + 'px in ' + node.clientWidth + 'px');
    } else if (right > innerWidth + 1) {
      problems.push(name(node) + ' ends at ' + Math.round(right) + 'px');
    }
  }
  return problems;
})()`;
}

// Polls `check` every `POLL_GAP_MS`; true once it holds, false when it has not within
// `timeoutMs`, a check still unanswered at that point included. A check
// unanswered after `CHECK_TIMEOUT_MS`, or rejected with `PageNavigatedError`,
// counts as not holding and the next poll runs; any other rejection rejects
// the wait.
export async function waitFor(
  check: () => Promise<boolean>,
  timeoutMs = STEP_TIMEOUT_MS,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const checkDeadline = Math.min(deadline, Date.now() + CHECK_TIMEOUT_MS);
    if (await holdsBefore(check(), checkDeadline)) {
      return true;
    }
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      return false;
    }
    await wait(Math.min(POLL_GAP_MS, remainingMs));
  }
  return false;
}

// What `check` answers, or false when `deadline` passes first or the check
// rejects with `PageNavigatedError`; a check still running at `deadline` is
// left running.
async function holdsBefore(
  check: Promise<boolean>,
  deadline: number,
): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), deadline - Date.now());
  });
  try {
    return await Promise.race([check, timedOut]);
  } catch (error) {
    if (error instanceof PageNavigatedError) {
      return false;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// The page's log as it stood at one navigation: that navigation's count and
// how many lines the log held.
export interface LogMark {
  readonly navigation: number;
  readonly length: number;
}

// Marks where the page's log stands now, so a later read can tell which lines
// came after. A reload during the read gives the mark the navigation count
// read before it, already stale, and a length of 0, so every line of the
// reloaded log counts as new.
export async function markLog(window: DrivenWindow): Promise<LogMark> {
  const navigation = window.navigationCount();
  try {
    const { length } = await readLog(window);
    return { navigation, length };
  } catch (error) {
    if (error instanceof PageNavigatedError) {
      return { navigation, length: 0 };
    }
    throw error;
  }
}

// The lines of `lines` (the log as read, newest first) logged after `mark`,
// newest first: all of them when the page has navigated since the mark, which
// `navigation` (counted before the read) says, or when the log holds fewer
// lines than the mark did.
function linesSince(
  lines: string[],
  mark: LogMark,
  navigation: number,
): string[] {
  const isReloaded =
    navigation !== mark.navigation || lines.length < mark.length;
  return isReloaded ? lines : lines.slice(0, lines.length - mark.length);
}

// Whether `logged` holds `line`, or a line `line` matches when it is a
// pattern.
function holdsLine(logged: readonly string[], line: string | RegExp): boolean {
  return typeof line === 'string'
    ? logged.includes(line)
    : logged.some((each) => line.test(each));
}

// Waits for any of `lines`, each a line or a pattern one must match, among
// those logged after `mark`, or among all of them once the page has navigated
// since the mark or its log holds fewer lines than the mark's. Resolves to the
// first of `lines`, in the order given, that one read found logged, or to null
// when none was within `timeoutMs`.
export async function waitForAnyNewLogLine(
  window: DrivenWindow,
  lines: readonly (string | RegExp)[],
  mark: LogMark,
  timeoutMs = STEP_TIMEOUT_MS,
): Promise<string | RegExp | null> {
  // Set only to a line found logged, so a check left running past its cap
  // never clears what a later check found.
  let found: string | RegExp | null = null;
  const isLogged = await waitFor(async () => {
    // Counted before the read, so an old log is never taken as all new.
    const navigation = window.navigationCount();
    const logged = linesSince(await readLog(window), mark, navigation);
    const line = lines.find((candidate) => holdsLine(logged, candidate));
    if (line !== undefined) {
      found = line;
    }
    return line !== undefined;
  }, timeoutMs);
  return isLogged ? found : null;
}

// Waits for the line, or a line the pattern matches, among those logged after
// `mark`, as `waitForAnyNewLogLine` does; true once it is logged.
export async function waitForNewLogLine(
  window: DrivenWindow,
  line: string | RegExp,
  mark: LogMark,
  timeoutMs = STEP_TIMEOUT_MS,
): Promise<boolean> {
  return (await waitForAnyNewLogLine(window, [line], mark, timeoutMs)) !== null;
}

// The page-log lines logged after `mark`, oldest first: every line once the
// page has navigated since the mark or its log holds fewer lines than the
// mark's. A reload during the read reads the log once more, the reloaded log
// then counting as all new; a second reload during that read rejects.
export async function linesAfter(
  window: DrivenWindow,
  mark: LogMark,
): Promise<string[]> {
  try {
    return await readLinesSince(window, mark);
  } catch (error) {
    if (error instanceof PageNavigatedError) {
      return readLinesSince(window, mark);
    }
    throw error;
  }
}

// One read of the lines logged after `mark`, oldest first, as `linesAfter`
// gives them.
async function readLinesSince(
  window: DrivenWindow,
  mark: LogMark,
): Promise<string[]> {
  // Counted before the read, so an old log is never taken as all new.
  const navigation = window.navigationCount();
  const lines = await readLog(window);
  return linesSince(lines, mark, navigation).toReversed();
}

function waitForPageWidth(window: DrivenWindow, width: number) {
  return waitFor(
    async () => (await window.run<number>('innerWidth')) === width,
  );
}

// Waits for three of the page's frames, true once they have run and false when
// they have not within the step timeout (a page that stops producing frames).
// A navigation since the wait began ends it with false at the next poll, the
// reloaded page holding no frame count. The fit check waits after a resize,
// and a screenshot before its capture: a change reaches the editors'
// ResizeObserver in the first frame, which asks vim to redraw its cursor in
// the next, and the third starts after that redraw.
export async function waitForRedraw(window: DrivenWindow): Promise<boolean> {
  const navigation = window.navigationCount();
  try {
    await window.run(`{
  window.redrawFrames = 0;
  const frame = () => {
    window.redrawFrames += 1;
    if (window.redrawFrames < 3) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}`);
  } catch (error) {
    if (error instanceof PageNavigatedError) {
      return false;
    }
    throw error;
  }
  let hasNavigated = false;
  const isSettled = await waitFor(async () => {
    if (window.navigationCount() !== navigation) {
      hasNavigated = true;
      return true;
    }
    return (await window.run<number>('window.redrawFrames')) >= 3;
  });
  return isSettled && !hasNavigated;
}

// Sets the window's content width to `width` and waits for the page to report
// that width and then redraw at it, so the next keys reach a page laid out at
// it. False when the page never reports `width`, the window having taken
// another, or produces no frames after it.
export async function resizeContentWidth(
  window: DrivenWindow,
  width: number,
): Promise<boolean> {
  window.setContentWidth(width);
  return (
    (await waitForPageWidth(window, width)) && (await waitForRedraw(window))
  );
}

// Shrinks the window's content to `width`, lists what the page cuts off there
// once the page has redrawn at that width, then restores the content width it
// read and waits for the page to redraw at it, listing a restore that never
// lands, and a page that navigates while its cut-off is listed, as problems
// too. `isCurrent` says whether the caller's run still owns the window: when
// it is false at the call, nothing is resized and the one problem says so;
// once it turns false after the list, the restore is skipped, the run that set
// the width having been replaced by one that sets its own. Chromium reports
// media query changes in the frame before its animation-frame callbacks, so
// the redraw wait holds the next step's keys until the page's `change`
// listeners have seen each width.
export async function cutOffAtWidth(
  window: DrivenWindow,
  width: number,
  scrollsItself: string[],
  isCurrent: () => boolean = () => true,
): Promise<string[]> {
  if (!isCurrent()) {
    return [`the run stood down before narrowing to ${width}px`];
  }
  const oldWidth = window.contentSize().width;
  window.setContentWidth(width);
  const narrowWidth = window.contentSize().width;
  const hasNarrowed = await waitForPageWidth(window, narrowWidth);
  const hasRedrawn = hasNarrowed && (await waitForRedraw(window));
  let problems: string[];
  if (!hasNarrowed) {
    problems = [`the page never narrowed to ${narrowWidth}px`];
  } else if (!hasRedrawn) {
    problems = [
      `the page produced no frames after narrowing to ${narrowWidth}px`,
    ];
  } else {
    problems = await listCutOff(window, scrollsItself, narrowWidth);
  }
  if (!isCurrent()) {
    return problems;
  }
  window.setContentWidth(oldWidth);
  const restoredWidth = window.contentSize().width;
  const hasRestored = await waitForPageWidth(window, restoredWidth);
  const hasRedrawnRestored = hasRestored && (await waitForRedraw(window));
  if (!hasRestored) {
    problems.push(`the page never widened back to ${restoredWidth}px`);
  } else if (!hasRedrawnRestored) {
    problems.push(
      `the page produced no frames after widening back to ${restoredWidth}px`,
    );
  }
  return problems;
}

// What the page cuts off, as `cutOffScript` lists it, or one problem saying
// the page navigated while the list was read at `narrowWidth`.
async function listCutOff(
  window: DrivenWindow,
  scrollsItself: string[],
  narrowWidth: number,
): Promise<string[]> {
  try {
    return await window.run<string[]>(cutOffScript(scrollsItself));
  } catch (error) {
    if (error instanceof PageNavigatedError) {
      return [
        `the page navigated while listing what it cuts off at ${narrowWidth}px`,
      ];
    }
    throw error;
  }
}

// A PNG of the window, or of `box` in it, once the page has redrawn; a string
// says why there is none.
export async function capturePng(
  window: DrivenWindow,
  box?: Box,
): Promise<Uint8Array | string> {
  if (!(await waitForRedraw(window))) {
    return 'the page produced no frames';
  }
  try {
    return (await window.capture(box)) ?? 'the capture came back empty';
  } catch (error) {
    return errorText(error);
  }
}
