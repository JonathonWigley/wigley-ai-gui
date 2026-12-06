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

// Style 4, Compare: the explain compare's side-by-side columns. The rule
// across the top, the evidence numbered under it, then If kept beside If
// discarded, each column headed by its outcome.

/** @type {import('../layout').Layout} */
const layout = {
  cards: {
    question(parent, input, kit) {
      const review = parseReview(input.title, input.context);
      if (review === null) {
        return plainQuestion(parent, input, kit);
      }
      const card = kit.card(parent, 'item question mrp');
      kit.itemHead(card, 'Memory Review');
      kit.el(card, 'h2', 'mrp-title', input.title);
      kit.inlineMarkdown(card, input.summary, 'mrp-summary');
      kit.markdown(card, review.intro, 'context-body md mrp-intro');
      const rule = kit.el(card, 'figure', 'mrp-rule');
      kit.el(rule, 'figcaption', 'mrp-label', 'The rule');
      kit.markdown(rule, review.rule, 'md');
      kit.el(card, 'div', 'mrp-label mrp-stale-head', 'Why it looks stale');
      const list = kit.el(card, 'ol', 'mrp-stale');
      for (const item of evidence(review.stale)) {
        const row = kit.el(list, 'li', 'mrp-stale-item');
        if (item.lead !== '') {
          kit.el(row, 'span', 'mrp-stale-lead', item.lead);
        }
        kit.inlineMarkdown(row, item.text, 'mrp-stale-text');
      }
      const columns = kit.el(card, 'div', 'mrp-columns');
      const kept = kit.el(columns, 'section', 'mrp-column mrp-kept');
      kit.el(kept, 'div', 'mrp-column-head', 'If kept');
      kit.markdown(kept, review.kept, 'md');
      const discarded = kit.el(columns, 'section', 'mrp-column mrp-discarded');
      kit.el(discarded, 'div', 'mrp-column-head', 'If discarded');
      kit.markdown(discarded, review.discarded, 'md');
      kit.markdown(card, review.sources, 'context-body md');
      const answer = kit.choiceList(card, 'recommended');
      kit.answerControls(answer);
      return { element: card };
    },
  },
};

export default layout;
