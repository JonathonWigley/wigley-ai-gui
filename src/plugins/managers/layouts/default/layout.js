// @ts-check

// The built-in managers look: a worker's slim line with its running time,
// context, model and effort, a folded manager card's workers as small dark
// cards of their title and compact chip, and a manager hub's stop hold and
// cards under group heads, then its folds.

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
  // clears it. Then Needs you, a dim `Nothing needs you` in its place with no
  // hold and no card, then In progress, each group with a head (label, then
  // count) over its cards and drawn only when it holds any. Then each fold
  // that holds any, as a row with the titles of an open one under it.
  initiatives(parent, input, kit) {
    const element = kit.el(parent, 'div', 'managers-initiatives');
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
    const needsYou = input.needsYou.items;
    if (input.held === null && needsYou.length === 0) {
      kit.el(element, 'div', 'managers-initiatives-empty', 'Nothing needs you');
    }
    if (needsYou.length > 0) {
      const groupElement = drawGroupHead(
        element,
        input.needsYou.title,
        needsYou.length,
        kit,
      );
      for (const item of needsYou) {
        drawNeedsYouCard(groupElement, item, kit);
      }
    }
    const inProgress = input.inProgress.items;
    if (inProgress.length > 0) {
      const groupElement = drawGroupHead(
        element,
        input.inProgress.title,
        inProgress.length,
        kit,
      );
      for (const item of inProgress) {
        drawInProgressCard(groupElement, item, kit);
      }
    }
    const folds = input.folds.filter((fold) => fold.count > 0);
    if (folds.length === 0) {
      return { element };
    }
    const foldsElement = kit.el(element, 'div', 'managers-initiative-folds');
    for (const fold of folds) {
      const row = kit.el(foldsElement, 'div', 'managers-initiative-fold');
      kit.el(row, 'span', 'managers-initiative-chevron', fold.open ? '▾' : '▸');
      kit.el(row, 'span', '', `${fold.title} · ${fold.count}`);
      kit.toggleFold(row, fold.id);
      if (fold.open) {
        for (const item of fold.items) {
          kit.el(foldsElement, 'div', 'managers-initiative-folded', item);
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
 * A card appended to `parent`, its request as its tooltip, holding its first
 * line: the id, then the title taking the rest.
 * @param {HTMLElement} parent
 * @param {{ id: string, title: string, request: string }} item
 * @param {import('../layout').InitiativesKit} kit
 * @returns {{ card: HTMLElement, head: HTMLElement }}
 */
function drawCard(parent, item, kit) {
  const card = kit.el(parent, 'div', 'managers-initiative');
  card.title = item.request;
  const head = kit.el(card, 'div', 'managers-initiative-head');
  kit.el(head, 'span', 'managers-initiative-id', item.id);
  kit.el(head, 'span', 'managers-initiative-title', item.title);
  return { card, head };
}

/**
 * The reason chip ends the first line; the from line, then the waits text,
 * under it.
 * @param {HTMLElement} parent
 * @param {import('../layout').NeedsYouCardInput} item
 * @param {import('../layout').InitiativesKit} kit
 */
function drawNeedsYouCard(parent, item, kit) {
  const { card, head } = drawCard(parent, item, kit);
  kit.tag(head, item.reasonText, 'warning');
  if (item.from !== null) {
    kit.el(card, 'div', 'managers-initiative-from', item.from);
  }
  if (item.waitsText !== null) {
    kit.el(card, 'div', 'managers-initiative-line', item.waitsText);
  }
}

/**
 * A row per worker under the first line: its dot, title and chip, a click
 * opening its row.
 * @param {HTMLElement} parent
 * @param {import('../layout').InProgressCardInput} item
 * @param {import('../layout').InitiativesKit} kit
 */
function drawInProgressCard(parent, item, kit) {
  const { card } = drawCard(parent, item, kit);
  for (const worker of item.workers) {
    const line = kit.el(card, 'div', 'managers-initiative-worker');
    kit.statusDot(line, worker.tone);
    kit.el(line, 'span', 'managers-initiative-worker-title', worker.title);
    kit.workerChip(line, worker.rowId);
    kit.openWorker(line, worker.rowId);
  }
}

export default layout;
