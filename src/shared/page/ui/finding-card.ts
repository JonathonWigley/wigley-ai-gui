import './finding-card.css';
import '../markdown.css';
import { matchSequences } from '../../sequence-matcher';
import { element } from '../dom';
import { tag, type TagTone } from './tag';

// One finding a factory or hill-climb track offers the user. An empty string
// counts as absent in every text field. A `slim` card reads only `stale` from
// `performance`, and ignores `confidence` and `risk`.
export interface FindingCardInput {
  shape: FindingCardShape;
  headline: string;
  size: FindingCardSize;
  challenges: readonly FindingChallenge[] | null;
  changes: FindingChanges;
  why: FindingWhy;
  performance: FindingPerformance;
  confidence: FindingConfidence | null;
  risk: string | null;
  sources: FindingSources;
}

// `whole`: a hill-climb track's card. `slim`: every other factory's, What
// changes, Why, then Proof; its size sets where the exact edits go.
export type FindingCardShape = 'whole' | 'slim';

// A slim card's size: `large` when its edits add or rewrite more than 20
// lines in all, as the report's `size` reads. A whole card ignores it.
export type FindingCardSize = 'small' | 'large';

// One edit challenge's row; `ok` false when the edit fails it or names a
// clash, and `caution` beside a false `ok` when the edit still passes it.
// A whole card draws none.
export interface FindingChallenge {
  challenge: string;
  ok: boolean;
  note: string;
  caution?: true;
}

// `build`: what a build builds. Only a slim card draws it.
export interface FindingChanges {
  today: readonly string[];
  after: readonly FindingAfterLine[];
  build: string | null;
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

// `section`: the heading above the edit in its file, `''` when none.
export interface FindingEdit {
  path: string;
  section: string;
  old: string;
  new: string;
}

export interface FindingOccurrence {
  date: string;
  note: string;
  isNew: boolean;
}

type BlockKind =
  | 'changes'
  | 'why'
  | 'proof'
  | 'performance'
  | 'confidence'
  | 'risk';

type RunArm = readonly [number, number] | null;

// A challenge row's result, in rising concern.
type ChallengeResult = 'pass' | 'caution' | 'fail';

// One stretch of an exact line, `changed` when it is coloured.
export interface LinePiece {
  text: string;
  changed: boolean;
}

const STALE_DRAFT_LINE =
  'Draft is stale: its target changed since it was drafted, or it is not a set of edits.';
const BUILD_LINE = 'No doc line: this is a build.';
const BUILD_WITH_EDITS_LINE = 'Needs a build too, beside the doc lines below.';
const NO_EXACT_EDIT_LINE =
  'No exact edit: the proposal is not a set of edits; its text is under Sources.';
const NO_CHALLENGES_LINE =
  'Not checked yet against the edit challenges (decisions.md § Docs).';
const RESULT_MARKS: Record<ChallengeResult, string> = {
  pass: '✓',
  caution: '!',
  fail: '✗',
};
const RESULT_ORDER: readonly ChallengeResult[] = ['pass', 'caution', 'fail'];
// A removed line and its added line get only their differing words coloured
// when they share at least this share of their words and spaces.
const WORD_MARK_MIN_SHARE = 0.5;
// Python's `\s+|\w+|[^\w\s]`, its Unicode `\w` included.
const WORD_PATTERN = /\s+|[\p{L}\p{N}_]+|[^\p{L}\p{N}_\s]/gu;

const CONFIDENCE_TONES: Record<FindingConfidence['level'], TagTone> = {
  low: 'warning',
  medium: 'info',
  high: 'success',
};

// `article.ui-finding-card`: the headline, then the shape's blocks, then the
// folded Sources.
export function findingCard(input: FindingCardInput): HTMLElement {
  const root = element('article', 'ui-finding-card');
  root.append(
    ...textParagraph('ui-finding-card-headline', input.headline),
    ...(input.shape === 'slim' ? slimBlocks(input) : wholeBlocks(input)),
    sourcesDetails(input.sources, input.shape),
  );
  return root;
}

// What changes, Why, Performance beside Confidence, and Risk.
function wholeBlocks(input: FindingCardInput): HTMLElement[] {
  return [
    changesBlock(input.changes),
    whyBlock(input.why),
    pair(
      performanceBlock(input.performance),
      confidenceBlock(input.confidence),
    ),
    riskBlock(input.risk),
  ];
}

function slimBlocks(input: FindingCardInput): HTMLElement[] {
  const isLarge = input.size === 'large';
  const { edits } = input.sources;
  return [
    slimChangesBlock(
      input.changes,
      input.sources,
      input.performance.stale,
      isLarge,
    ),
    whyBlock(input.why),
    ...proofBlock(input.challenges, isLarge),
    ...(isLarge ? [exactLinesFold(edits)] : []),
  ];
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
  return block('changes', blockHead('What changes'), [compareOf(changes)]);
}

// The stale draft Tag and line, the panels, the build lines, then each exact
// edit unless `isLarge`, which heads the block as an overview of its places.
function slimChangesBlock(
  changes: FindingChanges,
  sources: FindingSources,
  isStale: boolean,
  isLarge: boolean,
): HTMLElement {
  const head = blockHead(
    isLarge
      ? `What changes · overview (${placesText(sources.edits)})`
      : 'What changes',
  );
  if (isStale) {
    head.append(tag('stale draft', 'warning'));
  }
  return block('changes', head, [
    ...textParagraph('ui-finding-card-stale', isStale ? STALE_DRAFT_LINE : ''),
    compareOf(changes),
    ...buildOrNoEditLines(changes.build, sources),
    ...(isLarge ? [] : sources.edits.map(exactEdit)),
  ]);
}

// `1 place` or `<n> places`: the edits' distinct path and section pairs.
function placesText(edits: readonly FindingEdit[]): string {
  const count = new Set(
    edits.map((edit) => JSON.stringify([edit.path, edit.section])),
  ).size;
  return count === 1 ? '1 place' : `${String(count)} places`;
}

// A small card's Proof shows only its failed rows. Each row is barred and
// marked by its result, and the block's edge takes its worst row's.
function proofBlock(
  challenges: readonly FindingChallenge[] | null,
  isLarge: boolean,
): HTMLElement[] {
  if (challenges === null) {
    return [
      block('proof', blockHead('Proof'), [
        element('p', 'ui-finding-card-unassessed', NO_CHALLENGES_LINE),
      ]),
    ];
  }
  const rows = challenges.filter((row) => isLarge || !row.ok);
  if (rows.length === 0) {
    return [];
  }
  const results = rows.map(challengeResult);
  const proof = table(
    ['Challenge', 'Note'],
    rows.map((row, index) => [
      challengeCell(row, results[index]),
      element('td', '', row.note),
    ]),
    results.map((result) => `is-${result}`),
  );
  const section = block('proof', blockHead('Proof'), [proof]);
  section.classList.add(`is-${worstResult(results)}`);
  return [section];
}

function challengeResult(row: FindingChallenge): ChallengeResult {
  if (row.ok) {
    return 'pass';
  }
  return row.caution === true ? 'caution' : 'fail';
}

function worstResult(results: readonly ChallengeResult[]): ChallengeResult {
  return results.reduce<ChallengeResult>(
    (worst, result) =>
      RESULT_ORDER.indexOf(result) > RESULT_ORDER.indexOf(worst)
        ? result
        : worst,
    'pass',
  );
}

function challengeCell(
  row: FindingChallenge,
  result: ChallengeResult,
): HTMLElement {
  const cell = element('td');
  cell.append(
    element('span', `ui-finding-card-mark is-${result}`, RESULT_MARKS[result]),
    ` ${row.challenge}`,
  );
  return cell;
}

// A large card's exact edits, folded shut under `Exact lines · <n> places`;
// its summary never takes focus.
function exactLinesFold(edits: readonly FindingEdit[]): HTMLElement {
  const details = element('details', 'ui-finding-card-exact-lines');
  const summary = element(
    'summary',
    'ui-finding-card-exact-lines-head',
    `Exact lines · ${placesText(edits)}`,
  );
  summary.addEventListener('mousedown', (event) => event.preventDefault());
  details.append(summary, ...edits.map(exactEdit));
  return details;
}

function compareOf(changes: FindingChanges): HTMLElement {
  const compare = element('div', 'ui-finding-card-compare');
  const today = changes.today.map((text) => ({ text, isNew: false }));
  compare.append(
    panel('Today', today),
    element('span', 'ui-finding-card-arrow', '→'),
    panel('After', changes.after),
  );
  return compare;
}

// The build's two lines when one is named; else, with no edits but a draft's
// text, the line that the proposal is no set of edits.
function buildOrNoEditLines(
  build: string | null,
  sources: FindingSources,
): HTMLElement[] {
  const hasEdits = sources.edits.length > 0;
  if (build !== null && build !== '') {
    const lead = hasEdits ? BUILD_WITH_EDITS_LINE : BUILD_LINE;
    return [
      element('p', 'ui-finding-card-build-lead', lead),
      element('p', 'ui-finding-card-build', build),
    ];
  }
  const hasDraftText = sources.draftText !== null && sources.draftText !== '';
  return !hasEdits && hasDraftText
    ? [element('p', 'ui-finding-card-unassessed', NO_EXACT_EDIT_LINE)]
    : [];
}

// One edit alone: `Exact edit · <path> § <section>` over its removed then
// added lines, plain but for their changed words.
function exactEdit(edit: FindingEdit): HTMLElement {
  const node = element('div', 'ui-finding-card-edit');
  const section = edit.section === '' ? '' : ` § ${edit.section}`;
  node.append(
    element(
      'p',
      'ui-finding-card-edit-head',
      `Exact edit · ${edit.path}${section}`,
    ),
    exactLines(edit),
  );
  return node;
}

function exactLines(edit: FindingEdit): HTMLElement {
  const diff = element('pre', 'ui-finding-card-diff');
  const code = element('code');
  const { removed, added } = exactLineMarks(
    exactLinesOf(edit.old),
    exactLinesOf(edit.new),
  );
  code.append(
    ...removed.map((pieces) => exactLine('-', pieces, 'is-del')),
    ...added.map((pieces) => exactLine('+', pieces, 'is-add')),
  );
  diff.append(code);
  return diff;
}

// Python's line breaks: `\r\n` and every single character `str.splitlines`
// splits on.
// oxlint-disable-next-line no-control-regex -- the control characters are the line breaks the text is split on
const LINE_BREAK = /\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/;

// The lines of `text` as Python's `str.splitlines` gives them, so an exact
// edit splits as `report.py`'s `edit_blocks` splits it: a trailing break ends
// the last line rather than starting an empty one.
export function exactLinesOf(text: string): string[] {
  if (text === '') {
    return [];
  }
  const lines = text.split(LINE_BREAK);
  if (lines.at(-1) === '') {
    lines.pop();
  }
  return lines;
}

// Each line's pieces, as `report.py`'s `edit_blocks` marks them: a line kept
// as it was has none changed, a removed line and its added line that mostly
// match have the words that differ, and any other line is changed whole.
export function exactLineMarks(
  oldLines: readonly string[],
  newLines: readonly string[],
): { removed: LinePiece[][]; added: LinePiece[][] } {
  const removed = oldLines.map((text) => [{ text, changed: true }]);
  const added = newLines.map((text) => [{ text, changed: true }]);
  const { opcodes } = matchSequences(oldLines, newLines);
  for (const [kind, oldStart, oldEnd, newStart, newEnd] of opcodes) {
    if (kind !== 'equal' && kind !== 'replace') {
      continue;
    }
    const pairs = Math.min(oldEnd - oldStart, newEnd - newStart);
    for (let offset = 0; offset < pairs; offset += 1) {
      const oldLine = oldLines[oldStart + offset];
      const newLine = newLines[newStart + offset];
      const [oldPieces, newPieces] =
        kind === 'equal'
          ? [
              [{ text: oldLine, changed: false }],
              [{ text: newLine, changed: false }],
            ]
          : wordMarks(oldLine, newLine);
      removed[oldStart + offset] = oldPieces;
      added[newStart + offset] = newPieces;
    }
  }
  return { removed, added };
}

// The two lines' differing words, when they share at least
// WORD_MARK_MIN_SHARE of their words and spaces; else each line whole.
function wordMarks(
  oldLine: string,
  newLine: string,
): [LinePiece[], LinePiece[]] {
  const oldWords = oldLine.match(WORD_PATTERN) ?? [];
  const newWords = newLine.match(WORD_PATTERN) ?? [];
  const match = matchSequences(oldWords, newWords);
  if (match.ratio < WORD_MARK_MIN_SHARE) {
    return [
      [{ text: oldLine, changed: true }],
      [{ text: newLine, changed: true }],
    ];
  }
  const oldPieces: LinePiece[] = [];
  const newPieces: LinePiece[] = [];
  for (const [kind, oldStart, oldEnd, newStart, newEnd] of match.opcodes) {
    const changed = kind !== 'equal';
    oldPieces.push({
      text: oldWords.slice(oldStart, oldEnd).join(''),
      changed,
    });
    newPieces.push({
      text: newWords.slice(newStart, newEnd).join(''),
      changed,
    });
  }
  return [
    oldPieces.filter((piece) => piece.text !== ''),
    newPieces.filter((piece) => piece.text !== ''),
  ];
}

// `span.ui-finding-card-exact-line`: the mark, then the line with each
// changed piece in `span.ui-finding-card-word`.
function exactLine(
  mark: string,
  pieces: readonly LinePiece[],
  side: string,
): HTMLElement {
  const line = element('span', `ui-finding-card-exact-line ${side}`, mark);
  line.append(
    ...pieces.map((piece) =>
      piece.changed
        ? element('span', 'ui-finding-card-word', piece.text)
        : piece.text,
    ),
    '\n',
  );
  return line;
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

// `rowClasses[i]`, when given, is body row i's class.
function table(
  headers: readonly string[],
  rows: readonly HTMLElement[][],
  rowClasses: readonly string[] = [],
): HTMLElement {
  const node = element('table', 'ui-finding-card-table');
  const head = element('thead');
  const headRow = element('tr');
  headRow.append(...headers.map((text) => element('th', '', text)));
  head.append(headRow);
  const body = element('tbody');
  for (const [index, cells] of rows.entries()) {
    const bodyRow = element('tr', rowClasses[index] ?? '');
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
function sourcesDetails(
  sources: FindingSources,
  shape: FindingCardShape,
): HTMLElement {
  const details = element('details', 'ui-finding-card-sources');
  const summary = element('summary', 'ui-finding-card-sources-head', 'Sources');
  summary.addEventListener('mousedown', (event) => event.preventDefault());
  const list = element('ul', 'ui-finding-card-source-list');
  const items =
    shape === 'slim' ? slimSourceItems(sources) : sourceItems(sources);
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
    ...checkItems(sources),
    ...sources.counts.map((count) => element('li', '', count)),
  ];
}

// A slim card's sources: its edits show on the card, so the draft's text
// shows only when it has none; no decision line or counts.
function slimSourceItems(sources: FindingSources): HTMLElement[] {
  return [
    ...(sources.edits.length === 0 ? draftItem(sources.draftText) : []),
    ...checkItems(sources),
  ];
}

// The occurrences, the claims not checked and the disprove pass.
function checkItems(sources: FindingSources): HTMLElement[] {
  return [
    ...sources.occurrences.map((occurrence) =>
      element('li', '', occurrenceText(occurrence)),
    ),
    ...sources.notChecked.map((item) =>
      element('li', '', `Not checked: ${item}`),
    ),
    ...optionalItem('Disprove: ', sources.disprove),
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
  item.append(element('p', 'ui-finding-card-path', edit.path), diffOf(edit));
  return item;
}

// The edit's old lines as `-` and new lines as `+`, in a `pre.md-diff`.
function diffOf(edit: FindingEdit): HTMLElement {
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
  return diff;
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
