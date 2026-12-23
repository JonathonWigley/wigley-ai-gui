import { beforeEach, describe, expect, it } from 'vitest';
import { MAIN_AGENT_ID } from '../../../contracts/agent';
import { posixPaths } from '../../../shared/paths/posix-paths';
import type { AgentSession, ToolResult } from '../../sessions/contract';
import type { BoardLock, BoardRow, ClaimTarget } from '../contract';
import {
  type BoardToolsDeps,
  CLAIM_TOOL,
  createBoardTools,
  READ_BOARD_TOOL,
  RELEASE_CLAIM_TOOL,
} from './board-tools';
import { claimTargetText } from './claim-targets';
import { type Claims, createClaims, createMemoryClaimStore } from './claims';
import type { ConflictSource } from './conflicts';

const MINUTE_MS = 60_000;
const START = Date.UTC(2026, 11, 5, 9, 0, 0);

const TITLES: Record<string, string> = { rA: 'Alpha', rB: 'Beta' };

// Clone → its project; a folder under none is in no clone. `/l/app` is a symlink to `/r/app`.
const CLONES: Record<string, string> = {
  '/r/app': 'app',
  '/r/app2': 'app',
  '/r/tool': 'tool',
};

// Tool use id → the agent chat names for it.
const CALLERS: Record<string, string> = {
  'use-main': MAIN_AGENT_ID,
  'use-sub': 'sub-1',
};

interface OverlapCall {
  rowIds: readonly [string, string];
  target: string;
  source: ConflictSource;
}

let now: number;
let nextHex: number;
let claims: Claims;
let rows: BoardRow[];
let locks: BoardLock[];
let locksAtNextRefresh: BoardLock[];
let refreshed: (string | null)[];
let overlaps: OverlapCall[];

function deps(): BoardToolsDeps {
  return {
    claims,
    feed: {
      async refresh(project) {
        refreshed.push(project);
        locks = locksAtNextRefresh;
      },
      rows: (project) =>
        rows.filter((row) => project === null || row.project === project),
      locks: () => locks,
      projectOfClone: async (root) => CLONES[root] ?? null,
    },
    conflicts: {
      async overlap(rowIds, target, source) {
        overlaps.push({ rowIds, target, source });
      },
    },
    git: {
      topLevel: async (folder) =>
        Object.keys(CLONES).find((clone) =>
          posixPaths.isInside(folder, clone),
        ) ?? null,
    },
    files: {
      stat: async () => ({ isFolder: true, isLink: false }),
      realPath: async (path) => path.replace(/^\/l\/app(?=\/|$)/, '/r/app'),
    },
    paths: posixPaths,
    clock: { now: () => now },
    title: (rowId) => TITLES[rowId] ?? rowId,
    project: () => 'app',
    toolCaller: async (_sessionId, toolUseId) => CALLERS[toolUseId] ?? null,
  };
}

function sessionOf(id: string, projectDir: string): AgentSession {
  return {
    id,
    info: { sessionId: null, projectDir, harness: 'claude', rowId: null },
  };
}

function call(
  name: string,
  args: unknown,
  options: { rowId?: string; folder?: string; toolUseId?: string } = {},
): Promise<ToolResult> {
  const session = sessionOf(
    options.rowId ?? 'rA',
    options.folder ?? '/r/app/src',
  );
  return createBoardTools(deps())
    .startSession(session)
    .call(name, args, {
      toolUseId: options.toolUseId ?? null,
      signal: new AbortController().signal,
    });
}

function textOf(result: ToolResult): string {
  return result.content.map((block) => block.text).join('');
}

async function claimAs(
  rowId: string,
  agentId: string | null,
  target: ClaimTarget,
): Promise<string> {
  const result = await claims.claim({
    project: 'app',
    holder: { rowId, agentId },
    target,
    reason: 'testing',
    minutes: null,
  });
  if (!result.ok) {
    throw new Error(result.refusal);
  }
  return result.claim.id;
}

function boardRow(
  fields: Partial<BoardRow> & Pick<BoardRow, 'title'>,
): BoardRow {
  return {
    rowId: 'r1',
    project: null,
    harness: null,
    state: 'idle',
    step: null,
    folder: null,
    branch: null,
    clone: null,
    uncommitted: [],
    uncommittedMore: 0,
    unpushedPaths: null,
    unpushedMore: 0,
    claims: [],
    manager: null,
    ...fields,
  };
}

function boardLock(fields: Partial<BoardLock>): BoardLock {
  return {
    resource: 'ledger writer lock',
    holderRowId: 'rA',
    holder: 'Alpha',
    owner: 'host-a',
    since: START - 12_900,
    pid: 71,
    command: 'decision decide app',
    ...fields,
  };
}

beforeEach(() => {
  now = START;
  nextHex = 0;
  const store = createMemoryClaimStore();
  claims = createClaims({
    store: () => store,
    clock: { now: () => now },
    randomHex: () => `c${nextHex++}`,
    claimMinutes: () => 30,
  });
  rows = [];
  locks = [];
  locksAtNextRefresh = [];
  refreshed = [];
  overlaps = [];
});

describe('createBoardTools', () => {
  it.each<{ name: string; folder: string; args: unknown; refusal: string }>([
    {
      name: 'a path in no repo',
      folder: '/r/app/src',
      args: { target: '/elsewhere/a.ts', reason: 'fix' },
      refusal:
        '/elsewhere/a.ts is in no git repo; claim a branch: or resource: target.',
    },
    {
      name: 'a path from a folder in no repo',
      folder: '/r/loose',
      args: { target: 'a.ts', reason: 'fix' },
      refusal: 'a.ts is in no git repo; claim a branch: or resource: target.',
    },
    {
      name: 'a path in a clone of another project',
      folder: '/r/app/src',
      args: { target: '/r/tool/src/a.ts', reason: 'fix' },
      refusal: "/r/tool/src/a.ts is outside this session's project.",
    },
    {
      name: 'a branch with no name',
      folder: '/r/app/src',
      args: { target: 'branch: ', reason: 'fix' },
      refusal: 'Not a claim target: branch:.',
    },
    {
      name: 'an empty target',
      folder: '/r/app/src',
      args: { target: '  ', reason: 'fix' },
      refusal: 'Not a claim target: .',
    },
    {
      name: 'an empty reason',
      folder: '/r/app/src',
      args: { target: 'a.ts', reason: ' ' },
      refusal: 'reason must not be empty.',
    },
  ])('claim_Refuses: $name', async ({ folder, args, refusal }) => {
    const result = await call(CLAIM_TOOL, args, { folder });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(refusal);
    expect(await claims.live(null)).toEqual([]);
  });

  it('claim_CallsOverlapOncePerOtherRow', async () => {
    const firstOfB = await claimAs('rB', null, { path: 'src/**' });
    await claimAs('rB', 'sub-2', { path: 'src/a.ts' });
    await claimAs('rA', 'sub-1', { path: 'src/a.ts' });

    await call(CLAIM_TOOL, { target: 'a.ts', reason: 'fix' });

    expect(overlaps).toEqual([
      {
        rowIds: ['rA', 'rB'],
        target: 'src/a.ts',
        source: { claimId: firstOfB },
      },
    ]);
  });

  it('claim_RenewsAndAnswers', async () => {
    const otherId = await claimAs('rB', null, { path: 'src/**' });

    const first = await call(
      CLAIM_TOOL,
      { target: '/r/app/src/a.ts', reason: 'fix', minutes: 5 },
      { toolUseId: 'use-main' },
    );
    now += MINUTE_MS;
    const renewed = await call(CLAIM_TOOL, {
      target: 'a.ts',
      reason: 'fix',
      minutes: 5,
    });

    const id = (await claims.live(null)).find(
      (claim) => claim.holder.rowId === 'rA',
    )?.id;
    const overlapLine = `Overlaps claim ${otherId} by "Beta": src/** (testing).`;
    expect(textOf(first)).toBe(
      `Claim ${id} holds src/a.ts until 2026-12-05T09:05:00.000Z.\n${overlapLine}`,
    );
    expect(textOf(renewed)).toBe(
      `Claim ${id} holds src/a.ts until 2026-12-05T09:06:00.000Z.\n${overlapLine}`,
    );
    expect(await claims.live(null)).toHaveLength(2);
  });

  it('claim_FromASymlinkedFolder_HoldsThePathBelowTheClone', async () => {
    await call(
      CLAIM_TOOL,
      { target: 'a.ts', reason: 'fix' },
      { folder: '/l/app/src' },
    );

    expect((await claims.live(null)).map(({ target }) => target)).toEqual([
      { path: 'src/a.ts' },
    ]);
  });

  it('claim_InAnotherCloneOfItsProject_HoldsThePathBelowThatClone', async () => {
    await call(CLAIM_TOOL, { target: '/r/app2/src/a.ts', reason: 'fix' });

    expect((await claims.live(null)).map(({ target }) => target)).toEqual([
      { path: 'src/a.ts' },
    ]);
  });

  it('claim_HoldsAsTheCallingSubagent', async () => {
    await call(
      CLAIM_TOOL,
      { target: 'resource:selftest', reason: 'run' },
      { toolUseId: 'use-sub' },
    );

    expect((await claims.live(null)).map(({ holder }) => holder)).toEqual([
      { rowId: 'rA', agentId: 'sub-1' },
    ]);
  });

  it.each<{ name: string; project: string | null; text: string }>([
    {
      name: 'a full row',
      project: 'app',
      text: [
        '"Alpha" (app) — working · build',
        '  folder /r/app · branch feat',
        '  clone ngp #2, held by another session',
        '  manager "Lead"',
        '  uncommitted: src/a.ts (by "Beta"), src/b.ts, … and 3 more',
        '  unpushed: src/c.ts',
        '  claim c9 src/** — refactor, 2 min left',
      ].join('\n'),
    },
    {
      name: 'every project, with a row of only the header',
      project: null,
      text: [
        '"Alpha" (app) — working · build',
        '  folder /r/app · branch feat',
        '  clone ngp #2, held by another session',
        '  manager "Lead"',
        '  uncommitted: src/a.ts (by "Beta"), src/b.ts, … and 3 more',
        '  unpushed: src/c.ts',
        '  claim c9 src/** — refactor, 2 min left',
        '',
        '"Solo" (no project) — idle',
      ].join('\n'),
    },
    {
      name: 'an unknown project',
      project: 'nowhere',
      text: 'No live sessions in nowhere.',
    },
  ])('readBoard_Text: $name', async ({ project, text }) => {
    rows = [
      boardRow({
        rowId: 'rA',
        title: 'Alpha',
        project: 'app',
        state: 'working',
        step: 'build',
        folder: '/r/app',
        branch: 'feat',
        clone: { pool: 'ngp', number: 2, holder: 'other' },
        manager: 'Lead',
        uncommitted: [
          { path: 'src/a.ts', byRowId: 'rB', by: 'Beta' },
          { path: 'src/b.ts', byRowId: null, by: null },
        ],
        uncommittedMore: 3,
        unpushedPaths: ['src/c.ts'],
        claims: [
          {
            id: 'c9',
            project: 'app',
            holder: { rowId: 'rA', agentId: null },
            target: { path: 'src/**' },
            reason: 'refactor',
            expiresAt: START + 90_000,
          },
        ],
      }),
      boardRow({ rowId: 'rS', title: 'Solo' }),
    ];

    const result = await call(
      READ_BOARD_TOOL,
      project === null ? {} : { project },
    );

    expect(textOf(result)).toBe(text);
    expect(refreshed).toEqual([project]);
  });

  it('readBoard_NoRows', async () => {
    const result = await call(READ_BOARD_TOOL, {});

    expect(textOf(result)).toBe('No live sessions.');
  });

  it.each<{
    name: string;
    lock: Partial<BoardLock>;
    project: string | null;
    text: string[];
  }>([
    {
      name: 'a live holder, on the top line and after its claims',
      lock: {},
      project: 'app',
      text: [
        'Ledger writer lock: held by "Alpha" for 12 s, running `decision decide app`',
        '',
        '"Alpha" (app) — idle',
        '  claim c9 src/** — refactor, 2 min left',
        '  holds the ledger writer lock for 12 s, running `decision decide app`',
      ],
    },
    {
      name: 'a holder outside the app',
      lock: { holderRowId: null, holder: 'a session outside the app' },
      project: 'app',
      text: [
        'Ledger writer lock: held by a session outside the app (session host-a) for 12 s, running `decision decide app`',
        '',
        '"Alpha" (app) — idle',
        '  claim c9 src/** — refactor, 2 min left',
      ],
    },
    {
      name: 'a holder in another project',
      lock: {},
      project: 'tool',
      text: [
        'Ledger writer lock: held by "Alpha" for 12 s, running `decision decide app`',
        '',
        '"Beta" (tool) — idle',
      ],
    },
    {
      name: 'a project with no session',
      lock: {},
      project: 'nowhere',
      text: [
        'Ledger writer lock: held by "Alpha" for 12 s, running `decision decide app`',
        '',
        'No live sessions in nowhere.',
      ],
    },
    {
      name: 'no since and no command',
      lock: { since: null, command: null },
      project: 'app',
      text: [
        'Ledger writer lock: held by "Alpha"',
        '',
        '"Alpha" (app) — idle',
        '  claim c9 src/** — refactor, 2 min left',
        '  holds the ledger writer lock',
      ],
    },
    {
      name: 'an ended holder with no session id',
      lock: { holderRowId: null, holder: 'an ended session', owner: null },
      project: 'tool',
      text: [
        'Ledger writer lock: held by an ended session for 12 s, running `decision decide app`',
        '',
        '"Beta" (tool) — idle',
      ],
    },
  ])('readBoard_Lock: $name', async ({ lock, project, text }) => {
    rows = [
      boardRow({
        rowId: 'rA',
        title: 'Alpha',
        project: 'app',
        claims: [
          {
            id: 'c9',
            project: 'app',
            holder: { rowId: 'rA', agentId: null },
            target: { path: 'src/**' },
            reason: 'refactor',
            expiresAt: START + 90_000,
          },
        ],
      }),
      boardRow({ rowId: 'rB', title: 'Beta', project: 'tool' }),
    ];
    locksAtNextRefresh = [boardLock(lock)];

    const result = await call(READ_BOARD_TOOL, { project });

    expect(textOf(result)).toBe(text.join('\n'));
  });

  it.each<{ heldMs: number; time: string }>([
    { heldMs: -5_000, time: '0 s' },
    { heldMs: MINUTE_MS - 1, time: '59 s' },
    { heldMs: MINUTE_MS, time: '1 min' },
    { heldMs: 60 * MINUTE_MS - 1, time: '59 min' },
    { heldMs: 60 * MINUTE_MS, time: '1 h 0 min' },
    { heldMs: 125 * MINUTE_MS + 30_000, time: '2 h 5 min' },
  ])('readBoard_LockTime: $heldMs ms is $time', async ({ heldMs, time }) => {
    locksAtNextRefresh = [boardLock({ since: START - heldMs, command: null })];

    const result = await call(READ_BOARD_TOOL, {});

    expect(textOf(result)).toBe(
      `Ledger writer lock: held by "Alpha" for ${time}\n\nNo live sessions.`,
    );
  });

  it('readBoard_LockReleased_ShowsNoLockLine', async () => {
    rows = [boardRow({ rowId: 'rA', title: 'Alpha', project: 'app' })];
    locksAtNextRefresh = [boardLock({})];
    await call(READ_BOARD_TOOL, {});

    locksAtNextRefresh = [];
    const result = await call(READ_BOARD_TOOL, {});

    expect(textOf(result)).toBe('"Alpha" (app) — idle');
  });

  it.each<{
    name: string;
    args: unknown;
    text: string;
    isError: boolean;
    left: string[];
  }>([
    {
      name: 'by target',
      args: { target: 'a.ts' },
      text: 'Released 1 claim(s).',
      isError: false,
      left: ['branch:main'],
    },
    {
      name: 'every claim',
      args: {},
      text: 'Released 2 claim(s).',
      isError: false,
      left: [],
    },
    {
      name: 'an unparsable target',
      args: { target: 'resource:' },
      text: 'Not a claim target: resource:.',
      isError: true,
      left: ['src/a.ts', 'branch:main'],
    },
  ])('releaseClaim: $name', async ({ args, text, isError, left }) => {
    await claimAs('rA', 'sub-1', { path: 'src/a.ts' });
    await claimAs('rA', null, { branch: 'main' });

    const result = await call(RELEASE_CLAIM_TOOL, args);

    expect(textOf(result)).toBe(text);
    expect(result.isError === true).toBe(isError);
    expect(
      (await claims.live(null)).map(({ target }) => claimTargetText(target)),
    ).toEqual(left);
  });
});
