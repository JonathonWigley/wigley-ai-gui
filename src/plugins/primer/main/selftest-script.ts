import { HOST_DEADLINE_FIELD } from '../../../contracts/agent-forms';
import type { SelfTestScript, SelfTestStep } from '../../../contracts/plugin';
import type {
  ConnectedSession,
  SessionsMainExports,
  ToolResult,
} from '../../sessions/contract';
import type { PrimerItem, PrimerPayload } from '../contract';
import { openFixturePrimer, SAMPLE_PRIMER_ARGS } from './fixtures';

// The sample primer under its self-test name; the run number in the summary
// changes its fingerprint, so a later run does not pre-fill from this one.
function selfTestPrimer(run: number) {
  return {
    ...SAMPLE_PRIMER_ARGS,
    feature: {
      ...SAMPLE_PRIMER_ARGS.feature,
      name: 'Self-test primer',
      summary: `Self-test run ${run}.`,
    },
  };
}

// From the Feature row in the tasks column: task 1 needs no; task 2 is
// selected, and from the items column it needs yes and its second item is left
// out; back in the tasks column task 3 is unclear. On task 2's second item
// card, the item is toggled back and forth and its comment box reached; ⌃H
// steps the items column; `a` adds `Polish` on the task card, `C` reaches the
// task's comment, and ⌃H then steps the tasks column to task 1 before focus
// returns to the items and the tasks column.
const PRIMER_STEPS: SelfTestStep[] = [
  {
    keys: ['j'],
    expect: '[page] j ran primer.nextRow',
    checksFit: true,
    screenshot: 'tasks',
  },
  { keys: ['n'], expect: '[page] n ran primer.needNo' },
  { keys: ['j'], expect: '[primer] selected task 2' },
  {
    keys: ['<A-l>'],
    expect: '[page] <A-l> ran panes.focusRight',
    checksFit: true,
    screenshot: 'items',
  },
  {
    keys: ['y'],
    expect: '[primer] need yes on task 2',
    why: "A need key in the items column sets its task's need.",
  },
  { keys: ['j'], expect: '[primer] selected item 2 on task 2' },
  { keys: ['x'], expect: '[primer] left out item 2 on task 2' },
  { keys: ['<A-h>'], expect: '[page] <A-h> ran panes.focusLeft' },
  { keys: ['j'], expect: '[primer] selected task 3' },
  { keys: ['u'], expect: '[page] u ran primer.needUnclear' },
  {
    keys: ['k'],
    expect: '[primer] selected task 2',
    why: 'Selecting a task selects its first item.',
  },
  { keys: ['<A-l>'], expect: '[page] <A-l> ran panes.focusRight' },
  { keys: ['j'], expect: '[primer] selected item 2 on task 2' },
  {
    keys: ['<A-l>'],
    expect: '[page] <A-l> ran panes.focusRight',
    checksFit: true,
    screenshot: 'item-card',
  },
  { keys: ['x'], expect: '[primer] included item 2 on task 2' },
  { keys: ['x'], expect: '[primer] left out item 2 on task 2' },
  { keys: ['c'], expect: '[primer] focused comment on item 2 of task 2' },
  { keys: ['Escape', 'Escape'], expect: '[primer] left the box' },
  {
    keys: ['<C-h>'],
    expect: '[primer] selected item 1 on task 2',
    why: 'The card steps the column it came from.',
  },
  {
    keys: ['j'],
    expect: '[primer] selected item 2 on task 2',
    why: 'j on the card steps the column it came from, as Ctrl+l does.',
  },
  { keys: ['k'], expect: '[primer] selected item 1 on task 2' },
  { keys: ['G'], expect: '[primer] selected item 2 on task 2' },
  { keys: ['g', 'g'], expect: '[primer] selected item 1 on task 2' },
  {
    keys: ['a', 'P', 'o', 'l', 'i', 's', 'h', 'Escape', 'Escape'],
    expect: '[primer] added item 3 on task 2',
    why: "a on an item card shows its task's card and focuses the add-item box; leaving the box adds the item.",
  },
  { keys: ['C'], expect: '[primer] focused comment on task 2' },
  {
    keys: ['<S-Tab>', '<Tab>'],
    expect: '[primer] focused comment on task 2',
    why: 'Shift+Tab, in INSERT, moves to the box before the task comment, and Tab moves back.',
  },
  { keys: ['Escape', 'Escape'], expect: '[primer] left the box' },
  {
    keys: ['<C-h>'],
    expect: '[primer] selected task 1',
    checksFit: true,
    screenshot: 'task-card',
    why: 'The task card steps the tasks column.',
  },
  { keys: ['<A-h>'], expect: '[page] <A-h> ran panes.focusLeft' },
  { keys: ['<A-h>'], expect: '[page] <A-h> ran panes.focusLeft' },
];

// From task 1 in the tasks column: Polish's item card on task 2 edits its
// text to Polished; a second added item is emptied in its text box and leaving
// the box removes it; focus returns to the tasks column.
const ITEM_TEXT_STEPS: SelfTestStep[] = [
  { keys: ['j'], expect: '[primer] selected task 2' },
  { keys: ['<A-l>'], expect: '[page] <A-l> ran panes.focusRight' },
  { keys: ['G'], expect: '[primer] selected item 3 on task 2' },
  { keys: ['<A-l>'], expect: '[page] <A-l> ran panes.focusRight' },
  {
    keys: ['i'],
    expect: '[primer] focused text of item 3 of task 2',
    checksFit: true,
    screenshot: 'added-item-card',
    why: "i on an added item's card focuses its text box.",
  },
  { keys: ['e', 'd', 'Escape', 'Escape'], expect: '[primer] left the box' },
  {
    keys: ['a', 'Z', 'Escape', 'Escape'],
    expect: '[primer] added item 4 on task 2',
  },
  { keys: ['<A-h>'], expect: '[page] <A-h> ran panes.focusLeft' },
  { keys: ['<A-l>'], expect: '[page] <A-l> ran panes.focusRight' },
  { keys: ['G'], expect: '[primer] selected item 4 on task 2' },
  { keys: ['<A-l>'], expect: '[page] <A-l> ran panes.focusRight' },
  { keys: ['i'], expect: '[primer] focused text of item 4 of task 2' },
  {
    keys: ['Backspace', 'Escape', 'Escape'],
    expect: '[primer] removed blank item 4 on task 2',
    why: "Leaving an added item's emptied text box removes the item.",
  },
  { keys: ['<A-h>'], expect: '[page] <A-h> ran panes.focusLeft' },
  { keys: ['<A-h>'], expect: '[page] <A-h> ran panes.focusLeft' },
];

// An extra task added from the tasks column and removed again, so the
// submitted payload holds only the sent tasks.
const EXTRA_TASK_STEPS: SelfTestStep[] = [
  {
    keys: ['A'],
    expect: '[primer] added extra task extra-1',
    checksFit: true,
  },
  { keys: ['Escape', 'Escape'], expect: '[primer] left the box' },
  { keys: ['<A-h>'], expect: '[page] <A-h> ran panes.focusLeft' },
  { keys: ['<A-h>'], expect: '[page] <A-h> ran panes.focusLeft' },
  { keys: ['D'], expect: '[primer] removed extra task extra-1' },
];

// The review opens, its cursor moves and Enter jumps to its task, it opens
// again, closes and opens again; the cancel prompt opens from the review's
// cancel key and is dismissed; the review submits, which closes the session's
// row.
const REVIEW_STEPS: SelfTestStep[] = [
  {
    keys: [' ', ' '],
    expect: '[primer] review opened',
    checksFit: true,
    screenshot: 'review',
  },
  {
    keys: ['j'],
    expect: '[page] j ran primer.reviewNext',
    checksFit: true,
    screenshot: 'review-cursor',
  },
  { keys: ['G'], expect: '[page] G ran primer.reviewBottom' },
  { keys: ['g', 'g'], expect: '[page] gg ran primer.reviewTop' },
  {
    keys: ['Enter'],
    expect: '[primer] review closed',
    why: "Enter jumps to the cursor's task in the tasks column.",
  },
  { keys: [' ', ' '], expect: '[primer] review opened' },
  { keys: ['Escape'], expect: '[primer] review closed' },
  { keys: [' ', ' '], expect: '[primer] review opened' },
  { keys: ['C'], expect: '[page] C ran primer.askCancel', checksFit: true },
  { keys: ['n'], expect: '[page] n ran primer.dismissConfirm' },
  { keys: ['<D-Enter>'], expect: '[primer] submitted' },
];

// The sample primer opens in a session of its own and its row is selected;
// the tasks and items columns, a task card and the review draw through the
// default layout; the sample is cancelled, which closes its session.
const PREVIEW_STEPS: SelfTestStep[] = [
  {
    keys: [' ', 'z', 'l', 'p'],
    expect: '[sessions] activated Primer preview',
    checksFit: true,
    screenshot: 'preview',
  },
  {
    keys: ['j'],
    expect: '[page] j ran primer.nextRow',
    checksFit: true,
    screenshot: 'preview-task-card',
    why: 'The task card shows while the tasks column has focus.',
  },
  {
    keys: [' ', ' '],
    expect: '[primer] review opened',
    screenshot: 'preview-review',
  },
  { keys: ['C'], expect: '[page] C ran primer.askCancel' },
  { keys: ['y'], expect: '[primer] cancelled' },
];

const EXPECTED_NEEDS = ['no', 'yes', 'unclear', 'yes'];

const EXPECTED_SCREEN_ITEMS: PrimerItem[] = [
  { text: 'Draw the screen', include: true, comment: '', added: false },
  { text: 'Wire its buttons', include: false, comment: '', added: false },
  { text: 'Polished', include: true, comment: '', added: true },
];

// The primer the script opened and the run that opened it.
interface PrimerSelfTestResult {
  run: number;
  result: ToolResult;
}

function payloadProblems(payload: PrimerPayload, run: number): string[] {
  const entries = payload.entries ?? [];
  const needs = entries.map((entry) => entry.need);
  const screenItems = entries.find((entry) => entry.id === '2')?.items;
  const summary = payload.feature?.summary;
  const checks: [boolean, string][] = [
    [payload.outcome === 'submitted', `outcome ${payload.outcome}`],
    [
      payload.summary === '4 entries: 2 yes, 1 unclear, 1 no; 0 comments.',
      `summary ${JSON.stringify(payload.summary)}`,
    ],
    [
      JSON.stringify(needs) === JSON.stringify(EXPECTED_NEEDS),
      `needs ${JSON.stringify(needs)}`,
    ],
    [
      JSON.stringify(screenItems) === JSON.stringify(EXPECTED_SCREEN_ITEMS),
      `entry 2 items ${JSON.stringify(screenItems)}`,
    ],
    [
      summary === `Self-test run ${run}.`,
      `feature summary ${JSON.stringify(summary)}`,
    ],
  ];
  return checks.filter(([passed]) => !passed).map(([, problem]) => problem);
}

// Each run ends the session the run before connected, connects
// `primer-selftest-<run>` in project `primer-selftest`, activates its row so
// the steps start in its Primer popup whatever session the earlier scripts
// left selected, and opens the self-test primer there; the script checks the
// payload that call returns once the steps submit it.
export function primerSelfTestScript(
  sessions: Pick<SessionsMainExports, 'connect' | 'activate'>,
): SelfTestScript {
  let connected: ConnectedSession | null = null;
  return {
    pageBinds: [],
    settings: {},
    scrollsItself: [],
    open(run) {
      connected?.end();
      const session = sessions.connect({
        sessionId: `primer-selftest-${run}`,
        projectDir: 'primer-selftest',
        harness: 'claude',
        rowId: null,
        host: { [HOST_DEADLINE_FIELD]: 120 },
      });
      connected = session;
      sessions.activate(session.session.id);
      const result: Promise<PrimerSelfTestResult> = openFixturePrimer(
        session,
        selfTestPrimer(run),
      ).then((outcome) => ({ run, result: outcome }));
      return {
        shownLine: '[primer] form shown: primer-selftest · Self-test primer',
        result,
      };
    },
    groups: [
      {
        name: 'primer',
        why: "The Primer popup's tasks column selects a task and its items column lists that task's items; needs are set and items toggled from both columns and the item card, ⌃H on the card steps the column it came from, ⌥H and ⌥L move focus between the columns and the card, and the task's boxes are reached from an item card; the agent gets every change back once the review submits.",
        steps: PRIMER_STEPS,
      },
      {
        name: 'item text',
        why: "i on an item card the user added focuses the item's text box, and the edit reaches the agent; leaving an emptied text box removes the item.",
        steps: ITEM_TEXT_STEPS,
      },
      {
        name: 'extra task',
        why: 'A in the tasks column adds an extra task and focuses its name box; D in the tasks column removes it.',
        steps: EXTRA_TASK_STEPS,
      },
      {
        name: 'review and cancel',
        why: "j, G and gg move the review's cursor and Enter jumps to its task. Esc closes the review; C in the review opens the cancel prompt for the primer, and n keeps it; ⌘↩ sends the primer with no prompt.",
        steps: REVIEW_STEPS,
      },
      {
        name: 'layout preview',
        why: 'Space z l p opens the sample primer in a session of its own with no agent and selects its row; cancelling it closes that session.',
        steps: PREVIEW_STEPS,
      },
    ],
    problems: (result) => {
      const { run, result: toolResult } = result as PrimerSelfTestResult;
      if (toolResult.isError) {
        return [`open_primer failed: ${toolResult.content[0]?.text}`];
      }
      return payloadProblems(
        toolResult.structuredContent as unknown as PrimerPayload,
        run,
      );
    },
  };
}
