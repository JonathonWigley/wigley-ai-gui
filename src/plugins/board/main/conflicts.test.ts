import { beforeEach, describe, expect, it } from 'vitest';
import { posixPaths } from '../../../shared/paths/posix-paths';
import type { SendRequest, SendResult } from '../../mailbox/contract';
import type { AgentSession } from '../../sessions/contract';
import type { Claim } from '../contract';
import type { Touch } from './board-rows';
import { createBoardTools } from './board-tools';
import { createClaims, createMemoryClaimStore } from './claims';
import { type ConflictSource, createConflictSender } from './conflicts';
import { createHookHandlers } from './hook-handlers';

const TITLES: Record<string, string> = {
  rA: 'Alpha',
  rB: 'Beta',
  rC: 'Gamma',
  rM: 'Lead',
  rN: 'Other lead',
  rX: 'Loner',
  rY: 'Drifter',
};

// managers.everyRow's worker → manager map: rA and rB work for rM, rC for rN.
const WORKERS: Record<string, string> = { rA: 'rM', rB: 'rM', rC: 'rN' };

const CLAIM_B: ConflictSource = { claimId: 'cB' };
const TOUCH_ROOT = '/r/app';
const TOUCH_B: ConflictSource = {
  touch: { rowId: 'rB', root: TOUCH_ROOT, path: 'src/a.ts' },
};

let liveClaims: Claim[];
let touches: Touch[];
let sent: SendRequest[];
let answer: (request: SendRequest) => Promise<SendResult>;
let logs: string[];

function claimOf(id: string, rowId: string): Claim {
  return {
    id,
    project: 'app',
    holder: { rowId, agentId: null },
    target: { path: 'src/**' },
    reason: 'refactor',
    expiresAt: Number.MAX_SAFE_INTEGER,
  };
}

function stored(id: number): SendResult {
  return { ok: true, id, receipts: Promise.resolve([]) };
}

function sender() {
  return createConflictSender({
    send(request) {
      sent.push(request);
      return answer(request);
    },
    claims: { live: async () => liveClaims },
    feed: {
      uncommittedByOthers: (rowId, root, paths) =>
        touches.filter(
          (touch) =>
            root === TOUCH_ROOT &&
            touch.rowId !== rowId &&
            paths.includes(touch.path),
        ),
    },
    workers: () => WORKERS,
    title: (rowId) => TITLES[rowId],
    log: (message) => logs.push(message),
  });
}

beforeEach(() => {
  liveClaims = [claimOf('cB', 'rB')];
  touches = [{ path: 'src/a.ts', rowId: 'rB', agentId: 'main', at: 1 }];
  sent = [];
  answer = async () => stored(sent.length);
  logs = [];
});

describe('createConflictSender', () => {
  it.each<{
    name: string;
    rowIds: readonly [string, string];
    expected: SendRequest[];
  }>([
    {
      name: 'two workers of one manager',
      rowIds: ['rA', 'rB'],
      expected: [
        {
          from: { app: 'board' },
          to: ['rM'],
          kind: 'claim-conflict',
          body: '"Alpha" and "Beta" overlap on src/a.ts.',
          refs: [],
          important: false,
          replyTo: null,
          forwardOf: null,
          answerBy: null,
          onNoAnswer: null,
          key: null,
          data: {
            kind: 'claim-conflict',
            rowIds: ['rA', 'rB'],
            target: 'src/a.ts',
          },
        },
      ],
    },
    { name: 'workers of two managers', rowIds: ['rA', 'rC'], expected: [] },
    { name: 'a worker and its manager', rowIds: ['rA', 'rM'], expected: [] },
    { name: 'two unmanaged rows', rowIds: ['rX', 'rY'], expected: [] },
  ])('overlap_SendsToTheCommonManager: $name', async ({ rowIds, expected }) => {
    await sender().overlap(rowIds, 'src/a.ts', CLAIM_B);

    expect(sent).toEqual(expected);
  });

  it.each<{
    name: string;
    source: ConflictSource;
    endSource: () => void;
  }>([
    {
      name: 'a claim',
      source: CLAIM_B,
      endSource: () => {
        liveClaims = [];
      },
    },
    {
      name: 'a touch',
      source: TOUCH_B,
      endSource: () => {
        touches = [];
      },
    },
  ])(
    'overlap_SendsOncePerSourceWhileItLives: $name',
    async ({ source, endSource }) => {
      const conflicts = sender();

      await conflicts.overlap(['rA', 'rB'], 'src/a.ts', source);
      await conflicts.overlap(['rB', 'rA'], 'src/a.ts', source);
      const sentWhileLive = sent.length;
      endSource();
      await conflicts.overlap(['rA', 'rB'], 'src/a.ts', source);

      expect(sentWhileLive).toBe(1);
      expect(sent).toHaveLength(2);
    },
  );

  it.each<{
    name: string;
    fail: (request: SendRequest) => Promise<SendResult>;
    log: string;
  }>([
    {
      name: 'refused',
      fail: async () => ({ ok: false, refusal: 'over the send limit' }),
      log: 'claim-conflict not sent to rM: over the send limit',
    },
    {
      name: 'rejected',
      fail: async () => {
        throw new Error('the mailbox stopped');
      },
      log: 'claim-conflict not sent to rM: the mailbox stopped',
    },
  ])('overlap_TriesAgainAfterAFailedSend: $name', async ({ fail, log }) => {
    const conflicts = sender();
    answer = fail;

    await conflicts.overlap(['rA', 'rB'], 'src/a.ts', CLAIM_B);
    answer = async () => stored(sent.length);
    await conflicts.overlap(['rA', 'rB'], 'src/a.ts', CLAIM_B);
    await conflicts.overlap(['rA', 'rB'], 'src/a.ts', CLAIM_B);

    expect(logs).toEqual([log]);
    expect(sent).toHaveLength(2);
  });

  it('overlap_ClaimTimeThenWarningOnOneClaimSendsOnce', async () => {
    let now = 1_000;
    let nextHex = 0;
    const store = createMemoryClaimStore();
    const claims = createClaims({
      store: () => store,
      clock: { now: () => now },
      randomHex: () => `c${nextHex++}`,
      claimMinutes: () => 30,
    });
    const feed = {
      refresh: async () => undefined,
      rows: () => [],
      locks: () => [],
      noteTouched: () => undefined,
      uncommittedByOthers: () => [],
      projectOfClone: async () => 'app',
      freshen: async () => undefined,
    };
    const conflicts = createConflictSender({
      send: async (request) => {
        sent.push(request);
        return stored(sent.length);
      },
      claims,
      feed,
      workers: () => WORKERS,
      title: (rowId) => TITLES[rowId],
      log: (message) => logs.push(message),
    });
    const git = {
      topLevel: async (folder: string) =>
        folder.startsWith('/r/app') ? '/r/app' : null,
    };
    const deps = {
      claims,
      feed,
      conflicts,
      git,
      files: {
        stat: async () => ({ isFolder: true, isLink: false }),
        realPath: async (path: string) => path,
      },
      paths: posixPaths,
      clock: { now: () => now },
      title: (rowId: string) => TITLES[rowId],
      project: () => 'app',
      toolCaller: async () => null,
    };
    const sessionOf = (id: string): AgentSession => ({
      id,
      info: {
        sessionId: null,
        projectDir: '/r/app',
        harness: null,
        rowId: null,
      },
    });
    const call = (rowId: string, args: unknown) =>
      createBoardTools(deps)
        .startSession(sessionOf(rowId))
        .call('claim', args, {
          toolUseId: null,
          signal: new AbortController().signal,
        });
    const hooks = createHookHandlers({
      ...deps,
      log: (message) => logs.push(message),
    });

    await call('rB', { target: 'src/**', reason: 'refactor' });
    await call('rA', { target: 'src/a.ts', reason: 'fix' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    now += 60_000;
    const warning = await hooks.pre(sessionOf('rA'), {
      tool: 'edit',
      paths: ['/r/app/src/a.ts'],
      agentId: null,
      cwd: '/r/app',
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(warning.text).not.toBeNull();
    expect(sent.map(({ data }) => data)).toEqual([
      { kind: 'claim-conflict', rowIds: ['rA', 'rB'], target: 'src/a.ts' },
    ]);
  });
});
