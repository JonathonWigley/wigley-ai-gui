import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asFake, FakeElement, findAll, installFakeDom } from '../test-dom';
import {
  type FindingCardInput,
  type FindingPerformance,
  type FindingSources,
  type FindingTrialRow,
  exactLineMarks,
  exactLinesOf,
  findingCard,
} from './finding-card';

const NO_SOURCES: FindingSources = {
  decision: null,
  edits: [],
  draftText: null,
  occurrences: [],
  notChecked: [],
  disprove: null,
  counts: [],
};

const PASSED = { challenge: 'General', ok: true, note: 'Fits every case.' };
const FAILED = { challenge: 'No clash', ok: false, note: 'Clashes with D1.' };
const CAUTION = {
  challenge: 'One home',
  ok: false,
  caution: true as const,
  note: 'Said twice, alike.',
};

function trialRow(overrides: Partial<FindingTrialRow> = {}): FindingTrialRow {
  return {
    case: 'Needs an answer from the user',
    model: 'sonnet',
    role: 'improve',
    before: [2, 8],
    after: [5, 8],
    ...overrides,
  };
}

function trial(
  rows: readonly FindingTrialRow[],
  stale = false,
): FindingPerformance {
  return { kind: 'trial', stale, rows };
}

function cardInput(
  overrides: Partial<FindingCardInput> = {},
): FindingCardInput {
  return {
    shape: 'whole',
    headline: 'Ask the user before a push.',
    size: 'small',
    challenges: null,
    changes: {
      today: ['push rules'],
      after: [{ text: 'push rules, asked first', isNew: false }],
      build: null,
    },
    why: { problem: 'A push went out unasked.', seen: '2 sessions, 1 (new)' },
    performance: trial([trialRow()]),
    confidence: { level: 'medium', why: 'Two models agree.' },
    risk: 'Revert the one line.',
    sources: NO_SOURCES,
    ...overrides,
  };
}

function drawn(input: FindingCardInput): FakeElement {
  return asFake(findingCard(input));
}

function only(root: FakeElement, className: string): FakeElement {
  const found = findAll(root, className);
  expect(found).toHaveLength(1);
  return found[0];
}

function blockOf(root: FakeElement, kind: string): FakeElement {
  return only(root, `ui-finding-card-block--${kind}`);
}

function headerTexts(root: FakeElement): string[] {
  return root.querySelectorAll('th').map((cell) => cell.textContent);
}

// Each body row's cells.
function bodyCells(root: FakeElement): FakeElement[][] {
  return root
    .querySelectorAll('tbody')[0]
    .children.map((tableRow) => tableRow.children);
}

function texts(nodes: readonly FakeElement[]): string[] {
  return nodes.map((node) => node.textContent);
}

describe('findingCard', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    {
      case: 'one model',
      models: ['sonnet', 'sonnet'],
      headers: ['Case', 'Before', 'After'],
      modelCells: null,
    },
    {
      case: 'two models',
      models: ['sonnet', 'opus'],
      headers: ['Case', 'Model', 'Before', 'After'],
      modelCells: ['sonnet', 'opus'],
    },
    {
      case: 'a null and a named model',
      models: [null, 'sonnet'],
      headers: ['Case', 'Model', 'Before', 'After'],
      modelCells: ['', 'sonnet'],
    },
  ])(
    'trialTable_ShowsTheModelColumnOnlyForMoreThanOneModel: $case',
    ({ models, headers, modelCells }) => {
      const root = drawn(
        cardInput({
          performance: trial(models.map((model) => trialRow({ model }))),
        }),
      );

      expect(headerTexts(root)).toEqual(headers);
      const rows = bodyCells(root);
      expect(rows.map((cells) => cells.length)).toEqual(
        models.map(() => headers.length),
      );
      if (modelCells !== null) {
        expect(rows.map((cells) => cells[1].textContent)).toEqual(modelCells);
      }
    },
  );

  it.each([
    {
      case: 'rise',
      before: [1, 8],
      after: [8, 8],
      text: '8/8',
      mark: 'is-rise',
    },
    {
      case: 'drop',
      before: [6, 8],
      after: [4, 8],
      text: '4/8',
      mark: 'is-drop',
    },
    {
      case: 'equal share',
      before: [3, 4],
      after: [6, 8],
      text: '6/8',
      mark: null,
    },
    {
      case: 'missing After',
      before: [3, 4],
      after: null,
      text: 'no result',
      mark: null,
    },
    {
      case: 'missing Before',
      before: null,
      after: [2, 8],
      text: '2/8',
      mark: null,
    },
    {
      case: 'n 0 counts as 0',
      before: [0, 0],
      after: [1, 8],
      text: '1/8',
      mark: 'is-rise',
    },
  ] as const)(
    'trialTable_MarksTheAfterCellByItsChange: $case',
    ({ before, after, text, mark }) => {
      const root = drawn(
        cardInput({ performance: trial([trialRow({ before, after })]) }),
      );

      const afterCell = only(root, 'ui-finding-card-after');
      expect(afterCell.textContent).toBe(text);
      expect(afterCell.classList.contains('is-rise')).toBe(mark === 'is-rise');
      expect(afterCell.classList.contains('is-drop')).toBe(mark === 'is-drop');
      expect(findAll(afterCell, 'ui-finding-card-missing')).toHaveLength(
        after === null ? 1 : 0,
      );
    },
  );

  it.each([
    {
      case: 'confidence null',
      confidence: null,
      risk: 'Revert the one line.',
      confidenceUnassessed: true,
      riskText: 'Revert the one line.',
    },
    {
      case: 'risk null',
      confidence: { level: 'high', why: 'Seen twice.' },
      risk: null,
      confidenceUnassessed: false,
      riskText: null,
    },
    {
      case: 'risk empty',
      confidence: { level: 'low', why: 'Seen once.' },
      risk: '',
      confidenceUnassessed: false,
      riskText: null,
    },
  ] as const)(
    'unassessedParts_ReadNotAssessedYet: $case',
    ({ confidence, risk, confidenceUnassessed, riskText }) => {
      const root = drawn(cardInput({ confidence, risk }));

      const unassessedIn = (kind: string) =>
        texts(findAll(blockOf(root, kind), 'ui-finding-card-unassessed'));
      expect(unassessedIn('confidence')).toEqual(
        confidenceUnassessed ? ['not assessed yet'] : [],
      );
      expect(unassessedIn('risk')).toEqual(
        riskText === null ? ['not assessed yet'] : [],
      );
      expect(texts(findAll(root, 'ui-finding-card-risk'))).toEqual(
        riskText === null ? [] : [riskText],
      );
    },
  );

  it.each([
    { level: 'low', tone: 'warning' },
    { level: 'medium', tone: 'info' },
    { level: 'high', tone: 'success' },
  ] as const)(
    'confidenceTag_TakesTheToneOfItsLevel: $level',
    ({ level, tone }) => {
      const root = drawn(
        cardInput({ confidence: { level, why: 'Two models agree.' } }),
      );

      const [, levelTag, reasons] = blockOf(root, 'confidence').children;
      expect(levelTag.className).toBe(`ui-tag ui-tag--${tone}`);
      expect(levelTag.textContent).toBe(level);
      expect(reasons.className).toBe('ui-finding-card-confidence-why');
      expect(reasons.textContent).toBe('Two models agree.');
    },
  );

  it('blocks_ComeInTheirOrderWhateverTheSizeAndChallenges', () => {
    const root = drawn(cardInput({ size: 'large', challenges: [FAILED] }));

    expect(root.tagName).toBe('ARTICLE');
    expect(root.children.map((child) => child.className)).toEqual([
      'ui-finding-card-headline',
      'ui-finding-card-block ui-finding-card-block--changes',
      'ui-finding-card-block ui-finding-card-block--why',
      'ui-finding-card-pair',
      'ui-finding-card-block ui-finding-card-block--risk',
      'ui-finding-card-sources',
    ]);
    expect(root.children[3].children.map((child) => child.className)).toEqual([
      'ui-finding-card-block ui-finding-card-block--performance',
      'ui-finding-card-block ui-finding-card-block--confidence',
    ]);
  });

  it.each([
    {
      case: 'all set',
      headline: 'Ask first.',
      problem: 'A push went out.',
      seen: '2 sessions',
      drawn: [
        ['ui-finding-card-headline', 'Ask first.'],
        ['ui-finding-card-problem', 'A push went out.'],
        ['ui-finding-card-seen', '2 sessions'],
      ],
    },
    {
      case: 'empty headline',
      headline: '',
      problem: 'A push went out.',
      seen: '2 sessions',
      drawn: [
        ['ui-finding-card-problem', 'A push went out.'],
        ['ui-finding-card-seen', '2 sessions'],
      ],
    },
    {
      case: 'empty problem',
      headline: 'Ask first.',
      problem: '',
      seen: '2 sessions',
      drawn: [
        ['ui-finding-card-headline', 'Ask first.'],
        ['ui-finding-card-seen', '2 sessions'],
      ],
    },
    {
      case: 'empty seen',
      headline: 'Ask first.',
      problem: 'A push went out.',
      seen: '',
      drawn: [
        ['ui-finding-card-headline', 'Ask first.'],
        ['ui-finding-card-problem', 'A push went out.'],
      ],
    },
  ])(
    'headlineAndWhy_DrawTheirText: $case',
    ({ headline, problem, seen, drawn: expected }) => {
      const root = drawn(cardInput({ headline, why: { problem, seen } }));

      const classes = [
        'ui-finding-card-headline',
        'ui-finding-card-problem',
        'ui-finding-card-seen',
      ];
      const found = classes.flatMap((className) =>
        findAll(root, className).map((node) => [className, node.textContent]),
      );
      expect(found).toEqual(expected);
    },
  );

  it.each([
    {
      case: 'trial',
      performance: trial([trialRow()]),
      body: [['ui-finding-card-table', 'Case Before After']],
    },
    {
      case: 'untested with would-show',
      performance: {
        kind: 'untested',
        stale: false,
        line: 'untested · not signed in',
        wouldShow: 'A session that pushes asks first.',
      },
      body: [
        ['ui-finding-card-perf-line', 'untested · not signed in'],
        ['ui-finding-card-would-show', 'A session that pushes asks first.'],
      ],
    },
    {
      case: 'untested, would-show null',
      performance: {
        kind: 'untested',
        stale: false,
        line: 'untested · not signed in',
        wouldShow: null,
      },
      body: [['ui-finding-card-perf-line', 'untested · not signed in']],
    },
    {
      case: 'untested, would-show empty',
      performance: {
        kind: 'untested',
        stale: false,
        line: 'untested · not signed in',
        wouldShow: '',
      },
      body: [['ui-finding-card-perf-line', 'untested · not signed in']],
    },
    {
      case: 'pairwise',
      performance: {
        kind: 'pairwise',
        stale: false,
        line: 'pairwise · 2 cases',
        rows: [{ case: 'Asks a peer first', wins: 7, ties: 3, n: 12 }],
      },
      body: [
        ['ui-finding-card-perf-line', 'pairwise · 2 cases'],
        ['ui-finding-card-table', 'Case Won Tied Runs'],
      ],
    },
    {
      case: 'trial, no rows',
      performance: trial([]),
      body: [['ui-finding-card-none', 'No cases ran.']],
    },
    {
      case: 'pairwise, no rows',
      performance: {
        kind: 'pairwise',
        stale: false,
        line: 'pairwise · 0 cases',
        rows: [],
      },
      body: [
        ['ui-finding-card-perf-line', 'pairwise · 0 cases'],
        ['ui-finding-card-none', 'No cases ran.'],
      ],
    },
  ] as const)('performance_DrawsEachKind: $case', ({ performance, body }) => {
    const root = drawn(cardInput({ performance }));

    const [head, ...parts] = blockOf(root, 'performance').children;
    expect(head.textContent).toBe('Performance');
    expect(
      parts.map((part) => [
        part.className,
        part.tagName === 'TABLE'
          ? headerTexts(part).join(' ')
          : part.textContent,
      ]),
    ).toEqual(body);
  });

  it.each([
    { kind: 'trial', stale: true },
    { kind: 'untested', stale: true },
    { kind: 'pairwise', stale: true },
    { kind: 'trial', stale: false },
    { kind: 'untested', stale: false },
    { kind: 'pairwise', stale: false },
  ] as const)(
    'staleTag_SitsInThePerformanceHeadForAnyKind: $kind, stale $stale',
    ({ kind, stale }) => {
      const performance: FindingPerformance =
        kind === 'trial'
          ? trial([trialRow()], stale)
          : kind === 'untested'
            ? { kind, stale, line: 'untested', wouldShow: null }
            : { kind, stale, line: 'pairwise', rows: [] };
      const root = drawn(cardInput({ performance }));

      const [head] = blockOf(root, 'performance').children;
      const tags = head.children;
      if (stale) {
        expect(tags.map((child) => child.className)).toEqual([
          'ui-tag ui-tag--warning',
        ]);
        expect(head.lastElementChild?.textContent).toBe('stale result');
        expect(head.textContent).toBe('Performancestale result');
      } else {
        expect(tags).toEqual([]);
        expect(head.textContent).toBe('Performance');
      }
    },
  );

  it.each([
    { role: 'hold', tags: [['ui-tag ui-tag--neutral', 'hold']] },
    { role: 'improve', tags: [] },
  ] as const)('holdTag_FollowsAHoldRowsCase: $role', ({ role, tags }) => {
    const root = drawn(
      cardInput({
        performance: trial([trialRow({ case: 'Hands work to a peer', role })]),
      }),
    );

    const [caseCell] = bodyCells(root)[0];
    expect(
      caseCell.children.map((child) => [child.className, child.textContent]),
    ).toEqual(tags);
    expect(caseCell.textContent.startsWith('Hands work to a peer')).toBe(true);
  });

  it.each([
    {
      case: 'every part',
      sources: {
        decision: 'approved 2026-11-25',
        edits: [
          {
            path: '~/rules/push.md',
            section: 'Push',
            old: 'push\n',
            new: 'ask, then push\n',
          },
        ],
        draftText: 'Watch the next push.',
        occurrences: [
          { date: '2026-11-20', note: 'pushed unasked', isNew: false },
          { date: '2026-11-24', note: 'pushed again', isNew: true },
        ],
        notChecked: ['a Codex session'],
        disprove: 'no push asked first',
        counts: ['3 sessions read'],
      },
      items: [
        ['', 'decision: approved 2026-11-25'],
        ['', '~/rules/push.md-push\n+ask, then push\n'],
        ['', 'Draft:Watch the next push.'],
        ['', '2026-11-20: pushed unasked'],
        ['', '2026-11-24 (new): pushed again'],
        ['', 'Not checked: a Codex session'],
        ['', 'Disprove: no push asked first'],
        ['', '3 sessions read'],
      ],
    },
    {
      case: 'every part empty',
      sources: { ...NO_SOURCES, decision: '', draftText: '', disprove: '' },
      items: [['ui-finding-card-sources-none', 'No sources recorded.']],
    },
  ])(
    'sources_ListTheirPartsInOrderAndStayClosed: $case',
    ({ sources, items }) => {
      const root = drawn(cardInput({ sources }));

      const details = only(root, 'ui-finding-card-sources');
      expect(details.tagName).toBe('DETAILS');
      expect(details.getAttribute('open')).toBe(null);
      const [summary, list] = details.children;
      expect(summary.tagName).toBe('SUMMARY');
      expect(summary.fire('mousedown').defaultPrevented).toBe(true);
      expect(list.className).toBe('ui-finding-card-source-list');
      expect(
        list.children.map((item) => [item.className, item.textContent]),
      ).toEqual(items);
    },
  );

  it.each([
    {
      case: 'trailing newline',
      old: 'a\nb\n',
      new: 'c\n',
      spans: [
        ['md-diff-del', '-a\n'],
        ['md-diff-del', '-b\n'],
        ['md-diff-add', '+c\n'],
      ],
    },
    {
      case: 'no trailing newline',
      old: 'a\nb',
      new: 'c',
      spans: [
        ['md-diff-del', '-a\n'],
        ['md-diff-del', '-b\n'],
        ['md-diff-add', '+c\n'],
      ],
    },
    {
      case: 'empty old',
      old: '',
      new: 'c\n',
      spans: [['md-diff-add', '+c\n']],
    },
    {
      case: 'empty new',
      old: 'a\n',
      new: '',
      spans: [['md-diff-del', '-a\n']],
    },
    {
      case: 'only a newline',
      old: '\n',
      new: 'c\n',
      spans: [['md-diff-add', '+c\n']],
    },
    {
      case: 'a blank last line',
      old: 'a\n\n',
      new: '',
      spans: [
        ['md-diff-del', '-a\n'],
        ['md-diff-del', '-\n'],
      ],
    },
  ])(
    'editDiff_DrawsOldLinesAsDeletionsThenNewLinesAsAdditions: $case',
    ({ old, new: added, spans }) => {
      const root = drawn(
        cardInput({
          sources: {
            ...NO_SOURCES,
            edits: [{ path: 'rules.md', section: '', old, new: added }],
          },
        }),
      );

      expect(only(root, 'ui-finding-card-path').textContent).toBe('rules.md');
      const diff = only(root, 'ui-finding-card-diff');
      expect(diff.tagName).toBe('PRE');
      expect(diff.classList.contains('md-diff')).toBe(true);
      const [code] = diff.children;
      expect(code.tagName).toBe('CODE');
      expect(
        code.children.map((span) => [span.className, span.textContent]),
      ).toEqual(spans);
    },
  );

  it.each([
    { isNew: true, marks: ['+'], text: '+rules, asked first' },
    { isNew: false, marks: [], text: 'rules, asked first' },
  ])(
    'afterLines_MarkANewLineWithAPlus: new $isNew',
    ({ isNew, marks, text }) => {
      const root = drawn(
        cardInput({
          changes: {
            today: ['rules'],
            after: [{ text: 'rules, asked first', isNew }],
            build: null,
          },
        }),
      );

      const [, after] = findAll(root, 'ui-finding-card-panel');
      const line = only(after, 'ui-finding-card-line');
      expect(line.classList.contains('is-new')).toBe(isNew);
      expect(texts(findAll(line, 'ui-finding-card-new'))).toEqual(marks);
      expect(line.textContent).toBe(text);
    },
  );

  it.each([
    {
      case: 'empty Today',
      today: [],
      after: [{ text: 'rules', isNew: true }],
      none: [true, false],
    },
    { case: 'empty After', today: ['rules'], after: [], none: [false, true] },
  ])('emptyPanel_ReadsNone: $case', ({ today, after, none }) => {
    const root = drawn(cardInput({ changes: { today, after, build: null } }));

    const panels = findAll(root, 'ui-finding-card-panel');
    expect(
      panels.map((panel) => texts(findAll(panel, 'ui-finding-card-none'))),
    ).toEqual(none.map((isNone) => (isNone ? ['None'] : [])));
    expect(
      panels.map((panel) => findAll(panel, 'ui-finding-card-lines').length),
    ).toEqual(none.map((isNone) => (isNone ? 0 : 1)));
  });

  it.each([
    {
      case: 'small, not checked',
      size: 'small' as const,
      challenges: null,
      blocks: ['changes', 'why', 'proof'],
      folds: 0,
    },
    {
      case: 'small, every row passed',
      size: 'small' as const,
      challenges: [PASSED],
      blocks: ['changes', 'why'],
      folds: 0,
    },
    {
      case: 'large, every row passed',
      size: 'large' as const,
      challenges: [PASSED],
      blocks: ['changes', 'why', 'proof'],
      folds: 1,
    },
    {
      case: 'large, not checked',
      size: 'large' as const,
      challenges: null,
      blocks: ['changes', 'why', 'proof'],
      folds: 1,
    },
  ])(
    'slim_DrawsChangesWhyProofThenTheFoldAndNoAssessedBlocks: $case',
    ({ size, challenges, blocks, folds }) => {
      const root = drawn(cardInput({ shape: 'slim', size, challenges }));

      expect(
        findAll(root, 'ui-finding-card-block').map(
          (node) => /ui-finding-card-block--(\w+)/.exec(node.className)?.[1],
        ),
      ).toEqual(blocks);
      expect(findAll(root, 'ui-finding-card-exact-lines')).toHaveLength(folds);
    },
  );

  it.each([
    {
      case: 'not checked',
      size: 'small' as const,
      challenges: null,
      unassessed: [
        'Not checked yet against the edit challenges (decisions.md § Docs).',
      ],
      rows: [],
      results: [],
      edge: null,
    },
    {
      case: 'small shows only the failed rows',
      size: 'small' as const,
      challenges: [PASSED, CAUTION, FAILED],
      unassessed: [],
      rows: [
        ['! One home', 'Said twice, alike.'],
        ['✗ No clash', 'Clashes with D1.'],
      ],
      results: ['is-caution', 'is-fail'],
      edge: 'is-fail',
    },
    {
      case: 'large shows every row',
      size: 'large' as const,
      challenges: [PASSED, FAILED],
      unassessed: [],
      rows: [
        ['✓ General', 'Fits every case.'],
        ['✗ No clash', 'Clashes with D1.'],
      ],
      results: ['is-pass', 'is-fail'],
      edge: 'is-fail',
    },
    {
      case: 'a caution edges the block in its colour',
      size: 'large' as const,
      challenges: [PASSED, CAUTION],
      unassessed: [],
      rows: [
        ['✓ General', 'Fits every case.'],
        ['! One home', 'Said twice, alike.'],
      ],
      results: ['is-pass', 'is-caution'],
      edge: 'is-caution',
    },
    {
      case: 'every row passing edges it green',
      size: 'large' as const,
      challenges: [PASSED],
      unassessed: [],
      rows: [['✓ General', 'Fits every case.']],
      results: ['is-pass'],
      edge: 'is-pass',
    },
  ])(
    'proof_DrawsTheRowsItsSizeShows: $case',
    ({ size, challenges, unassessed, rows, results, edge }) => {
      const proof = blockOf(
        drawn(cardInput({ shape: 'slim', size, challenges })),
        'proof',
      );

      expect(texts(findAll(proof, 'ui-finding-card-unassessed'))).toEqual(
        unassessed,
      );
      const tables = proof.querySelectorAll('tbody');
      expect(
        tables.length === 0
          ? []
          : bodyCells(proof).map((cells) => texts(cells)),
      ).toEqual(rows);
      const bodyRows = tables.length === 0 ? [] : tables[0].children;
      expect(bodyRows.map((row) => row.className)).toEqual(results);
      expect(
        findAll(proof, 'ui-finding-card-mark').map((mark) => mark.className),
      ).toEqual(results.map((result) => `ui-finding-card-mark ${result}`));
      expect(
        ['is-pass', 'is-caution', 'is-fail'].filter((result) =>
          proof.classList.contains(result),
        ),
      ).toEqual(edge === null ? [] : [edge]);
    },
  );

  it.each([
    {
      case: 'a kept line shows no colour',
      old: ['Keep this.'],
      new: ['Keep this.'],
      removed: [[['Keep this.', false]]],
      added: [[['Keep this.', false]]],
    },
    {
      case: 'mostly matching lines colour the words that differ',
      old: ['Push when the work is done.'],
      new: ['Push only when the user asks.'],
      // As Python's difflib marks the same two lines.
      removed: [
        [
          ['Push', false],
          [' when the ', false],
          ['work', true],
          [' ', false],
          ['is done', true],
          ['.', false],
        ],
      ],
      added: [
        [
          ['Push', false],
          [' only', true],
          [' when the ', false],
          ['user', true],
          [' ', false],
          ['asks', true],
          ['.', false],
        ],
      ],
    },
    {
      case: 'lines sharing under half are coloured whole',
      old: ['Ask first.'],
      new: ['Never push without a word from the user.'],
      removed: [[['Ask first.', true]]],
      added: [[['Never push without a word from the user.', true]]],
    },
    {
      case: 'lines sharing exactly half colour the words that differ',
      old: ['a b'],
      new: ['a c d'],
      // Ratio 0.5, as Python's difflib marks the same two lines.
      removed: [
        [
          ['a ', false],
          ['b', true],
        ],
      ],
      added: [
        [
          ['a ', false],
          ['c d', true],
        ],
      ],
    },
    {
      case: 'an added line with no removed partner is coloured whole',
      old: ['a b'],
      new: ['a b', 'c d'],
      removed: [[['a b', false]]],
      added: [[['a b', false]], [['c d', true]]],
    },
  ])(
    'exactLineMarks_ColourOnlyTheChangedText: $case',
    ({ old, new: added, removed, added: addedPieces }) => {
      const pieces = (lines: { text: string; changed: boolean }[][]) =>
        lines.map((line) => line.map((piece) => [piece.text, piece.changed]));
      const marks = exactLineMarks(old, added);
      expect(pieces(marks.removed)).toEqual(removed);
      expect(pieces(marks.added)).toEqual(addedPieces);
    },
  );

  // Each case's lines are Python's `str.splitlines` of the same text.
  it.each([
    { case: 'empty text', text: '', lines: [] },
    { case: 'a lone break', text: '\n', lines: [''] },
    { case: 'a trailing break', text: 'a\nb\n', lines: ['a', 'b'] },
    { case: 'a blank last line', text: 'a\n\n', lines: ['a', ''] },
    { case: 'CRLF breaks', text: 'a\r\nb\r\n', lines: ['a', 'b'] },
    { case: 'a Unicode line separator', text: 'a\u2028b', lines: ['a', 'b'] },
  ])('exactLinesOf_SplitsAsPythonSplitlines: $case', ({ text, lines }) => {
    expect(exactLinesOf(text)).toEqual(lines);
  });

  it('exactEdit_DrawsPlainLinesWithTheChangedWordsMarked', () => {
    const root = drawn(
      cardInput({
        shape: 'slim',
        sources: {
          ...NO_SOURCES,
          edits: [{ path: 'a.md', section: '', old: 'x y\n', new: 'x z\n' }],
        },
      }),
    );

    const editBlock = only(blockOf(root, 'changes'), 'ui-finding-card-edit');
    const lines = findAll(editBlock, 'ui-finding-card-exact-line');
    expect(lines.map((line) => [line.className, line.textContent])).toEqual([
      ['ui-finding-card-exact-line is-del', '-x y\n'],
      ['ui-finding-card-exact-line is-add', '+x z\n'],
    ]);
    expect(texts(findAll(editBlock, 'ui-finding-card-word'))).toEqual([
      'y',
      'z',
    ]);
  });

  it('largeFold_HoldsEachExactEditUnderItsPlacesCount', () => {
    const root = drawn(
      cardInput({
        shape: 'slim',
        size: 'large',
        challenges: [PASSED],
        sources: {
          ...NO_SOURCES,
          edits: [edit('a.md', 'Push'), edit('a.md', 'Push'), edit('b.md', '')],
        },
      }),
    );

    const fold = only(root, 'ui-finding-card-exact-lines');
    expect(fold.tagName.toLowerCase()).toBe('details');
    expect(only(fold, 'ui-finding-card-exact-lines-head').textContent).toBe(
      'Exact lines · 2 places',
    );
    expect(texts(findAll(fold, 'ui-finding-card-edit'))).toEqual([
      'Exact edit · a.md § Push-x\n+y\n',
      'Exact edit · a.md § Push-x\n+y\n',
      'Exact edit · b.md-x\n+y\n',
    ]);
    expect(findAll(blockOf(root, 'changes'), 'ui-finding-card-edit')).toEqual(
      [],
    );
  });

  it.each([
    {
      case: 'a build beside edits',
      size: 'small' as const,
      head: 'What changes',
      build: 'B',
      edits: [edit('a.md', 'Push')],
      draftText: null,
      stale: false,
      lines: [
        [
          'ui-finding-card-build-lead',
          'Needs a build too, beside the doc lines below.',
        ],
        ['ui-finding-card-build', 'B'],
        ['ui-finding-card-edit', 'Exact edit · a.md § Push-x\n+y\n'],
      ],
    },
    {
      case: 'a build with no edits',
      size: 'small' as const,
      head: 'What changes',
      build: 'B',
      edits: [],
      draftText: 'D',
      stale: false,
      lines: [
        ['ui-finding-card-build-lead', 'No doc line: this is a build.'],
        ['ui-finding-card-build', 'B'],
      ],
    },
    {
      case: 'a draft that is no set of edits',
      size: 'small' as const,
      head: 'What changes',
      build: null,
      edits: [],
      draftText: 'D',
      stale: false,
      lines: [
        [
          'ui-finding-card-unassessed',
          'No exact edit: the proposal is not a set of edits; its text is under Sources.',
        ],
      ],
    },
    {
      case: 'a small card shows each exact edit',
      size: 'small' as const,
      head: 'What changes',
      build: null,
      edits: [edit('a.md', ''), edit('b.md', 'Push')],
      draftText: null,
      stale: false,
      lines: [
        ['ui-finding-card-edit', 'Exact edit · a.md-x\n+y\n'],
        ['ui-finding-card-edit', 'Exact edit · b.md § Push-x\n+y\n'],
      ],
    },
    {
      case: 'a large card heads an overview of its places',
      size: 'large' as const,
      head: 'What changes · overview (1 place)',
      build: null,
      edits: [edit('a.md', 'Push')],
      draftText: null,
      stale: false,
      lines: [],
    },
    {
      case: 'a stale draft',
      size: 'small' as const,
      head: 'What changes',
      build: null,
      edits: [],
      draftText: null,
      stale: true,
      lines: [
        [
          'ui-finding-card-stale',
          'Draft is stale: its target changed since it was drafted, or it is not a set of edits.',
        ],
      ],
    },
  ])(
    'slimChanges_DrawTheBuildAndASmallCardsExactEdits: $case',
    ({ size, head: headText, build, edits, draftText, stale, lines }) => {
      const root = drawn(
        cardInput({
          shape: 'slim',
          size,
          changes: { today: ['t'], after: [], build },
          performance: trial([], stale),
          sources: { ...NO_SOURCES, edits, draftText },
        }),
      );

      const [head, ...body] = blockOf(root, 'changes').children;
      const tags = texts(findAll(head, 'ui-tag'));
      expect(tags).toEqual(stale ? ['stale draft'] : []);
      expect(head.textContent).toBe(headText + tags.join(''));
      expect(
        body
          .filter((node) => node.className !== 'ui-finding-card-compare')
          .map((node) => [node.className, node.textContent]),
      ).toEqual(lines);
    },
  );

  it.each([
    {
      case: 'edits sit under What changes',
      edits: [edit('a.md', '')],
      items: [
        '2026-11-24 (new): pushed again',
        'Not checked: N',
        'Disprove: X',
      ],
    },
    {
      case: 'with no edits the draft text shows',
      edits: [],
      items: [
        'Draft:D',
        '2026-11-24 (new): pushed again',
        'Not checked: N',
        'Disprove: X',
      ],
    },
  ])('slimSources_LeaveOutTheDecisionAndCounts: $case', ({ edits, items }) => {
    const root = drawn(
      cardInput({
        shape: 'slim',
        sources: {
          decision: 'approved',
          edits,
          draftText: 'D',
          occurrences: [
            { date: '2026-11-24', note: 'pushed again', isNew: true },
          ],
          notChecked: ['N'],
          disprove: 'X',
          counts: ['3 sessions read'],
        },
      }),
    );

    const list = only(root, 'ui-finding-card-source-list');
    expect(list.children.map((item) => item.textContent)).toEqual(items);
  });
});

function edit(path: string, section: string) {
  return { path, section, old: 'x', new: 'y' };
}
