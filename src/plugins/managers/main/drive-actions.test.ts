import { describe, expect, it } from 'vitest';
import { fakeDriveHost } from '../../../shared/fake-drive-host';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import {
  type ConnectedSession,
  DRIVE_SESSION_DEFAULTS,
} from '../../sessions/contract';
import { addDriveActions } from './drive-actions';
import { createSeedStore, type SeedStore } from './seed-store';

const ROOT = '/home/dev/managers-seed';

// The one manager `setRules` knows, with its worker count.
const MANAGER_ROW = 'row-1';
const MANAGER_WORKERS = 2;

// Managers' drive actions over deps that record each call in order. A launch hands out `row-1`, `row-2`, …, with
// host id `host-row-<n>`; a connect hands out `app-<host id>`, whose host id is the info's; `hostSessionIdOf` rejects
// for `failsHostIdOf`. `seeds` is a memory store of its own unless one is passed, which a second call over the same
// store stands for the app after a restart.
function driveOver(
  options: { failsHostIdOf?: string; seeds?: SeedStore } = {},
) {
  const drive = fakeDriveHost();
  const calls: unknown[][] = [];
  const hostIds = new Map<string, string>();
  let launches = 0;
  const disposable = addDriveActions(drive.host, {
    homeDir: '/home',
    paths: posixPaths,
    files: {
      makeFolder: async (path) => {
        calls.push(['makeFolder', path]);
      },
    },
    launch: async (projectDir, title) => {
      launches += 1;
      const rowId = `row-${launches}`;
      hostIds.set(rowId, `host-${rowId}`);
      calls.push(['launch', projectDir, title]);
      return rowId;
    },
    closeSessionsIn: async (projectDir) => {
      calls.push(['closeSessionsIn', projectDir]);
    },
    connect: (info) => {
      calls.push(['connect', info]);
      const id = `app-${info.sessionId}`;
      hostIds.set(id, info.sessionId ?? '');
      return {
        session: { id, info },
        end: () => calls.push(['end', id]),
      } as unknown as ConnectedSession;
    },
    activate: (rowId) => {
      calls.push(['activate', rowId]);
    },
    hostSessionIdOf: async (rowId) => {
      calls.push(['hostSessionIdOf', rowId]);
      if (rowId === options.failsHostIdOf) {
        throw new Error(`row ${rowId} has no host session id`);
      }
      return hostIds.get(rowId) ?? '';
    },
    setRules: async (managerId, rules) => {
      calls.push(['setRules', managerId, rules]);
      return managerId === MANAGER_ROW ? MANAGER_WORKERS : null;
    },
    tagManager: async (rowId) => {
      calls.push(['tagManager', rowId]);
    },
    attach: async (rowId, managerId) => {
      calls.push(['attach', rowId, managerId]);
    },
    seeds: options.seeds ?? memorySeeds(),
  });
  return { drive, calls, disposable };
}

function memorySeeds(): SeedStore {
  return createSeedStore(createMemoryFiles(), () => {});
}

// The calls before the run's first folder is made: what it closed of the last seed.
function closesBeforeTheSeed(calls: unknown[][]): unknown[][] {
  return calls.slice(
    0,
    calls.findIndex(([name]) => name === 'makeFolder'),
  );
}

describe('managers drive actions', () => {
  // Breaks if an attach runs before its row's wait or the manager's tag, the connected row is attached without an
  // activate, or the return order changes.
  it.each([
    {
      args: {},
      calls: [
        ['makeFolder', `${ROOT}/boss`],
        ['makeFolder', `${ROOT}/worker-1`],
        ['launch', `${ROOT}/boss`, 'managers seed boss'],
        ['hostSessionIdOf', 'row-1'],
        ['tagManager', 'row-1'],
        ['launch', `${ROOT}/worker-1`, 'managers seed worker 1'],
        ['hostSessionIdOf', 'row-2'],
        ['attach', 'row-2', 'row-1'],
        ['activate', 'row-1'],
      ],
      seeded: {
        manager: { rowId: 'row-1', hostSessionId: 'host-row-1' },
        workers: [
          { kind: 'owned', rowId: 'row-2', hostSessionId: 'host-row-2' },
        ],
      },
    },
    {
      args: { owned: 0, connected: 1 },
      calls: [
        ['makeFolder', `${ROOT}/boss`],
        ['makeFolder', `${ROOT}/connected-1`],
        ['launch', `${ROOT}/boss`, 'managers seed boss'],
        ['hostSessionIdOf', 'row-1'],
        ['tagManager', 'row-1'],
        [
          'connect',
          {
            sessionId: 'managers-seed-connected-1',
            projectDir: `${ROOT}/connected-1`,
            harness: DRIVE_SESSION_DEFAULTS.harness,
            rowId: null,
          },
        ],
        ['activate', 'app-managers-seed-connected-1'],
        ['hostSessionIdOf', 'app-managers-seed-connected-1'],
        ['attach', 'app-managers-seed-connected-1', 'row-1'],
        ['activate', 'row-1'],
      ],
      seeded: {
        manager: { rowId: 'row-1', hostSessionId: 'host-row-1' },
        workers: [
          {
            kind: 'connected',
            rowId: 'app-managers-seed-connected-1',
            hostSessionId: 'managers-seed-connected-1',
          },
        ],
      },
    },
  ])('seed_RunsTheFixtureInOrder: $args', async (row) => {
    const { drive, calls } = driveOver();

    const seeded = await drive.run('seed', row.args);

    expect({ calls, seeded }).toEqual({ calls: row.calls, seeded: row.seeded });
  });

  // Breaks if a rerun leaves the last seed's links or rows behind.
  it('seed_AgainClosesTheLastSeedFirst', async () => {
    const { drive, calls } = driveOver();
    await drive.run('seed', { owned: 2, connected: 1 });
    calls.length = 0;

    await drive.run('seed', {});

    expect(closesBeforeTheSeed(calls)).toEqual([
      ['closeSessionsIn', `${ROOT}/boss`],
      ['closeSessionsIn', `${ROOT}/worker-1`],
      ['closeSessionsIn', `${ROOT}/worker-2`],
      ['end', 'app-managers-seed-connected-1'],
    ]);
  });

  // Breaks if the record stays in memory only, so a seed after an app restart leaves the earlier run's rows open.
  it('seed_AfterRestart_ClosesTheEarlierRunsSeed', async () => {
    const seeds = memorySeeds();
    const first = driveOver({ seeds });
    await first.drive.run('seed', { owned: 2 });
    first.disposable.dispose();
    const second = driveOver({ seeds });

    await second.drive.run('seed', {});

    expect(closesBeforeTheSeed(second.calls)).toEqual([
      ['closeSessionsIn', `${ROOT}/boss`],
      ['closeSessionsIn', `${ROOT}/worker-1`],
      ['closeSessionsIn', `${ROOT}/worker-2`],
    ]);
  });

  // Breaks if a bad count reaches a launch.
  it.each([
    { args: { owned: -1 }, error: 'owned must be a whole number from 0 to 8' },
    { args: { owned: 1.5 }, error: 'owned must be a whole number from 0 to 8' },
    {
      args: { connected: 9 },
      error: 'connected must be a whole number from 0 to 8',
    },
  ])('seed_CountOutOfBounds_RejectsAndCallsNothing: $args', async (row) => {
    const { drive, calls } = driveOver();

    await expect(drive.run('seed', row.args)).rejects.toThrow(row.error);
    expect(calls).toEqual([]);
  });

  // Breaks if a handle is recorded or saved only after the whole run, so a failed run leaks rows or a joined session.
  it.each([
    { given: 'in the same app run', afterRestart: false },
    { given: 'after an app restart', afterRestart: true },
  ])('seed_FailsMidway_NextRunClosesWhatWasMade: $given', async (row) => {
    const seeds = memorySeeds();
    const failing = driveOver({ failsHostIdOf: 'row-3', seeds });
    await expect(
      failing.drive.run('seed', { owned: 2, connected: 1 }),
    ).rejects.toThrow('row row-3 has no host session id');
    failing.calls.length = 0;
    const { drive, calls } = row.afterRestart
      ? driveOver({ seeds })
      : failing;

    await drive.run('seed', {});

    expect(closesBeforeTheSeed(calls)).toEqual([
      ['closeSessionsIn', `${ROOT}/boss`],
      ['closeSessionsIn', `${ROOT}/worker-1`],
      ['closeSessionsIn', `${ROOT}/worker-2`],
    ]);
  });

  // Breaks if a drive run's quit leaves a seeded connected session joined.
  it('dispose_EndsHeldConnectedSessions', async () => {
    const { drive, calls, disposable } = driveOver();
    await drive.run('seed', { owned: 0, connected: 2 });
    calls.length = 0;

    disposable.dispose();

    expect(calls).toEqual([
      ['end', 'app-managers-seed-connected-1'],
      ['end', 'app-managers-seed-connected-2'],
    ]);
  });

  // Breaks if a drive run cannot change a manager's rules.
  it('setRules_CallsTheRulesPath', async () => {
    const { drive, calls } = driveOver();

    const result = await drive.run('setRules', {
      manager: MANAGER_ROW,
      text: 'Post to Docs first.',
    });

    expect({ result, calls }).toEqual({
      result: { workers: MANAGER_WORKERS },
      calls: [['setRules', MANAGER_ROW, 'Post to Docs first.']],
    });
  });

  // Breaks if a bad arg reaches the rules path or a non-manager row is told it worked.
  it.each([
    {
      given: 'a manager not a string',
      args: { manager: 4, text: 'x' },
      error: 'manager must be a string',
      calls: [],
    },
    {
      given: 'a text not a string',
      args: { manager: MANAGER_ROW, text: null },
      error: 'text must be a string',
      calls: [],
    },
    {
      given: 'a row that is no manager',
      args: { manager: 'row-9', text: 'x' },
      error: 'row row-9 is not a manager',
      calls: [['setRules', 'row-9', 'x']],
    },
  ])('setRules_BadArgsOrNoManager_Rejects: $given', async (row) => {
    const { drive, calls } = driveOver();

    await expect(drive.run('setRules', row.args)).rejects.toThrow(row.error);
    expect(calls).toEqual(row.calls);
  });
});
