import './finding-card.css';
import '../markdown.css';
import { element } from '../dom';
import { tag, type TagTone } from './tag';

// One finding a factory or hill-climb track offers the user. An empty string
// counts as absent in every text field.
export interface FindingCardInput {
  headline: string;
  changes: FindingChanges;
  why: FindingWhy;
  performance: FindingPerformance;
  confidence: FindingConfidence | null;
  risk: string | null;
  sources: FindingSources;
}

export interface FindingChanges {
  today: readonly string[];
  after: readonly FindingAfterLine[];
}

export interface FindingAfterLine {
  text: string;
  isNew: boolean;
}

export interface FindingWhy {
  problem: string;
  seen: string;
}

export type FindingPerformance =
  | { kind: 'trial'; stale: boolean; rows: readonly FindingTrialRow[] }
  | {
      kind: 'untested';
      stale: boolean;
      line: string;
      wouldShow: string | null;
    }
  | {
      kind: 'pairwise';
      stale: boolean;
      line: string;
      rows: readonly FindingPairwiseRow[];
    };

// One case of a trial; `before` and `after` are `[passed, runs]`, null for an
// arm with no result.
export interface FindingTrialRow {
  case: string;
  model: string | null;
  role: 'improve' | 'hold';
  before: readonly [number, number] | null;
  after: readonly [number, number] | null;
}

export interface FindingPairwiseRow {
  case: string;
  wins: number;
  ties: number;
  n: number;
}

export interface FindingConfidence {
  level: 'low' | 'medium' | 'high';
  why: string;
}

export interface FindingSources {
  decision: string | null;
  edits: readonly FindingEdit[];
  draftText: string | null;
  occurrences: readonly FindingOccurrence[];
  notChecked: readonly string[];
  disprove: string | null;
  counts: readonly string[];
}

export interface FindingEdit {
  path: string;
  old: string;
  new: string;
}

export interface FindingOccurrence {
  date: string;
  note: string;
  isNew: boolean;
}

type BlockKind = 'changes' | 'why' | 'performance' | 'confidence' | 'risk';

type RunArm = readonly [number, number] | null;

const CONFIDENCE_TONES: Record<FindingConfidence['level'], TagTone> = {
  low: 'warning',
  medium: 'info',
  high: 'success',
};

// `article.ui-finding-card`: the headline, then the What changes, Why,
// Performance beside Confidence, and Risk blocks, then the folded Sources.
export function findingCard(input: FindingCardInput): HTMLElement {
  const root = element('article', 'ui-finding-card');
  root.append(
    ...textParagraph('ui-finding-card-headline', input.headline),
    changesBlock(input.changes),
    whyBlock(input.why),
    pair(
      performanceBlock(input.performance),
      confidenceBlock(input.confidence),
    ),
    riskBlock(input.risk),
    sourcesDetails(input.sources),
  );
  return root;
}

// A `p` reading `text`, or nothing for an empty text.
function textParagraph(className: string, text: string): HTMLElement[] {
  return text === '' ? [] : [element('p', className, text)];
}

function blockHead(text: string): HTMLElement {
  return element('h3', 'ui-finding-card-head', text);
}

function block(
  kind: BlockKind,
  head: HTMLElement,
  body: readonly HTMLElement[],
): HTMLElement {
  const section = element(
    'section',
    `ui-finding-card-block ui-finding-card-block--${kind}`,
  );
  section.append(head, ...body);
  return section;
}

function changesBlock(changes: FindingChanges): HTMLElement {
  const compare = element('div', 'ui-finding-card-compare');
  const today = changes.today.map((text) => ({ text, isNew: false }));
  compare.append(
    panel('Today', today),
    element('span', 'ui-finding-card-arrow', '→'),
    panel('After', changes.after),
  );
  return block('changes', blockHead('What changes'), [compare]);
}

// One side of the compare: its head over a line per file or place, or `None`.
function panel(head: string, lines: readonly FindingAfterLine[]): HTMLElement {
  const node = element('div', 'ui-finding-card-panel');
  node.append(element('h4', 'ui-finding-card-panel-head', head));
  if (lines.length === 0) {
    node.append(element('p', 'ui-finding-card-none', 'None'));
    return node;
  }
  const list = element('ul', 'ui-finding-card-lines');
  list.append(...lines.map(panelLine));
  node.append(list);
  return node;
}

function panelLine(line: FindingAfterLine): HTMLElement {
  const item = element('li', 'ui-finding-card-line');
  if (line.isNew) {
    item.classList.add('is-new');
    item.append(element('span', 'ui-finding-card-new', '+'));
  }
  item.append(line.text);
  return item;
}

function whyBlock(why: FindingWhy): HTMLElement {
  return block('why', blockHead('Why'), [
    ...textParagraph('ui-finding-card-problem', why.problem),
    ...textParagraph('ui-finding-card-seen', why.seen),
  ]);
}

function pair(performance: HTMLElement, confidence: HTMLElement): HTMLElement {
  const node = element('div', 'ui-finding-card-pair');
  node.append(performance, confidence);
  return node;
}

function performanceBlock(performance: FindingPerformance): HTMLElement {
  const head = blockHead('Performance');
  if (performance.stale) {
    head.append(tag('stale result', 'warning'));
  }
  return block('performance', head, performanceBody(performance));
}

function performanceBody(performance: FindingPerformance): HTMLElement[] {
  switch (performance.kind) {
    case 'trial':
      return [casesOrNone(performance.rows, trialTable)];
    case 'untested':
      return [
        ...textParagraph('ui-finding-card-perf-line', performance.line),
        ...textParagraph(
          'ui-finding-card-would-show',
          performance.wouldShow ?? '',
        ),
      ];
    case 'pairwise':
      return [
        ...textParagraph('ui-finding-card-perf-line', performance.line),
        casesOrNone(performance.rows, pairwiseTable),
      ];
  }
}

// The rows' table, or `No cases ran.` when there are none.
function casesOrNone<Row>(
  rows: readonly Row[],
  drawTable: (rows: readonly Row[]) => HTMLElement,
): HTMLElement {
  return rows.length === 0
    ? element('p', 'ui-finding-card-none', 'No cases ran.')
    : drawTable(rows);
}

function trialTable(rows: readonly FindingTrialRow[]): HTMLElement {
  const showsModel = new Set(rows.map((row) => row.model)).size > 1;
  const headers = showsModel
    ? ['Case', 'Model', 'Before', 'After']
    : ['Case', 'Before', 'After'];
  return table(
    headers,
    rows.map((row) => trialCells(row, showsModel)),
  );
}

function trialCells(row: FindingTrialRow, showsModel: boolean): HTMLElement[] {
  const caseCell = element('td', '', row.case);
  if (row.role === 'hold') {
    caseCell.append(tag('hold', 'neutral'));
  }
  const modelCells = showsModel ? [element('td', '', row.model ?? '')] : [];
  const before = element('td');
  before.append(runText(row.before));
  const after = element('td', 'ui-finding-card-after');
  after.append(runText(row.after));
  const changeClass = afterChangeClass(row.before, row.after);
  if (changeClass !== null) {
    after.classList.add(changeClass);
  }
  return [caseCell, ...modelCells, before, after];
}

// `<k>/<n>`, or the `no result` mark for a missing arm.
function runText(arm: RunArm): HTMLElement | string {
  return arm === null
    ? element('span', 'ui-finding-card-missing', 'no result')
    : `${arm[0]}/${arm[1]}`;
}

function afterChangeClass(before: RunArm, after: RunArm): string | null {
  if (before === null || after === null) {
    return null;
  }
  const change = passShare(after) - passShare(before);
  if (change > 0) {
    return 'is-rise';
  }
  return change < 0 ? 'is-drop' : null;
}

function passShare([passed, runs]: readonly [number, number]): number {
  return runs === 0 ? 0 : passed / runs;
}

function pairwiseTable(rows: readonly FindingPairwiseRow[]): HTMLElement {
  return table(
    ['Case', 'Won', 'Tied', 'Runs'],
    rows.map((row) => [
      element('td', '', row.case),
      element('td', '', String(row.wins)),
      element('td', '', String(row.ties)),
      element('td', '', String(row.n)),
    ]),
  );
}

function table(
  headers: readonly string[],
  rows: readonly HTMLElement[][],
): HTMLElement {
  const node = element('table', 'ui-finding-card-table');
  const head = element('thead');
  const headRow = element('tr');
  headRow.append(...headers.map((text) => element('th', '', text)));
  head.append(headRow);
  const body = element('tbody');
  for (const cells of rows) {
    const bodyRow = element('tr');
    bodyRow.append(...cells);
    body.append(bodyRow);
  }
  node.append(head, body);
  return node;
}

function confidenceBlock(confidence: FindingConfidence | null): HTMLElement {
  const body =
    confidence === null
      ? [unassessed()]
      : [
          tag(confidence.level, CONFIDENCE_TONES[confidence.level]),
          ...textParagraph('ui-finding-card-confidence-why', confidence.why),
        ];
  return block('confidence', blockHead('Confidence'), body);
}

function riskBlock(risk: string | null): HTMLElement {
  const body =
    risk === null || risk === ''
      ? unassessed()
      : element('p', 'ui-finding-card-risk', risk);
  return block('risk', blockHead('Risk and revert'), [body]);
}

function unassessed(): HTMLElement {
  return element('p', 'ui-finding-card-unassessed', 'not assessed yet');
}

// The folded Sources list; its summary never takes focus.
function sourcesDetails(sources: FindingSources): HTMLElement {
  const details = element('details', 'ui-finding-card-sources');
  const summary = element('summary', 'ui-finding-card-sources-head', 'Sources');
  summary.addEventListener('mousedown', (event) => event.preventDefault());
  const list = element('ul', 'ui-finding-card-source-list');
  const items = sourceItems(sources);
  list.append(
    ...(items.length === 0
      ? [element('li', 'ui-finding-card-sources-none', 'No sources recorded.')]
      : items),
  );
  details.append(summary, list);
  return details;
}

function sourceItems(sources: FindingSources): HTMLElement[] {
  return [
    ...optionalItem('decision: ', sources.decision),
    ...sources.edits.map(editItem),
    ...draftItem(sources.draftText),
    ...sources.occurrences.map((occurrence) =>
      element('li', '', occurrenceText(occurrence)),
    ),
    ...sources.notChecked.map((item) =>
      element('li', '', `Not checked: ${item}`),
    ),
    ...optionalItem('Disprove: ', sources.disprove),
    ...sources.counts.map((count) => element('li', '', count)),
  ];
}

// An item reading `prefix` then `text`, or nothing for a null or empty text.
function optionalItem(prefix: string, text: string | null): HTMLElement[] {
  return text === null || text === ''
    ? []
    : [element('li', '', `${prefix}${text}`)];
}

function editItem(edit: FindingEdit): HTMLElement {
  const item = element('li');
  const diff = element('pre', 'md-diff ui-finding-card-diff');
  const code = element('code');
  code.append(
    ...diffLines(edit.old).map((line) =>
      element('span', 'md-diff-del', `-${line}\n`),
    ),
    ...diffLines(edit.new).map((line) =>
      element('span', 'md-diff-add', `+${line}\n`),
    ),
  );
  diff.append(code);
  item.append(element('p', 'ui-finding-card-path', edit.path), diff);
  return item;
}

// The lines of `text`, one trailing newline dropped; none for an empty text.
function diffLines(text: string): string[] {
  const body = text.endsWith('\n') ? text.slice(0, -1) : text;
  return body === '' ? [] : body.split('\n');
}

function draftItem(draftText: string | null): HTMLElement[] {
  if (draftText === null || draftText === '') {
    return [];
  }
  const item = element('li', '', 'Draft:');
  item.append(element('pre', 'ui-finding-card-draft', draftText));
  return [item];
}

function occurrenceText(occurrence: FindingOccurrence): string {
  const when = occurrence.isNew ? `${occurrence.date} (new)` : occurrence.date;
  return `${when}: ${occurrence.note}`;
}
