import { describe, expect, it } from 'vitest';
import type { ManagersState } from '../contract';
import {
  createTakeOver,
  type TakeOverArg,
  type TakeOverDeps,
  takeoverPrompt,
} from './take-over';

// Manager `m1` (switch on, rules `R`) with worker `w1`; the caller, manager `m2`, with worker `w3`.
const STATE: ManagersState = {
  managers: {
    m1: { answersForms: true, workerRules: 'R' },
    m2: { answersForms: false, workerRules: '' },
  },
  workers: { w1: 'm1', w3: 'm2' },
  ended: {},
};

// `STATE` once `m2` took over `m1`.
const MOVED: ManagersState = {
  managers: {
    m1: { answersForms: true, workerRules: 'R' },
    m2: { answersForms: true, workerRules: 'R' },
  },
  workers: { w1: 'm2', w3: 'm2' },
  ended: {},
};

// Two managers with no worker and the same switch and rules.
const NOTHING_TO_MOVE: ManagersState = {
  managers: {
    m1: { answersForms: false, workerRules: '' },
    m2: { answersForms: false, workerRules: '' },
  },
  workers: {},
  ended: {},
};

// The caller `m2` with worker `w3`, manager `w4`, and the ended manager `e` (switch on, rules `R`) whose former
// workers are `w1` (open and free), `w4`, `w3` and `gone` (closed).
const WITH_ENDED: ManagersState = {
  managers: {
    m2: { answersForms: false, workerRules: '' },
    w4: { answersForms: false, workerRules: '' },
  },
  workers: { w3: 'm2' },
  ended: {
    e: {
      title: 'Old Harness',
      hostSessionId: 'host-e',
      profile: 'work',
      answersForms: true,
      workerRules: 'R',
      workers: ['w1', 'w4', 'w3', 'gone'],
      endedAt: '2026-12-01T09:00:00.000Z',
    },
  },
};

// `WITH_ENDED` once `m2` took over `e`.
const ENDED_TAKEN: ManagersState = {
  managers: {
    m2: { answersForms: true, workerRules: 'R' },
    w4: { answersForms: false, workerRules: '' },
  },
  workers: { w3: 'm2', w1: 'm2' },
  ended: {},
};

const TITLES: Record<string, string> = {
  m1: 'Work Harness',
  m2: 'New manager',
  w1: 'Fix login',
  p: 'Plain',
  d1: 'Demo boss',
};

const RUN = {
  arg: { from: 'm1', title: '' },
  callerSessionId: 'm2',
};

// The reply line of `m2` taking over `m1`, as `moved` and `title` say.
function replyLine(moved: string, title: string): string {
  return `Took over from "Work Harness" (row m1): moved ${moved}, copied worker rules and the answers switch, closed row m1, this row is now "${title}".`;
}

// Fakes for every dep, each recording its call in `calls` in call order: `d1` is a demo row; `gone` is the one row
// not open; `commit` sets the state; the step runs at once; `close` rejects with `closeFails`; `setTitle` throws
// `gone` for `throws`, changes no title for `ignored`, else sets the title `titleOf` reads, normalized as sessions
// stores it.
function setUp(
  options: {
    state?: ManagersState;
    closeFails?: Error;
    setTitle?: 'throws' | 'ignored';
  } = {},
) {
  let state = options.state ?? STATE;
  const titles = new Map(Object.entries(TITLES));
  const calls: unknown[][] = [];
  const lines: string[] = [];
  const deps: TakeOverDeps = {
    state: () => state,
    isDemoRow: (rowId) => rowId === 'd1',
    isOpenRow: (rowId) => rowId !== 'gone',
    titleOf: (rowId) => titles.get(rowId) ?? rowId,
    commit: (next) => {
      calls.push(['commit', next]);
      state = next;
    },
    markTakenOver: (rowId) => {
      calls.push(['mark', rowId]);
    },
    runStep: (step) => step(),
    chat: {
      close: async (sessionId, reason) => {
        calls.push(['close', sessionId, reason]);
        if (options.closeFails !== undefined) {
          throw options.closeFails;
        }
      },
    },
    sessions: {
      setTitle: (sessionId, source, title) => {
        calls.push(['setTitle', sessionId, source, title]);
        if (options.setTitle === 'throws') {
          throw new Error('gone');
        }
        if (options.setTitle !== 'ignored' && title !== null) {
          titles.set(sessionId, title.replace(/\s+/g, ' ').trim());
        }
      },
    },
    linkNotes: {
      changed: (before, after, quietRowId) => {
        calls.push(['notes', before, after, quietRowId]);
      },
    },
    log: (line) => lines.push(line),
  };
  return { calls, lines, takeOver: createTakeOver(deps) };
}

function kinds(calls: unknown[][]): unknown[] {
  return calls.map(([kind]) => kind);
}

describe('takeOver', () => {
  // Breaks if the close runs before the links move or unmarked, the title changes before the close, the notes go out
  // before the title, or the reply line is not logged.
  it('takeOver_RunsInOrder', async () => {
    const { calls, lines, takeOver } = setUp();

    await takeOver(RUN);

    expect({ calls, reply: lines.at(-1) }).toEqual({
      calls: [
        ['commit', MOVED],
        ['mark', 'm1'],
        ['close', 'm1', 'user'],
        ['setTitle', 'm2', 'user', 'Work Harness'],
        ['notes', STATE, MOVED, null],
      ],
      reply: replyLine('1 worker (w1)', 'Work Harness'),
    });
  });

  // Breaks if a given title is dropped for `from`'s, or a padded one is refused because sessions stored it normalized.
  it.each<{ given: string; title: string; shown: string }>([
    {
      given: 'a plain title',
      title: 'Personal Harness',
      shown: 'Personal Harness',
    },
    {
      given: 'a padded title',
      title: '  Personal   Harness ',
      shown: 'Personal Harness',
    },
  ])('takeOver_NewTitle_SetsIt: $given', async ({ title, shown }) => {
    const { calls, lines, takeOver } = setUp();

    await takeOver({ ...RUN, arg: { from: 'm1', title } });

    expect({
      setTitle: calls.filter(([kind]) => kind === 'setTitle'),
      reply: lines.at(-1),
    }).toEqual({
      setTitle: [['setTitle', 'm2', 'user', title]],
      reply: replyLine('1 worker (w1)', shown),
    });
  });

  // Breaks if a guard is dropped, checked out of order, or changes anything before it refuses.
  it.each<{
    given: string;
    arg: TakeOverArg;
    callerSessionId?: string;
    error: string;
  }>([
    {
      given: 'no caller',
      arg: RUN.arg,
      error: "managers.takeOver: run it from a manager's session",
    },
    {
      given: 'a demo caller',
      arg: RUN.arg,
      callerSessionId: 'd1',
      error: 'managers.takeOver: "Demo boss" is a demo session',
    },
    {
      given: 'a demo from',
      arg: { from: 'd1', title: '' },
      callerSessionId: 'm2',
      error: 'managers.takeOver: "Demo boss" is a demo session',
    },
    {
      given: 'a caller that is no manager',
      arg: RUN.arg,
      callerSessionId: 'p',
      error: 'managers.takeOver: this session is not a manager',
    },
    {
      given: 'from the caller itself',
      arg: { from: 'm2', title: '' },
      callerSessionId: 'm2',
      error: 'managers.takeOver: a manager cannot take over from itself',
    },
    {
      given: 'a from that is neither a manager nor ended',
      arg: { from: 'w1', title: '' },
      callerSessionId: 'm2',
      error: 'managers.takeOver: "Fix login" is not a manager',
    },
    {
      given: 'a title of spaces',
      arg: { from: 'm1', title: '   ' },
      callerSessionId: 'm2',
      error: 'managers.takeOver: the title is empty',
    },
  ])('takeOver_Refused: $given', async ({ arg, callerSessionId, error }) => {
    const { calls, lines, takeOver } = setUp();

    await expect(takeOver({ arg, callerSessionId })).rejects.toThrow(error);

    expect({ calls, lines }).toEqual({ calls: [], lines: [error] });
  });

  // Breaks if a failed close skips the moved workers' notes, still sets the title, or resolves.
  it('takeOver_CloseFails_NotesWorkersAndRejects', async () => {
    const { calls, lines, takeOver } = setUp({ closeFails: new Error('gone') });
    const error = 'managers.takeOver: closing row m1 failed: gone';

    await expect(takeOver(RUN)).rejects.toThrow(error);

    expect({ calls: kinds(calls), lines }).toEqual({
      calls: ['commit', 'mark', 'close', 'notes'],
      lines: [error],
    });
  });

  // Breaks if a title that did not take skips the notes, logs the reply line, or resolves.
  it.each<{ given: string; setTitle: 'throws' | 'ignored'; error: string }>([
    {
      given: 'setTitle throws',
      setTitle: 'throws',
      error:
        'managers.takeOver: setting the title of row m2 to "Work Harness" failed: gone',
    },
    {
      given: 'setTitle leaves the title unchanged',
      setTitle: 'ignored',
      error:
        'managers.takeOver: setting the title of row m2 to "Work Harness" failed: title unchanged',
    },
  ])(
    'takeOver_TitleNotSet_NotesWorkersAndRejects: $given',
    async ({ setTitle, error }) => {
      const { calls, lines, takeOver } = setUp({ setTitle });

      await expect(takeOver(RUN)).rejects.toThrow(error);

      expect({ calls: kinds(calls), lines }).toEqual({
        calls: ['commit', 'mark', 'close', 'setTitle', 'notes'],
        lines: [error],
      });
    },
  );

  // Breaks if a takeover with nothing to move skips the close or the title, or commits and notes a change it has not.
  it('takeOver_NothingToMove_StillClosesAndRetitles', async () => {
    const { calls, lines, takeOver } = setUp({ state: NOTHING_TO_MOVE });

    await takeOver(RUN);

    expect({ calls, reply: lines.at(-1) }).toEqual({
      calls: [
        ['mark', 'm1'],
        ['close', 'm1', 'user'],
        ['setTitle', 'm2', 'user', 'Work Harness'],
      ],
      reply: replyLine('0 workers', 'Work Harness'),
    });
  });

  // Breaks if an ended `from` closes or marks a row, skips its title, re-links a closed row, a manager or a linked
  // row, or the reply leaves out a skip or its reason.
  it('takeOver_EndedFrom_RelinksAndTakesItsTitle', async () => {
    const { calls, lines, takeOver } = setUp({ state: WITH_ENDED });

    await takeOver({ arg: { from: 'e', title: '' }, callerSessionId: 'm2' });

    expect({ calls, reply: lines.at(-1) }).toEqual({
      calls: [
        ['commit', ENDED_TAKEN],
        ['setTitle', 'm2', 'user', 'Old Harness'],
        ['notes', WITH_ENDED, ENDED_TAKEN, null],
      ],
      reply:
        'Took over from ended "Old Harness" (row e): re-linked 1 worker (w1), skipped w4 (a manager), w3 (linked to "New manager"), gone (closed), copied worker rules and the answers switch, this row is now "Old Harness".',
    });
  });

  // The successor's first message names the skill section the agent runs.
  it('takeoverPrompt_IsThePinnedText', () => {
    expect(
      takeoverPrompt({
        title: 'Work Harness',
        rowId: 'r1',
        hostSessionId: 'h1',
        profile: 'work',
      }),
    ).toBe(
      'Take over as manager from "Work Harness" (row r1, session h1, profile work). Run the auri:manager-handoff skill, § Taking over.',
    );
  });
});
