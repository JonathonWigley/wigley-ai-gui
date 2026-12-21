import { beforeEach, describe, expect, it } from 'vitest';
import {
  createMemoryFiles,
  type MemoryFiles,
} from '../../../shared/memory-files';
import type { Claim, ClaimHolder, ClaimTarget } from '../contract';
import {
  type ClaimRequest,
  type Claims,
  type ClaimStore,
  CLAIMS_FILE,
  createClaims,
  createFileClaimStore,
  createMemoryClaimStore,
  type PathMatch,
} from './claims';

const MINUTE_MS = 60_000;
const CLAIM_MINUTES = 30;
const PROJECT = 'game';

const MAIN_A: ClaimHolder = { rowId: 'rA', agentId: null };
const SUB_A: ClaimHolder = { rowId: 'rA', agentId: 'sub-1' };
const MAIN_B: ClaimHolder = { rowId: 'rB', agentId: null };
const SUB_B: ClaimHolder = { rowId: 'rB', agentId: 'sub-2' };

let now: number;
let files: MemoryFiles;
let logs: string[];
let nextHex: number;

function request(
  holder: ClaimHolder,
  target: ClaimTarget,
  fields: Partial<ClaimRequest> = {},
): ClaimRequest {
  return {
    project: PROJECT,
    holder,
    target,
    reason: 'editing',
    minutes: null,
    ...fields,
  };
}

// The claim of a request that must be granted.
async function granted(claims: Claims, asked: ClaimRequest): Promise<Claim> {
  const result = await claims.claim(asked);
  if (!result.ok) {
    throw new Error(result.refusal);
  }
  return result.claim;
}

function ids(claims: readonly Claim[]): string[] {
  return claims.map((claim) => claim.id).toSorted();
}

beforeEach(() => {
  now = 1_000;
  files = createMemoryFiles();
  logs = [];
  nextHex = 1;
});

function claimsOver(store: ClaimStore): Claims {
  return createClaims({
    store: () => store,
    clock: { now: () => now },
    randomHex: () => `id${nextHex++}`,
    claimMinutes: () => CLAIM_MINUTES,
  });
}

describe.each<{ name: string; create(): ClaimStore }>([
  {
    name: 'file store',
    create: () => createFileClaimStore(files, (line) => logs.push(line)),
  },
  { name: 'memory store', create: () => createMemoryClaimStore() },
])('createClaims over the $name', ({ create }) => {
  let claims: Claims;

  beforeEach(() => {
    claims = claimsOver(create());
  });

  it('claim_RenewsTheSameHoldersTarget', async () => {
    const first = await granted(
      claims,
      request(MAIN_A, { path: 'src/a.ts' }, { reason: 'first' }),
    );
    now += MINUTE_MS;

    const renewed = await granted(
      claims,
      request(MAIN_A, { path: 'src/a.ts' }, { reason: ' second ', minutes: 5 }),
    );

    expect(renewed).toEqual({
      ...first,
      reason: 'second',
      expiresAt: now + 5 * MINUTE_MS,
    });
    expect(await claims.live(null)).toEqual([renewed]);
  });

  it('claim_ReturnsOtherRowsOverlapsOnly', async () => {
    const othersClaim = await granted(
      claims,
      request(MAIN_A, { path: 'src/a.ts' }),
    );
    await granted(claims, request(SUB_B, { path: 'src/ui/b.ts' }));
    await granted(claims, request(MAIN_A, { path: 'docs/**' }));
    await granted(
      claims,
      request(
        { rowId: 'rC', agentId: null },
        { path: 'src/a.ts' },
        {
          project: 'other',
        },
      ),
    );

    const result = await claims.claim(request(MAIN_B, { path: 'src/**' }));

    expect(result).toEqual({
      ok: true,
      claim: expect.objectContaining({ target: { path: 'src/**' } }),
      overlaps: [othersClaim],
    });
  });

  it.each<{ name: string; fields: Partial<ClaimRequest>; refusal: string }>([
    {
      name: 'an empty reason',
      fields: { reason: '' },
      refusal: 'reason must not be empty.',
    },
    {
      name: 'a blank reason',
      fields: { reason: '  ' },
      refusal: 'reason must not be empty.',
    },
    {
      name: 'zero minutes',
      fields: { minutes: 0 },
      refusal: 'minutes must be a whole number above 0.',
    },
    {
      name: 'negative minutes',
      fields: { minutes: -1 },
      refusal: 'minutes must be a whole number above 0.',
    },
    {
      name: 'fractional minutes',
      fields: { minutes: 1.5 },
      refusal: 'minutes must be a whole number above 0.',
    },
  ])('claim_Refuses: $name', async ({ fields, refusal }) => {
    const result = await claims.claim(
      request(MAIN_A, { path: 'src/a.ts' }, fields),
    );

    expect(result).toEqual({ ok: false, refusal });
    expect(await claims.live(null)).toEqual([]);
  });

  it('claim_MinutesLeftOut_TakesTheSetting', async () => {
    const claim = await granted(claims, request(MAIN_A, { branch: 'main' }));

    expect(claim.expiresAt).toBe(now + CLAIM_MINUTES * MINUTE_MS);
  });

  it.each<{
    name: string;
    target: ClaimTarget | null;
    released: string[];
    left: string[];
  }>([
    {
      name: 'by target, whichever agent made it',
      target: { path: 'src/a.ts' },
      released: ['id1', 'id2'],
      left: ['id3', 'id4'],
    },
    {
      name: 'every claim of the row',
      target: null,
      released: ['id1', 'id2', 'id3'],
      left: ['id4'],
    },
    {
      name: 'a target the row does not hold',
      target: { resource: 'selftest' },
      released: [],
      left: ['id1', 'id2', 'id3', 'id4'],
    },
  ])('release: $name', async ({ target, released, left }) => {
    await granted(claims, request(MAIN_A, { path: 'src/a.ts' }));
    await granted(claims, request(SUB_A, { path: 'src/a.ts' }));
    await granted(claims, request(MAIN_A, { branch: 'main' }));
    await granted(claims, request(MAIN_B, { path: 'src/a.ts' }));

    const ended = await claims.release('rA', target);

    expect(ids(ended)).toEqual(released);
    expect(ids(await claims.live(null))).toEqual(left);
  });

  it.each<{ name: string; at: number; isLive: boolean }>([
    { name: 'a moment before expiry', at: -1, isLive: true },
    { name: 'at expiry', at: 0, isLive: false },
  ])('reads_DropExpiredClaimsAtOnce: $name', async ({ at, isLive }) => {
    const held = await granted(
      claims,
      request(MAIN_A, { path: 'src/**' }, { minutes: 1 }),
    );
    now = held.expiresAt + at;
    const expected = isLive ? [held] : [];

    const live = await claims.live(PROJECT);
    const covering = await claims.covering(PROJECT, 'src/a.ts', 'exact', 'rC');
    const result = await claims.claim(request(MAIN_B, { path: 'src/b.ts' }));

    expect(live).toEqual(expected);
    expect(covering).toEqual(expected);
    expect(result).toEqual(
      expect.objectContaining({ ok: true, overlaps: expected }),
    );
  });

  it.each<{
    name: string;
    project: string;
    path: string;
    match: PathMatch;
    asker: string;
    expected: string[];
  }>([
    {
      name: 'a file a glob names',
      project: PROJECT,
      path: 'src/ui/a.ts',
      match: 'exact',
      asker: 'rC',
      expected: ['id1'],
    },
    {
      name: 'a file a literal names',
      project: PROJECT,
      path: 'docs/readme.md',
      match: 'exact',
      asker: 'rC',
      expected: ['id2'],
    },
    {
      name: 'a folder, under',
      project: PROJECT,
      path: 'docs',
      match: 'under',
      asker: 'rC',
      expected: ['id2'],
    },
    {
      name: 'the repo root, under',
      project: PROJECT,
      path: '',
      match: 'under',
      asker: 'rC',
      expected: ['id1', 'id2'],
    },
    {
      name: 'a file a glob path matches, as a pattern',
      project: PROJECT,
      path: 'docs/*.md',
      match: 'pattern',
      asker: 'rC',
      expected: ['id2'],
    },
    {
      name: 'a glob path, exact',
      project: PROJECT,
      path: 'docs/*.md',
      match: 'exact',
      asker: 'rC',
      expected: [],
    },
    {
      name: "the asker's own claim",
      project: PROJECT,
      path: 'src/ui/a.ts',
      match: 'exact',
      asker: 'rA',
      expected: [],
    },
    {
      name: 'another project',
      project: 'other',
      path: 'src/ui/a.ts',
      match: 'exact',
      asker: 'rC',
      expected: [],
    },
  ])(
    'covering_OtherRowsClaims: $name',
    async ({ project, path, match, asker, expected }) => {
      await granted(claims, request(MAIN_A, { path: 'src/**' }));
      await granted(claims, request(MAIN_B, { path: 'docs/readme.md' }));
      await granted(claims, request(MAIN_B, { branch: 'docs' }));

      expect(ids(await claims.covering(project, path, match, asker))).toEqual(
        expected,
      );
    },
  );

  it('endSession_EndsTheRowsClaims', async () => {
    await granted(claims, request(MAIN_A, { path: 'src/a.ts' }));
    await granted(claims, request(SUB_A, { resource: 'selftest' }));
    const kept = await granted(claims, request(MAIN_B, { path: 'src/b.ts' }));

    await claims.endSession('rA');

    expect(await claims.live(null)).toEqual([kept]);
  });
});

describe('createFileClaimStore', () => {
  it('load_UnreadableFile_StartsEmptyAndLogs', async () => {
    await files.write(CLAIMS_FILE, '[{"id": 3}]');
    const claims = claimsOver(
      createFileClaimStore(files, (line) => logs.push(line)),
    );

    expect(await claims.live(null)).toEqual([]);
    expect(logs).toEqual(['claims.json unreadable; starting with no claims']);
  });

  it('save_ThenLoad_KeepsTheLiveClaims', async () => {
    const store = createFileClaimStore(files, (line) => logs.push(line));
    const claims = claimsOver(store);
    const expiring = await granted(
      claims,
      request(MAIN_A, { path: 'src/a.ts' }, { minutes: 1 }),
    );
    now = expiring.expiresAt;
    const kept = await granted(claims, request(MAIN_B, { branch: 'main' }));
    await store.settled();

    const reloaded = createFileClaimStore(files, (line) => logs.push(line));

    expect(await reloaded.load()).toEqual([kept]);
  });
});
