// @ts-check

// The built-in managers look: a worker's slim line with its running time,
// context, model and effort, a manager card's quiet line with its state (an
// error in the error colour; a held manager's Move on button after the line)
// and need-you count, and a manager hub's initiatives that need the user, as
// cards under group heads, and worker chat.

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
    if (input.needYou > 0) {
      const separator = input.word === null ? '' : ' · ';
      kit.el(text, 'span', '', `${separator}${input.needYou} need you`);
    }
    if (input.state === 'held') {
      const button = kit.el(element, 'button', 'managers-move-on', 'Move on');
      button.setAttribute('type', 'button');
      kit.moveOn(button);
    }
    return { element };
  },
  // Each group: its head (label, then count) over a card per item, the card
  // holding its title over its waits text, else a row per worker that has it
  // (its dot, title and chip), else nothing, the request as its tooltip; a dim
  // `Nothing needs you` with no group. Then a foot row of each fold that holds
  // any, and the titles of each open one under it.
  initiatives(parent, input, kit) {
    const element = kit.el(parent, 'div', 'managers-initiatives');
    if (input.groups.length === 0) {
      kit.el(element, 'div', 'managers-initiatives-empty', 'Nothing needs you');
    }
    for (const group of input.groups) {
      const groupElement = kit.el(element, 'div', 'managers-initiative-group');
      const head = kit.el(
        groupElement,
        'div',
        'managers-initiative-group-head',
      );
      kit.el(head, 'span', '', group.title);
      kit.el(
        head,
        'span',
        'managers-initiative-group-count',
        String(group.items.length),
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
