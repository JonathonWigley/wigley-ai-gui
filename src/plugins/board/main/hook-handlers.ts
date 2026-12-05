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
import type { Claims } from './claims';
import type { ConflictSender } from './conflicts';

export const MAX_WARNING_LINES = 5;

const MINUTE_MS = 60_000;
const HOOK_TOOLS: readonly BoardHookRequest['tool'][] = [
  'edit',
  'write',
  'commit',
];

// `title` follows the board's title rule; `project` is the session's project,
// null for a session not connected.
export interface HookHandlersDeps {
  readonly claims: Pick<Claims, 'covering'>;
  readonly feed: Pick<BoardFeed, 'noteTouched' | 'uncommittedByOthers'>;
  readonly conflicts: ConflictSender;
  readonly git: Pick<Git, 'topLevel'>;
  readonly files: Pick<Files, 'stat'>;
  readonly paths: Pick<
    Paths,
    'isAbsolute' | 'join' | 'parent' | 'samePath' | 'segmentsBelow'
  >;
  readonly clock: Clock;
  readonly log: PluginLog;
  title(rowId: string): string;
  project(rowId: string): string | null;
}

// A touched path below the top folder of the clone holding it.
interface RootedPath {
  readonly asked: string;
  readonly root: string;
  readonly relative: string;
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

// The board's two hooks around an agent's edit, write or commit: `board.pre`
// warns of other rows' claims and uncommitted files on its paths and reports
// each overlap to the conflict sender, and `board.post` records an edit or
// write as the row's touch. An edited path counts in the clone that holds it,
// not the hook's cwd; its touch and uncommitted check are kept only when that
// clone is the session folder's, where the feed keeps the row's touches.
export function createHookHandlers(deps: HookHandlersDeps): {
  pre: HookHandler;
  post: HookHandler;
} {
  const { paths } = deps;

  const topLevelOf = (folder: string): Promise<string | null> =>
    deps.git.topLevel(folder).catch(() => null);

  const fullPathOf = (path: string, cwd: string): string =>
    paths.isAbsolute(path) ? path : paths.join(cwd, path);

  // The nearest folder holding `path` that exists, so a file a write is about
  // to create in a new folder still finds its clone.
  const existingFolderOf = async (path: string): Promise<string> => {
    let folder = paths.parent(path);
    while (
      (await deps.files.stat(folder)) === null &&
      paths.parent(folder) !== folder
    ) {
      folder = paths.parent(folder);
    }
    return folder;
  };

  const rooted = (
    asked: string,
    full: string,
    root: string | null,
  ): RootedPath | null => {
    const segments = root === null ? null : paths.segmentsBelow(full, root);
    return root === null || segments === null
      ? null
      : { asked, root, relative: segments.join('/') };
  };

  // A commit's paths below the clone it runs in; an edit's or write's paths
  // below the clone holding each, the clone's own top folder left out.
  const rootedPaths = async (
    request: BoardHookRequest,
  ): Promise<RootedPath[]> => {
    const found: RootedPath[] = [];
    if (request.tool === 'commit') {
      const root = await topLevelOf(request.cwd);
      for (const asked of request.paths) {
        const path = rooted(asked, fullPathOf(asked, request.cwd), root);
        if (path !== null) {
          found.push(path);
        }
      }
      return found;
    }
    for (const asked of request.paths) {
      const full = fullPathOf(asked, request.cwd);
      const folder = await existingFolderOf(full).catch(() => null);
      const root = folder === null ? null : await topLevelOf(folder);
      const path = rooted(asked, full, root);
      if (path !== null && path.relative !== '') {
        found.push(path);
      }
    }
    return found;
  };

  const rowRootOf = (session: AgentSession): Promise<string | null> => {
    const folder = session.info.projectDir;
    return folder === null ? Promise.resolve(null) : topLevelOf(folder);
  };

  // A path below `cwd` relative to it, `/`-separated; any other path as given.
  const shownPath = (path: string, cwd: string): string => {
    const segments = paths.segmentsBelow(path, cwd);
    return segments === null || segments.length === 0
      ? path
      : segments.join('/');
  };

  const minutesLeft = (expiresAt: number): number =>
    Math.max(1, Math.ceil((expiresAt - deps.clock.now()) / MINUTE_MS));

  const claimLines = async (
    rowId: string,
    project: string,
    path: RootedPath,
    request: BoardHookRequest,
  ): Promise<string[]> => {
    const isCommit = request.tool === 'commit';
    const claims = await deps.claims.covering(
      project,
      path.relative,
      isCommit,
      rowId,
    );
    const target = path.relative === '' ? '**' : path.relative;
    return claims.map((claim) => {
      void deps.conflicts.overlap([rowId, claim.holder.rowId], target, {
        claimId: claim.id,
      });
      return `Board: ${shownPath(path.asked, request.cwd)} is claimed by "${deps.title(claim.holder.rowId)}" (${claim.reason}; ${minutesLeft(claim.expiresAt)} min left) — ask them with send_message before you change it.`;
    });
  };

  const touchLines = (
    rowId: string,
    path: RootedPath,
    request: BoardHookRequest,
  ): string[] =>
    deps.feed
      .uncommittedByOthers(rowId, [path.relative], request.tool === 'commit')
      .map((touch) => {
        void deps.conflicts.overlap([rowId, touch.rowId], touch.path, {
          touch: { rowId: touch.rowId, path: touch.path },
        });
        const file = paths.join(path.root, touch.path);
        return `Board: ${shownPath(file, request.cwd)} has uncommitted changes from "${deps.title(touch.rowId)}" — ask them with send_message before you change or commit it.`;
      });

  const warningLines = async (
    session: AgentSession,
    request: BoardHookRequest,
  ): Promise<string[]> => {
    const touched = await rootedPaths(request);
    if (touched.length === 0) {
      return [];
    }
    const project = deps.project(session.id);
    const rowRoot = await rowRootOf(session);
    const lines: string[] = [];
    for (const path of touched) {
      if (project !== null) {
        lines.push(...(await claimLines(session.id, project, path, request)));
      }
      if (rowRoot !== null && paths.samePath(path.root, rowRoot)) {
        lines.push(...touchLines(session.id, path, request));
      }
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
      const rowRoot = await rowRootOf(session);
      if (rowRoot === null) {
        return NO_TEXT;
      }
      const touched = (await rootedPaths(hookRequest))
        .filter((path) => paths.samePath(path.root, rowRoot))
        .map((path) => path.relative);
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
