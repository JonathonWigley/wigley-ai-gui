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

// Style 5, Hub groups: the manager hub's Initiatives section — small group
// heads with a count, and each part a small dark card: what it is, the rule,
// one card per piece of evidence with a dot, and If discarded.

/**
 * @param {import('../layout').QuestionKit} kit
 * @param {HTMLElement} parent
 * @param {string} head
 * @param {number | null} count
 */
function group(kit, parent, head, count) {
  const node = kit.el(parent, 'section', 'mrh-group');
  const heading = kit.el(node, 'div', 'mrh-group-head', head);
  if (count !== null) {
    kit.el(heading, 'span', 'mrh-group-count', String(count));
  }
  return node;
}

/** @type {import('../layout').Layout} */
const layout = {
  cards: {
    question(parent, input, kit) {
      const review = parseReview(input.title, input.context);
      if (review === null) {
        return plainQuestion(parent, input, kit);
      }
      const card = kit.card(parent, 'item question mrh');
      kit.itemHead(card, 'Memory Review');
      kit.el(card, 'h2', 'mrh-title', input.title);
      kit.inlineMarkdown(card, input.summary, 'item-summary');
      const about = group(kit, card, 'What this is about', null);
      kit.markdown(kit.el(about, 'div', 'mrh-tile'), review.intro, 'md');
      const rule = group(kit, card, 'The rule', null);
      kit.markdown(kit.el(rule, 'div', 'mrh-tile mrh-rule'), review.rule, 'md');
      const items = evidence(review.stale);
      const stale = group(kit, card, 'Why it looks stale', items.length);
      for (const item of items) {
        const tile = kit.el(stale, 'div', 'mrh-tile mrh-evidence');
        kit.statusDot(tile, 'warning');
        const text = kit.el(tile, 'div', 'mrh-evidence-text');
        if (item.lead !== '') {
          kit.el(text, 'div', 'mrh-evidence-lead', item.lead);
        }
        kit.inlineMarkdown(text, item.text, 'mrh-evidence-body');
      }
      const discarded = group(kit, card, 'If discarded', null);
      kit.markdown(
        kit.el(discarded, 'div', 'mrh-tile mrh-discarded'),
        review.discarded,
        'md',
      );
      kit.markdown(card, review.sources, 'context-body md');
      const answer = kit.choiceList(card, 'recommended');
      kit.answerControls(answer);
      return { element: card };
    },
  },
};

export default layout;
