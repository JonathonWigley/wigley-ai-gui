// @ts-check

// The built-in managers look: a quiet line under a manager's row with its
// worker count and their states, a worker's slim line with its running
// time, context, model and effort, and a manager hub's initiatives.

/** @type {import('../layout').CompleteLayout} */
const layout = {
  managerFoot(parent, input, kit) {
    const element = kit.el(parent, 'span', 'managers-foot', input.text);
    return { element };
  },
  workerLine(parent, input, kit) {
    const element = kit.el(parent, 'span', 'managers-worker-line', input.text);
    return { element };
  },
  // Each open initiative's label over a line per worker that has it (its dot,
  // title and chip), or a dim `not started`; then each fold that holds any,
  // listing its texts while open.
  initiatives(parent, input, kit) {
    const element = kit.el(parent, 'div', 'managers-initiatives');
    const folds = input.folds.filter((fold) => fold.count > 0);
    if (input.open.length === 0 && folds.length === 0) {
      kit.el(element, 'div', 'managers-initiatives-empty', 'No initiatives');
      return { element };
    }
    for (const initiative of input.open) {
      kit.el(element, 'div', 'managers-initiative-label', initiative.text);
      if (initiative.workers.length === 0) {
        kit.el(
          element,
          'div',
          'managers-initiative-worker is-dim',
          'not started',
        );
      }
      for (const worker of initiative.workers) {
        const line = kit.el(element, 'div', 'managers-initiative-worker');
        kit.statusDot(line, worker.tone);
        kit.el(line, 'span', 'managers-initiative-worker-title', worker.title);
        kit.workerChip(line, worker.rowId);
        kit.openWorker(line, worker.rowId);
      }
    }
    for (const fold of folds) {
      const row = kit.el(element, 'div', 'managers-initiative-fold');
      kit.el(row, 'span', 'managers-initiative-chevron', fold.open ? '▾' : '▸');
      kit.el(row, 'span', '', `${fold.title} · ${fold.count}`);
      kit.toggleFold(row, fold.id);
      if (fold.open) {
        for (const item of fold.items) {
          kit.el(element, 'div', 'managers-initiative-folded', item);
        }
      }
    }
    return { element };
  },
};

export default layout;
