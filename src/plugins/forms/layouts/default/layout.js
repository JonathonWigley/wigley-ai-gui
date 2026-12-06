// @ts-check

// The built-in forms look. Every card and pane appends its element to
// `parent` first, so the text boxes are placed into an attached element.
//
// What a user layout may leave out of a card or pane it defines, and what the
// app does then:
// - question and finding cards: `itemHead` (the card still carries
//   `data-status`), `answerControls` and `textBox` (each box left out is
//   appended at the end of the card), and `contributedParts` (other plugins'
//   parts are appended after those boxes)
// - notice card: `textBox` (the comment box is appended at the end) and
//   `contributedParts` (appended after it)
// - `other` card and `kinds` cards (a plugin kind's, and forms' Memory
//   Review kind's, which this layout defines as `kinds.memory_review`):
//   `itemHead`, `answerControls` and `textBox` (each box left out is appended
//   at the end of the card), and `contributedParts` (appended after those
//   boxes); a layout leaving out `other` has its plugin kinds' cards drawn by
//   the next layout in the chain defining it
// - rail: `entry` (a rail without entries scrolls nothing into view)
// - railHead: `saveStatus` (placed at the end of the part's root)
// - notices pane: `line` (each line left out is appended at the end of the
//   pane)
// - review: `roundNote` (appended at the end of the pane), and every other
//   part, which then draws nothing
// - confirmBody: either button (a button left out is appended at the end of
//   the frame's actions row)
//
// The question card draws no section labels: the summary is its headline, and
// the context, the choices and the rationale follow with no label. The finding
// card opens on its verdict (tags and impact), then the finding text with no
// label; only a Nit draws its proof, under "Why it's safe".

// A notice's badge tone; a badge not listed here is neutral.
/** @type {Record<string, import('../layout').TagTone>} */
const NOTICE_TONES = {
  Applied: 'success',
  Dispatched: 'running',
  Decided: 'neutral',
};

/** @type {import('../layout').CompleteLayout} */
const layout = {
  cards: {
    question(parent, input, kit) {
      const card = kit.card(parent, 'item question');
      kit.itemHead(card, 'Question');
      kit.inlineMarkdown(card, input.summary, 'item-summary');
      kit.markdown(card, input.context, 'context-body md');
      const answer = kit.choiceList(card, 'recommended');
      kit.answerControls(answer);
      return { element: card };
    },
    finding(parent, input, kit) {
      const card = kit.card(parent, 'item finding');
      kit.itemHead(card, input.words.kind);
      kit.verdict(card);
      kit.markdown(card, input.finding, 'context-body md');
      // A Nit's proof is why it cannot happen, the card's whole case; on the
      // other cards the finding text carries the evidence the user needs. A
      // card this layout does not know draws as a Defect does.
      if (input.card === 'nit') {
        const proof = kit.el(card, 'div', 'finding-proof');
        kit.section(proof, input.words.proof, input.proof);
      }
      const answer = kit.choiceGroups(card, 'all');
      kit.answerControls(answer);
      return { element: card };
    },
    // The body of the notice's line: the line's head draws the badge and the
    // title.
    notice(parent, input, kit) {
      const card = kit.el(parent, 'div', 'item notice');
      kit.markdown(card, input.context, 'context-body md');
      kit.textBox(card, 'comment');
      return { element: card };
    },
    // A plugin kind's card when no layout has a `kinds` builder for it: its
    // kind as the head's tag, its title, and the answer controls when the
    // kind takes an answer.
    other(parent, input, kit) {
      const card = kit.card(parent, 'item other');
      kit.itemHead(card, input.kind);
      kit.inlineMarkdown(card, input.title, 'item-summary');
      if (kit.answerControls !== undefined) {
        kit.answerControls(card);
      }
      return { element: card };
    },
    kinds: {
      // The recorded rule, then its fixed choices drawn as the question
      // card's, the rationale under the recommended one.
      memory_review(parent, cardInput, kit) {
        const input =
          /** @type {import('../layout').MemoryReviewItemCard} */ (cardInput);
        const card = kit.card(parent, 'item memory-review');
        kit.itemHead(card, 'Memory Review');
        kit.memoryReviewCard(card, input.card);
        const answer = kit.el(card, 'div', 'answer');
        const head = kit.el(answer, 'div', 'answer-head');
        kit.button(head, 'Clear', 'forms.clearChoiceAt', {
          arg: kit.position,
          keys: kit.keys('clearChoice'),
        });
        const list = kit.el(answer, 'ol', 'choices');
        /** @type {{ number: number, entry: HTMLElement }[]} */
        const entries = [];
        for (const { number, line } of input.choices) {
          const isRecommended = number === input.recommend;
          const entry = kit.el(list, 'li', 'choice');
          if (isRecommended) {
            entry.classList.add('is-recommended');
          }
          const pick = kit.el(entry, 'button', 'choice-pick');
          pick.setAttribute('type', 'button');
          const choose = kit.command('forms.chooseAt', {
            item: kit.position,
            number,
          });
          pick.addEventListener('mousedown', (event) => event.preventDefault());
          pick.addEventListener('click', choose);
          kit.el(pick, 'span', 'choice-number', String(number));
          kit.el(pick, 'span', 'choice-text', line);
          if (isRecommended) {
            kit.tag(pick, 'Recommended', 'accent');
          }
          kit.keyHint(pick, 'choose', {
            className: 'choice-keys',
            arg: number,
          });
          if (isRecommended && input.rationale.trim() !== '') {
            const reason = kit.el(entry, 'div', 'choice-reason');
            kit.markdown(reason, input.rationale, 'choice-reason-body md');
          }
          entries.push({ number, entry });
        }
        if (kit.answerControls !== undefined) {
          kit.answerControls(answer);
        }
        return {
          element: card,
          update(current) {
            for (const { number, entry } of entries) {
              entry.classList.toggle('is-selected', number === current.choice);
            }
            list.classList.toggle('is-locked', current.notApplicable);
          },
        };
      },
    },
  },
  rail(parent, input, kit) {
    const nav = kit.el(parent, 'nav', 'rail');
    nav.setAttribute('aria-label', 'Items');
    const list = kit.el(nav, 'ol', 'rail-list');
    for (const item of input.items) {
      kit.entry(list, item.position);
    }
    return { element: nav };
  },
  railHead(parent, input, kit) {
    const head = kit.el(parent, 'header', 'rail-head');
    kit.el(head, 'span', 'rail-head-text', input.text);
    kit.el(head, 'span', 'rail-head-separator', '·');
    kit.saveStatus(head);
    kit.unansweredEdge(head);
    return { element: head };
  },
  railFoot(parent, _input, kit) {
    const foot = kit.el(parent, 'footer', 'rail-foot');
    const review = kit.button(foot, 'Review', 'forms.openReview', {
      variant: 'secondary',
    });
    kit.keyHint(review, 'openReview');
    return { element: foot };
  },
  pager(parent, input, kit) {
    const pager = kit.el(parent, 'div', 'item-pager');
    kit.itemEdge(pager, 'start');
    kit.el(pager, 'span', 'item-pager-text', input.text);
    kit.itemEdge(pager, 'end');
    return { element: pager };
  },
  tabStrip(parent, input, kit) {
    const row = kit.el(parent, 'nav', 'form-tabs');
    row.setAttribute('aria-label', 'Forms');
    kit.formEdge(row, 'start');
    const tabs = kit.el(row, 'div', 'ui-tabs ui-tabs--scroll form-tabs-list');
    for (const tab of input.tabs) {
      kit.tab(tabs, tab);
    }
    kit.formEdge(row, 'end');
    return { element: row };
  },
  notices(parent, input, kit) {
    const pane = kit.el(parent, 'section', 'notices');
    const list = kit.el(pane, 'div', 'notice-lines');
    for (const notice of input.notices) {
      const head = kit.line(list, notice.index);
      kit.tag(head, notice.badge, NOTICE_TONES[notice.badge] ?? 'neutral');
      const title = kit.el(head, 'span', 'notice-line-title', notice.title);
      title.title = notice.title;
    }
    return { element: pane };
  },
  review(parent, input, kit) {
    const pane = kit.el(parent, 'div', 'review-pane');
    const head = kit.el(pane, 'header', 'round-head');
    kit.el(head, 'h1', 'round-heading', input.round.heading);
    if (input.round.overview.trim() !== '') {
      kit.inlineMarkdown(head, input.round.overview, 'round-overview');
    }
    kit.progress(head);
    const review = kit.el(pane, 'section', 'review');
    kit.el(review, 'h2', 'review-title', 'Review');
    kit.summary(review);
    const rows = kit.el(review, 'ol', 'review-rows');
    for (const row of input.rows) {
      kit.row(rows, row.row);
    }
    kit.roundNote(review);
    const actions = kit.el(review, 'div', 'review-actions');
    kit.sendButton(actions);
    kit.cancelButton(actions);
    return { element: pane };
  },
  confirmBody(parent, input, kit) {
    return kit.el(parent, 'p', '', input.body);
  },
  dialogFrame(parent, input, kit) {
    const panel = kit.el(
      parent,
      'div',
      'ui-floating material-floating ui-dialog',
    );
    kit.el(panel, 'h2', 'ui-dialog-title', input.title);
    const body = kit.el(panel, 'div', 'ui-dialog-body');
    const actions = input.hasActions
      ? kit.el(panel, 'div', 'ui-dialog-actions')
      : null;
    return { element: panel, body, actions };
  },
};

export default layout;
