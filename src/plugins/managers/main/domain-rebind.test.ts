import { describe, expect, it } from 'vitest';
import type { ProcessResult } from '../../../contracts/processes';
import { FakeProcesses } from '../../../shared/fake-processes';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { createDomainRebind } from './domain-rebind';

const settledRuns = () => new Promise((settle) => setImmediate(settle));

const OK: ProcessResult = { code: 0, stdout: '', stderr: '', timedOut: false };
const REFUSED: ProcessResult = {
  code: 1,
  stdout: '',
  stderr: 'decision: main is busy\n',
  timedOut: false,
};

const rebindArgs = (domain: string, title: string) => [
  'rebind',
  domain,
  '--manager',
  title,
];

// The rebind over a list whose charters name `charters` (domain → manager title), null for no good list yet.
function startRebind(
  charters: Record<string, string> | null = {
    managers: 'Managers',
    auri: 'Managers',
    games: 'Games',
  },
  shownByOthers: string[] = [],
) {
  const processes = new FakeProcesses();
  const logs: string[] = [];
  const settled: string[] = [];
  const list = { charters };
  const rebind = createDomainRebind({
    processes,
    log: (line) => logs.push(line),
    domainsNamedBy: (title) =>
      list.charters === null
        ? null
        : Object.entries(list.charters)
            .filter(([, manager]) => manager === title)
            .map(([domain]) => domain),
    isShownByOther: (_rowId, title) => shownByOthers.includes(title),
    settled: (rowId) => settled.push(rowId),
  });
  return {
    rebind,
    processes,
    logs,
    settled,
    list,
    runs: () => processes.runs.map(({ args }) => args.join(' ')),
  };
}

describe('createDomainRebind', () => {
  // Breaks if a rename leaves a manager's domains on its old title, moves another manager's, moves them onto a title
  // another manager shows, or runs before a list says which domains the old title held.
  it.each<{
    case: string;
    charters?: Record<string, string> | null;
    shownByOthers?: string[];
    titles: string[];
    runs: string[];
    logs: string[];
  }>([
    {
      case: 'the first title heard is only remembered',
      titles: ['Managers'],
      runs: [],
      logs: [],
    },
    {
      case: "a rename moves every domain the old title held, and no other's",
      titles: ['Managers', 'Managers 2'],
      runs: [
        'rebind managers --manager Managers 2',
        'rebind auri --manager Managers 2',
      ],
      logs: ['domains moved: managers, auri → "Managers 2"'],
    },
    {
      case: 'a rename of a title holding no domain runs nothing',
      titles: ['Scratch', 'Scratch 2'],
      runs: [],
      logs: [],
    },
    {
      case: 'a rename before any good list runs nothing and says so',
      charters: null,
      titles: ['Managers', 'Managers 2'],
      runs: [],
      logs: [
        '"Managers" renamed "Managers 2" before the domain list was read: no domain moved',
      ],
    },
    {
      case: 'a rename onto a title another manager shows moves nothing',
      shownByOthers: ['Games'],
      titles: ['Managers', 'Games'],
      runs: [],
      logs: ['domains of "Managers" not moved: another manager shows "Games"'],
    },
  ])('$case', async (row) => {
    const started = startRebind(row.charters, row.shownByOthers);
    for (const title of ['Managers 2', 'Games']) {
      for (const domain of ['managers', 'auri']) {
        started.processes.script('decision', rebindArgs(domain, title), OK);
      }
    }

    for (const title of row.titles) {
      started.rebind.titleSeen('row-1', title);
    }
    await settledRuns();

    expect(started.runs()).toEqual(row.runs);
    expect(started.logs).toEqual(row.logs);
  });

  // Breaks if the row goes domain pending between the rename and the list that names its new title.
  it('keeps the moving domains on the row until the list names the new title', async () => {
    const started = startRebind();
    started.processes.script(
      'decision',
      rebindArgs('managers', 'Managers 2'),
      OK,
    );
    started.processes.script('decision', rebindArgs('auri', 'Managers 2'), OK);

    started.rebind.titleSeen('row-1', 'Managers');
    started.rebind.titleSeen('row-1', 'Managers 2');
    expect(started.rebind.movingDomains('row-1')).toEqual(['managers', 'auri']);
    await settledRuns();
    expect(started.settled).toEqual(['row-1']);
    expect(started.rebind.movingDomains('row-1')).toEqual(['managers', 'auri']);

    started.list.charters = {
      managers: 'Managers 2',
      auri: 'Managers 2',
      games: 'Games',
    };
    started.rebind.listed();

    expect(started.rebind.movingDomains('row-1')).toBeNull();
  });

  // Breaks if a failed move keeps the row on domains no charter names, or stays silent.
  it('drops a move whose run fails, and logs why', async () => {
    const started = startRebind();
    started.processes.script(
      'decision',
      rebindArgs('managers', 'Managers 2'),
      REFUSED,
    );

    started.rebind.titleSeen('row-1', 'Managers');
    started.rebind.titleSeen('row-1', 'Managers 2');
    await settledRuns();

    expect(started.rebind.movingDomains('row-1')).toBeNull();
    expect(started.settled).toEqual(['row-1']);
    expect(started.logs).toEqual([
      'domains of row row-1 not moved to "Managers 2": decision rebind managers exited 1: decision: main is busy',
    ]);
  });

  // Breaks if a second rename during a move reads the old title's domains again (none, once moved) or stops at the
  // middle title.
  it('carries a move on to the newest title when renamed again mid-run', async () => {
    const started = startRebind();
    const first = deferred<ProcessResult>();
    started.processes.script(
      'decision',
      rebindArgs('managers', 'Managers 2'),
      first.promise,
    );
    for (const [domain, title] of [
      ['auri', 'Managers 2'],
      ['managers', 'Managers 3'],
      ['auri', 'Managers 3'],
    ]) {
      started.processes.script('decision', rebindArgs(domain, title), OK);
    }

    started.rebind.titleSeen('row-1', 'Managers');
    started.rebind.titleSeen('row-1', 'Managers 2');
    await settledRuns();
    started.rebind.titleSeen('row-1', 'Managers 3');
    first.resolve(OK);
    await settledRuns();

    expect(started.runs()).toEqual([
      'rebind managers --manager Managers 2',
      'rebind auri --manager Managers 2',
      'rebind managers --manager Managers 3',
      'rebind auri --manager Managers 3',
    ]);
    expect(started.rebind.movingDomains('row-1')).toEqual(['managers', 'auri']);
  });

  // Breaks if a moved domain the lists never name under the new title (moved elsewhere since) stays on the row for good.
  it('lets a finished move go when the second list since its run still does not name it', async () => {
    const started = startRebind();
    started.processes.script(
      'decision',
      rebindArgs('managers', 'Managers 2'),
      OK,
    );
    started.processes.script('decision', rebindArgs('auri', 'Managers 2'), OK);

    started.rebind.titleSeen('row-1', 'Managers');
    started.rebind.titleSeen('row-1', 'Managers 2');
    await settledRuns();
    started.list.charters = { managers: 'Games', auri: 'Games' };
    started.rebind.listed();
    const afterOne = started.rebind.movingDomains('row-1');
    started.rebind.listed();

    expect({
      afterOne,
      afterTwo: started.rebind.movingDomains('row-1'),
      lastLog: started.logs.at(-1),
    }).toEqual({
      afterOne: ['managers', 'auri'],
      afterTwo: null,
      lastLog:
        'domains managers, auri not listed under "Managers 2" after the move: row row-1 lets them go',
    });
  });

  // Breaks if a second rename mid-move carries the domains onto a title another manager shows.
  it('ends a move renamed mid-run onto a title another manager shows', async () => {
    const started = startRebind(undefined, ['Games']);
    const first = deferred<ProcessResult>();
    started.processes.script(
      'decision',
      rebindArgs('managers', 'Managers 2'),
      first.promise,
    );
    started.processes.script('decision', rebindArgs('auri', 'Managers 2'), OK);

    started.rebind.titleSeen('row-1', 'Managers');
    started.rebind.titleSeen('row-1', 'Managers 2');
    await settledRuns();
    started.rebind.titleSeen('row-1', 'Games');
    first.resolve(OK);
    await settledRuns();

    started.rebind.titleSeen('row-1', 'Managers 3');
    await settledRuns();

    expect({
      runs: started.runs(),
      moving: started.rebind.movingDomains('row-1'),
      logs: started.logs,
    }).toEqual({
      runs: [
        'rebind managers --manager Managers 2',
        'rebind auri --manager Managers 2',
      ],
      moving: null,
      logs: [
        'domains managers, auri not moved on to "Games": another manager shows it',
        'domains moved: managers, auri → "Managers 2"',
      ],
    });
  });

  // Breaks if a rename refused for another manager's title leaves that title as the row's last, so the row's next
  // rename moves the other manager's domains.
  it("moves the row's own domains, never the other manager's, on the rename after a refused one", async () => {
    const started = startRebind(undefined, ['Games']);
    for (const domain of ['managers', 'auri', 'games']) {
      started.processes.script(
        'decision',
        rebindArgs(domain, 'Managers 2'),
        OK,
      );
    }

    started.rebind.titleSeen('row-1', 'Managers');
    started.rebind.titleSeen('row-1', 'Games');
    started.rebind.titleSeen('row-1', 'Managers 2');
    await settledRuns();

    expect(started.runs()).toEqual([
      'rebind managers --manager Managers 2',
      'rebind auri --manager Managers 2',
    ]);
  });

  // Breaks if a row untagged or closed mid-move keeps its domains, or a later first title is read as a rename.
  it('forgets a row: its move and its last title', async () => {
    const started = startRebind();
    started.processes.script(
      'decision',
      rebindArgs('managers', 'Managers 2'),
      deferred<ProcessResult>().promise,
    );

    started.rebind.titleSeen('row-1', 'Managers');
    started.rebind.titleSeen('row-1', 'Managers 2');
    started.rebind.forget('row-1');
    started.rebind.titleSeen('row-1', 'Games');
    await settledRuns();

    expect(started.rebind.movingDomains('row-1')).toBeNull();
    expect(started.runs()).toEqual([]);
  });
});
