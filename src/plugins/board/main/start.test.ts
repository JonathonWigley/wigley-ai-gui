import { describe, expect, it } from 'vitest';
import type { AgentHarness } from '../../../contracts/agent';
import { DEMO_HARNESS_ID } from '../../../contracts/demo';
import { readIfPresent } from '../../../contracts/files';
import type { Git } from '../../../contracts/git';
import { harnessRegistryOf } from '../../../shared/agent-harness-registry.test-support';
import {
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { createRegistrations } from '../../../shared/registrations';
import { createSlotStore } from '../../../shared/state/slot-store';
import {
  type ChatSessionInfo,
  chatMainKey,
  chatSessionSlot,
} from '../../chat/contract';
import { mailboxMainKey, type SendRequest } from '../../mailbox/contract';
import {
  EMPTY_MANAGERS_STATE,
  managersEveryRowSlot,
} from '../../managers/contract';
import {
  type AgentSession,
  type ContributeToolsOptions,
  sessionsMainKey,
  sessionsRowsSlot,
  type ToolDefinition,
  type ToolResult,
  type ToolSession,
} from '../../sessions/contract';
import { sessionRow } from '../../sessions/contract.test-support';
import {
  type PoolClone,
  unityPoolSnapshotSlot,
} from '../../unity-pool/contract';
import { workflowMainKey } from '../../workflow/contract';
import {
  BOARD_HOOK_POST,
  BOARD_HOOK_PRE,
  type BoardMainExports,
  type BoardRow,
} from '../contract';
import { GIT_READ_WINDOW_MS } from './board-feed';
import { CLAIMS_FILE } from './claims';
import { boardMainPart } from './start';

const CLAIMS_PATH = `/data/board/${CLAIMS_FILE}`;

// A macrotask, so every pending promise chain settles first.
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

// What the part handed sessions: each contributed tool with its turn role,
// and each hook name.
interface Registered {
  tools: { name: string; role: string | undefined }[];
  hooks: string[];
}

function sessionOf(id: string, hostSessionId: string | null): AgentSession {
  return {
    id,
    info: {
      sessionId: hostSessionId,
      projectDir: `/r/${id}`,
      harness: 'claude',
      rowId: null,
    },
  };
}

// rA and rB both work for manager `m`; clone 2 of pool `ngp` is rA's folder,
// claimed by host session `host-2`.
function startBoard(options: { demo: boolean }) {
  const registered: Registered = { tools: [], hooks: [] };
  const sent: SendRequest[] = [];
  let startTools: ((session: AgentSession) => ToolSession) | null = null;
  const state = createSlotStore(() => undefined);
  const rows = state.publish(sessionsRowsSlot);
  rows.set('rA', sessionRow('rA', { projectDir: '/r/rA' }));
  state
    .publish(managersEveryRowSlot)
    .set({ ...EMPTY_MANAGERS_STATE, workers: { rA: 'm', rB: 'm' } });
  const clone = {
    number: 2,
    path: '/r/rA',
    claim: {
      kind: 'agent',
      session: 'host-2',
      row: null,
      since: 0,
      renewedAt: 0,
    },
  } as unknown as PoolClone;
  state.publish(unityPoolSnapshotSlot).set({
    pools: [{ pool: 'ngp', updatedAt: 0, clones: [clone], queue: [] }],
  });
  const gitReads: string[] = [];
  const git = {
    topLevel: async (folder: string) => folder,
    currentBranch: async () => null,
    async changedPaths(root: string) {
      gitReads.push(root);
      return ['a.ts'];
    },
    hasUpstream: async () => false,
    unpushedPaths: async () => [] as string[],
  };
  const harness = startMainPart(boardMainPart, {
    dependencies: [
      fakeDependency(sessionsMainKey, () => ({
        project: () => 'game',
        titles: () => null,
        label: (rowId: string) => rowId,
        contributeTools(
          tools: ToolDefinition[],
          start: (session: AgentSession) => ToolSession,
          contributeOptions?: ContributeToolsOptions,
        ) {
          startTools = start;
          for (const { name } of tools) {
            registered.tools.push({
              name,
              role: contributeOptions?.turnRoles?.[name],
            });
          }
          return { dispose() {} };
        },
        addHookHandler(name: string) {
          registered.hooks.push(name);
          return { dispose() {} };
        },
      })),
      fakeDependency(workflowMainKey, () => ({
        flows: () => [],
        stageFinishes: () => false,
      })),
      fakeDependency(chatMainKey, () => ({ toolCaller: async () => null })),
      fakeDependency(mailboxMainKey, () => ({
        async send(request: SendRequest) {
          sent.push(request);
          return {
            ok: true,
            id: sent.length,
            receipts: new Promise(() => {}),
          };
        },
      })),
    ],
    services: {
      git: git as unknown as Git,
      agentHarnesses: harnessRegistryOf(
        options.demo
          ? [{ id: DEMO_HARNESS_ID } as unknown as AgentHarness]
          : [],
      ),
    },
    drive: true,
    state,
  });
  const board = harness
    .started()
    .exports?.(createRegistrations()) as BoardMainExports;
  const claim = (rowId: string, target: string): Promise<ToolResult> => {
    if (startTools === null) {
      throw new Error('the board contributed no tools');
    }
    return startTools(sessionOf(rowId, null)).call(
      'claim',
      { target, reason: 'editing' },
      { toolUseId: null, signal: new AbortController().signal },
    );
  };
  const drive = harness.drive;
  if (drive === null) {
    throw new Error('the harness has no drive');
  }
  return {
    harness,
    board,
    registered,
    sent,
    rows,
    claim,
    drive,
    state,
    gitReads,
  };
}

function statesOf(rows: readonly BoardRow[]): Record<string, string> {
  return Object.fromEntries(rows.map(({ rowId, state }) => [rowId, state]));
}

describe('boardMainPart', () => {
  it('start_ContributesTheToolsAndHooks', async () => {
    const { harness, registered } = startBoard({ demo: false });

    expect(registered).toEqual({
      tools: [
        { name: 'read_board', role: 'reports' },
        { name: 'claim', role: 'reports' },
        { name: 'release_claim', role: 'reports' },
      ],
      hooks: [BOARD_HOOK_PRE, BOARD_HOOK_POST],
    });
    await harness.stop();
  });

  it('rows_FollowTheSessionsEvents', async () => {
    const { harness, board, rows } = startBoard({ demo: false });
    const read = () => statesOf(board.rows(null));

    harness.emit('sessions.connected', sessionOf('rB', 'host-b'));
    const connected = read();
    harness.emit('sessions.closed', { sessionId: 'rB' });
    const closed = read();
    rows.set('rB', sessionRow('rB', { projectDir: '/r/rB' }));
    const reopened = read();
    harness.emit('sessions.ended', { sessionId: 'rB' });
    const ended = read();

    expect([connected, closed, reopened, ended]).toEqual([
      { rA: 'connected', rB: 'connected' },
      { rA: 'connected', rB: 'gone' },
      { rA: 'connected', rB: 'connected' },
      { rA: 'connected' },
    ]);
    await harness.stop();
  });

  it('driveRead_RefreshesThenReturnsTheRows', async () => {
    const { harness, drive } = startBoard({ demo: false });
    await settle();

    const reading = drive.run('read', { project: 'game' });
    await settle();
    harness.advance(GIT_READ_WINDOW_MS);

    expect(((await reading) as BoardRow[]).map(({ rowId }) => rowId)).toEqual([
      'rA',
    ]);
    await harness.stop();
  });

  it.each<{
    name: string;
    happens: (board: ReturnType<typeof startBoard>) => void;
    reads: string[];
  }>([
    {
      name: 'a finished turn',
      happens: ({ harness }) =>
        harness.emit('chat.turnFinished', {
          sessionId: 'rA',
          how: 'idle',
          turn: 1,
          stopped: false,
          mailOnly: false,
          mailTurnReply: null,
          mailIds: [],
        }),
      reads: ['/r/rA'],
    },
    {
      name: 'a chat session state write',
      happens: ({ state }) =>
        state
          .publish(chatSessionSlot)
          .set('rA', { activity: 'working' } as unknown as ChatSessionInfo),
      reads: [],
    },
  ])('gitReads_OfAWrittenClone_After: $name', async ({ happens, reads }) => {
    const started = startBoard({ demo: false });
    const { harness, gitReads } = started;
    const passWindow = async () => {
      await settle();
      harness.advance(GIT_READ_WINDOW_MS);
      await settle();
    };
    await harness.files.makeFolder('/r/rA');
    await harness.files.write('/r/rA/a.ts', '');
    await settle();
    harness.emit('chat.agentEvent', {
      sessionId: 'rA',
      profileDir: null,
      hostSessionId: 'host-a',
      event: {
        type: 'fileWritten',
        at: 0,
        agentId: 'main',
        path: '/r/rA/a.ts',
      },
      replayed: false,
    });
    await passWindow();
    gitReads.length = 0;

    happens(started);
    await passWindow();

    expect(gitReads).toEqual(reads);
    await harness.stop();
  });

  it('locks_NameTheHolderDecisionLockHolderPrints', async () => {
    const { harness, board, drive } = startBoard({ demo: false });
    harness.processes.script('decision', ['lock-holder'], {
      code: 0,
      stdout:
        '{"owner":"host-a","since":"2026-12-01T00:00:00Z","row":"rA","pid":"71","command":"intake add app"}\n',
      stderr: '',
      timedOut: false,
    });
    await settle();

    const reading = drive.run('locks', {});
    await settle();
    harness.advance(GIT_READ_WINDOW_MS);
    const read = await reading;

    expect(board.locks()).toEqual([
      {
        resource: 'ledger writer lock',
        holderRowId: 'rA',
        holder: 'rA',
        owner: 'host-a',
        since: Date.UTC(2026, 11, 1),
        pid: 71,
        command: 'intake add app',
      },
    ]);
    expect(read).toEqual(board.locks());
    await harness.stop();
  });

  it('hostSessionChanged_MakesThePoolClaimThisRows', async () => {
    const { harness, board } = startBoard({ demo: false });
    await settle();
    const before = board.rows(null)[0].clone?.holder;

    harness.emit('sessions.hostSessionChanged', sessionOf('rA', 'host-2'));

    expect([before, board.rows(null)[0].clone?.holder]).toEqual([
      'other',
      'this',
    ]);
    await harness.stop();
  });

  it('claim_Overlap_SendsClaimConflictToTheCommonManager', async () => {
    const { harness, sent, claim, drive } = startBoard({ demo: false });
    await claim('rB', 'branch:main');

    const result = await drive.run('claim', {
      row: 'rA',
      target: 'branch:main',
      reason: 'release',
    });
    await settle();

    expect(result).toEqual({
      id: expect.any(String),
      overlaps: [expect.any(String)],
    });
    expect(sent.map(({ to, kind, data }) => ({ to, kind, data }))).toEqual([
      {
        to: ['m'],
        kind: 'claim-conflict',
        data: {
          kind: 'claim-conflict',
          rowIds: ['rA', 'rB'],
          target: 'branch:main',
        },
      },
    ]);
    await harness.stop();
  });

  it('sessionEnded_EndsTheRowsClaimsAndDropsItsRow', async () => {
    const { harness, board, claim } = startBoard({ demo: false });
    await claim('rA', 'branch:main');
    await settle();
    const rowsBefore = board.rows(null).map(({ rowId }) => rowId);

    harness.emit('sessions.ended', { sessionId: 'rA' });
    await settle();

    expect(rowsBefore).toEqual(['rA']);
    expect(
      JSON.parse((await readIfPresent(harness.files, CLAIMS_PATH)) ?? ''),
    ).toEqual([]);
    expect(board.rows(null)).toEqual([]);
    await harness.stop();
  });

  it.each<{ name: string; demo: boolean; isWritten: boolean }>([
    { name: 'with the demo harness registered', demo: true, isWritten: false },
    { name: 'with no demo running', demo: false, isWritten: true },
  ])('claim_KeepsDemoClaimsInMemory: $name', async ({ demo, isWritten }) => {
    const { harness, claim } = startBoard({ demo });

    const result = await claim('rA', 'branch:main');

    expect(result.isError).not.toBe(true);
    expect((await readIfPresent(harness.files, CLAIMS_PATH)) !== null).toBe(
      isWritten,
    );
    await harness.stop();
  });
});
