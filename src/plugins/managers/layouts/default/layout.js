// @ts-check

// The built-in managers look: a worker's slim line with its running time,
// context, model and effort, a folded manager card's workers as small dark
// cards of their title and compact chip, and a manager hub's stop hold and initiatives that need the
// user, as cards under group heads.

/** @type {import('../layout').CompleteLayout} */
const layout = {
  workerLine(parent, input, kit) {
    const element = kit.el(parent, 'span', 'managers-worker-line', input.text);
    return { element };
  },
  cardLine(parent, input, kit) {
    const element = kit.el(parent, 'div', 'managers-card-line');
    for (const worker of input.workers) {
      const card = kit.el(element, 'div', 'managers-card-worker');
      kit.el(card, 'span', 'managers-card-worker-title', worker.title);
      kit.workerChip(card, worker.rowId);
    }
    return { element };
  },
  // The stop hold first, as a group of one card: its summary over what
  // clears it. Then each group: its head (label, then count) over a card per
  // item, the card holding its title over its waits text, else a row per
  // worker that has it (its dot, title and chip), else nothing, the request as
  // its tooltip; a dim `Nothing needs you` with no hold and no group. Then a
  // foot row of each fold that holds any, and the titles of each open one
  // under it.
  initiatives(parent, input, kit) {
    const element = kit.el(parent, 'div', 'managers-initiatives');
    if (input.held === null && input.groups.length === 0) {
      kit.el(element, 'div', 'managers-initiatives-empty', 'Nothing needs you');
    }
    if (input.held !== null) {
      const groupElement = drawGroupHead(
        element,
        input.held.title,
        input.held.count,
        kit,
      );
      const card = kit.el(groupElement, 'div', 'managers-initiative');
      kit.el(card, 'div', 'managers-initiative-title', input.held.summary);
      kit.el(card, 'div', 'managers-initiative-line', input.held.text);
    }
    for (const group of input.groups) {
      const groupElement = drawGroupHead(
        element,
        group.title,
        group.items.length,
        kit,
      );
      for (const item of group.items) {
        drawInitiative(groupElement, item, kit);
      }
    }
    const folds = input.folds.filter((fold) => fold.count > 0);
    if (folds.length === 0) {
      return { element };
    }
    const foot = kit.el(element, 'div', 'managers-initiative-folds');
    for (const fold of folds) {
      const row = kit.el(foot, 'div', 'managers-initiative-fold');
      kit.el(row, 'span', 'managers-initiative-chevron', fold.open ? '▾' : '▸');
      kit.el(row, 'span', '', `${fold.title} · ${fold.count}`);
      kit.toggleFold(row, fold.id);
    }
    for (const fold of folds) {
      if (fold.open) {
        for (const item of fold.items) {
          kit.el(element, 'div', 'managers-initiative-folded', item);
        }
      }
    }
    return { element };
  },
};

/**
 * A group appended to `parent`, holding its head: `title`, then `count`.
 * @param {HTMLElement} parent
 * @param {string} title
 * @param {number} count
 * @param {import('../layout').InitiativesKit} kit
 * @returns {HTMLElement}
 */
function drawGroupHead(parent, title, count, kit) {
  const groupElement = kit.el(parent, 'div', 'managers-initiative-group');
  const head = kit.el(groupElement, 'div', 'managers-initiative-group-head');
  kit.el(head, 'span', '', title);
  kit.el(head, 'span', 'managers-initiative-group-count', String(count));
  return groupElement;
}

/**
 * @param {HTMLElement} parent
 * @param {import('../layout').InitiativeInput} item
 * @param {import('../layout').InitiativesKit} kit
 */
function drawInitiative(parent, item, kit) {
  const card = kit.el(parent, 'div', 'managers-initiative');
  card.title = item.request;
  kit.el(card, 'div', 'managers-initiative-title', item.title);
  if (item.waitsText !== null) {
    kit.el(card, 'div', 'managers-initiative-line', item.waitsText);
    return;
  }
  for (const worker of item.workers) {
    const line = kit.el(card, 'div', 'managers-initiative-worker');
    kit.statusDot(line, worker.tone);
    kit.el(line, 'span', 'managers-initiative-worker-title', worker.title);
    kit.workerChip(line, worker.rowId);
    kit.openWorker(line, worker.rowId);
  }
}

export default layout;
