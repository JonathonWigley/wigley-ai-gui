import { describe, expect, it } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { createSlotStore } from '../../../shared/state/slot-store';
import {
  CHECKLIST_STAGE,
  CHECKLIST_WORKFLOW_ID,
  type RunStart,
  type SessionFlow,
  type StageReview,
  workflowFlowsSlot,
} from '../contract';
import { newFlow } from '../flow';
import {
  createFlowStore,
  FLOWS_FILE,
  type FlowStore,
  isDroppedWorkflow,
} from './flow-store';

const SAVED_H1: SessionFlow = {
  ...newFlow('s-old', '/r'),
  workflow: 'small',
  movedUpFrom: null,
  stage: 'build',
  checklist: [{ text: 'a', done: true }],
  turnRunning: true,
  runningSubagents: ['a1'],
};

const NOW = 50_000;

const UNWRITTEN_RUN: RunStart = {
  seq: 2,
  label: 'Small',
  kind: 'workflow',
  carrySince: 5_000,
  written: false,
};

// A review held for row `row-m`, its hand-off taken in that row's turn 3.
const HELD_REVIEW: StageReview = {
  stage: 'planReady',
  state: 'held',
  reviewer: 'row-m',
  subject: '/r/plan-f/plan.md',
  heldAt: 4_000,
  handOff: { messageId: 12, takenInTurn: 3 },
};

// `flow` as flows.json holds it: with no base and none of the turn's fields.
function onFile(
  flow: SessionFlow,
): Omit<SessionFlow, 'base' | 'stepReportedInTurn' | 'turnFacts'> {
  const {
    base: _base,
    stepReportedInTurn: _stepReportedInTurn,
    turnFacts: _turnFacts,
    ...fields
  } = flow;
  return fields;
}

function flowsFile(
  entries: { hostSessionId: string; flow: SessionFlow; savedAt?: unknown }[],
) {
  return JSON.stringify({ flows: entries });
}

// A flow store over memory files holding `text` as flows.json (none when
// null), and a real slot already holding `leftover`, its clock reading `time.now`;
// `logs` records each logged line and `slot` reads the slot.
async function loadStore(
  text: string | null,
  leftover: Record<string, SessionFlow> = {},
) {
  const files = createMemoryFiles();
  if (text !== null) {
    await files.write(FLOWS_FILE, text);
  }
  const logs: string[] = [];
  const time = { now: NOW };
  const flows = createSlotStore(() => undefined).publish(workflowFlowsSlot);
  for (const [sessionId, flow] of Object.entries(leftover)) {
    flows.set(sessionId, flow);
  }
  const store = createFlowStore({
    flows,
    files,
    log: (line) => logs.push(line),
    paths: posixPaths,
    clock: { now: () => time.now },
  });
  await store.load();
  const saved = async () => {
    await new Promise((settle) => setImmediate(settle));
    return JSON.parse(await files.read(FLOWS_FILE)) as {
      flows: { hostSessionId: string; flow: SessionFlow }[];
    };
  };
  const slot = () => Object.fromEntries(flows.all());
  return { store, logs, saved, slot, time };
}

describe('createFlowStore', () => {
  it.each([
    { name: 'missing file', text: null, logged: 0 },
    { name: 'not JSON', text: '{ flows', logged: 1 },
    {
      name: 'wrong shape',
      text: JSON.stringify({
        flows: [{ hostSessionId: 'h1', flow: { ...SAVED_H1, stage: 3 } }],
      }),
      logged: 1,
    },
    {
      name: 'a savedAt not a number',
      text: flowsFile([{ hostSessionId: 'h1', flow: SAVED_H1, savedAt: '7' }]),
      logged: 1,
    },
  ])('load: $name gives no saved flows', async ({ text, logged }) => {
    const { store, logs } = await loadStore(text);

    expect(store.all()).toEqual([]);
    expect(store.open('s9', 'h1', '/r')).toEqual(newFlow('s9', '/r'));
    expect(logs).toHaveLength(logged);
  });

  it.each<{ name: string; flow: Record<string, unknown> }>([
    { name: 'a workflow not a string', flow: { ...SAVED_H1, workflow: 7 } },
    {
      name: 'a movedUpFrom not a string',
      flow: { ...SAVED_H1, movedUpFrom: 7 },
    },
    {
      name: 'a checklist item of the wrong shape',
      flow: { ...SAVED_H1, checklist: [{ text: 1, done: true }] },
    },
    {
      name: 'a checklist item id not a string',
      flow: { ...SAVED_H1, checklist: [{ id: 1, text: 'a', done: true }] },
    },
    {
      name: 'a turnStartedAt not a number',
      flow: { ...SAVED_H1, turnStartedAt: 'x' },
    },
    {
      name: 'an unclaimedWork not a boolean',
      flow: { ...SAVED_H1, unclaimedWork: 'x' },
    },
    {
      name: 'a review state not held, revising or released',
      flow: { ...SAVED_H1, review: { ...HELD_REVIEW, state: 'waiting' } },
    },
    {
      name: 'a review handOff messageId not a number',
      flow: {
        ...SAVED_H1,
        review: {
          ...HELD_REVIEW,
          handOff: { messageId: '12', takenInTurn: null },
        },
      },
    },
    {
      name: 'a reviewSendBacks count not a number',
      flow: { ...SAVED_H1, reviewSendBacks: { '/r/plan-f/plan.md': '1' } },
    },
    {
      name: 'a claimedSkills not a list',
      flow: { ...SAVED_H1, claimedSkills: 'wigley:small' },
    },
    {
      name: 'a reloadsDue holding a number',
      flow: { ...SAVED_H1, reloadsDue: ['wigley:small', 7] },
    },
    {
      name: 'a turnCut not a boolean',
      flow: { ...SAVED_H1, turnCut: 'yes' },
    },
    {
      name: 'the old shape',
      flow: {
        sessionId: 's-old',
        projectDir: '/r',
        stage: 'make',
        planDir: null,
        progress: null,
        countdownEndsAt: null,
        turnRunning: false,
        runningSubagents: [],
      },
    },
  ])('Load_InvalidFlow_DropsAll ($name)', async ({ flow }) => {
    const { store, logs } = await loadStore(
      JSON.stringify({ flows: [{ hostSessionId: 'h1', flow }] }),
    );

    expect(store.open('s9', 'h1', '/r')).toEqual(newFlow('s9', '/r'));
    expect(logs).toEqual(['flows.json unreadable; starting with no flows']);
  });

  it.each<{ name: string; flow: SessionFlow }>([
    { name: 'a workflow and its checklist', flow: SAVED_H1 },
    {
      name: 'the declared-workflow fields',
      flow: {
        ...SAVED_H1,
        checklistReported: true,
        counters: { fix: 2 },
        enteredFrom: 'review',
        countdownEndsAt: 9_000,
      },
    },
    {
      name: 'a field an older app saved',
      flow: { ...SAVED_H1, hasLeftIdle: true } as SessionFlow,
    },
    {
      name: 'ledger items and an unwritten runStart',
      flow: {
        ...SAVED_H1,
        checklist: [
          { id: 'T2', text: 'b', done: false, running: true, note: 'n' },
        ],
        runStart: UNWRITTEN_RUN,
      },
    },
    {
      name: 'a held review and its send-backs',
      flow: {
        ...SAVED_H1,
        review: HELD_REVIEW,
        reviewSendBacks: { '/r/plan-f/plan.md': 1 },
      },
    },
    {
      name: 'the claimed skills and the reloads due',
      flow: {
        ...SAVED_H1,
        claimedSkills: ['wigley:feature', 'wigley:make'],
        reloadsDue: ['wigley:make'],
      },
    },
    { name: 'a review saved as null', flow: { ...SAVED_H1, review: null } },
  ])('Load_ValidFlow_RoundTrips ($name)', async ({ flow }) => {
    const { store } = await loadStore(
      flowsFile([{ hostSessionId: 'h1', flow }]),
    );

    expect(store.open('s9', 'h1', '/r')).toStrictEqual({
      ...flow,
      sessionId: 's9',
      turnRunning: false,
      runningSubagents: [],
      turnCut: true,
    });
    expect(store.hostIdOf('s9')).toBe('h1');
    store.rekey('s9', 'h2');
    expect(store.hostIdOf('s9')).toBe('h2');
  });

  it.each<{
    name: string;
    flow: Record<string, unknown>;
    expected: Partial<SessionFlow>;
  }>([
    {
      name: 'a saved flow with no declared-workflow fields takes their defaults',
      flow: (({
        checklistReported: _reported,
        claimedSkills: _claimedSkills,
        reloadsDue: _reloadsDue,
        runStart: _runStart,
        turnStartedAt: _turnStartedAt,
        taskLedger: _ledger,
        plan: _plan,
        counters: _counters,
        enteredFrom: _enteredFrom,
        countdownEndsAt: _endsAt,
        review: _review,
        reviewSendBacks: _reviewSendBacks,
        ...rest
      }) => rest)(SAVED_H1),
      expected: {
        workflow: 'small',
        stage: 'build',
        checklistReported: false,
        claimedSkills: [],
        reloadsDue: [],
        runStart: null,
        turnStartedAt: null,
        taskLedger: null,
        plan: null,
        counters: {},
        enteredFrom: null,
        countdownEndsAt: null,
        review: null,
        reviewSendBacks: {},
      },
    },
    {
      name: 'a saved workflow null loads on the Checklist flow',
      flow: { ...SAVED_H1, workflow: null, stage: 'build' },
      expected: { workflow: CHECKLIST_WORKFLOW_ID, stage: CHECKLIST_STAGE },
    },
    {
      name: 'a saved turnStartedAt loads as null',
      flow: { ...SAVED_H1, turnStartedAt: 7_000 },
      expected: { turnStartedAt: null },
    },
    {
      name: 'a runStart of the wrong shape loads as null',
      flow: { ...SAVED_H1, runStart: { seq: '1' } },
      expected: { workflow: 'small', runStart: null },
    },
    {
      name: 'a runStart of the shape before its kind loads as null',
      flow: {
        ...SAVED_H1,
        runStart: {
          seq: 2,
          label: 'Small',
          carrySince: null,
          decidedAt: 6_000,
          written: false,
        },
      },
      expected: { workflow: 'small', runStart: null },
    },
    {
      name: 'a retired workflow id keeps its unwritten runStart',
      flow: {
        ...SAVED_H1,
        workflow: 'workflow-small',
        runStart: UNWRITTEN_RUN,
      },
      expected: { workflow: CHECKLIST_WORKFLOW_ID, runStart: UNWRITTEN_RUN },
    },
  ])('Load_OlderFlow_Upgrades ($name)', async ({ flow, expected }) => {
    const { store, logs } = await loadStore(
      JSON.stringify({ flows: [{ hostSessionId: 'h1', flow }] }),
    );

    expect(store.open('s9', 'h1', '/r')).toMatchObject(expected);
    expect(logs).toEqual([]);
  });

  const AT_REST: SessionFlow = {
    ...SAVED_H1,
    turnRunning: false,
    runningSubagents: [],
  };

  it.each<{ name: string; flow: Record<string, unknown>; turnCut: boolean }>([
    {
      name: 'a running turn',
      flow: { ...AT_REST, turnRunning: true },
      turnCut: true,
    },
    {
      name: 'a running subagent alone',
      flow: { ...AT_REST, runningSubagents: ['a1'] },
      turnCut: true,
    },
    {
      name: 'a cut saved before this launch',
      flow: { ...AT_REST, turnCut: true },
      turnCut: true,
    },
    { name: 'nothing running', flow: { ...AT_REST }, turnCut: false },
    {
      name: 'nothing running in a file without the field',
      flow: (({ turnCut: _turnCut, ...rest }) => rest)(AT_REST),
      turnCut: false,
    },
  ])('Load_TurnCut: $name', async ({ flow, turnCut }) => {
    const { store } = await loadStore(
      JSON.stringify({ flows: [{ hostSessionId: 'h1', flow }] }),
    );

    expect(store.open('s9', 'h1', '/r').turnCut).toBe(turnCut);
  });

  // A run partway through a workflow: a stage, a move up and counters.
  const MID_RUN: SessionFlow = {
    ...SAVED_H1,
    movedUpFrom: 'x:small',
    checklistReported: true,
    counters: { fix: 2 },
  };

  // Breaks if a retired level id reopens on a workflow nothing registers, or if
  // an id a plugin may register again (a refused `auri.json`, a plugin briefly
  // uninstalled) loses its run.
  it.each<{ name: string; workflow: string; keepsRun: boolean }>([
    { name: 'a retired level id', workflow: 'workflow-large', keepsRun: false },
    {
      name: 'an unregistered plugin id',
      workflow: 'gone:large',
      keepsRun: true,
    },
  ])('Open_SavedWorkflow ($name)', async ({ workflow, keepsRun }) => {
    const flow = { ...MID_RUN, workflow };
    const { store } = await loadStore(
      flowsFile([{ hostSessionId: 'h1', flow }]),
    );

    expect(store.open('s9', 'h1', '/r')).toStrictEqual(
      keepsRun
        ? {
            ...flow,
            sessionId: 's9',
            turnRunning: false,
            runningSubagents: [],
            turnCut: true,
          }
        : {
            ...newFlow('s9', '/r'),
            checklist: flow.checklist,
            checklistReported: true,
            turnCut: true,
          },
    );
  });

  it('retire_MovesTheFlowWithItsChecklistAndSaveTime_LeavesTheOthers', async () => {
    const dropped = { ...MID_RUN, workflow: 'x:gone' };
    const kept = { ...MID_RUN, workflow: 'x:kept' };
    const { store, saved } = await loadStore(
      flowsFile([
        { hostSessionId: 'h1', flow: dropped, savedAt: 700 },
        { hostSessionId: 'h2', flow: kept, savedAt: 800 },
      ]),
    );
    const atRest = {
      turnRunning: false,
      runningSubagents: [],
      turnCut: true,
    };

    store.retire((id) => id === 'x:gone');

    expect((await saved()).flows).toEqual([
      {
        hostSessionId: 'h1',
        flow: onFile({
          ...newFlow('s-old', '/r'),
          checklist: dropped.checklist,
          checklistReported: true,
          ...atRest,
        }),
        savedAt: 700,
      },
      {
        hostSessionId: 'h2',
        flow: onFile({ ...kept, ...atRest }),
        savedAt: 800,
      },
    ]);
  });

  it('Load_SavedMissedLevel_LoadsWithoutIt', async () => {
    const { store } = await loadStore(
      flowsFile([
        {
          hostSessionId: 'h1',
          flow: { ...SAVED_H1, missedLevel: true } as SessionFlow,
        },
      ]),
    );

    expect(store.open('s9', 'h1', '/r')).toStrictEqual({
      ...SAVED_H1,
      sessionId: 's9',
      turnRunning: false,
      runningSubagents: [],
      turnCut: true,
    });
  });

  it('Load_SavedState_LoadsWithoutIt', async () => {
    const { store, logs } = await loadStore(
      flowsFile([
        {
          hostSessionId: 'h1',
          flow: { ...SAVED_H1, state: { planDir: '/p' } } as SessionFlow,
        },
      ]),
    );

    expect(store.open('s9', 'h1', '/r')).toStrictEqual({
      ...SAVED_H1,
      sessionId: 's9',
      turnRunning: false,
      runningSubagents: [],
      turnCut: true,
    });
    expect(logs).toEqual([]);
  });

  // Breaks if a file an older app wrote fails to load, or keeps the field.
  it('Load_SettledTaskIds_IsIgnored', async () => {
    const { store, logs } = await loadStore(
      flowsFile([
        {
          hostSessionId: 'h1',
          flow: { ...SAVED_H1, settledTaskIds: ['T1'] } as SessionFlow,
        },
      ]),
    );

    const opened = store.open('s9', 'h1', '/r');

    expect(opened).not.toHaveProperty('settledTaskIds');
    expect(opened).toStrictEqual({
      ...SAVED_H1,
      sessionId: 's9',
      turnRunning: false,
      runningSubagents: [],
      turnCut: true,
    });
    expect(logs).toEqual([]);
  });

  // Breaks if a ledger read reaches flows.json, where a restart would show it.
  it('TaskLedger_NeverSaved_AndNeverLoaded', async () => {
    const ledger = [{ id: 'T1', text: 'a', done: false }];
    const { store, saved } = await loadStore(
      flowsFile([
        { hostSessionId: 'h1', flow: { ...SAVED_H1, taskLedger: ledger } },
      ]),
    );
    const opened = store.open('s9', 'h1', '/r');

    store.put({ ...opened, taskLedger: ledger, runStart: UNWRITTEN_RUN });

    expect(opened.taskLedger).toBeNull();
    expect(store.get('s9')?.taskLedger).toEqual(ledger);
    expect((await saved()).flows[0].flow).toMatchObject({
      taskLedger: null,
      runStart: UNWRITTEN_RUN,
    });
  });

  it('putRekeyDrop_EachWritesTheEntries_KeepingUnopenedOnes', async () => {
    const unopened = { ...newFlow('s-x', '/q'), stage: 'feature' };
    const { store, saved } = await loadStore(
      flowsFile([{ hostSessionId: 'h-x', flow: unopened }]),
    );
    const opened = store.open('s1', 'h1', '/r');
    const made = { ...opened, stage: 'make' };

    store.put(made);
    expect((await saved()).flows).toEqual([
      { hostSessionId: 'h-x', flow: onFile(unopened), savedAt: NOW },
      { hostSessionId: 'h1', flow: onFile(made), savedAt: NOW },
    ]);

    store.rekey('s1', 'h2');
    expect((await saved()).flows).toEqual([
      { hostSessionId: 'h-x', flow: onFile(unopened), savedAt: NOW },
      { hostSessionId: 'h2', flow: onFile(made), savedAt: NOW },
    ]);

    store.drop('s1');
    expect((await saved()).flows).toEqual([
      { hostSessionId: 'h-x', flow: onFile(unopened), savedAt: NOW },
    ]);
    expect(store.get('s1')).toBeNull();
  });

  it.each(['h1', 'h2'])(
    'carry_ThenLoad_OpensUnderEitherId (%s)',
    async (hostSessionId) => {
      const first = await loadStore(
        flowsFile([{ hostSessionId: 'h1', flow: SAVED_H1 }]),
      );
      const opened = first.store.open('s9', 'h1', '/r');

      const carried = first.store.carry('s9', 'h2');
      const second = await loadStore(JSON.stringify(await first.saved()));

      expect(carried).toEqual({ restoredReloadsDue: null });
      expect(first.store.hostIdOf('s9')).toBe('h2');
      expect(second.store.open('s9', hostSessionId, '/r')).toEqual(opened);
    },
  );

  it('carry_BackToTheOldId_LeavesOneEntry', async () => {
    const { store, saved } = await loadStore(null);
    const opened = store.open('s1', 'h1', '/r');
    store.put({ ...opened, reloadsDue: ['wigley:make'] });
    const made = { ...opened, stage: 'make', reloadsDue: ['wigley:small'] };
    store.carry('s1', 'h2');
    store.put(made);

    const undone = store.carry('s1', 'h1');

    expect(undone).toEqual({ restoredReloadsDue: ['wigley:make'] });
    expect((await saved()).flows).toEqual([
      { hostSessionId: 'h1', flow: onFile(made), savedAt: NOW },
    ]);
  });

  it('drop_AfterCarry_RemovesTheCopy', async () => {
    const { store, saved } = await loadStore(
      flowsFile([{ hostSessionId: 'h-x', flow: newFlow('s-x', '/q') }]),
    );
    store.open('s1', 'h1', '/r');
    store.carry('s1', 'h2');

    store.drop('s1');

    expect(
      (await saved()).flows.map(({ hostSessionId }) => hostSessionId),
    ).toEqual(['h-x']);
  });

  it.each<{
    name: string;
    entrySavedAt: number | undefined;
    act: (store: FlowStore) => void;
    expected: number;
  }>([
    {
      name: 'an entry with its time, through open and rekey',
      entrySavedAt: 700,
      act: (store) => store.rekey('s9', 'h2'),
      expected: 700,
    },
    {
      name: 'an entry with no time, read as the load',
      entrySavedAt: undefined,
      act: () => undefined,
      expected: NOW,
    },
    {
      name: 'a change that keeps the time',
      entrySavedAt: 700,
      act: (store) =>
        store.putKeepingSavedAt({ ...SAVED_H1, sessionId: 's9', stage: 'x' }),
      expected: 700,
    },
    {
      name: 'a put, stamped with the clock',
      entrySavedAt: 700,
      act: (store) => store.put({ ...SAVED_H1, sessionId: 's9', stage: 'x' }),
      expected: NOW + 5,
    },
  ])(
    'savedAtOf_And_TheFile_Hold_$name',
    async ({ entrySavedAt, act, expected }) => {
      const { store, saved, time } = await loadStore(
        flowsFile([
          { hostSessionId: 'h1', flow: SAVED_H1, savedAt: entrySavedAt },
        ]),
      );
      store.open('s9', 'h1', '/r');
      time.now += 5;

      act(store);

      expect(store.savedAtOf('s9')).toBe(expected);
      expect((await saved()).flows[0]).toMatchObject({ savedAt: expected });
    },
  );

  it('savedAtOf_NewFlow_IsZero_SoAReplayFoldsWhole', async () => {
    const { store } = await loadStore(null);

    store.open('s1', 'h1', '/r');

    expect(store.savedAtOf('s1')).toBe(0);
  });

  // What the file gives a session that opens on host h1.
  const RESTORED_S9: SessionFlow = {
    ...SAVED_H1,
    sessionId: 's9',
    turnRunning: false,
    runningSubagents: [],
    turnCut: true,
  };
  const STALE: SessionFlow = { ...newFlow('s9', '/r'), stage: 'review' };

  it.each<{
    name: string;
    leftover?: Record<string, SessionFlow>;
    act: (store: FlowStore) => void;
    slot: Record<string, SessionFlow>;
    all: string[];
    savedHosts: string[];
  }>([
    {
      name: 'open_RestoresFromTheFile',
      act: (store) => store.open('s9', 'h1', '/r'),
      slot: { s9: RESTORED_S9 },
      all: ['s9'],
      savedHosts: ['h1'],
    },
    {
      name: 'a leftover key at creation is deleted',
      leftover: { s9: STALE },
      act: () => undefined,
      slot: {},
      all: [],
      savedHosts: ['h1'],
    },
    {
      name: 'a leftover key gives way to the file at the open',
      leftover: { s9: STALE },
      act: (store) => store.open('s9', 'h1', '/r'),
      slot: { s9: RESTORED_S9 },
      all: ['s9'],
      savedHosts: ['h1'],
    },
    {
      name: 'drop deletes the key and the saved entry',
      act: (store) => {
        store.open('s9', 'h1', '/r');
        store.drop('s9');
      },
      slot: {},
      all: [],
      savedHosts: [],
    },
    {
      name: 'a reopen after a drop restores no stale flow',
      act: (store) => {
        store.open('s9', 'h1', '/r');
        store.drop('s9');
        store.open('s9', 'h1', '/r');
      },
      slot: { s9: newFlow('s9', '/r') },
      all: ['s9'],
      savedHosts: ['h1'],
    },
    {
      name: 'all keeps open order through a put',
      act: (store) => {
        store.open('s2', 'h2', '/r');
        const first = store.open('s9', 'h1', '/r');
        store.put({ ...first, stage: 'make' });
        store.put({ ...store.get('s2')!, stage: 'make' });
      },
      slot: {
        s2: { ...newFlow('s2', '/r'), stage: 'make' },
        s9: { ...RESTORED_S9, stage: 'make' },
      },
      all: ['s2', 's9'],
      savedHosts: ['h1', 'h2'],
    },
  ])('slot_$name', async ({ leftover, act, slot, all, savedHosts }) => {
    const {
      store,
      saved,
      slot: readSlot,
    } = await loadStore(
      flowsFile([{ hostSessionId: 'h1', flow: SAVED_H1 }]),
      leftover,
    );

    act(store);

    expect(readSlot()).toEqual(slot);
    expect(store.all().map(({ sessionId }) => sessionId)).toEqual(all);
    expect((await saved()).flows.map((entry) => entry.hostSessionId)).toEqual(
      savedHosts,
    );
  });

  it('forgetFlows_ForgetsOpenAndSavedFlowsInTheFolder_KeepsOthers', async () => {
    const unopenedR = { ...newFlow('s-x', '/r'), stage: 'feature' };
    const unopenedQ = { ...newFlow('s-y', '/q'), stage: 'feature' };
    const { store, saved } = await loadStore(
      flowsFile([
        { hostSessionId: 'h-x', flow: unopenedR },
        { hostSessionId: 'h-y', flow: unopenedQ },
      ]),
    );
    store.open('s1', 'h1', '/r');
    const inQ = { ...store.open('s2', 'h2', '/q'), stage: 'make' };
    store.open('s3', 'h3', '/r');
    store.put(inQ);

    const forgotten = store.forgetFlows('/r/');

    expect(forgotten).toEqual(['s1', 's3']);
    expect(store.all()).toEqual([inQ]);
    expect(store.get('s1')).toBeNull();
    expect((await saved()).flows).toEqual([
      { hostSessionId: 'h-y', flow: onFile(unopenedQ), savedAt: NOW },
      { hostSessionId: 'h2', flow: onFile(inQ), savedAt: NOW },
    ]);
  });

  // Breaks: a base written to flows.json, so a restart shows a manager's base
  // its setter never set again, or a file holding one refused as unreadable.
  it('flowStore_SaveAndLoad_DropsTheBase', async () => {
    const base = { workflow: 'manager', stage: 'managing', needYou: 2 };
    const first = await loadStore(
      flowsFile([{ hostSessionId: 'h-x', flow: { ...SAVED_H1, base } }]),
    );
    first.store.put({ ...first.store.open('s1', 'h1', '/r'), base });
    const written = await first.saved();

    const second = await loadStore(JSON.stringify(written));

    expect({
      written: written.flows.map((entry) => 'base' in entry.flow),
      opened: second.store.open('s2', 'h-x', '/r').base,
      reopened: second.store.open('s3', 'h1', '/r').base,
      logs: [...first.logs, ...second.logs],
    }).toEqual({
      written: [false, false],
      opened: null,
      reopened: null,
      logs: [],
    });
  });

  // Breaks: a step report or a turn fact written to flows.json, so a restart
  // blocks the next turn's inferred steps or replays an old turn's facts.
  it('flowStore_SaveAndLoad_DropsTheTurnFields', async () => {
    const first = await loadStore(null);
    first.store.put({
      ...first.store.open('s1', 'h1', '/r'),
      stepReportedInTurn: true,
      turnFacts: [
        {
          type: 'fileWritten',
          path: '/r/a.ts',
          agentId: 'main',
          inWorkFolder: true,
        },
      ],
    });
    const written = await first.saved();

    const second = await loadStore(JSON.stringify(written));
    const loaded = second.store.open('s2', 'h1', '/r');

    expect({
      written: written.flows.map(
        (entry) =>
          'stepReportedInTurn' in entry.flow || 'turnFacts' in entry.flow,
      ),
      stepReportedInTurn: loaded.stepReportedInTurn,
      turnFacts: loaded.turnFacts,
    }).toEqual({ written: [false], stepReportedInTurn: false, turnFacts: [] });
  });
});

describe('isDroppedWorkflow', () => {
  const declared = [
    { id: 'x:build', pluginName: 'x' },
    { id: 'y:small', pluginName: 'y' },
  ];

  it.each([
    { name: 'an id its plugin no longer declares', id: 'x:small', is: true },
    { name: 'an id its plugin declares', id: 'x:build', is: false },
    { name: 'an id of a plugin declaring nothing', id: 'z:small', is: false },
    { name: 'an id with no plugin', id: 'small', is: false },
  ])('$name → $is', ({ id, is }) => {
    expect(isDroppedWorkflow(id, declared)).toBe(is);
  });
});
