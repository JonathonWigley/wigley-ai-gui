// @ts-check

// The built-in managers look: a worker's slim line with its running time,
// context, model and effort, a manager card's quiet line with its state (an
// error in the error colour; a held manager's Move on button after the line)
// and open count, and a manager hub's initiatives and worker chat.

/** @type {import('../layout').CompleteLayout} */
const layout = {
  workerLine(parent, input, kit) {
    const element = kit.el(parent, 'span', 'managers-worker-line', input.text);
    return { element };
  },
  cardLine(parent, input, kit) {
    const element = kit.el(parent, 'div', 'managers-card-line');
    const text = kit.el(element, 'span', 'managers-card-text');
    if (input.state !== null && input.word !== null) {
      kit.el(
        text,
        'span',
        `managers-card-state managers-card-state--${input.state}`,
        input.word,
      );
    }
    if (input.open > 0) {
      const separator = input.word === null ? '' : ' · ';
      kit.el(text, 'span', '', `${separator}${input.open} open`);
    }
    if (input.state === 'held') {
      const button = kit.el(element, 'button', 'managers-move-on', 'Move on');
      button.setAttribute('type', 'button');
      kit.moveOn(button);
    }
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
  // A `Show <n> earlier` link while older messages are held back, then each
  // message on the left, oldest first: a day line above the first of each
  // day, the `not taken in` divider above the oldest not taken in, a head of
  // sender, kind and time over its bubble, and `✓ seen by manager` under the
  // newest taken in above that divider.
  workerChat(parent, input, kit) {
    const element = kit.el(parent, 'div', 'managers-worker-chat');
    if (input.earlier > 0) {
      const earlier = kit.el(
        element,
        'div',
        'managers-worker-chat-earlier',
        `Show ${input.earlier} earlier`,
      );
      kit.showAll(earlier);
    }
    /** @type {string | null} */
    let day = null;
    for (const message of input.messages) {
      if (message.day !== day) {
        day = message.day;
        kit.el(element, 'div', 'managers-worker-chat-day', day);
      }
      if (message.id === input.firstNotTakenIn) {
        const divider = kit.el(element, 'div', 'managers-worker-chat-divider');
        kit.el(divider, 'span', '', 'not taken in');
      }
      const item = kit.el(
        element,
        'div',
        message.takenIn
          ? 'managers-worker-chat-message'
          : 'managers-worker-chat-message is-new',
      );
      const head = kit.el(item, 'div', 'managers-worker-chat-head');
      const from = kit.el(
        head,
        'span',
        message.workerRowId === null
          ? 'managers-worker-chat-from'
          : 'managers-worker-chat-from is-link',
        message.from,
      );
      if (message.workerRowId !== null) {
        kit.openWorker(from, message.workerRowId);
      }
      kit.el(
        head,
        'span',
        message.warn
          ? 'managers-worker-chat-kind is-warn'
          : 'managers-worker-chat-kind',
        message.kind,
      );
      kit.el(head, 'span', 'managers-worker-chat-time', message.time);
      if (message.text !== '') {
        kit.el(item, 'div', 'managers-worker-chat-bubble', message.text);
      }
      if (message.reply !== null) {
        const reply = kit.el(item, 'div', 'managers-worker-chat-reply');
        kit.el(reply, 'span', 'managers-worker-chat-reply-label', 'manager');
        kit.el(reply, 'span', 'managers-worker-chat-reply-text', message.reply);
      }
      if (message.id === input.lastTakenIn) {
        kit.el(
          element,
          'div',
          'managers-worker-chat-seen',
          '✓ seen by manager',
        );
      }
    }
    return { element };
  },
};

export default layout;
