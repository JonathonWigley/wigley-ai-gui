import { describe, expect, it, vi } from 'vitest';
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
import { type ChatMainExports, chatMainKey } from '../../chat/contract';
import {
  type MailboxMainExports,
  mailboxMainKey,
} from '../../mailbox/contract';
import {
  type ContributeToolsOptions,
  type SessionsMainExports,
  sessionsMainKey,
  sessionsRowsSlot,
  type ToolDefinition,
} from '../../sessions/contract';
import { sessionRow } from '../../sessions/contract.test-support';
import {
  type WorkflowMainExports,
  workflowMainKey,
} from '../../workflow/contract';
import {
  BOARD_HOOK_POST,
  BOARD_HOOK_PRE,
  type BoardMainExports,
} from '../contract';
import { type Claims, CLAIMS_FILE } from './claims';
import { boardMainPart } from './start';

// The claims the part under test made, so a test can claim as its tools do.
const captured = vi.hoisted(() => ({ claims: null as Claims | null }));
vi.mock('./claims', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./claims')>();
  return {
    ...actual,
    createClaims(...args: Parameters<typeof actual.createClaims>) {
      const claims = actual.createClaims(...args);
      captured.claims = claims;
      return claims;
    },
  };
});

const CLAIMS_PATH = `/data/board/${CLAIMS_FILE}`;

// A macrotask, so every pending promise chain settles first.
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

// What the part handed sessions: each contributed tool with its turn role,
// and each hook name.
interface Registered {
  tools: { name: string; role: string | undefined }[];
  hooks: string[];
}

function startBoard(options: { demo: boolean }) {
  const registered: Registered = { tools: [], hooks: [] };
  const state = createSlotStore(() => undefined);
  state
    .publish(sessionsRowsSlot)
    .set('rA', sessionRow('rA', { projectDir: '/r/rA' }));
  const git = {
    topLevel: async (folder: string) => folder,
    currentBranch: async () => null,
    changedPaths: async () => [] as string[],
    hasUpstream: async () => false,
    unpushedPaths: async () => [] as string[],
  };
  const harness = startMainPart(boardMainPart, {
    dependencies: [
      fakeDependency(
        sessionsMainKey,
        () =>
          ({
            project: () => 'game',
            titles: () => null,
            label: (rowId: string) => rowId,
            contributeTools(
              tools: ToolDefinition[],
              _start: unknown,
              contributeOptions?: ContributeToolsOptions,
            ) {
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
          }) as unknown as SessionsMainExports,
      ),
      fakeDependency(
        workflowMainKey,
        () =>
          ({
            flows: () => [],
            stageFinishes: () => false,
          }) as unknown as WorkflowMainExports,
      ),
      fakeDependency(
        chatMainKey,
        () =>
          ({ toolCaller: async () => null }) as unknown as ChatMainExports,
      ),
      fakeDependency(
        mailboxMainKey,
        () =>
          ({
            send: async () => ({ ok: false, refusal: 'not faked' }),
          }) as unknown as MailboxMainExports,
      ),
    ],
    services: {
      git: git as unknown as Git,
      agentHarnesses: harnessRegistryOf(
        options.demo
          ? [{ id: DEMO_HARNESS_ID } as unknown as AgentHarness]
          : [],
      ),
    },
    state,
  });
  const claims = captured.claims;
  if (claims === null) {
    throw new Error('the board made no claims');
  }
  const board = harness
    .started()
    .exports?.(createRegistrations()) as BoardMainExports;
  return { harness, claims, board, registered };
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

  it('sessionEnded_EndsTheRowsClaimsAndDropsItsRow', async () => {
    const { harness, claims, board } = startBoard({ demo: false });
    await claims.claim({
      project: 'game',
      holder: { rowId: 'rA', agentId: null },
      target: { path: 'src/**' },
      reason: 'editing',
      minutes: null,
    });
    await settle();
    const rowsBefore = board.rows(null).map(({ rowId }) => rowId);

    harness.emit('sessions.ended', { sessionId: 'rA' });
    await settle();

    expect(rowsBefore).toEqual(['rA']);
    expect(await claims.live(null)).toEqual([]);
    expect(board.rows(null)).toEqual([]);
    await harness.stop();
  });

  it.each<{ name: string; demo: boolean; isWritten: boolean }>([
    { name: 'with the demo harness registered', demo: true, isWritten: false },
    { name: 'with no demo running', demo: false, isWritten: true },
  ])('claim_KeepsDemoClaimsInMemory: $name', async ({ demo, isWritten }) => {
    const { harness, claims } = startBoard({ demo });

    const result = await claims.claim({
      project: 'game',
      holder: { rowId: 'rA', agentId: null },
      target: { branch: 'main' },
      reason: 'release',
      minutes: 5,
    });

    expect(result.ok).toBe(true);
    expect(await claims.live(null)).toHaveLength(1);
    expect((await readIfPresent(harness.files, CLAIMS_PATH)) !== null).toBe(
      isWritten,
    );
    await harness.stop();
  });
});
