import { beforeEach, describe, expect, it } from 'vitest';
import { posixPaths } from '../../../shared/paths/posix-paths';
import type { AgentSession } from '../../sessions/contract';
import type { ClaimHolder } from '../contract';
import type { Touch } from './board-rows';
import { type Claims, createClaims, createMemoryClaimStore } from './claims';
import type { ConflictSource } from './conflicts';
import {
  createHookHandlers,
  type HookHandlersDeps,
  MAX_WARNING_LINES,
} from './hook-handlers';

const NOW = 1_000_000;

// Folder prefix → the clone holding it; a folder under neither is in no clone.
const CLONES = ['/r/app', '/r/clone2'];

// The files that exist; every folder above one exists too.
const FILES = ['/r/app/src/a.ts', '/r/app/docs/notes.md', '/r/clone2/src/a.ts'];

// Symlink → its target.
const LINKS: Record<string, string> = { '/l/app': '/r/app' };

function realOf(path: string): string {
  for (const [link, target] of Object.entries(LINKS)) {
    const below = posixPaths.segmentsBelow(path, link);
    if (below !== null) {
      return posixPaths.join(target, ...below);
    }
  }
  return path;
}

async function statOf(path: string) {
  const real = realOf(path);
  if (FILES.includes(real)) {
    return { isFolder: false, isLink: false };
  }
  const isFolder = FILES.some((file) => posixPaths.isInside(file, real));
  return isFolder ? { isFolder: true, isLink: false } : null;
}

const SESSION: AgentSession = {
  id: 'rA',
  info: {
    sessionId: null,
    projectDir: '/r/app',
    harness: 'claude',
    rowId: null,
  },
};

const B: ClaimHolder = { rowId: 'rB', agentId: null };

interface OverlapCall {
  rowIds: readonly [string, string];
  target: string;
  source: ConflictSource;
}

let claims: Claims;
let nextHex: number;
// Touches below rA's clone, `/r/app`.
let touches: Touch[];
let noted: { rowId: string; agentId: string; paths: readonly string[] }[];
let overlaps: OverlapCall[];
let logs: string[];

function deps(): HookHandlersDeps {
  return {
    claims,
    feed: {
      noteTouched(rowId, agentId, paths) {
        noted.push({ rowId, agentId, paths });
      },
      uncommittedByOthers: (rowId, paths, under) =>
        touches.filter((touch) => {
          const isAsked = paths.some((path) =>
            under
              ? path === '' || touch.path.startsWith(`${path}/`)
              : touch.path === path,
          );
          return touch.rowId !== rowId && isAsked;
        }),
    },
    conflicts: {
      async overlap(rowIds, target, source) {
        overlaps.push({ rowIds, target, source });
      },
    },
    git: {
      topLevel: async (folder) =>
        CLONES.find((clone) => posixPaths.isInside(folder, clone)) ?? null,
    },
    files: {
      stat: statOf,
      async realPath(path) {
        if ((await statOf(path)) === null) {
          throw new Error(`nothing at ${path}`);
        }
        return realOf(path);
      },
    },
    paths: posixPaths,
    clock: { now: () => NOW },
    log: (message) => logs.push(message),
    title: (rowId) => `title ${rowId}`,
    project: () => 'app',
  };
}

async function claimAs(holder: ClaimHolder, path: string): Promise<string> {
  const result = await claims.claim({
    project: 'app',
    holder,
    target: { path },
    reason: 'editing',
    minutes: 30,
  });
  if (!result.ok) {
    throw new Error(result.refusal);
  }
  return result.claim.id;
}

function touchBy(rowId: string, path: string): Touch {
  return { path, rowId, agentId: 'main', at: 1 };
}

function edit(path: string, cwd = '/r/app') {
  return { tool: 'edit', paths: [path], agentId: null, cwd };
}

beforeEach(() => {
  nextHex = 0;
  const store = createMemoryClaimStore();
  claims = createClaims({
    store: () => store,
    clock: { now: () => NOW },
    randomHex: () => `c${nextHex++}`,
    claimMinutes: () => 30,
  });
  touches = [];
  noted = [];
  overlaps = [];
  logs = [];
});

describe('createHookHandlers', () => {
  it.each<{
    name: string;
    arrange: () => Promise<unknown>;
    request: unknown;
    text: string | null;
  }>([
    {
      name: "another row's claim",
      arrange: () => claimAs(B, 'src/a.ts'),
      request: edit('/r/app/src/a.ts'),
      text: 'Board: src/a.ts is claimed by "title rB" (editing; 30 min left) — ask them with send_message before you change it.',
    },
    {
      name: 'a claim of the same row',
      arrange: () => claimAs({ rowId: 'rA', agentId: 'sub-1' }, 'src/a.ts'),
      request: edit('/r/app/src/a.ts'),
      text: null,
    },
    {
      name: "another row's uncommitted file, shown from a deeper cwd",
      arrange: async () => {
        touches = [touchBy('rB', 'src/a.ts')];
      },
      request: edit('/r/app/src/a.ts', '/r/app/src'),
      text: 'Board: a.ts has uncommitted changes from "title rB" — ask them with send_message before you change or commit it.',
    },
    {
      name: 'a commit of the root asks for everything below it',
      arrange: () => claimAs(B, 'docs/notes.md'),
      request: {
        tool: 'commit',
        paths: ['/r/app'],
        agentId: null,
        cwd: '/r/app',
      },
      text: 'Board: /r/app is claimed by "title rB" (editing; 30 min left) — ask them with send_message before you change it.',
    },
    {
      name: 'a commit of a staged file is not warned of a glob claim beside it',
      arrange: () => claimAs(B, 'src/*.md'),
      request: {
        tool: 'commit',
        paths: ['/r/app/src/a.ts'],
        agentId: null,
        cwd: '/r/app',
      },
      text: null,
    },
    {
      name: 'a commit of a glob pathspec is warned of a claim on a file it matches',
      arrange: () => claimAs(B, 'docs/notes.md'),
      request: {
        tool: 'commit',
        paths: ['docs/*.md'],
        agentId: null,
        cwd: '/r/app',
      },
      text: 'Board: docs/*.md is claimed by "title rB" (editing; 30 min left) — ask them with send_message before you change it.',
    },
    {
      name: 'an edit through a symlinked folder',
      arrange: async () => {
        touches = [touchBy('rB', 'src/a.ts')];
      },
      request: edit('/l/app/src/a.ts', '/l/app/src'),
      text: 'Board: a.ts has uncommitted changes from "title rB" — ask them with send_message before you change or commit it.',
    },
    {
      name: "an edit in another clone checks claims there, not this clone's touches",
      arrange: async () => {
        await claimAs(B, 'src/a.ts');
        touches = [touchBy('rB', 'src/a.ts')];
      },
      request: edit('/r/clone2/src/a.ts', '/r/clone2'),
      text: 'Board: src/a.ts is claimed by "title rB" (editing; 30 min left) — ask them with send_message before you change it.',
    },
    {
      name: 'a path in no clone',
      arrange: () => claimAs(B, 'src/a.ts'),
      request: edit('/elsewhere/src/a.ts'),
      text: null,
    },
    {
      name: 'a request it does not understand',
      arrange: () => claimAs(B, 'src/a.ts'),
      request: { tool: 'delete', paths: ['/r/app/src/a.ts'], cwd: '/r/app' },
      text: null,
    },
  ])('pre_Warnings: $name', async ({ arrange, request, text }) => {
    await arrange();

    const reply = await createHookHandlers(deps()).pre(SESSION, request);

    expect(reply).toEqual({ text });
  });

  it('pre_LogsARequestItDoesNotUnderstand', async () => {
    await createHookHandlers(deps()).pre(SESSION, { tool: 'edit' });

    expect(logs).toEqual(['board.pre hook request not understood from rA']);
  });

  it('pre_CapsAtFiveLines', async () => {
    for (let index = 0; index <= MAX_WARNING_LINES; index += 1) {
      await claimAs({ rowId: `r${index}`, agentId: null }, 'src/a.ts');
    }

    const reply = await createHookHandlers(deps()).pre(
      SESSION,
      edit('/r/app/src/a.ts'),
    );

    const lines = String(reply.text).split('\n');
    expect(lines).toHaveLength(MAX_WARNING_LINES + 1);
    expect(lines.at(-1)).toBe('… and 1 more.');
  });

  it('pre_CallsOverlapPerLine', async () => {
    const claimId = await claimAs(B, 'src/**');
    touches = [touchBy('rC', 'src/a.ts')];

    await createHookHandlers(deps()).pre(SESSION, edit('/r/app/src/a.ts'));

    expect(overlaps).toEqual([
      { rowIds: ['rA', 'rB'], target: 'src/a.ts', source: { claimId } },
      {
        rowIds: ['rA', 'rC'],
        target: 'src/a.ts',
        source: { touch: { rowId: 'rC', path: 'src/a.ts' } },
      },
    ]);
  });

  it.each<{
    name: string;
    request: unknown;
    noted: { rowId: string; agentId: string; paths: readonly string[] }[];
  }>([
    {
      name: 'an edit by the main agent',
      request: edit('/r/app/src/a.ts'),
      noted: [{ rowId: 'rA', agentId: 'main', paths: ['src/a.ts'] }],
    },
    {
      name: 'a write by a subagent',
      request: {
        tool: 'write',
        paths: ['/r/app/docs/new.md'],
        agentId: 'sub-1',
        cwd: '/r/app/src',
      },
      noted: [{ rowId: 'rA', agentId: 'sub-1', paths: ['docs/new.md'] }],
    },
    {
      name: 'an edit through a symlinked folder',
      request: edit('/l/app/src/a.ts', '/l/app'),
      noted: [{ rowId: 'rA', agentId: 'main', paths: ['src/a.ts'] }],
    },
    {
      name: 'a commit',
      request: {
        tool: 'commit',
        paths: ['/r/app/src/a.ts'],
        agentId: null,
        cwd: '/r/app',
      },
      noted: [],
    },
    {
      name: 'an edit in another clone',
      request: edit('/r/clone2/src/a.ts', '/r/clone2'),
      noted: [],
    },
  ])(
    'post_RecordsEditsNotCommits: $name',
    async ({ request, noted: expected }) => {
      const reply = await createHookHandlers(deps()).post(SESSION, request);

      expect(reply).toEqual({ text: null });
      expect(noted).toEqual(expected);
    },
  );
});
