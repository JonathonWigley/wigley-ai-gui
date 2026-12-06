// @ts-check

// The built-in Factory look. Each pane's root is `div.factory-pane`, which
// fills the container the app drew it into.

/** @typedef {import('../layout').FactoryKit} FactoryKit */

// The overview table's column heads, in the row grid's order.
const COLUMNS = /** @type {const} */ ([
  ['task', 'Task'],
  ['scheduled', 'Scheduled'],
  ['result', 'Result'],
  ['decide', 'To decide'],
  ['action', ''],
]);

// The findings card's three decisions, in order, with their commands.
const CARD_DECISIONS = /** @type {const} */ ([
  ['approve', 'Approve', 'approve'],
  ['reject', 'Reject', 'reject'],
  ['keep', 'Keep watching', 'keep'],
]);

// A Memory Review card's decisions, in order, with their commands; Replace
// draws only with `canReplace`.
const MEMORY_REVIEW_DECISIONS = /** @type {const} */ ([
  ['rule_keep', 'Keep', 'approve'],
  ['rule_discard', 'Discard', 'reject'],
  ['rule_replace', 'Replace', 'replace'],
  ['keep', 'Later', 'keep'],
]);

/**
 * A pane's root.
 * @param {HTMLElement} parent
 * @param {FactoryKit} kit
 * @param {string} name
 */
function paneRoot(parent, kit, name) {
  return kit.el(parent, 'div', `factory-pane factory-pane--${name}`);
}

/**
 * A text in the tertiary colour.
 * @param {HTMLElement} parent
 * @param {FactoryKit} kit
 * @param {string} tag
 * @param {string} text
 */
function muted(parent, kit, tag, text) {
  return kit.el(parent, tag, 'factory-muted', text);
}

/**
 * A Button whose click stops at it, so the row's click does not follow.
 * @param {HTMLButtonElement} button
 */
function ownClick(button) {
  button.addEventListener('click', (event) => event.stopPropagation());
  return button;
}

/**
 * The walk's and summary's place: `⌃H ‹ <n> of <m> › ⌃L`, each half drawn
 * when there is something that way.
 * @param {HTMLElement} parent
 * @param {FactoryKit} kit
 * @param {import('../layout').WalkHeaderInput} input
 */
function walkPlace(parent, kit, input) {
  const place = kit.el(parent, 'span', 'factory-walk-place');
  if (input.hasPrev) {
    kit.keyHint(place, 'prevFinding');
    kit.el(place, 'span', 'factory-chevron', '‹');
  }
  kit.el(place, 'span', 'factory-walk-count', input.place);
  if (input.hasNext) {
    kit.el(place, 'span', 'factory-chevron', '›');
    kit.keyHint(place, 'nextFinding');
  }
  return place;
}

/** @type {import('../layout').CompleteFactoryLayout} */
const layout = {
  overview(parent, kit) {
    const root = paneRoot(parent, kit, 'overview');
    const body = kit.el(root, 'div', 'factory-scroll');
    kit.top(body);
    kit.rows(body);
    kit.bottom(root);
    return { element: root };
  },
  header(parent, input, kit) {
    const header = kit.el(parent, 'header', 'factory-header');
    const title = kit.el(header, 'div', 'factory-header-title');
    kit.el(title, 'h1', 'factory-heading', 'Factory');
    kit.keyHint(title, 'rescan', {
      label: 'refresh',
      className: 'factory-hint',
    });
    kit.el(header, 'p', 'factory-sentence', input.sentence);
    return header;
  },
  attention(parent, input, kit) {
    const box = kit.card(parent, 'factory-attention ui-card--attention');
    kit.el(box, 'h2', 'factory-attention-head', 'Needs your attention');
    const list = kit.el(box, 'ul', 'factory-attention-items');
    for (const item of input.items) {
      const line = kit.el(list, 'li', 'factory-attention-item');
      if (item.strong !== null) {
        kit.el(line, 'strong', 'factory-strong', item.strong);
      }
      line.append(item.text);
    }
    return box;
  },
  empty(parent, input, kit) {
    const line = kit.emptyState(parent, input.text);
    line.classList.add('factory-empty');
    line.classList.toggle('is-loading', input.isLoading);
    if (input.hint !== null) {
      kit.keyHint(line, input.hint.command, {
        label: input.hint.label,
        className: 'factory-hint',
      });
    }
    return line;
  },
  columns(parent, kit) {
    const head = kit.el(parent, 'div', 'factory-columns');
    for (const [column, label] of COLUMNS) {
      kit.el(head, 'span', `factory-cell factory-cell--${column}`, label);
    }
    return head;
  },
  stats(parent, input, kit) {
    const stats = kit.el(parent, 'div', 'factory-stats');
    const counts = kit.el(stats, 'div', 'factory-counts');
    for (const [label, value] of /** @type {const} */ ([
      ['scheduled', input.scheduled],
      ['ran', input.ran],
      ['paused', input.paused],
      ['missed', input.missed],
    ])) {
      const stat = kit.el(counts, 'div', 'factory-stat');
      kit.el(stat, 'span', 'factory-stat-value', String(value));
      kit.el(stat, 'span', 'factory-stat-label', label);
    }
    if (input.note !== null) {
      kit.el(stats, 'p', 'factory-note', input.note);
    }
    return stats;
  },
  taskRow(parent, input, kit) {
    const row = kit.el(parent, 'li', 'factory-task-row');
    const cells = kit.el(row, 'div', 'factory-task-cells');
    const name = kit.el(cells, 'span', 'factory-cell factory-cell--task');
    kit.el(name, 'span', 'factory-task-cell', input.name);
    kit.el(
      cells,
      'span',
      'factory-cell factory-cell--scheduled',
      input.scheduled,
    );
    const result = kit.el(cells, 'span', 'factory-cell factory-cell--result');
    kit.statusDot(result, input.dot);
    kit.el(result, 'span', 'factory-result-text', input.result);
    const decide = kit.el(cells, 'span', 'factory-cell factory-cell--decide');
    if (input.toDecide !== null && input.toDecide > 0) {
      kit.el(decide, 'span', 'factory-to-decide', String(input.toDecide));
    } else {
      muted(decide, kit, 'span', '–');
    }
    const action = kit.el(cells, 'span', 'factory-cell factory-cell--action');
    if (input.hasFindings) {
      ownClick(
        kit.button(action, 'Review ›', 'factory.reviewTask', {
          arg: { taskId: input.taskId },
          keys: input.isCursor ? kit.keys('review') : null,
        }),
      );
    } else if (input.sessionRow !== null) {
      ownClick(
        kit.button(action, 'Session ›', 'factory.openSession', {
          arg: { rowId: input.sessionRow },
          variant: 'ghost',
          keys: null,
        }),
      );
    }
    if (input.prompt.length > 0) {
      const prompt = kit.el(row, 'span', 'factory-row-prompt');
      for (const each of input.prompt) {
        kit.keyHint(prompt, each.command, {
          label: each.label,
          className: 'factory-hint',
        });
      }
    }
    return row;
  },
  walk(parent, kit) {
    const root = paneRoot(parent, kit, 'walk');
    kit.header(root);
    kit.split(root);
    kit.bottom(root);
    return { element: root };
  },
  walkHeader(parent, input, kit) {
    const head = kit.el(parent, 'div', 'factory-walk-head');
    const crumbs = kit.el(head, 'span', 'factory-crumbs');
    const back = kit.el(crumbs, 'button', 'factory-crumb-back', '‹ Factory');
    back.addEventListener('click', kit.command('factory.back'));
    kit.el(crumbs, 'span', 'factory-crumb-sep', '/');
    kit.el(crumbs, 'span', 'factory-crumb-task', input.taskName);
    walkPlace(head, kit, input);
    return head;
  },
  findingItem(parent, input, kit) {
    const item = kit.el(parent, 'li', 'factory-finding');
    kit.el(
      item,
      'span',
      `factory-mark factory-mark--${input.markTone}`,
      input.mark,
    );
    const text = kit.el(item, 'span', 'factory-finding-text');
    kit.el(text, 'span', 'factory-finding-title', input.title);
    kit.el(text, 'span', 'factory-finding-kind', input.kind);
    return item;
  },
  card(parent, input, kit) {
    const card = kit.el(parent, 'div', 'factory-card');
    if (input.kind === 'memoryReview') {
      muted(card, kit, 'p', input.kindLine);
      kit.memoryReviewCard(card, input.card);
      return card;
    }
    kit.el(card, 'h2', 'factory-card-title', input.title);
    muted(card, kit, 'p', input.kindLine);
    kit.findingCard(card, input.card);
    return card;
  },
  decision(parent, input, kit) {
    const area = kit.el(parent, 'div', 'factory-decision');
    if (input.failure !== null) {
      const failure = kit.card(area, 'factory-failure ui-card--error');
      failure.append(`Last apply failed: ${input.failure}`);
    }
    kit.el(area, 'h3', 'factory-section-head', 'Your decision');
    if (input.noticeReason !== null) {
      muted(area, kit, 'p', input.noticeReason);
    }
    const buttons = kit.el(area, 'div', 'factory-decision-buttons');
    if (input.memoryReview !== null) {
      for (const [decision, label, command] of MEMORY_REVIEW_DECISIONS) {
        if (decision === 'rule_replace' && !input.memoryReview.canReplace) {
          continue;
        }
        kit.button(buttons, label, `factory.${command}`, {
          variant: input.held === decision ? 'primary' : 'secondary',
          keys: kit.keys(command),
        });
      }
    } else if (input.queue === 'card') {
      for (const [decision, label, command] of CARD_DECISIONS) {
        kit.button(buttons, label, `factory.${command}`, {
          variant: input.held === decision ? 'primary' : 'secondary',
          keys: kit.keys(command),
        });
      }
    } else {
      if (input.canRevert) {
        kit.button(buttons, 'Revert this change', 'factory.reject', {
          variant: input.held === 'revert' ? 'primary' : 'danger',
          keys: kit.keys('reject'),
        });
      }
      kit.button(
        buttons,
        input.canRevert ? 'Leave it applied' : 'Seen',
        'factory.keep',
        {
          variant: input.held === 'keep' ? 'primary' : 'secondary',
          keys: kit.keys('keep'),
        },
      );
    }
    const reason = kit.el(area, 'div', 'factory-reason-row');
    kit.reasonBox(reason);
    kit.keyHint(reason, 'reason', { className: 'factory-hint' });
    muted(
      area,
      kit,
      'p',
      input.queue === 'card'
        ? 'Deciding opens the next finding'
        : 'Moving on leaves it applied',
    );
    return area;
  },
  summary(parent, input, kit) {
    const summary = kit.el(parent, 'div', 'factory-summary');
    kit.el(summary, 'p', 'factory-summary-line', input.line);
    const next = kit.button(summary, 'Next task ›', 'factory.nextTask', {
      variant: 'secondary',
      keys: kit.keys('nextTask'),
    });
    next.disabled = !input.hasNextTask;
    return summary;
  },
  bottomBar(parent, input, kit) {
    const bar = kit.el(parent, 'div', 'factory-bottom-bar');
    kit.el(bar, 'span', 'factory-bottom-text', input.text);
    const apply = kit.button(bar, input.applyLabel, 'factory.confirmApply', {
      variant: 'primary',
      keys: kit.keys('confirmApply'),
    });
    apply.disabled = !input.canApply;
    return bar;
  },
  confirmSheet(parent, input, kit) {
    const panel = kit.el(parent, 'div', 'factory-sheet-panel');
    kit.el(panel, 'h2', 'factory-sheet-title', input.title);
    muted(panel, kit, 'p', 'One session carries out every decision below.');
    for (const group of input.groups) {
      const box = kit.el(panel, 'section', 'factory-confirm-group');
      kit.el(box, 'h3', 'factory-section-head', group.heading);
      const list = kit.el(box, 'ul', 'factory-confirm-items');
      for (const item of group.items) {
        const line = kit.el(list, 'li', 'factory-confirm-item');
        kit.el(line, 'span', 'factory-text', item.name);
        if (item.reason !== null) {
          muted(line, kit, 'span', item.reason);
        }
      }
    }
    const actions = kit.el(panel, 'div', 'factory-sheet-actions');
    kit.button(actions, 'Keep editing', 'factory.back', {
      variant: 'secondary',
      keys: kit.keys('back'),
    });
    kit.button(actions, input.applyLabel, 'factory.confirmApply', {
      variant: 'primary',
      keys: kit.keys('confirmApply'),
    });
    return panel;
  },
  applySheet(parent, input, kit) {
    const panel = kit.el(parent, 'div', 'factory-sheet-panel');
    const head = kit.el(panel, 'div', 'factory-sheet-head');
    kit.el(head, 'h2', 'factory-sheet-title', input.title);
    if (input.hasSession) {
      kit.button(head, 'Open session', 'factory.showSession', {
        variant: 'ghost',
        keys: kit.keys('showSession'),
      });
    }
    const list = kit.el(panel, 'ul', 'factory-steps');
    for (const step of input.steps) {
      const line = kit.el(list, 'li', 'factory-step');
      kit.statusDot(line, step.dot);
      kit.el(line, 'span', 'factory-text', step.name);
      kit.tag(line, step.decision, 'neutral');
      if (step.detail !== null) {
        kit.el(
          line,
          'span',
          step.isFailed
            ? 'factory-step-detail is-failed'
            : 'factory-step-detail',
          step.detail,
        );
      }
    }
    if (input.phase === 'done') {
      const actions = kit.el(panel, 'div', 'factory-sheet-actions');
      kit.button(actions, 'Done', 'factory.back', {
        variant: 'primary',
        keys: kit.keys('back'),
      });
    }
    return panel;
  },
};

export default layout;
