import type { SelfTestScript, SelfTestStep } from '../../../contracts/plugin';
import {
  DRIVE_SESSION_DEFAULTS,
  type OwnedSession,
  type SessionsMainExports,
} from '../contract';

// The project dirs of the three fixture sessions, in open order; each row's
// label is its dir's name. The page's self-test section (`selftest-nesting.ts`)
// claims nest-parent and nest-child and nests nest-child under nest-parent;
// nest-other, opened last, sits in Recent as its first group.
const PROJECT_DIRS = ['nest-parent', 'nest-child', 'nest-other'] as const;

// The list takes the keys on nest-parent, the first row of the top section,
// whose prompt draws the `za` anchor; `za` on nest-child folds nest-parent and
// moves the cursor to it, the cursor then skips its folded row, and a second
// `za` unfolds it.
const NESTING_STEPS: SelfTestStep[] = [
  {
    keys: ['<A-h>'],
    expect: '[sessions] list focused on nest-parent',
    screenshot: 'nested-rows',
  },
  { keys: ['j'], expect: '[sessions] list cursor on nest-child' },
  {
    keys: ['z', 'a'],
    expect: '[sessions] folded nest-parent',
    alsoExpect: [/\[sessions\] list cursor on nest-parent/],
    screenshot: 'nested-folded',
    why: 'za on a child folds its parent and moves the cursor to it.',
  },
  {
    keys: ['j'],
    expect: '[sessions] list cursor on nest-other',
    why: "The cursor skips a folded parent's rows.",
  },
  { keys: ['k'], expect: '[sessions] list cursor on nest-parent' },
  { keys: ['z', 'a'], expect: '[sessions] unfolded nest-parent' },
  { keys: ['j'], expect: '[sessions] list cursor on nest-child' },
  { keys: ['Escape'], expect: '[sessions] list left' },
];

// Each run ends the sessions the run before opened and opens three in project
// dirs `nest-parent`, `nest-child` and `nest-other`, unselected, in that
// order, then activates nest-parent's row. It ends them once its steps ran.
export function sessionsNestingSelfTestScript(
  sessions: Pick<SessionsMainExports, 'open' | 'activate'>,
): SelfTestScript {
  let opened: OwnedSession[] = [];
  const endOpened = () => {
    for (const session of opened) {
      session.end();
    }
    opened = [];
  };
  return {
    pageBinds: [],
    settings: {},
    scrollsItself: [],
    open(run) {
      endOpened();
      opened = PROJECT_DIRS.map((projectDir) =>
        sessions.open(
          {
            sessionId: `${projectDir}-${run}`,
            projectDir,
            harness: DRIVE_SESSION_DEFAULTS.harness,
            rowId: null,
          },
          { select: false },
        ),
      );
      sessions.activate(opened[0].session.id);
      return {
        shownLine: '[sessions] activated nest-parent',
        result: Promise.resolve(null),
      };
    },
    groups: [
      {
        name: 'nesting',
        why: "A top section nests a claimed row under its parent; za folds and unfolds it, and the list cursor skips a folded parent's rows.",
        steps: NESTING_STEPS,
      },
    ],
    problems: () => {
      endOpened();
      return [];
    },
  };
}
