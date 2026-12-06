// @ts-check

// A Memory Review item is a question whose title starts "Memory Review:" and
// whose context holds an intro, then `### The rule`, `### Why it looks stale`,
// `### If kept` (optional) and `### If discarded` sections, then a
// `:::details Sources` block. Any other question draws as the default card.

/**
 * @param {string} title
 * @param {string} context
 */
function parseReview(title, context) {
  if (!title.startsWith('Memory Review:')) {
    return null;
  }
  let body = context;
  let sources = '';
  const at = body.indexOf(':::details');
  if (at >= 0) {
    sources = body.slice(at);
    body = body.slice(0, at);
  }
  const parts = body.split(/^### +/m);
  const intro = (parts.shift() ?? '').trim();
  /** @type {Record<string, string>} */
  const sections = {};
  for (const part of parts) {
    const end = part.indexOf('\n');
    const head = (end < 0 ? part : part.slice(0, end)).trim().toLowerCase();
    sections[head] = end < 0 ? '' : part.slice(end + 1).trim();
  }
  if (sections['the rule'] === undefined) {
    return null;
  }
  const records = [...new Set(sources.match(/managers\/D\d+/g) ?? [])];
  return {
    name: title.slice('Memory Review:'.length).trim(),
    intro,
    // The card frames the rule, so its blockquote marks are dropped.
    rule: (sections['the rule'] ?? '').replace(/^> ?/gm, ''),
    stale: sections['why it looks stale'] ?? '',
    kept: sections['if kept'] ?? '',
    discarded: sections['if discarded'] ?? '',
    sources,
    // The Sources block's inside, without its fence lines.
    sourcesInner: sources
      .replace(/^:::details[^\n]*\n/, '')
      .replace(/\n?:::\s*$/, '')
      .trim(),
    records,
  };
}

// The evidence bullets, each `{ lead, text }`: a bold lead such as
// `**Manager rules:**` split off its text.
/** @param {string} markdown */
function evidence(markdown) {
  return markdown
    .split('\n')
    .filter((line) => /^\s*[-*] /.test(line))
    .map((line) => line.replace(/^\s*[-*] /, ''))
    .map((line) => {
      const lead = /^\*\*(.+?):?\*\*:?\s*/.exec(line);
      return lead === null
        ? { lead: '', text: line }
        : { lead: lead[1].replace(/:$/, ''), text: line.slice(lead[0].length) };
    });
}

// The built-in question card, for a question that is not a Memory Review.
/**
 * @param {HTMLElement} parent
 * @param {import('../layout').QuestionCard} input
 * @param {import('../layout').QuestionKit} kit
 */
function plainQuestion(parent, input, kit) {
  const card = kit.card(parent, 'item question');
  kit.itemHead(card, 'Question');
  kit.inlineMarkdown(card, input.summary, 'item-summary');
  kit.markdown(card, input.context, 'context-body md');
  const answer = kit.choiceList(card, 'recommended');
  kit.answerControls(answer);
  return { element: card };
}

// A small label over a part of the card.
/**
 * @param {import('../layout').QuestionKit} kit
 * @param {HTMLElement} parent
 * @param {string} text
 * @param {string} className
 */
function label(kit, parent, text, className) {
  return kit.el(parent, 'div', className, text);
}

// Style 2, Factory card: the weekly review's findings card blocks — a
// headline, the rule in the accent-barred block, the evidence in the
// info-barred Why block, If discarded beside the record's facts, and the
// Sources folded shut.

/**
 * @param {import('../layout').QuestionKit} kit
 * @param {HTMLElement} parent
 * @param {string} kind
 * @param {string} head
 */
function block(kit, parent, kind, head) {
  const section = kit.el(
    parent,
    'section',
    `ui-finding-card-block ui-finding-card-block--${kind}`,
  );
  kit.el(section, 'h3', 'ui-finding-card-head', head);
  return section;
}

/** @type {import('../layout').Layout} */
const layout = {
  cards: {
    question(parent, input, kit) {
      const review = parseReview(input.title, input.context);
      if (review === null) {
        return plainQuestion(parent, input, kit);
      }
      const card = kit.card(parent, 'item question mrx');
      kit.itemHead(card, 'Memory Review');
      kit.el(card, 'h2', 'mrx-title', input.title);
      const article = kit.el(card, 'article', 'ui-finding-card');
      kit.inlineMarkdown(article, input.summary, 'ui-finding-card-headline');
      kit.markdown(article, review.intro, 'md mrx-intro');
      kit.markdown(block(kit, article, 'changes', 'The rule'), review.rule, 'md');
      kit.markdown(
        block(kit, article, 'why', 'Why it looks stale'),
        review.stale,
        'md',
      );
      const pair = kit.el(article, 'div', 'ui-finding-card-pair');
      kit.markdown(
        block(kit, pair, 'risk', 'If discarded'),
        review.discarded,
        'md',
      );
      const record = block(kit, pair, 'confidence', 'Record');
      const tags = kit.el(record, 'div', 'mrx-tags');
      for (const id of review.records) {
        kit.tag(tags, id, 'neutral');
      }
      kit.tag(tags, 'Possibly stale', 'warning');
      const details = kit.el(article, 'details', 'ui-finding-card-sources');
      kit.el(details, 'summary', 'ui-finding-card-sources-head', 'Sources');
      kit.markdown(details, review.sourcesInner, 'md mrx-sources');
      const answer = kit.choiceList(card, 'recommended');
      kit.answerControls(answer);
      return { element: card };
    },
  },
};

export default layout;
