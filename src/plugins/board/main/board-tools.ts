import { MAIN_AGENT_ID } from '../../../contracts/agent';
import type { Clock } from '../../../contracts/ambient';
import type { Git } from '../../../contracts/git';
import type { Paths } from '../../../contracts/paths';
import { capitalised } from '../../../shared/capitalised';
import { isJsonObject, type JsonObject } from '../../../shared/json';
import {
  type AgentSession,
  errorResult,
  textResult,
  type ToolCallContext,
  type ToolDefinition,
  type ToolResult,
  type ToolSession,
} from '../../sessions/contract';
import {
  type BoardClone,
  type BoardLock,
  type BoardRow,
  type Claim,
  type ClaimTarget,
  claimTargetText,
} from '../contract';
import type { BoardFeed } from './board-feed';
import { parseClaimTarget } from './claim-targets';
import { type ClaimResult, type Claims, minutesLeft } from './claims';
import type { ConflictSender } from './conflicts';
import { folderHolding, type RealPathDeps, realPathOf } from './real-paths';

export const READ_BOARD_TOOL = 'read_board';
export const CLAIM_TOOL = 'claim';
export const RELEASE_CLAIM_TOOL = 'release_claim';

const NO_PROJECT = 'no project';

const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;

const READ_BOARD_DEFINITION: ToolDefinition = {
  name: READ_BOARD_TOOL,
  description:
    'Reads the board the app keeps: which session holds the ledger writer lock, for how long and the command it runs, then every live session, in attention order: its state and workflow step, folder, branch, pool clone and its holder, manager, uncommitted files with the session that wrote each, unpushed files, and live claims. project narrows the sessions to one project. Read it before asking another session anything it shows; it can lag, so check what you rely on.',
  inputSchema: {
    type: 'object',
    properties: {
      project: { type: 'string' },
    },
    additionalProperties: false,
  },
};

const CLAIM_DEFINITION: ToolDefinition = {
  name: CLAIM_TOOL,
  description:
    "Claims a path glob (relative to your folder, or absolute in any clone of your project; a folder claims everything below it), branch:<name> or resource:<name> for reason, for minutes (the setting board.claimMinutes when left out). Claims are advisory: another session about to edit or commit a claimed path is warned to ask you. Claiming the same target again renews it. Returns the claim and any other session's claim it overlaps.",
  inputSchema: {
    type: 'object',
    properties: {
      target: { type: 'string' },
      reason: { type: 'string' },
      minutes: { type: 'integer', minimum: 1 },
    },
    required: ['target', 'reason'],
    additionalProperties: false,
  },
};

const RELEASE_CLAIM_DEFINITION: ToolDefinition = {
  name: RELEASE_CLAIM_TOOL,
  description:
    "Ends this session's claims on target, named as claim names it, or every claim of this session when target is left out. Returns how many ended.",
  inputSchema: {
    type: 'object',
    properties: {
      target: { type: 'string' },
    },
    additionalProperties: false,
  },
};

const BOARD_TOOLS: readonly ToolDefinition[] = [
  READ_BOARD_DEFINITION,
  CLAIM_DEFINITION,
  RELEASE_CLAIM_DEFINITION,
];

const NO_FOLDER_REFUSAL =
  'This session has no folder; claim an absolute path, or a branch: or resource: target.';
const NO_PROJECT_REFUSAL = 'This session has no project to claim in.';
const PROJECT_ERROR = 'project must be a string.';
const TARGET_ERROR = 'target must be a string.';
const REASON_ERROR = 'reason must be a string.';
const MINUTES_ERROR = 'minutes must be a whole number above 0.';

// The prefixes of a branch and a resource target, as `claimTargetText` writes them.
const NAMED_PREFIXES = [
  claimTargetText({ branch: '' }),
  claimTargetText({ resource: '' }),
];

const CLONE_HOLDERS: Readonly<Record<BoardClone['holder'], string>> = {
  this: 'this session',
  other: 'another session',
  user: 'the user',
  none: 'no one',
};

// `title` follows the board's title rule; `project` is a row's project, null
// for a session not connected; `toolCaller` the agent chat's stream names for
// a call.
export interface BoardToolsDeps {
  readonly claims: Pick<Claims, 'claim' | 'release'>;
  readonly feed: Pick<
    BoardFeed,
    'refresh' | 'rows' | 'locks' | 'projectOfClone'
  >;
  readonly conflicts: ConflictSender;
  readonly git: Pick<Git, 'topLevel'>;
  readonly files: RealPathDeps['files'];
  readonly paths: Pick<
    Paths,
    'isAbsolute' | 'join' | 'parent' | 'segmentsBelow'
  >;
  readonly clock: Clock;
  title(rowId: string): string;
  project(rowId: string): string | null;
  toolCaller(sessionId: string, toolUseId: string): Promise<string | null>;
}

// A claim as an agent of a row makes it: `folder` is the row's session
// folder, `agentId` null for its main agent.
export interface AgentClaim {
  readonly rowId: string;
  readonly folder: string | null;
  readonly agentId: string | null;
  readonly target: string;
  readonly reason: string;
  readonly minutes: number | null;
}

// `root` is the top folder of the clone holding a path target, null for a
// branch or a resource.
type TargetOrRefusal =
  | { readonly target: ClaimTarget; readonly root: string | null }
  | { readonly refusal: string };

type ArgsOrError<T> = { readonly args: T } | { readonly error: string };

function fieldsOf(args: unknown): JsonObject {
  return isJsonObject(args) ? args : {};
}

function isAbsent(value: unknown): value is undefined | null {
  return value === undefined || value === null;
}

// The field when it is absent (null) or a string; undefined otherwise.
function optionalString(value: unknown): string | null | undefined {
  if (isAbsent(value)) {
    return null;
  }
  return typeof value === 'string' ? value : undefined;
}

function parseClaimArgs(
  args: unknown,
): ArgsOrError<{ target: string; reason: string; minutes: number | null }> {
  const { target, reason, minutes } = fieldsOf(args);
  if (typeof target !== 'string') {
    return { error: TARGET_ERROR };
  }
  if (typeof reason !== 'string') {
    return { error: REASON_ERROR };
  }
  if (!isAbsent(minutes) && typeof minutes !== 'number') {
    return { error: MINUTES_ERROR };
  }
  return {
    args: {
      target,
      reason,
      minutes: typeof minutes === 'number' ? minutes : null,
    },
  };
}

// `branch:<name>` and `resource:<name>` as `parseClaimTarget` reads them; any
// other text is a path, absolute or relative to `folder`, made relative to
// the clone holding it.
export async function resolveClaimTarget(
  deps: Pick<BoardToolsDeps, 'git' | 'files' | 'paths'>,
  folder: string | null,
  text: string,
): Promise<TargetOrRefusal> {
  const asked = text.trim();
  const notATarget = { refusal: `Not a claim target: ${asked}.` };
  if (NAMED_PREFIXES.some((prefix) => asked.startsWith(prefix))) {
    const named = parseClaimTarget(asked);
    return named === null ? notATarget : { target: named, root: null };
  }
  if (asked === '') {
    return notATarget;
  }
  const isAbsolute = deps.paths.isAbsolute(asked);
  if (folder === null && !isAbsolute) {
    return { refusal: NO_FOLDER_REFUSAL };
  }
  const fullPath =
    isAbsolute || folder === null ? asked : deps.paths.join(folder, asked);
  const real = await realPathOf(deps, fullPath).catch(() => null);
  const root =
    real === null
      ? null
      : await deps.git
          .topLevel(folderHolding(deps.paths, real))
          .catch(() => null);
  const segments =
    real === null || root === null
      ? null
      : deps.paths.segmentsBelow(real.path, root);
  if (root === null || segments === null) {
    return {
      refusal: `${asked} is in no git repo; claim a branch: or resource: target.`,
    };
  }
  const target = parseClaimTarget(segments.join('/'));
  return target === null ? notATarget : { target, root };
}

// Claims as `request` says, a path only in a clone of the row's project, then
// tells the conflict sender of the first overlapping claim of each other row.
export async function claimAsAgent(
  deps: Pick<
    BoardToolsDeps,
    'claims' | 'conflicts' | 'feed' | 'git' | 'files' | 'paths' | 'project'
  >,
  request: AgentClaim,
): Promise<ClaimResult> {
  const resolved = await resolveClaimTarget(
    deps,
    request.folder,
    request.target,
  );
  if ('refusal' in resolved) {
    return { ok: false, refusal: resolved.refusal };
  }
  const project = deps.project(request.rowId);
  if (project === null) {
    return { ok: false, refusal: NO_PROJECT_REFUSAL };
  }
  if (
    resolved.root !== null &&
    (await deps.feed.projectOfClone(resolved.root, project)) !== project
  ) {
    return {
      ok: false,
      refusal: `${request.target.trim()} is outside this session's project.`,
    };
  }
  const result = await deps.claims.claim({
    project,
    holder: { rowId: request.rowId, agentId: request.agentId },
    target: resolved.target,
    reason: request.reason,
    minutes: request.minutes,
  });
  if (result.ok) {
    reportOverlaps(deps.conflicts, result.claim, result.overlaps);
  }
  return result;
}

function reportOverlaps(
  conflicts: ConflictSender,
  claim: Claim,
  overlaps: readonly Claim[],
): void {
  const firstByRow = new Map<string, Claim>();
  for (const overlap of overlaps) {
    if (!firstByRow.has(overlap.holder.rowId)) {
      firstByRow.set(overlap.holder.rowId, overlap);
    }
  }
  const target = claimTargetText(claim.target);
  for (const [rowId, overlap] of firstByRow) {
    void conflicts.overlap([claim.holder.rowId, rowId], target, {
      claimId: overlap.id,
    });
  }
}

// `items`, then `… and <more> more` when `more` is above 0, comma-separated.
function listText(items: readonly string[], more: number): string {
  return [...items, ...(more > 0 ? [`… and ${more} more`] : [])].join(', ');
}

function heldTimeText(ms: number): string {
  if (ms < MINUTE_MS) {
    return `${Math.max(0, Math.floor(ms / SECOND_MS))} s`;
  }
  const minutes = Math.floor((ms % HOUR_MS) / MINUTE_MS);
  return ms < HOUR_MS
    ? `${minutes} min`
    : `${Math.floor(ms / HOUR_MS)} h ${minutes} min`;
}

function lockUseText({ since, command }: BoardLock, now: number): string {
  const time = since === null ? '' : ` for ${heldTimeText(now - since)}`;
  const running = command === null ? '' : `, running \`${command}\``;
  return `${time}${running}`;
}

function lockText(lock: BoardLock, now: number): string {
  const session = lock.owner === null ? '' : ` (session ${lock.owner})`;
  const holder =
    lock.holderRowId === null ? `${lock.holder}${session}` : `"${lock.holder}"`;
  return `${capitalised(lock.resource)}: held by ${holder}${lockUseText(lock, now)}`;
}

function rowText(
  row: BoardRow,
  locks: readonly BoardLock[],
  now: number,
): string {
  const step = row.step === null ? '' : ` · ${row.step}`;
  const lines = [
    `"${row.title}" (${row.project ?? NO_PROJECT}) — ${row.state}${step}`,
  ];
  const place = [
    ...(row.folder === null ? [] : [`folder ${row.folder}`]),
    ...(row.branch === null ? [] : [`branch ${row.branch}`]),
  ];
  if (place.length > 0) {
    lines.push(`  ${place.join(' · ')}`);
  }
  if (row.clone !== null) {
    lines.push(
      `  clone ${row.clone.pool} #${row.clone.number}, held by ${CLONE_HOLDERS[row.clone.holder]}`,
    );
  }
  if (row.manager !== null) {
    lines.push(`  manager "${row.manager}"`);
  }
  if (row.uncommitted.length > 0) {
    const files = row.uncommitted.map((file) =>
      file.by === null ? file.path : `${file.path} (by "${file.by}")`,
    );
    lines.push(`  uncommitted: ${listText(files, row.uncommittedMore)}`);
  }
  if (row.unpushedPaths !== null && row.unpushedPaths.length > 0) {
    lines.push(`  unpushed: ${listText(row.unpushedPaths, row.unpushedMore)}`);
  }
  for (const claim of row.claims) {
    lines.push(
      `  claim ${claim.id} ${claimTargetText(claim.target)} — ${claim.reason}, ${minutesLeft(claim.expiresAt, now)} min left`,
    );
  }
  for (const lock of locks) {
    if (lock.holderRowId === row.rowId) {
      lines.push(`  holds the ${lock.resource}${lockUseText(lock, now)}`);
    }
  }
  return lines.join('\n');
}

function rowsText(
  rows: readonly BoardRow[],
  locks: readonly BoardLock[],
  project: string | null,
  now: number,
): string {
  if (rows.length === 0) {
    return project === null
      ? 'No live sessions.'
      : `No live sessions in ${project}.`;
  }
  return rows.map((row) => rowText(row, locks, now)).join('\n\n');
}

// The board as `read_board` answers it.
export function boardText(
  rows: readonly BoardRow[],
  locks: readonly BoardLock[],
  project: string | null,
  now: number,
): string {
  const board = rowsText(rows, locks, project, now);
  return locks.length === 0
    ? board
    : `${locks.map((lock) => lockText(lock, now)).join('\n')}\n\n${board}`;
}

function claimedText(
  claim: Claim,
  overlaps: readonly Claim[],
  title: (rowId: string) => string,
): string {
  const until = new Date(claim.expiresAt).toISOString();
  return [
    `Claim ${claim.id} holds ${claimTargetText(claim.target)} until ${until}.`,
    ...overlaps.map(
      (overlap) =>
        `Overlaps claim ${overlap.id} by "${title(overlap.holder.rowId)}": ${claimTargetText(overlap.target)} (${overlap.reason}).`,
    ),
  ].join('\n');
}

// `read_board`, `claim` and `release_claim`, in every session, subagents
// included: a claim's holder is the session row and the agent chat's stream
// names for the call, the main agent when it names none.
export function createBoardTools(deps: BoardToolsDeps): {
  definitions: readonly ToolDefinition[];
  startSession(session: AgentSession): ToolSession;
} {
  const agentIdOf = async (
    session: AgentSession,
    { toolUseId }: ToolCallContext,
  ): Promise<string | null> => {
    const agentId =
      toolUseId === null ? null : await deps.toolCaller(session.id, toolUseId);
    return agentId === MAIN_AGENT_ID ? null : agentId;
  };

  const readBoard = async (args: unknown): Promise<ToolResult> => {
    const project = optionalString(fieldsOf(args).project);
    if (project === undefined) {
      return errorResult(PROJECT_ERROR);
    }
    await deps.feed.refresh(project);
    return textResult(
      boardText(
        deps.feed.rows(project),
        deps.feed.locks(),
        project,
        deps.clock.now(),
      ),
    );
  };

  const claim = async (
    session: AgentSession,
    args: unknown,
    context: ToolCallContext,
  ): Promise<ToolResult> => {
    const parsed = parseClaimArgs(args);
    if ('error' in parsed) {
      return errorResult(parsed.error);
    }
    const result = await claimAsAgent(deps, {
      ...parsed.args,
      rowId: session.id,
      folder: session.info.projectDir,
      agentId: await agentIdOf(session, context),
    });
    if (!result.ok) {
      return errorResult(result.refusal);
    }
    return textResult(claimedText(result.claim, result.overlaps, deps.title));
  };

  const releaseClaim = async (
    session: AgentSession,
    args: unknown,
  ): Promise<ToolResult> => {
    const text = optionalString(fieldsOf(args).target);
    if (text === undefined) {
      return errorResult(TARGET_ERROR);
    }
    let target: ClaimTarget | null = null;
    if (text !== null) {
      const resolved = await resolveClaimTarget(
        deps,
        session.info.projectDir,
        text,
      );
      if ('refusal' in resolved) {
        return errorResult(resolved.refusal);
      }
      target = resolved.target;
    }
    const released = await deps.claims.release(session.id, target);
    return textResult(`Released ${released.length} claim(s).`);
  };

  return {
    definitions: BOARD_TOOLS,
    startSession: (session) => ({
      call(name, args, context) {
        if (name === READ_BOARD_TOOL) {
          return readBoard(args);
        }
        if (name === CLAIM_TOOL) {
          return claim(session, args, context);
        }
        if (name === RELEASE_CLAIM_TOOL) {
          return releaseClaim(session, args);
        }
        throw new Error(`no board tool "${name}"`);
      },
      end: () => undefined,
    }),
  };
}
