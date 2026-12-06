import type { Disposable } from '../../../contracts/disposable';
import type {
  SelfTestGroup,
  SelfTestScript,
  SelfTestStep,
} from '../../../contracts/plugin';
import type { FactoryState } from '../contract';
import { factoryFixtureState } from './selftest-fixture';

export interface FactorySelfTestDeps {
  // Publishes `state` as `factory.state` in place of main's own until the
  // returned hold's dispose.
  holdSample(state: FactoryState): Disposable;
}

// The sample week: Retro weekly (two cards, then a notice), Harness watch
// (one card), Decisions review (two Memory Review cards), Agent-retro review
// (NGP) and Factory review. The page keeps the
// overview's cursor across runs, so the open group moves it to Retro weekly
// with `g g` before stepping from it.
function factoryGroups(): SelfTestGroup[] {
  const open: SelfTestStep[] = [
    {
      keys: [' ', 'k', 'f'],
      expect: '[factory] shown',
      checksFit: true,
      screenshot: 'overview',
    },
    {
      keys: ['g', 'g'],
      expect: '[page] gg ran factory.top',
      why: "A re-run starts where the last run left the overview's cursor, so the walk starts from the top.",
    },
    {
      keys: ['<A-S-o>'],
      expect: '[sessions] session keys ignored: Sessions mode is hidden',
      why: 'A session key pressed in Factory leaves Factory shown instead of jumping to Sessions.',
    },
    { keys: ['j'], expect: '[factory] selected Harness watch' },
    { keys: ['G'], expect: '[factory] selected Factory review' },
    { keys: ['g', 'g'], expect: '[factory] selected Retro weekly' },
    {
      keys: ['R'],
      expect: '[factory] refresh ignored: sample held',
      why: "R reaches main's refresh, which leaves the held sample in place.",
    },
    {
      keys: ['o'],
      expect: '[factory] no report for retro',
      why: 'The retro writes no dated report, so o has nothing to open.',
    },
  ];
  const walk: SelfTestStep[] = [
    { keys: ['Enter'], expect: '[factory] walk Retro weekly 1 of 3' },
    {
      keys: ['a'],
      expect: '[factory] decided plan-reader-renames approve',
      alsoExpect: [
        /^\[factory\] finding 2 of 3 The notes log carries agent traffic only$/,
      ],
      screenshot: 'walk',
      why: "Deciding opens the next undecided finding; the screenshot shows its findings card: the Performance table and the last apply's failure.",
    },
    {
      keys: ['<C-h>'],
      expect:
        '[factory] finding 1 of 3 Plan reader: list every name a rename touches',
    },
    {
      keys: ['a'],
      expect: '[factory] undecided plan-reader-renames',
      why: 'The decision the finding holds, pressed again, clears it.',
    },
    { keys: ['a'], expect: '[factory] decided plan-reader-renames approve' },
    { keys: ['l'], expect: '[factory] card focused' },
    { keys: ['h'], expect: '[factory] list focused' },
    {
      keys: ['i', ...'not now', 'Enter'],
      expect: '[factory] reason saved notes-agent-only',
      why: "The reason box takes the letters, so none reaches the walk's keys.",
    },
    {
      keys: ['x'],
      expect: '[factory] decided notes-agent-only reject',
      alsoExpect: [
        /^\[factory\] finding 3 of 3 Retro and debug point to AGENTS\.md § Tools$/,
      ],
    },
    {
      keys: ['a'],
      expect: '[factory] approve ignored: retro-tools-pointer is a notice',
      screenshot: 'notice',
      why: 'A notice is already applied, so it takes keep or revert, never approve.',
    },
  ];
  const notice: SelfTestStep[] = [
    {
      keys: ['<C-l>'],
      expect: '[factory] decided retro-tools-pointer keep',
      alsoExpect: [/^\[factory\] summary Retro weekly$/],
      screenshot: 'summary',
      why: 'Passing an undecided notice records keep, and the last finding leads to the summary.',
    },
    {
      keys: ['<C-h>'],
      expect:
        '[factory] finding 3 of 3 Retro and debug point to AGENTS.md § Tools',
    },
    {
      keys: ['x'],
      expect: '[factory] decided retro-tools-pointer revert',
      alsoExpect: [/^\[factory\] summary Retro weekly$/],
      why: 'Reject on a notice reverts it.',
    },
  ];
  const nextTask: SelfTestStep[] = [
    {
      keys: ['Enter'],
      expect: '[factory] walk Harness watch 1 of 1',
      why: "Enter on the summary opens the next task with a card to decide, by main's toDecide.",
    },
    {
      keys: ['w'],
      expect: '[factory] decided escape-hidden-chars keep',
      alsoExpect: [/^\[factory\] summary Harness watch$/],
    },
    {
      keys: ['Enter'],
      expect: '[factory] walk Decisions review 1 of 2',
      screenshot: 'memory-review',
      why: 'A finding with a Memory Review draws the Memory Review card, with Keep, Discard and Later.',
    },
  ];
  const memoryReview: SelfTestStep[] = [
    {
      keys: ['r'],
      expect: '[factory] replace ignored: managers-d13 has no proposed wording',
      why: 'Replace needs proposed wording, which this card has none of.',
    },
    {
      keys: ['x'],
      expect: '[factory] decided managers-d13 rule_discard',
      alsoExpect: [
        /^\[factory\] finding 2 of 2 Manager handoff carries the board$/,
      ],
      screenshot: 'memory-review-replace',
      why: 'x on a Memory Review card discards the rule; the next card has proposed wording, so it draws Replace.',
    },
    {
      keys: ['r'],
      expect: '[factory] decided managers-d14 rule_replace',
      alsoExpect: [/^\[factory\] summary Decisions review$/],
    },
    {
      keys: ['Enter'],
      expect: '[factory] no next task',
      why: 'No task after Decisions review has a card to decide.',
    },
  ];
  const apply: SelfTestStep[] = [
    {
      keys: ['<D-Enter>'],
      expect: '[factory] confirm 6 decisions',
      screenshot: 'confirm',
    },
    { keys: ['n'], expect: '[factory] summary Decisions review' },
    { keys: ['<D-Enter>'], expect: '[factory] confirm 6 decisions' },
    {
      keys: ['y'],
      expect: '[factory] apply running',
      alsoExpect: [/^\[factory\] apply done 6 of 6$/],
      screenshot: 'done',
      why: "The held sample's apply runs every step and finishes on the next tick, writing no file and starting no session.",
    },
    {
      keys: ['g', 's'],
      expect: '[factory] no apply session',
      why: "The sample's apply has no session to open.",
    },
    { keys: ['Escape'], expect: '[factory] overview' },
  ];
  return [
    {
      name: 'open',
      why: "Space k f shows the sample week's overview, whose keys move the cursor, run main's refresh and open the report.",
      steps: open,
    },
    {
      name: 'walk',
      why: "Enter walks Retro weekly's findings one at a time: a, x and i decide them and save a reason, and h and l move the focus.",
      steps: walk,
    },
    {
      name: 'notice',
      why: 'Passing the notice keeps it, and x on it reverts it.',
      steps: notice,
    },
    {
      name: 'next task',
      why: 'Enter on the summary walks the next task with cards to decide, until none is left.',
      steps: nextTask,
    },
    {
      name: 'memory review',
      why: 'On a Memory Review card, r replaces only with proposed wording, x discards and r replaces.',
      steps: memoryReview,
    },
    {
      name: 'apply',
      why: 'Cmd+Enter confirms the six decisions, n backs out, y applies them on the held sample, and Esc leaves the done sheet.',
      steps: apply,
    },
  ];
}

// Each run holds a fresh sample week, the last run's hold released first, so
// main's report runs, watches and surfacing publish nothing while the script
// runs. The result lists nothing: the sample is built in memory.
export function factorySelfTestScript(
  deps: FactorySelfTestDeps,
): SelfTestScript {
  let hold: Disposable | null = null;
  return {
    pageBinds: [],
    settings: {},
    // The overview's task cell and result text and the mini-list title clip
    // their text in their own box.
    scrollsItself: [
      '.factory-table',
      '.factory-task-cell',
      '.factory-result-text',
      '.factory-finding-title',
    ],
    open() {
      hold?.dispose();
      hold = deps.holdSample(factoryFixtureState());
      return {
        shownLine: '[factory] state ready 5 tasks',
        result: Promise.resolve([]),
      };
    },
    groups: factoryGroups(),
    problems: (result) => result as string[],
  };
}
