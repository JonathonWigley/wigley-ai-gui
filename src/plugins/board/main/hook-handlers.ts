import { MAIN_AGENT_ID } from '../../../contracts/agent';
import type { Clock } from '../../../contracts/ambient';
import type { Files } from '../../../contracts/files';
import type { Git } from '../../../contracts/git';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import { isJsonObject, isStringArray } from '../../../shared/json';
import type { AgentSession, HookHandler } from '../../sessions/contract';
import {
  BOARD_HOOK_POST,
  BOARD_HOOK_PRE,
  type BoardHookRequest,
} from '../contract';
import type { BoardFeed } from './board-feed';
import { isPathPattern } from './claim-targets';
import { type Claims, minutesLeft, type PathMatch } from './claims';
import type { ConflictSender } from './conflicts';
import { folderHolding, type RealPath, realPathOf } from './real-paths';

export const MAX_WARNING_LINES = 5;

const HOOK_TOOLS: readonly BoardHookRequest['tool'][] = [
  'edit',
  'write',
  'commit',
];

// `title` follows the board's title rule; `project` is the session's project,
// null for a session not connected.
export interface HookHandlersDeps {
  readonly claims: Pick<Claims, 'covering'>;
  readonly feed: Pick<
    BoardFeed,
    'noteTouched' | 'uncommittedByOthers' | 'projectOfClone' | 'freshen'
  >;
  readonly conflicts: ConflictSender;
  readonly git: Pick<Git, 'topLevel'>;
  readonly files: Pick<Files, 'stat' | 'realPath'>;
  readonly paths: Pick<
    Paths,
    'isAbsolute' | 'join' | 'parent' | 'samePath' | 'segmentsBelow'
  >;
  readonly clock: Clock;
  readonly log: PluginLog;
  title(rowId: string): string;
  project(rowId: string): string | null;
}

// A touched path below the top folder of the clone holding it. `match` is `under` for an existing folder, `pattern`
// for a commit's glob pathspec that names no existing path, else `exact`.
interface RootedPath {
  readonly asked: string;
  readonly root: string;
  readonly relative: string;
  readonly match: PathMatch;
}

type HookReplyText = { text: string | null };

const NO_TEXT: HookReplyText = { text: null };

function parseHookRequest(request: unknown): BoardHookRequest | null {
  if (!isJsonObject(request)) {
    return null;
  }
  const { tool, paths, agentId, cwd } = request;
  const isHookTool = HOOK_TOOLS.includes(tool as BoardHookRequest['tool']);
  const isAgentId = agentId === null || typeof agentId === 'string';
  if (
    !isHookTool ||
    !isStringArray(paths) ||
    !isAgentId ||
    typeof cwd !== 'string'
  ) {
    return null;
  }
  return { tool: tool as BoardHookRequest['tool'], paths, agentId, cwd };
}

function capLines(lines: readonly string[]): string[] {
  if (lines.length <= MAX_WARNING_LINES) {
    return [...lines];
  }
  const kept = lines.slice(0, MAX_WARNING_LINES);
  return [...kept, `… and ${lines.length - MAX_WARNING_LINES} more.`];
}

// Every path counts in the clone holding it: its touches, uncommitted files and
// the claims of that clone's project.
export function createHookHandlers(deps: HookHandlersDeps): {
  pre: HookHandler;
  post: HookHandler;
} {
  const { paths } = deps;

  const topLevelOf = (folder: string): Promise<string | null> =>
    deps.git.topLevel(folder).catch(() => null);

  const fullPathOf = (path: string, cwd: string): string =>
    paths.isAbsolute(path) ? path : paths.join(cwd, path);

  const realPathOrNull = (path: string): Promise<RealPath | null> =>
    realPathOf(deps, path).catch(() => null);

  const rooted = (
    asked: string,
    real: RealPath,
    root: string | null,
    isCommit: boolean,
  ): RootedPath | null => {
    const segments =
      root === null ? null : paths.segmentsBelow(real.path, root);
    if (root === null || segments === null) {
      return null;
    }
    const relative = segments.join('/');
    const isExisting = paths.samePath(real.existing, real.path);
    const isFolder = real.stat?.isFolder === true && isExisting;
    const isGlobPathspec = isCommit && !isExisting && isPathPattern(relative);
    let match: PathMatch = 'exact';
    if (isFolder) {
      match = 'under';
    } else if (isGlobPathspec) {
      match = 'pattern';
    }
    return { asked, root, relative, match };
  };

  // A commit's paths below the clone it runs in; an edit's or write's paths
  // below the clone holding each, the clone's own top folder left out.
  const rootedPaths = async (
    request: BoardHookRequest,
  ): Promise<RootedPath[]> => {
    const found: RootedPath[] = [];
    const isCommit = request.tool === 'commit';
    const commitRoot = isCommit ? await topLevelOf(request.cwd) : null;
    for (const asked of request.paths) {
      const real = await realPathOrNull(fullPathOf(asked, request.cwd));
      if (real === null) {
        continue;
      }
      const root = isCommit
        ? commitRoot
        : await topLevelOf(folderHolding(paths, real));
      const path = rooted(asked, real, root, isCommit);
      if (path !== null && (isCommit || path.relative !== '')) {
        found.push(path);
      }
    }
    return found;
  };

  // A path below `cwd` relative to it, `/`-separated; any other path as given.
  const shownPath = (path: string, cwd: string): string => {
    const segments = paths.segmentsBelow(path, cwd);
    return segments === null || segments.length === 0
      ? path
      : segments.join('/');
  };

  const claimLines = async (
    rowId: string,
    project: string,
    path: RootedPath,
    request: BoardHookRequest,
  ): Promise<string[]> => {
    const claims = await deps.claims.covering(
      project,
      path.relative,
      path.match,
      rowId,
    );
    const target = path.relative === '' ? '**' : path.relative;
    return claims.map((claim) => {
      void deps.conflicts.overlap([rowId, claim.holder.rowId], target, {
        claimId: claim.id,
      });
      return `Board: ${shownPath(path.asked, request.cwd)} is claimed by "${deps.title(claim.holder.rowId)}" (${claim.reason}; ${minutesLeft(claim.expiresAt, deps.clock.now())} min left) — ask them with send_message before you change it.`;
    });
  };

  const touchesByOthers = (rowId: string, path: RootedPath) =>
    deps.feed.uncommittedByOthers(
      rowId,
      path.root,
      [path.relative],
      path.match,
    );

  // The feed misses a commit made by hand or by a session it does not tie to
  // the clone, so a clone is read again before a warning names a file in it.
  const freshenNamed = async (
    rowId: string,
    touched: readonly RootedPath[],
  ): Promise<void> => {
    const named = touched.filter(
      (path) => touchesByOthers(rowId, path).length > 0,
    );
    const roots = new Set(named.map(({ root }) => root));
    await Promise.all([...roots].map((root) => deps.feed.freshen(root)));
  };

  const touchLines = (
    rowId: string,
    path: RootedPath,
    realCwd: string,
  ): string[] =>
    touchesByOthers(rowId, path).map((touch) => {
      void deps.conflicts.overlap([rowId, touch.rowId], touch.path, {
        touch: { rowId: touch.rowId, root: path.root, path: touch.path },
      });
      const file = paths.join(path.root, touch.path);
      return `Board: ${shownPath(file, realCwd)} has uncommitted changes from "${deps.title(touch.rowId)}" — ask them with send_message before you change or commit it.`;
    });

  const warningLines = async (
    session: AgentSession,
    request: BoardHookRequest,
  ): Promise<string[]> => {
    const touched = await rootedPaths(request);
    if (touched.length === 0) {
      return [];
    }
    await freshenNamed(session.id, touched);
    const ownProject = deps.project(session.id);
    const realCwd = (await realPathOrNull(request.cwd))?.path ?? request.cwd;
    const lines: string[] = [];
    for (const path of touched) {
      const project = await deps.feed.projectOfClone(path.root, ownProject);
      if (project !== null) {
        lines.push(...(await claimLines(session.id, project, path, request)));
      }
      lines.push(...touchLines(session.id, path, realCwd));
    }
    return lines;
  };

  const parsed = (
    hook: string,
    session: AgentSession,
    request: unknown,
  ): BoardHookRequest | null => {
    const hookRequest = parseHookRequest(request);
    if (hookRequest === null) {
      deps.log(`${hook} hook request not understood from ${session.id}`);
    }
    return hookRequest;
  };

  return {
    async pre(session, request) {
      const hookRequest = parsed(BOARD_HOOK_PRE, session, request);
      if (hookRequest === null) {
        return NO_TEXT;
      }
      const lines = capLines(await warningLines(session, hookRequest));
      return { text: lines.length === 0 ? null : lines.join('\n') };
    },
    async post(session, request) {
      const hookRequest = parsed(BOARD_HOOK_POST, session, request);
      if (hookRequest === null || hookRequest.tool === 'commit') {
        return NO_TEXT;
      }
      const touched = (await rootedPaths(hookRequest)).map(
        ({ root, relative }) => ({ root, path: relative }),
      );
      if (touched.length > 0) {
        deps.feed.noteTouched(
          session.id,
          hookRequest.agentId ?? MAIN_AGENT_ID,
          touched,
        );
      }
      return NO_TEXT;
    },
  };
}
