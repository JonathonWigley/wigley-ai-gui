import { describe, expect, it } from 'vitest';
import type {
  HandOffItem,
  PresenterFormStop,
} from '../../../contracts/presenter-route';
import type { ProcessResult } from '../../../contracts/processes';
import { FakeProcesses } from '../../../shared/fake-processes';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { createDecisionSection } from './decision-section';

const settled = () => new Promise((settle) => setImmediate(settle));

const MANAGER = 'manager-row';
const EVENT: PresenterFormStop = {
  stop: 'before-user',
  ownerSessionId: 'worker-row',
  presentIn: MANAGER,
  formId: 'form-1',
  heading: 'Cache',
};

// A `decision show --json` record as the tool prints it, with fields the section does not read.
interface ShownRecord {
  id: string;
  domain: string;
  key: string;
  decision: string;
  kind: string;
  status: string;
}

function record(
  domain: string,
  id: string,
  key: string,
  decision: string,
): ShownRecord {
  return { id, domain, key, decision, kind: 'process', status: 'active' };
}

const D45 = record(
  'managers',
  'D45',
  'forms.answer-in-form',
  "When the user asks a question in a form's notes, the manager answers it in a form",
);
const D12 = record(
  'managers',
  'D12',
  'push.on-ask',
  'Push only when the user asks',
);
const D3 = record(
  'auri-engine',
  'D3',
  'forms.review-hold',
  'Hold each worker form for review',
);

// The section's line for `shown` under item `n`.
function lineOf(n: number, shown: ShownRecord): string {
  return `- question ${n} "Title ${n}": ${shown.domain}/${shown.id} [${shown.key}] ${shown.decision}`;
}

function item(n: number, text: string, cited: string[] = []): HandOffItem {
  return { label: `question ${n} "Title ${n}"`, text, cited };
}

function ok(value: unknown): ProcessResult {
  return {
    code: 0,
    stdout: JSON.stringify(value),
    stderr: '',
    timedOut: false,
  };
}

function printed(stdout: string): ProcessResult {
  return { code: 0, stdout, stderr: '', timedOut: false };
}

function exited(code: number, stderr: string): ProcessResult {
  return { code, stdout: '', stderr, timedOut: false };
}

const TIMED_OUT: ProcessResult = {
  code: -1,
  stdout: '',
  stderr: '',
  timedOut: true,
};

function hits(...scored: [ShownRecord, number][]) {
  return scored.map(([shown, score]) => ({
    ...shown,
    matched: ['form'],
    score,
  }));
}

function searchArgs(domain: string, text: string, isOwn: boolean): string[] {
  return [
    'search',
    domain,
    ...(isOwn ? ['--own'] : []),
    '--limit',
    '3',
    '--json',
    '--',
    ...text.split(/\s+/).filter((word) => word !== ''),
  ];
}

// The section over a fake runner, for a manager row with `domains`; every other row has none.
function startSection(domains: readonly string[]) {
  const processes = new FakeProcesses();
  const logs: string[] = [];
  const section = createDecisionSection({
    processes,
    log: (line) => logs.push(line),
    domainsOf: (rowId) => (rowId === MANAGER ? domains : []),
    parentOf: (domain) => (domain === 'auri-engine' ? 'managers' : null),
  });
  return {
    processes,
    logs,
    showAnswers(domain: string, result: ProcessResult | Error) {
      processes.script('decision', ['show', domain, '--json'], result);
    },
    searchAnswers(
      domain: string,
      text: string,
      result: ProcessResult | Error | Promise<ProcessResult>,
    ) {
      // 'auri-engine' is the child of 'managers': it searches its own records only when its parent is searched too.
      const isOwn = domain === 'auri-engine' && domains.includes('managers');
      processes.script('decision', searchArgs(domain, text, isOwn), result);
    },
    lines: (
      items: readonly HandOffItem[],
      signal = new AbortController().signal,
    ) => section.lines(EVENT, items, signal),
  };
}

describe('createDecisionSection', () => {
  it('lines_CitedThenSearchHits_DedupedAcrossDomains', async () => {
    const section = startSection(['managers', 'auri-engine']);
    section.showAnswers('managers', ok([D12, D45]));
    section.showAnswers('auri-engine', ok([D12, D45, D3]));
    section.searchAnswers(
      'managers',
      'cache key',
      ok(hits([D45, 5], [D12, 2])),
    );
    section.searchAnswers(
      'auri-engine',
      'cache key',
      ok(hits([D45, 5], [D3, 4])),
    );

    const lines = await section.lines([item(1, 'cache key', ['managers/D45'])]);

    expect(lines).toEqual([lineOf(1, D45), lineOf(1, D3), lineOf(1, D12)]);
    expect(section.logs).toEqual([]);
  });

  it('lines_AncestorRecord_ShowsQualifiedId', async () => {
    const section = startSection(['auri-engine']);
    section.showAnswers('auri-engine', ok([D45, D3]));
    section.searchAnswers('auri-engine', 'review hold', ok(hits([D3, 3])));

    const lines = await section.lines([
      item(2, 'review hold', ['managers/D45']),
    ]);

    expect(lines).toEqual([
      `- question 2 "Title 2": managers/D45 [forms.answer-in-form] When the user asks a question in a form's notes, the manager answers it in a form`,
      '- question 2 "Title 2": auri-engine/D3 [forms.review-hold] Hold each worker form for review',
    ]);
  });

  // The root's D7, its child's own D7 behind the root's passed down, and the child's own D8; items have no words, so
  // no search runs.
  it.each<{ case: string; domains: string[]; cited: string; shown: string }>([
    {
      case: 'both domains hold the id: the root',
      domains: ['managers', 'auri-engine'],
      cited: 'D7',
      shown: 'managers/D7',
    },
    {
      case: 'only the child holds the id',
      domains: ['managers', 'auri-engine'],
      cited: 'D8',
      shown: 'auri-engine/D8',
    },
    {
      case: 'the child alone: its own record, not the one passed down',
      domains: ['auri-engine'],
      cited: 'D7',
      shown: 'auri-engine/D7',
    },
  ])('lines_BareCitedId_ResolvesRootFirst: $case', async (row) => {
    const rootD7 = record('managers', 'D7', 'root.seven', 'Root seven');
    const childD7 = record('auri-engine', 'D7', 'child.seven', 'Child seven');
    const childD8 = record('auri-engine', 'D8', 'child.eight', 'Child eight');
    const section = startSection(row.domains);
    section.showAnswers('managers', ok([rootD7]));
    section.showAnswers('auri-engine', ok([rootD7, childD7, childD8]));

    const lines = await section.lines([item(1, '', [row.cited])]);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`: ${row.shown} [`);
  });

  it('lines_CitedNotFound_LeftOut', async () => {
    const section = startSection(['auri-engine']);
    section.showAnswers('auri-engine', ok([D45, D3]));

    const lines = await section.lines([
      item(1, '', [
        'R30.4',
        'managers/D99',
        'other/D45',
        'D45',
        'managers/D45',
      ]),
    ]);

    expect(lines).toEqual([lineOf(1, D45)]);
  });

  it('lines_CitedTwice_ShownOnce', async () => {
    const section = startSection(['auri-engine']);
    section.showAnswers('auri-engine', ok([D45, D3]));

    const lines = await section.lines([
      item(1, '', ['managers/D45', 'D3', 'managers/D45', 'auri-engine/D3']),
    ]);

    expect(lines).toEqual([lineOf(1, D45), lineOf(1, D3)]);
  });

  it('lines_HitsMergedByScoreAcrossDomains', async () => {
    const root = [1, 2, 3].map((n) =>
      record('managers', `D${n}`, `root.${n}`, `Root ${n}`),
    );
    const child = [1, 2, 3].map((n) =>
      record('auri-engine', `D${n}`, `child.${n}`, `Child ${n}`),
    );
    const section = startSection(['managers', 'auri-engine']);
    section.showAnswers('managers', ok([]));
    section.showAnswers('auri-engine', ok([]));
    section.searchAnswers(
      'managers',
      'cache',
      ok(hits([root[0], 9], [root[1], 4], [root[2], 1])),
    );
    section.searchAnswers(
      'auri-engine',
      'cache',
      ok(hits([child[0], 7], [child[1], 4], [child[2], 2])),
    );

    const lines = await section.lines([item(1, 'cache')]);

    // The tie at 4 goes to the root domain.
    expect(lines).toEqual([
      lineOf(1, root[0]),
      lineOf(1, child[0]),
      lineOf(1, root[1]),
    ]);
  });

  it('lines_LongDecision_CutTo100PointsWithEllipsis', async () => {
    const long = record(
      'auri-engine',
      'D4',
      'long.text',
      `first\nsecond ${'😀'.repeat(120)}`,
    );
    const section = startSection(['auri-engine']);
    section.showAnswers('auri-engine', ok([long]));

    const lines = await section.lines([item(1, '', ['D4'])]);

    expect(lines).toEqual([
      `- question 1 "Title 1": auri-engine/D4 [long.text] first second ${'😀'.repeat(86)}…`,
    ]);
  });

  it.each<{ case: string; domains: string[]; hasProgram: boolean }>([
    { case: 'no domain', domains: [], hasProgram: true },
    {
      case: 'no decision program',
      domains: ['auri-engine'],
      hasProgram: false,
    },
  ])('lines_NoDomainOrNoProgram_IsEmpty: $case', async (row) => {
    const section = startSection(row.domains);
    if (!row.hasProgram) {
      section.processes.scriptProgram('decision', null);
    }

    const lines = await section.lines([item(1, 'cache', ['managers/D45'])]);

    expect(lines).toEqual([]);
    expect(section.processes.runs).toEqual([]);
    expect(section.logs).toEqual([]);
  });

  it('lines_SearchFails_SkipsThatPairAndLogsOncePerDomain', async () => {
    const section = startSection(['managers', 'auri-engine']);
    section.showAnswers('managers', ok([]));
    section.showAnswers('auri-engine', ok([]));
    section.searchAnswers('managers', 'cache', exited(1, 'ValueError: bad\n'));
    section.searchAnswers('managers', 'review', TIMED_OUT);
    section.searchAnswers('auri-engine', 'cache', ok(hits([D3, 2])));
    section.searchAnswers('auri-engine', 'review', ok(hits([D45, 3])));

    const lines = await section.lines([item(1, 'cache'), item(2, 'review')]);

    expect(lines).toEqual([lineOf(1, D3), lineOf(2, D45)]);
    expect(section.logs).toHaveLength(1);
    expect(section.logs[0]).toMatch(/^decision search managers failed: /);
  });

  it.each<{ case: string; stderr: string; logs: number }>([
    {
      case: 'no search words: quiet',
      stderr:
        'decision: no search words: every word is a stopword or a single letter\n',
      logs: 0,
    },
    {
      case: 'another input error: logged',
      stderr:
        'decision: bad --limit -1: a count of 0 or more, 0 keeping every hit\n',
      logs: 1,
    },
  ])('lines_SearchExit2_LoggedUnlessNoSearchWords: $case', async (row) => {
    const section = startSection(['auri-engine']);
    section.showAnswers('auri-engine', ok([D45]));
    section.searchAnswers('auri-engine', 'the a of', exited(2, row.stderr));

    const lines = await section.lines([item(1, 'the a of', ['managers/D45'])]);

    expect(lines).toEqual([lineOf(1, D45)]);
    expect(section.logs).toHaveLength(row.logs);
  });

  it('lines_NothingCitesADecision_RunsNoShow', async () => {
    const section = startSection(['managers', 'auri-engine']);
    section.searchAnswers('managers', 'cache', ok(hits([D12, 2])));
    section.searchAnswers('auri-engine', 'cache', ok([]));

    const lines = await section.lines([item(1, 'cache', ['R30.4'])]);

    expect(lines).toEqual([lineOf(1, D12)]);
    expect(section.processes.runs.map(({ args }) => args[0])).toEqual([
      'search',
      'search',
    ]);
    expect(section.logs).toEqual([]);
  });

  it('lines_SixRunsInFlight_SeventhWaitsForOne', async () => {
    const section = startSection(['auri-engine']);
    const runs = Array.from({ length: 7 }, (_, index) => {
      const hung = deferred<ProcessResult>();
      section.searchAnswers('auri-engine', `word${index}`, hung.promise);
      return hung;
    });

    const pending = section.lines(
      runs.map((_, index) => item(index + 1, `word${index}`)),
    );
    await settled();
    const startedBeforeRelease = section.processes.runs.length;
    runs[0].resolve(ok([]));
    await settled();
    const startedAfterRelease = section.processes.runs.length;
    for (const run of runs) {
      run.resolve(ok([]));
    }
    await pending;

    expect(startedBeforeRelease).toBe(6);
    expect(startedAfterRelease).toBe(7);
    expect(
      section.processes.runs.every(({ timeoutMs }) => timeoutMs === 4000),
    ).toBe(true);
  });

  it.each<{
    case: string;
    show: ProcessResult;
    search: ProcessResult;
    shown: ShownRecord;
    logged: RegExp;
  }>([
    {
      case: 'show prints no JSON',
      show: printed('Traceback (most recent call last):'),
      search: ok(hits([D3, 1])),
      shown: D3,
      logged: /^decision show auri-engine failed: /,
    },
    {
      case: 'show prints an object, not an array',
      show: ok({ id: 'D45' }),
      search: ok(hits([D3, 1])),
      shown: D3,
      logged: /^decision show auri-engine failed: /,
    },
    {
      case: 'a search hit carries no score',
      show: ok([D45]),
      search: ok([D3]),
      shown: D45,
      logged: /^decision search auri-engine failed: /,
    },
  ])('lines_UnparseableOutput_SkipsAndLogs: $case', async (row) => {
    const section = startSection(['auri-engine']);
    section.showAnswers('auri-engine', row.show);
    section.searchAnswers('auri-engine', 'cache', row.search);

    const lines = await section.lines([item(1, 'cache', ['managers/D45'])]);

    expect(lines).toEqual([lineOf(1, row.shown)]);
    expect(section.logs).toHaveLength(1);
    expect(section.logs[0]).toMatch(row.logged);
  });

  it('lines_ShowFails_SearchHitsStillShown', async () => {
    const section = startSection(['auri-engine']);
    section.showAnswers('auri-engine', exited(1, 'KeyError: domain\n'));
    section.searchAnswers('auri-engine', 'cache', ok(hits([D3, 2])));

    const lines = await section.lines([item(1, 'cache', ['managers/D45'])]);

    expect(lines).toEqual([lineOf(1, D3)]);
    expect(section.logs).toEqual([
      'decision show auri-engine failed: exited 1: KeyError: domain',
    ]);
  });

  it('lines_OneRunHangs_OtherItemsKept', async () => {
    const section = startSection(['auri-engine']);
    const hung = deferred<ProcessResult>();
    const controller = new AbortController();
    section.showAnswers('auri-engine', ok([D45]));
    section.searchAnswers('auri-engine', 'cache', hung.promise);
    section.searchAnswers('auri-engine', 'review', ok(hits([D3, 2])));

    const pending = section.lines(
      [item(1, 'cache'), item(2, 'review')],
      controller.signal,
    );
    await settled();
    controller.abort();
    const lines = await pending;

    expect(lines).toEqual([lineOf(2, D3)]);
    expect(section.logs).toEqual([]);
  });

  it('lines_PassesDoubleDashAndWordsCappedAt40', async () => {
    const words = Array.from({ length: 45 }, (_, index) => `w${index + 1}`);
    const section = startSection(['auri-engine']);
    section.showAnswers('auri-engine', ok([]));
    section.searchAnswers('auri-engine', words.slice(0, 40).join(' '), ok([]));

    await section.lines([item(1, ` ${words.join(' \n')} `)]);

    const searches = section.processes.runs.filter(
      ({ args }) => args[0] === 'search',
    );
    expect(searches.map(({ args }) => args)).toEqual([
      [
        'search',
        'auri-engine',
        '--limit',
        '3',
        '--json',
        '--',
        ...words.slice(0, 40),
      ],
    ]);
  });
});
