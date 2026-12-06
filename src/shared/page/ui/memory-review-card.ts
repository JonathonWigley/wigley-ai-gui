import './finding-card.css';
import './memory-review-card.css';
import '../markdown.css';
import { appended, element } from '../dom';
import { tag } from './tag';

// One recorded rule up for review. `summary` and each evidence `text` are
// inline markdown, the other text fields block markdown; `replacement` null
// draws no Proposed wording block, `sources` null no Sources.
export interface MemoryReviewCardInput {
  name: string;
  summary: string;
  intro: string;
  rule: string;
  evidence: { lead: string; text: string }[];
  ifDiscarded: string;
  replacement: string | null;
  record: string;
  sources: string | null;
}

// Each draws its markdown appended to `parent` and returns what it appended.
export interface MemoryReviewCardDeps {
  inlineMarkdown(parent: HTMLElement, text: string): HTMLElement;
  markdown(parent: HTMLElement, text: string): HTMLElement;
}

type BlockClass =
  | 'ui-finding-card-block--changes'
  | 'ui-finding-card-block--why'
  | 'ui-finding-card-block--risk'
  | 'ui-memory-review-card-block--replacement'
  | 'ui-finding-card-block--confidence';

// `article.ui-memory-review-card`: the title, summary and intro, then The
// rule, Why it looks stale, If discarded, Proposed wording when given, the
// Record, and the Sources folded shut. It draws no choices.
export function memoryReviewCard(
  input: MemoryReviewCardInput,
  deps: MemoryReviewCardDeps,
): HTMLElement {
  const root = element('article', 'ui-finding-card ui-memory-review-card');
  root.append(
    element(
      'h2',
      'ui-memory-review-card-title',
      `Memory Review: ${input.name}`,
    ),
  );
  deps
    .inlineMarkdown(root, input.summary)
    .classList.add('ui-finding-card-headline');
  deps
    .markdown(root, input.intro)
    .classList.add('md', 'ui-memory-review-card-intro');
  markdownBlock(
    root,
    'ui-finding-card-block--changes',
    'The rule',
    input.rule,
    deps,
  );
  evidenceBlock(root, input.evidence, deps);
  markdownBlock(
    root,
    'ui-finding-card-block--risk',
    'If discarded',
    input.ifDiscarded,
    deps,
  );
  if (input.replacement !== null) {
    markdownBlock(
      root,
      'ui-memory-review-card-block--replacement',
      'Proposed wording',
      input.replacement,
      deps,
    );
  }
  recordBlock(root, input.record);
  if (input.sources !== null) {
    sourcesDetails(root, input.sources, deps);
  }
  return root;
}

// A `section.ui-finding-card-block` under `root`, holding its head.
function block(
  root: HTMLElement,
  blockClass: BlockClass,
  head: string,
): HTMLElement {
  const section = appended(
    root,
    element('section', `ui-finding-card-block ${blockClass}`),
  );
  section.append(element('h3', 'ui-finding-card-head', head));
  return section;
}

function markdownBlock(
  root: HTMLElement,
  blockClass: BlockClass,
  head: string,
  text: string,
  deps: MemoryReviewCardDeps,
): void {
  const section = block(root, blockClass, head);
  deps.markdown(section, text).classList.add('md');
}

function evidenceBlock(
  root: HTMLElement,
  evidence: MemoryReviewCardInput['evidence'],
  deps: MemoryReviewCardDeps,
): void {
  const section = block(
    root,
    'ui-finding-card-block--why',
    'Why it looks stale',
  );
  const list = appended(
    section,
    element('ul', 'ui-memory-review-card-evidence'),
  );
  for (const item of evidence) {
    const row = appended(
      list,
      element('li', 'ui-memory-review-card-evidence-row'),
    );
    row.append(
      element('strong', 'ui-memory-review-card-lead', `${item.lead}:`),
      ' ',
    );
    deps.inlineMarkdown(row, item.text);
  }
}

function recordBlock(root: HTMLElement, record: string): void {
  const section = block(root, 'ui-finding-card-block--confidence', 'Record');
  const tags = appended(section, element('div', 'ui-memory-review-card-tags'));
  tags.append(tag(record, 'neutral'), tag('Possibly stale', 'warning'));
}

// The folded Sources; its summary never takes focus.
function sourcesDetails(
  root: HTMLElement,
  sources: string,
  deps: MemoryReviewCardDeps,
): void {
  const details = appended(root, element('details', 'ui-finding-card-sources'));
  const summary = appended(
    details,
    element('summary', 'ui-finding-card-sources-head', 'Sources'),
  );
  summary.addEventListener('mousedown', (event) => event.preventDefault());
  deps
    .markdown(details, sources)
    .classList.add('md', 'ui-memory-review-card-sources');
}
