import { describe, expect, it } from 'vitest';
import type { Files, WatchOptions } from '../../../contracts/files';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { createResearchLedgerWatch, researchStoreRoot } from './research-watch';

const settled = () => new Promise((settle) => setImmediate(settle));

const ROOT = '/r/research';

// A watch over `ROOT` whose folder exists while `present`, recording each watch opened and each one closed.
function startWatch(present: boolean) {
  const timers = fakeTimers();
  const state = { present };
  const watches: {
    folder: string;
    onChange: (path: string) => void;
    options?: WatchOptions;
  }[] = [];
  let closed = 0;
  const files: Pick<Files, 'watch' | 'stat'> = {
    stat: async (path) =>
      path === ROOT && state.present ? { isFolder: true, isLink: false } : null,
    watch: (folder, onChange, options) => {
      watches.push({ folder, onChange, options });
      return { dispose: () => closed++ };
    },
  };
  const logs: string[] = [];
  let changes = 0;
  const watch = createResearchLedgerWatch({
    files,
    timers: timers.timers,
    log: (line) => logs.push(line),
    root: ROOT,
    changed: () => changes++,
  });
  return {
    watch,
    timers,
    state,
    last: () => watches.at(-1),
    observed: () => ({
      watched: watches.map(
        ({ folder, options }) => `${folder} recursive=${options?.recursive}`,
      ),
      closed,
      changes,
      logs,
      retries: timers.armed.size,
    }),
  };
}

describe('researchStoreRoot', () => {
  it.each<{ given: string; env: Record<string, string>; root: string }>([
    { given: 'no RESEARCH_ROOT', env: {}, root: '/u/wigley-agents/research' },
    {
      given: 'an empty RESEARCH_ROOT',
      env: { RESEARCH_ROOT: '' },
      root: '/u/wigley-agents/research',
    },
    {
      given: 'a RESEARCH_ROOT under ~',
      env: { RESEARCH_ROOT: '~/clone/research' },
      root: '/u/clone/research',
    },
  ])('researchStoreRoot: $given', ({ env, root }) => {
    expect(researchStoreRoot(env, '/u', posixPaths)).toBe(root);
  });
});

describe('createResearchLedgerWatch', () => {
  // Breaks if a missing store folder is watched (which makes it), logs each minute, or never opens once it appears.
  it('missingFolder_OpensAMinuteAfterItAppears', async () => {
    const started = startWatch(false);
    await settled();
    started.timers.runAfter(60_000);
    await settled();
    const whileMissing = structuredClone(started.observed());
    started.state.present = true;
    started.timers.runAfter(60_000);
    await settled();

    expect({ whileMissing, after: started.observed() }).toEqual({
      whileMissing: {
        watched: [],
        closed: 0,
        changes: 0,
        logs: [`research store ${ROOT} not found; trying again in a minute`],
        retries: 1,
      },
      after: {
        watched: [`${ROOT} recursive=false`],
        closed: 0,
        changes: 1,
        logs: [`research store ${ROOT} not found; trying again in a minute`],
        retries: 0,
      },
    });
  });

  // Breaks if a change other than the ledger's reads the index again, or the ledger's or a missed change does not.
  it.each<{ given: string; changed: string | null; changes: number }>([
    { given: 'the ledger', changed: 'research.jsonl', changes: 2 },
    { given: 'INDEX.md', changed: 'INDEX.md', changes: 1 },
    { given: 'a report folder', changed: 'reports', changes: 1 },
    { given: 'a missed change', changed: null, changes: 2 },
  ])('change_CallsChangedForTheLedgerOnly: $given', async (test) => {
    const started = startWatch(true);
    await settled();

    if (test.changed === null) {
      started.last()?.options?.onMissed?.();
    } else {
      started.last()?.onChange(test.changed);
    }

    expect(started.observed().changes).toBe(test.changes);
  });

  // Breaks if a failed watch stays closed instead of opening again a minute later.
  it('watchError_ReopensAMinuteLater', async () => {
    const started = startWatch(true);
    await settled();

    started.last()?.options?.onError?.(new Error('EMFILE'));
    started.timers.runAfter(60_000);
    await settled();

    expect(started.observed()).toEqual({
      watched: [`${ROOT} recursive=false`, `${ROOT} recursive=false`],
      closed: 0,
      changes: 2,
      logs: [
        `research store ${ROOT} not watched: EMFILE; trying again in a minute`,
      ],
      retries: 0,
    });
  });

  // Breaks if dispose leaves the watch open or the retry armed.
  it.each<{ given: string; present: boolean; closed: number }>([
    { given: 'watching', present: true, closed: 1 },
    { given: 'waiting for the folder', present: false, closed: 0 },
  ])('dispose_ClosesTheWatchAndClearsTheRetry: $given', async (test) => {
    const started = startWatch(test.present);
    await settled();

    started.watch.dispose();
    started.state.present = true;
    started.timers.fireAll();
    await settled();

    const { closed, retries, watched } = started.observed();
    expect({ closed, retries, watched: watched.length }).toEqual({
      closed: test.closed,
      retries: 0,
      watched: test.present ? 1 : 0,
    });
  });
});
