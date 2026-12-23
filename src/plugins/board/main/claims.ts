import type { Clock, RandomHex } from '../../../contracts/ambient';
import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import { isJsonObject } from '../../../shared/json';
import { createSerialQueue } from '../../../shared/serial-queue';
import {
  type Claim,
  type ClaimHolder,
  type ClaimTarget,
  claimTargetText,
} from '../contract';
import { claimCoversPath, claimTargetsOverlap } from './claim-targets';

export const CLAIMS_FILE = 'claims.json';

// How `covering` reads its path: `exact` names one path, `under` any path
// below it (`''` is the repo root), `pattern` any path it matches as a glob.
export type PathMatch = 'exact' | 'under' | 'pattern';

const MINUTE_MS = 60_000;
const TARGET_KINDS = ['path', 'branch', 'resource'] as const;

// Where the claims are kept: `load` returns the last saved list, expired
// claims included, [] before any save; `save` replaces it whole, after every
// earlier save; `settled` resolves once every save asked so far has settled.
export interface ClaimStore {
  load(): Promise<readonly Claim[]>;
  save(claims: readonly Claim[]): Promise<void>;
  settled(): Promise<void>;
}

// `project` is the holder's project; `minutes` null takes the
// `board.claimMinutes` setting.
export interface ClaimRequest {
  readonly project: string;
  readonly holder: ClaimHolder;
  readonly target: ClaimTarget;
  readonly reason: string;
  readonly minutes: number | null;
}

// `overlaps` are the live claims of other rows in the claim's project whose
// targets overlap its own.
export type ClaimResult =
  | {
      readonly ok: true;
      readonly claim: Claim;
      readonly overlaps: readonly Claim[];
    }
  | { readonly ok: false; readonly refusal: string };

// Reads leave out expired claims; calls run one at a time, in call order.
export interface Claims {
  // Renews the claim the same holder already holds on the target in the
  // project (its id kept), else adds one with a fresh id.
  claim(request: ClaimRequest): Promise<ClaimResult>;
  // Ends the row's claims on `target`, whichever of its agents made them, or
  // every claim of the row for null; returns the ended claims.
  release(rowId: string, target: ClaimTarget | null): Promise<readonly Claim[]>;
  // The live claims of `project`, every project's for null.
  live(project: string | null): Promise<readonly Claim[]>;
  // Other rows' live claims in `project` naming the repo-relative `path`, read
  // as `match` says.
  covering(
    project: string,
    path: string,
    match: PathMatch,
    askerRowId: string,
  ): Promise<readonly Claim[]>;
  endSession(rowId: string): Promise<void>;
}

export interface ClaimsDeps {
  // Read at each call, so a demo's claims go to a memory store.
  store: () => ClaimStore;
  clock: Clock;
  randomHex: RandomHex;
  claimMinutes: () => number;
}

// A `claims.json` it cannot read or parse loads as no claims, logged.
export function createFileClaimStore(data: Files, log: PluginLog): ClaimStore {
  const writes = createSerialQueue();
  let saved: Promise<readonly Claim[]> | null = null;
  const readSaved = async (): Promise<readonly Claim[]> => {
    let claims: readonly Claim[] | null;
    try {
      const text = await readIfPresent(data, CLAIMS_FILE);
      claims = text === null ? [] : parsedClaims(text);
    } catch {
      claims = null;
    }
    if (claims === null) {
      log(`${CLAIMS_FILE} unreadable; starting with no claims`);
      return [];
    }
    return claims;
  };
  return {
    load() {
      saved ??= readSaved();
      return saved;
    },
    save(claims) {
      const copy = [...claims];
      saved = Promise.resolve(copy);
      return writes.run(() =>
        data.write(CLAIMS_FILE, JSON.stringify(copy, null, 2)),
      );
    },
    settled: () => writes.settled(),
  };
}

export function minutesLeft(expiresAt: number, now: number): number {
  return Math.max(1, Math.ceil((expiresAt - now) / MINUTE_MS));
}

export function createMemoryClaimStore(): ClaimStore {
  let saved: readonly Claim[] = [];
  return {
    load: async () => saved,
    async save(claims) {
      saved = [...claims];
    },
    settled: async () => undefined,
  };
}

export function createClaims(deps: ClaimsDeps): Claims {
  const calls = createSerialQueue();

  const liveIn = async (
    store: ClaimStore,
  ): Promise<{ now: number; live: Claim[] }> => {
    const saved = await store.load();
    const now = deps.clock.now();
    return { now, live: saved.filter((claim) => claim.expiresAt > now) };
  };

  const freshId = (claims: readonly Claim[]): string => {
    let id = deps.randomHex();
    while (claims.some((claim) => claim.id === id)) {
      id = deps.randomHex();
    }
    return id;
  };

  const release = (
    rowId: string,
    target: ClaimTarget | null,
  ): Promise<readonly Claim[]> =>
    calls.run(async () => {
      const store = deps.store();
      const { live } = await liveIn(store);
      const released = live.filter(
        (claim) =>
          claim.holder.rowId === rowId &&
          (target === null || isSameTarget(claim.target, target)),
      );
      if (released.length > 0) {
        await store.save(live.filter((claim) => !released.includes(claim)));
      }
      return released;
    });

  return {
    async claim(request) {
      const refusal = claimRefusal(request);
      if (refusal !== null) {
        return { ok: false, refusal };
      }
      return calls.run(async (): Promise<ClaimResult> => {
        const store = deps.store();
        const { now, live } = await liveIn(store);
        const renewed = live.find(
          (claim) =>
            claim.project === request.project &&
            isSameHolder(claim.holder, request.holder) &&
            isSameTarget(claim.target, request.target),
        );
        const minutes = request.minutes ?? deps.claimMinutes();
        const claim: Claim = {
          id: renewed?.id ?? freshId(live),
          project: request.project,
          holder: request.holder,
          target: request.target,
          reason: request.reason.trim(),
          expiresAt: now + minutes * MINUTE_MS,
        };
        const others = live.filter((kept) => kept !== renewed);
        await store.save([...others, claim]);
        const overlaps = others.filter(
          (other) =>
            other.project === claim.project &&
            other.holder.rowId !== claim.holder.rowId &&
            claimTargetsOverlap(other.target, claim.target),
        );
        return { ok: true, claim, overlaps };
      });
    },
    release,
    live: (project) =>
      calls.run(async () => {
        const { live } = await liveIn(deps.store());
        return project === null
          ? live
          : live.filter((claim) => claim.project === project);
      }),
    covering: (project, path, match, askerRowId) =>
      calls.run(async () => {
        const { live } = await liveIn(deps.store());
        const asked: ClaimTarget =
          match === 'under'
            ? { path: path === '' ? '**' : `${path}/**` }
            : { path };
        return live.filter((claim) => {
          const isOthersInProject =
            claim.project === project && claim.holder.rowId !== askerRowId;
          const isNamed =
            match === 'exact'
              ? claimCoversPath(claim.target, path)
              : claimTargetsOverlap(claim.target, asked);
          return isOthersInProject && isNamed;
        });
      }),
    async endSession(rowId) {
      await release(rowId, null);
    },
  };
}

function claimRefusal(request: ClaimRequest): string | null {
  if (request.reason.trim() === '') {
    return 'reason must not be empty.';
  }
  const { minutes } = request;
  const isLeftOutOrWholeAboveZero =
    minutes === null || (Number.isInteger(minutes) && minutes > 0);
  return isLeftOutOrWholeAboveZero
    ? null
    : 'minutes must be a whole number above 0.';
}

function isSameHolder(a: ClaimHolder, b: ClaimHolder): boolean {
  return a.rowId === b.rowId && a.agentId === b.agentId;
}

function isSameTarget(a: ClaimTarget, b: ClaimTarget): boolean {
  return claimTargetText(a) === claimTargetText(b);
}

function isClaimTarget(value: unknown): value is ClaimTarget {
  if (!isJsonObject(value) || Object.keys(value).length !== 1) {
    return false;
  }
  return TARGET_KINDS.some((kind) => typeof value[kind] === 'string');
}

function isClaimHolder(value: unknown): value is ClaimHolder {
  return (
    isJsonObject(value) &&
    typeof value.rowId === 'string' &&
    (value.agentId === null || typeof value.agentId === 'string')
  );
}

function isClaim(value: unknown): value is Claim {
  if (!isJsonObject(value)) {
    return false;
  }
  const hasTexts = [value.id, value.project, value.reason].every(
    (text) => typeof text === 'string',
  );
  return (
    hasTexts &&
    isClaimHolder(value.holder) &&
    isClaimTarget(value.target) &&
    typeof value.expiresAt === 'number'
  );
}

// Null when `text` is not a JSON array of claims.
function parsedClaims(text: string): readonly Claim[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  return Array.isArray(parsed) && parsed.every(isClaim) ? parsed : null;
}
