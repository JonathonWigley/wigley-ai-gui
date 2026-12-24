import { describe, expect, it } from 'vitest';
import { posixPaths } from '../../../shared/paths/posix-paths';
import type { ChatSessionInfo } from '../../chat/contract';
import { NEEDS_YOU_ACTIVITY, type RowActivity } from '../../sessions/contract';
import type { CloneClaim, PoolClone } from '../../unity-pool/contract';
import type { SessionFlow } from '../../workflow/contract';
import type { BoardState, Claim } from '../contract';
import {
  type BoardInputs,
  type BoardSession,
  buildBoardRows,
  createTouchTracker,
  type GitFolderState,
  MAX_LISTED_PATHS,
  type Touch,
} from './board-rows';

const NOW = 50_000;
const FINISHING_STAGE = 'land';
const ROOT = '/r/c2';
const CALM_ACTIVITY: RowActivity = {
  word: 'reading',
  tone: 'running',
  rank: 10,
};

function session(
  rowId: string,
  fields: Partial<BoardSession> = {},
): BoardSession {
  return {
    rowId,
    title: `title ${rowId}`,
    project: 'game',
    harness: 'claude',
    folder: `${ROOT}/src`,
    root: ROOT,
    hostSessionId: `host-${rowId}`,
    marked: false,
    closed: false,
    ...fields,
  };
}

// An idle, running chat session.
function chatInfo(
  sessionId: string,
  fields: Partial<ChatSessionInfo> = {},
): ChatSessionInfo {
  return {
    sessionId,
    projectDir: `${ROOT}/src`,
    harness: 'claude',
    profile: 'default',
    activity: 'idle',
    background: 0,
    activeTime: { totalMs: 0, since: null },
    running: true,
    pid: null,
    compaction: null,
    repo: 'c2',
    branch: null,
    worktrees: [],
    headless: false,
    userStopped: false,
    endedTurn: false,
    blocked: null,
    chatOnly: false,
    replaying: false,
    ...fields,
  };
}

// A medium flow in stage `build`, with nothing running.
function flow(
  sessionId: string,
  fields: Partial<SessionFlow> = {},
): SessionFlow {
  return {
    sessionId,
    projectDir: `${ROOT}/src`,
    workflow: 'medium',
    movedUpFrom: null,
    stage: 'build',
    checklist: null,
    taskLedger: null,
    runStart: null,
    checklistReported: false,
    claimedSkills: [],
    reloadsDue: [],
    plan: null,
    counters: {},
    enteredFrom: null,
    countdownEndsAt: null,
    unclaimedWork: false,
    turnRunning: false,
    turnStartedAt: null,
    runningSubagents: [],
    turnCut: false,
    base: null,
    review: null,
    reviewSendBacks: {},
    stepReportedInTurn: false,
    turnFacts: [],
    ...fields,
  };
}

function poolClone(path: string, cloneClaim: CloneClaim | null): PoolClone {
  return {
    number: 2,
    path,
    facts: { branch: null, dirty: null, editor: 'unknown', probedAt: null },
    claim: cloneClaim,
    handoff: null,
    stranded: null,
    lastHolder: null,
    lastReleasedAt: null,
    warmup: null,
    resetting: null,
  };
}

function gitState(fields: Partial<GitFolderState> = {}): GitFolderState {
  return {
    root: ROOT,
    branch: 'feat',
    changed: [],
    unpushed: null,
    readAt: 0,
    ...fields,
  };
}

function claim(rowId: string, expiresAt: number): Claim {
  return {
    id: `claim-${rowId}-${expiresAt}`,
    project: 'game',
    holder: { rowId, agentId: null },
    target: { path: 'src/**' },
    reason: 'editing',
    expiresAt,
  };
}

function inputs(fields: Partial<BoardInputs> = {}): BoardInputs {
  return {
    now: NOW,
    sessions: [],
    chat: new Map(),
    flows: new Map(),
    stageFinishes: (candidate) => candidate.stage === FINISHING_STAGE,
    activities: new Map(),
    pools: null,
    git: new Map(),
    claims: [],
    touches: new Map(),
    managers: new Map(),
    ...fields,
  };
}

// The inputs of one row `A` in `state`'s case, chat info idle unless set.
interface StateCase {
  name: string;
  closed?: boolean;
  marked?: boolean;
  chat?: Partial<ChatSessionInfo> | null;
  flow?: Partial<SessionFlow>;
  activity?: RowActivity;
  expected: BoardState;
}

function stateOf(row: StateCase): BoardState {
  const built = buildBoardRows(
    inputs({
      sessions: [
        session('A', {
          closed: row.closed ?? false,
          marked: row.marked ?? false,
        }),
      ],
      chat:
        row.chat === null
          ? new Map()
          : new Map([['A', chatInfo('A', row.chat)]]),
      flows:
        row.flow === undefined
          ? new Map()
          : new Map([['A', flow('A', row.flow)]]),
      activities:
        row.activity === undefined
          ? new Map()
          : new Map([['A', [{ sourceId: 'forms', activity: row.activity }]]]),
    }),
    posixPaths,
  );
  return built[0].state;
}

describe('buildBoardRows', () => {
  it.each<StateCase>([
    {
      name: 'a closed row that needs you',
      closed: true,
      activity: NEEDS_YOU_ACTIVITY,
      expected: 'gone',
    },
    { name: 'no chat info', chat: null, marked: true, expected: 'connected' },
    {
      name: 'a needs-you activity while working',
      activity: NEEDS_YOU_ACTIVITY,
      chat: { activity: 'working' },
      expected: 'needs you',
    },
    { name: 'marked, no activity', marked: true, expected: 'needs you' },
    {
      name: 'marked, under a calm activity',
      marked: true,
      activity: CALM_ACTIVITY,
      expected: 'idle',
    },
    {
      name: "chat's process waiting",
      chat: { activity: 'waiting' },
      expected: 'waiting',
    },
    {
      name: "chat's process working",
      chat: { activity: 'working' },
      flow: { stage: FINISHING_STAGE },
      expected: 'working',
    },
    {
      name: 'a background task running',
      chat: { background: 1 },
      expected: 'working',
    },
    {
      name: 'a busy flow',
      flow: { turnRunning: true },
      expected: 'working',
    },
    {
      name: 'a finishing stage',
      flow: { stage: FINISHING_STAGE },
      expected: 'done',
    },
    { name: 'nothing running', flow: {}, expected: 'idle' },
  ])('buildBoardRows_State: $name', (row) => {
    expect(stateOf(row)).toBe(row.expected);
  });

  it('buildBoardRows_AttentionOrder', () => {
    const sessions = [
      session('gone', { closed: true }),
      session('done'),
      session('idle-b-amy', { project: 'b', title: 'Amy' }),
      session('working'),
      session('connected'),
      session('idle-a-zed', { project: 'a', title: 'Zed' }),
      session('needs', { marked: true }),
      session('idle-a-amy', { project: 'a', title: 'Amy' }),
      session('waiting'),
    ];
    const chat = new Map(
      sessions
        .filter(({ rowId }) => rowId !== 'connected')
        .map(({ rowId }) => [rowId, chatInfo(rowId)]),
    );
    chat.set('working', chatInfo('working', { activity: 'working' }));
    chat.set('waiting', chatInfo('waiting', { activity: 'waiting' }));

    const rows = buildBoardRows(
      inputs({
        sessions,
        chat,
        flows: new Map([['done', flow('done', { stage: FINISHING_STAGE })]]),
      }),
      posixPaths,
    );

    expect(rows.map((row) => row.rowId)).toEqual([
      'needs',
      'waiting',
      'working',
      'idle-a-amy',
      'idle-a-zed',
      'idle-b-amy',
      'connected',
      'done',
      'gone',
    ]);
  });

  it('buildBoardRows_Fields: step, branch, manager and live claims', () => {
    const rows = buildBoardRows(
      inputs({
        sessions: [session('A'), session('B', { root: null })],
        chat: new Map([
          ['A', chatInfo('A', { branch: 'stale' })],
          ['B', chatInfo('B', { branch: 'chat-branch' })],
        ]),
        flows: new Map([['A', flow('A', { stage: 'review' })]]),
        git: new Map([[ROOT, gitState({ branch: 'feat' })]]),
        claims: [claim('A', NOW), claim('A', NOW + 1), claim('B', NOW + 1)],
        managers: new Map([['A', 'Lead']]),
      }),
      posixPaths,
    );

    expect(
      rows.map(({ rowId, step, branch, manager, claims }) => ({
        rowId,
        step,
        branch,
        manager,
        claims: claims.map(({ id }) => id),
      })),
    ).toEqual([
      {
        rowId: 'A',
        step: 'review',
        branch: 'feat',
        manager: 'Lead',
        claims: [`claim-A-${NOW + 1}`],
      },
      {
        rowId: 'B',
        step: null,
        branch: 'chat-branch',
        manager: null,
        claims: [`claim-B-${NOW + 1}`],
      },
    ]);
  });

  it('buildBoardRows_AttributesEachChangedFile', () => {
    const touches: Touch[] = [
      { path: 'src/a.ts', rowId: 'B', agentId: 'main', at: 1 },
      { path: 'src/b.ts', rowId: 'gone-row', agentId: 'main', at: 2 },
    ];
    const rows = buildBoardRows(
      inputs({
        sessions: [session('A'), session('B', { title: 'Beta' })],
        git: new Map([
          [ROOT, gitState({ changed: ['src/c.ts', 'src/b.ts', 'src/a.ts'] })],
        ]),
        touches: new Map([
          [ROOT, touches],
          ['/r/c9', [{ path: 'src/c.ts', rowId: 'B', agentId: 'main', at: 3 }]],
        ]),
      }),
      posixPaths,
    );

    expect(rows.find(({ rowId }) => rowId === 'A')?.uncommitted).toEqual([
      { path: 'src/a.ts', byRowId: 'B', by: 'Beta' },
      { path: 'src/b.ts', byRowId: 'gone-row', by: 'an ended session' },
      { path: 'src/c.ts', byRowId: null, by: null },
    ]);
  });

  it.each<{ count: number; listed: number; more: number }>([
    { count: MAX_LISTED_PATHS, listed: MAX_LISTED_PATHS, more: 0 },
    { count: MAX_LISTED_PATHS + 1, listed: MAX_LISTED_PATHS, more: 1 },
  ])(
    'buildBoardRows_CapsListedPaths: $count paths',
    ({ count, listed, more }) => {
      const files = Array.from({ length: count }, (_, index) => `f${index}.ts`);
      const [row] = buildBoardRows(
        inputs({
          sessions: [session('A')],
          git: new Map([[ROOT, gitState({ changed: files, unpushed: files })]]),
        }),
        posixPaths,
      );

      expect(row.uncommitted.length).toBe(listed);
      expect(row.uncommittedMore).toBe(more);
      expect(row.unpushedPaths?.length).toBe(listed);
      expect(row.unpushedMore).toBe(more);
    },
  );

  it.each<{
    name: string;
    clonePath: string;
    claim: CloneClaim | null;
    expected: string | null;
  }>([
    { name: 'no claim', clonePath: ROOT, claim: null, expected: 'none' },
    {
      name: 'a hold',
      clonePath: ROOT,
      claim: { kind: 'hold', session: null, row: null, since: 0, renewedAt: 0 },
      expected: 'user',
    },
    {
      name: "this row's claim",
      clonePath: ROOT,
      claim: { kind: 'agent', session: null, row: 'A', since: 0, renewedAt: 0 },
      expected: 'this',
    },
    {
      name: "this host session's claim",
      clonePath: ROOT,
      claim: {
        kind: 'agent',
        session: 'host-A',
        row: null,
        since: 0,
        renewedAt: 0,
      },
      expected: 'this',
    },
    {
      name: "another session's claim",
      clonePath: ROOT,
      claim: {
        kind: 'agent',
        session: 'host-B',
        row: 'B',
        since: 0,
        renewedAt: 0,
      },
      expected: 'other',
    },
    {
      name: 'a clone of another folder',
      clonePath: '/r/c9',
      claim: null,
      expected: null,
    },
  ])('cloneHolder: $name', ({ clonePath, claim: cloneClaim, expected }) => {
    const [row] = buildBoardRows(
      inputs({
        sessions: [session('A')],
        pools: {
          pools: [
            {
              pool: 'games',
              updatedAt: 0,
              queue: [],
              clones: [poolClone(clonePath, cloneClaim)],
            },
          ],
        },
      }),
      posixPaths,
    );

    expect(row.clone?.holder ?? null).toBe(expected);
  });
});

describe('createTouchTracker', () => {
  it('forgetCommitted_DropsTouchesTheReadShowsCommitted', () => {
    const tracker = createTouchTracker(posixPaths);
    tracker.touched(ROOT, 'A', 'main', 'src/committed.ts', 5_000);
    tracker.touched(ROOT, 'A', 'main', 'src/late.ts', 5_001);
    tracker.touched(ROOT, 'A', 'main', 'src/kept.ts', 4_000);
    tracker.touched('/r/c9', 'A', 'main', 'src/committed.ts', 4_000);

    tracker.forgetCommitted(
      gitState({ changed: ['src/kept.ts'], readAt: 5_000 }),
    );

    const paths = (root: string) =>
      (tracker.byRoot().get(root) ?? []).map((touch) => touch.path).toSorted();
    expect(paths(ROOT)).toEqual(['src/kept.ts', 'src/late.ts']);
    expect(paths('/r/c9')).toEqual(['src/committed.ts']);
  });

  it('touched_KeepsTheNewestTouchOfEachFile', () => {
    const tracker = createTouchTracker(posixPaths);
    tracker.touched(ROOT, 'A', 'main', 'src/a.ts', 10);
    tracker.touched(ROOT, 'B', 'main', 'src/a.ts', 5);
    tracker.touched(ROOT, 'C', 'sub-1', 'src/b.ts', 10);
    tracker.touched(ROOT, 'D', 'main', 'src/b.ts', 10);

    expect(tracker.latest(ROOT, 'src/a.ts')?.rowId).toBe('A');
    expect(tracker.latest(ROOT, 'src/b.ts')?.rowId).toBe('D');
    expect(tracker.latest('/r/c9', 'src/a.ts')).toBeNull();
  });
});
