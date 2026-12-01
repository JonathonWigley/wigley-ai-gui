// @ts-check

// The built-in Labels look. Each pane's root is `div.labels-pane`, whose
// tracks its `layout.css` sets by the container it fills.

const UNBOUND_TEXT =
  'No plugin binds Labels: add a "labels" section to a plugin\'s auri.json.';

/** @type {Record<import('../layout').LabelValue, string>} */
const ANSWER_TEXTS = { yes: 'yes', no: 'no', na: 'n/a' };

/** @type {Record<import('../layout').LabelValue, 'success' | 'error' | 'neutral'>} */
const ANSWER_TONES = { yes: 'success', no: 'error', na: 'neutral' };

/** @type {readonly [import('../layout').HomeFilter, string][]} */
const HOME_CHIPS = [
  ['all', 'All'],
  ['private', 'Private'],
  ['public', 'Public'],
];

/** @type {readonly [import('../layout').StateFilter, string][]} */
const STATE_CHIPS = [
  ['toLabel', 'To label'],
  ['labelled', 'Labelled'],
  ['stale', 'Stale'],
  ['dropped', 'Dropped'],
  ['all', 'All'],
];

/** @type {Record<import('../layout').EmptyInput['reason'], (input: import('../layout').EmptyInput) => string>} */
const EMPTY_TEXTS = {
  reading: () => 'Reading examples…',
  failed: (input) => input.problem ?? '',
  noCriterion: () => 'Pick a criterion.',
  noExamples: (input) => `No examples are cut for ${input.criterion ?? ''}.`,
  filtered: () => 'No examples match these filters.',
};

// The command whose keys follow an empty line, by reason.
/** @type {Partial<Record<import('../layout').EmptyInput['reason'], string>>} */
const EMPTY_COMMANDS = { filtered: 'cycleState' };

/** @type {Record<Exclude<import('../layout').JudgeItemInput['kind'], 'shown'>, (problem: string | null) => string>} */
const JUDGE_TEXTS = {
  none: () => 'Pick an example.',
  reading: () => 'Reading the example…',
  failed: (problem) => problem ?? '',
};

/**
 * A pane's root, laid out by its container.
 * @param {HTMLElement} parent
 * @param {import('../layout').LabelsKit} kit
 */
function paneRoot(parent, kit) {
  return kit.el(parent, 'div', 'labels-pane');
}

/**
 * A pane header's edge prompt for `command`: `<keys> <label> ›` at the end,
 * `‹ <label> <keys>` at the start.
 * @param {HTMLElement} parent
 * @param {import('../layout').LabelsKit} kit
 * @param {'start' | 'end'} side
 * @param {string} command
 * @param {string} label
 */
function edge(parent, kit, side, command, label) {
  const shown = kit.edge(
    parent,
    command,
    side === 'end' ? { side, label } : { side, chevron: `‹ ${label}` },
  );
  shown.classList.add('labels-edge', `labels-edge--${side}`);
  return shown;
}

/**
 * A command hint with its label.
 * @param {HTMLElement} parent
 * @param {import('../layout').LabelsKit} kit
 * @param {string} command
 * @param {string} label
 */
function hint(parent, kit, command, label) {
  return kit.keyHint(parent, command, { label, className: 'labels-hint' });
}

/**
 * A pane header: its title, the keys that act on the pane, then its edge
 * prompts.
 * @param {HTMLElement} root
 * @param {import('../layout').LabelsKit} kit
 * @param {string | null} title
 */
function paneHeader(root, kit, title) {
  const header = kit.el(root, 'div', 'labels-pane-header');
  if (title !== null) {
    kit.sectionHeader(header, title);
  }
  return header;
}

/**
 * The actions of a cursor row's prompt or the judge's key row, as hints.
 * @param {HTMLElement} parent
 * @param {import('../layout').LabelsKit} kit
 * @param {import('../layout').ExampleRowInput['prompt']} prompt
 * @param {string} className
 */
function promptHints(parent, kit, prompt, className) {
  const actions = kit.el(parent, 'span', className);
  for (const action of prompt) {
    hint(actions, kit, action.command, action.label);
  }
  return actions;
}

/**
 * An example's answer as Tags, the first that holds: `dropped` alone; the old
 * answer beside `stale`; the answer; else `—`.
 * @param {HTMLElement} parent
 * @param {import('../layout').LabelsKit} kit
 * @param {{ label: import('../layout').LabelValue | null; isStale: boolean; dropped: string | null }} answer
 */
function answerTags(parent, kit, answer) {
  if (answer.dropped !== null) {
    kit.tag(parent, 'dropped', 'neutral');
    return;
  }
  if (answer.label === null) {
    kit.el(parent, 'span', 'labels-answer-none', '—');
    return;
  }
  kit.tag(parent, ANSWER_TEXTS[answer.label], ANSWER_TONES[answer.label]);
  if (answer.isStale) {
    kit.tag(parent, 'stale', 'warning');
  }
}

/**
 * One test-half bar: a meter filled to `count` of `need`, capped at full,
 * then `<word> <count>/<need>`.
 * @param {HTMLElement} parent
 * @param {import('../layout').LabelsKit} kit
 * @param {string} word
 * @param {number} count
 * @param {number} need
 */
function bar(parent, kit, word, count, need) {
  const shown = kit.el(parent, 'span', 'labels-bar');
  const percent = need === 0 ? 100 : Math.min(100, (count / need) * 100);
  kit.meter(shown, percent, 'normal');
  kit.el(shown, 'span', 'labels-bar-text', `${word} ${count}/${need}`);
  return shown;
}

/**
 * A chip group: its key as a control hint on the group's label, then one
 * Button per value, `primary` while on and `ghost` while off.
 * @template {string} V
 * @param {HTMLElement} parent
 * @param {import('../layout').LabelsKit} kit
 * @param {string} cycleCommand
 * @param {string} label
 * @param {readonly [V, string][]} chips
 * @param {V} value
 * @param {string} setCommand
 */
function chipGroup(parent, kit, cycleCommand, label, chips, value, setCommand) {
  const group = kit.el(parent, 'span', 'labels-chip-group');
  kit.keyHint(group, cycleCommand, { label, className: 'labels-chip-label' });
  for (const [chip, text] of chips) {
    kit.button(group, text, setCommand, {
      arg: chip,
      variant: chip === value ? 'primary' : 'ghost',
      keys: null,
    });
  }
  return group;
}

/**
 * The judge's note line, the first that holds: the note waiting for the next
 * answer, the current answer's note, else `No note.`.
 * @param {HTMLElement} parent
 * @param {import('../layout').LabelsKit} kit
 * @param {import('../layout').JudgeItemInput} input
 */
function noteLine(parent, kit, input) {
  if (input.pendingNote !== null) {
    return kit.el(
      parent,
      'p',
      'labels-judge-note',
      `Note, sent with the next answer: ${input.pendingNote}`,
    );
  }
  const note = input.label?.note ?? '';
  if (note !== '') {
    return kit.el(parent, 'p', 'labels-judge-note', `Note: ${note}`);
  }
  return kit.el(
    parent,
    'p',
    'labels-judge-note labels-judge-note--none',
    'No note.',
  );
}

/** @type {import('../layout').CompleteLabelsLayout} */
const layout = {
  criteria(parent, kit) {
    const root = paneRoot(parent, kit);
    const header = paneHeader(root, kit, 'Criteria');
    const keys = kit.el(header, 'span', 'labels-pane-keys');
    hint(keys, kit, 'rescan', 'rescan');
    hint(keys, kit, 'undo', 'undo');
    edge(header, kit, 'end', 'panes.focusRight', 'examples');
    kit.status(root);
    kit.rows(root);
    return { element: root };
  },
  status(parent, input, kit) {
    const status = kit.el(parent, 'div', 'labels-status');
    switch (input.status) {
      case 'unbound':
        kit.el(status, 'p', 'labels-status-text', UNBOUND_TEXT);
        if (input.problem !== null && input.problem !== '') {
          kit.el(status, 'p', 'labels-status-detail', input.problem);
        }
        break;
      case 'loading':
        kit.el(status, 'p', 'labels-status-text', 'Reading the labels…');
        break;
      case 'refused':
        status.classList.add('labels-status--error');
        kit.el(status, 'p', 'labels-status-text', input.problem ?? '');
        hint(status, kit, 'rescan', 'rescan');
        break;
      case 'ready':
        if (input.isEmpty) {
          kit.el(
            status,
            'p',
            'labels-status-text',
            'The suite has no criteria.',
          );
        } else {
          status.hidden = true;
        }
        break;
    }
    return status;
  },
  criterionRow(parent, input, kit) {
    const row = kit.row(parent, {
      density: 'list',
      tag: 'li',
      label: input.id,
      detail: `n/a ${input.na} · stale ${input.stale} · dropped ${input.dropped}`,
    });
    row.classList.add('labels-criterion-row');
    const bars = kit.el(row, 'span', 'labels-criterion-bars');
    bar(bars, kit, 'yes', input.testYes, input.need);
    bar(bars, kit, 'no', input.testNo, input.need);
    const trailing = kit.rowTrailing(row);
    if (input.isCalibrated) {
      kit.tag(trailing, 'calibrated', 'success');
    }
    if (input.poolShort > 0) {
      kit.tag(trailing, `pool short ${input.poolShort}`, 'warning');
    }
    kit.el(
      trailing,
      'span',
      'labels-distance',
      input.distance === 0 ? 'ready' : `${input.distance} to go`,
    );
    return row;
  },
  examples(parent, kit) {
    const root = paneRoot(parent, kit);
    const header = paneHeader(root, kit, 'Examples');
    edge(header, kit, 'start', 'panes.focusLeft', 'criteria');
    const keys = kit.el(header, 'span', 'labels-pane-keys');
    hint(keys, kit, 'filter', 'filter');
    hint(keys, kit, 'rescan', 'rescan');
    edge(header, kit, 'end', 'panes.focusRight', 'judge');
    kit.filterBar(root);
    kit.filterBox(root);
    kit.rows(root);
    return { element: root };
  },
  filters(parent, input, kit) {
    const chips = kit.el(parent, 'div', 'labels-filters');
    chipGroup(
      chips,
      kit,
      'cycleHome',
      'home',
      HOME_CHIPS,
      input.home,
      'labels.setHomeFilter',
    );
    chipGroup(
      chips,
      kit,
      'cycleState',
      'state',
      STATE_CHIPS,
      input.state,
      'labels.setStateFilter',
    );
    return chips;
  },
  exampleRow(parent, input, kit) {
    const lock = document.createElement('span');
    lock.className = 'labels-lock';
    if (input.isPrivate) {
      kit.icon(lock, 'lock');
    }
    const row = kit.row(parent, {
      density: 'list',
      tag: 'li',
      label: input.id,
      leading: lock,
    });
    row.classList.add('labels-example-row');
    const facts = kit.el(row, 'span', 'labels-example-facts');
    kit.tag(facts, input.split, 'neutral');
    answerTags(facts, kit, {
      label: input.label,
      isStale: input.isStale,
      dropped: input.dropped,
    });
    kit.el(row, 'span', 'labels-example-task', input.task);
    if (input.prompt.length > 0) {
      promptHints(row, kit, input.prompt, 'labels-row-actions');
    }
    return row;
  },
  empty(parent, input, kit) {
    const empty = kit.emptyState(parent, EMPTY_TEXTS[input.reason](input));
    const command = EMPTY_COMMANDS[input.reason];
    if (command !== undefined) {
      hint(empty, kit, command, 'state');
    }
    return empty;
  },
  judge(parent, kit) {
    const root = paneRoot(parent, kit);
    const header = paneHeader(root, kit, null);
    edge(header, kit, 'start', 'panes.focusLeft', 'examples');
    kit.noteBox(root);
    kit.dropBox(root);
    kit.body(root);
    return { element: root };
  },
  judgeItem(parent, input, kit) {
    const item = kit.el(parent, 'div', 'labels-judge-item');
    const { criterion, example } = input;
    if (input.kind !== 'shown' || criterion === null || example === null) {
      const kind = input.kind === 'shown' ? 'none' : input.kind;
      kit.emptyState(item, JUDGE_TEXTS[kind](input.problem));
      return item;
    }
    const head = kit.el(item, 'div', 'labels-judge-head');
    kit.el(head, 'span', 'labels-judge-id', example.id);
    if (example.isPrivate) {
      kit.icon(head, 'lock');
      kit.tag(head, 'private', 'neutral');
    }
    kit.tag(head, example.split, 'neutral');
    answerTags(head, kit, {
      label: input.label?.value ?? null,
      isStale: input.label?.isStale ?? false,
      dropped: example.dropped,
    });
    const section = kit.el(item, 'section', 'labels-judge-criterion');
    const sectionHead = kit.el(section, 'div', 'labels-judge-criterion-head');
    kit.icon(sectionHead, input.isBodyShown ? 'chevron-down' : 'chevron-right');
    kit.sectionHeader(sectionHead, `Criterion ${criterion.id}`);
    hint(sectionHead, kit, 'toggleBody', 'body');
    if (input.isBodyShown) {
      kit.markdown(section, criterion.body, 'md');
    }
    kit.sectionHeader(item, 'Task');
    kit.el(item, 'pre', 'labels-judge-text', example.task);
    kit.sectionHeader(item, 'Record');
    kit.el(item, 'pre', 'labels-judge-text', input.text);
    if (example.dropped !== null) {
      kit.el(item, 'p', 'labels-judge-dropped', `Dropped: ${example.dropped}`);
    }
    noteLine(item, kit, input);
    promptHints(item, kit, input.prompt, 'labels-judge-keys');
    return item;
  },
};

export default layout;
