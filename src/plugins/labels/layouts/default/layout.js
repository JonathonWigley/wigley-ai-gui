// @ts-check

// The built-in Labels look. Each pane's root is `div.labels-pane`, whose
// tracks its `layout.css` sets by the container it fills.

const UNBOUND_TEXT =
  'No plugin binds Labels: add a "labels" section to a plugin\'s auri.json.';

/** @type {Record<import('../layout').LabelValue, string>} */
const ANSWER_TEXTS = { yes: 'yes', no: 'no', na: 'n/a', bad: 'bad' };

/** @type {Record<import('../layout').LabelValue, 'success' | 'error' | 'neutral' | 'attention'>} */
const ANSWER_TONES = {
  yes: 'success',
  no: 'error',
  na: 'neutral',
  bad: 'attention',
};

// Each answer row's label and the command its key runs.
/** @type {Record<import('../layout').LabelValue, string>} */
const ANSWER_LABELS = {
  yes: 'Yes',
  no: 'No',
  na: "Doesn't apply",
  bad: 'Bad example',
};

/** @type {Record<import('../layout').LabelValue, string>} */
const ANSWER_COMMANDS = {
  yes: 'answerYes',
  no: 'answerNo',
  na: 'answerNa',
  bad: 'answerBad',
};

/** @type {Record<import('../layout').BadReason, string>} */
const BAD_REASON_MEANINGS = {
  instruction: 'the task told the agent otherwise.',
  'no-moment': 'nothing in the example where this could happen.',
  cut: 'the cut leaves out what deciding needs.',
  other: 'another reason; say it in the note.',
};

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
  noExamples: (input) => `No examples are cut for ${input.criterion ?? ''}.`,
  filtered: () => 'No examples match these filters.',
  queueReading: () => 'Reading the read queue…',
  queueFailed: (input) => input.problem ?? '',
  queueEmpty: () => 'The read queue is empty.',
};

// A criterion's status Tag, none for an active one.
/** @type {Record<import('../layout').CriterionRowInput['status'], [string, 'accent' | 'neutral'] | null>} */
const STATUS_TAGS = {
  active: null,
  draft: ['draft', 'accent'],
  parked: ['parked', 'neutral'],
};

// A read's verdict Tag.
/** @type {Record<'wrong' | 'fine', ['wrong' | 'fine', 'error' | 'success']>} */
const VERDICT_TAGS = {
  wrong: ['wrong', 'error'],
  fine: ['fine', 'success'],
};

// The read view's verdict rows and the command each one's key runs.
/** @type {readonly ['wrong' | 'fine', string, string][]} */
const VERDICT_ROWS = [
  ['wrong', 'Something went wrong', 'readWrong'],
  ['fine', 'Fine', 'readFine'],
];

// The command whose keys follow an empty line, by reason.
/** @type {Partial<Record<import('../layout').EmptyInput['reason'], string>>} */
const EMPTY_COMMANDS = { filtered: 'cycleState' };

/** @type {Record<Exclude<import('../layout').JudgeHeadInput['kind'], 'shown'>, (problem: string | null) => string>} */
const JUDGE_TEXTS = {
  none: () => 'Pick an example.',
  reading: () => 'Reading the example…',
  failed: (problem) => problem ?? '',
};

const NO_MOMENT_TEXT =
  'No call or form in this example matches where this criterion looks.';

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
 * An example's answer as Tags, the first that holds: `dropped` alone; the
 * answer, beside `stale` or `re-confirm` when it waits; else `—`.
 * @param {HTMLElement} parent
 * @param {import('../layout').LabelsKit} kit
 * @param {{ label: import('../layout').LabelValue | null; isStale: boolean; isReconfirm: boolean; dropped: string | null }} answer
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
  if (answer.isReconfirm) {
    kit.tag(parent, 're-confirm', 'warning');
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
 * A Yes or No looks like panel: its Tag, then its lines as bullets.
 * @param {HTMLElement} compare
 * @param {import('../layout').LabelsKit} kit
 * @param {string} word
 * @param {'success' | 'error'} tone
 * @param {readonly string[]} lines
 */
function lookPanel(compare, kit, word, tone, lines) {
  const panel = kit.el(
    compare,
    'div',
    'ui-finding-card-panel labels-grading-panel',
  );
  const head = kit.el(
    panel,
    'h4',
    'ui-finding-card-panel-head labels-grading-panel-head',
  );
  kit.tag(head, word, tone);
  kit.el(head, 'span', 'labels-grading-looks', 'looks like');
  const list = kit.el(panel, 'ul', 'labels-grading-lines');
  for (const line of lines) {
    kit.el(list, 'li', 'labels-grading-line', line);
  }
  return panel;
}

/**
 * The Where to look line: its head with the moment edge prompts, the
 * criterion's `Look at:` line, then a pin per moment and `+<k> more`.
 * @param {HTMLElement} block
 * @param {import('../layout').LabelsKit} kit
 * @param {import('../layout').GradingBlockInput} input
 */
function whereToLook(block, kit, input) {
  const { moment } = input;
  const { lookAt } = input.criterion;
  const hasLookAt = lookAt !== null && lookAt !== '';
  // With no moment, no `Look at:` line and no pin, the head would stand alone.
  if (moment.count === 0 && !hasLookAt && input.pins.length === 0) {
    return null;
  }
  const where = kit.el(block, 'div', 'labels-grading-where');
  const head = kit.el(where, 'div', 'labels-grading-where-head');
  kit.el(head, 'span', 'labels-grading-where-title', 'Where to look');
  if (moment.count > 0) {
    const at = moment.index === null ? '–' : String(moment.index + 1);
    kit
      .edge(head, 'labels.prevMoment', {
        side: 'start',
        chevron: `‹ ${at} of ${moment.count}`,
      })
      .classList.add('labels-moment-edge');
    kit
      .edge(head, 'labels.nextMoment', { side: 'end', chevron: '›' })
      .classList.add('labels-moment-edge');
  }
  if (hasLookAt) {
    kit.el(where, 'p', 'labels-grading-look-at', lookAt);
  }
  if (input.pins.length === 0) {
    return where;
  }
  const pins = kit.el(where, 'div', 'labels-grading-pins');
  for (const pin of input.pins) {
    kit
      .button(pins, pin.label, 'labels.goToMoment', {
        arg: pin.index,
        variant: 'ghost',
        keys: null,
      })
      .classList.add('labels-pin');
  }
  if (input.morePins > 0) {
    kit.el(pins, 'span', 'labels-grading-more', `+${input.morePins} more`);
  }
  return where;
}

/**
 * A flag line: its Tag, then its text when it has one.
 * @param {HTMLElement} block
 * @param {import('../layout').LabelsKit} kit
 * @param {string} tag
 * @param {'neutral' | 'warning'} tone
 * @param {string | null} text
 */
function flagLine(block, kit, tag, tone, text) {
  const flag = kit.el(block, 'p', 'labels-grading-flag');
  kit.tag(flag, tag, tone);
  if (text !== null) {
    kit.el(flag, 'span', 'labels-grading-flag-text', text);
  }
  return flag;
}

/**
 * The old body against the new as one text: removed words struck, added
 * words marked.
 * @param {HTMLElement} block
 * @param {import('../layout').LabelsKit} kit
 * @param {readonly import('../layout').DiffSegment[]} segments
 */
function rewording(block, kit, segments) {
  kit.el(
    block,
    'h4',
    'ui-finding-card-panel-head labels-grading-reworded',
    'Wording changed',
  );
  const diff = kit.el(block, 'p', 'labels-grading-diff');
  for (const segment of segments) {
    switch (segment.kind) {
      case 'removed':
        kit.el(diff, 'del', 'labels-diff-removed', segment.text);
        break;
      case 'added':
        kit.el(diff, 'ins', 'labels-diff-added', segment.text);
        break;
      case 'same':
        kit.el(diff, 'span', 'labels-diff-same', segment.text);
        break;
    }
  }
  return diff;
}

/**
 * A form the agent sent: a question card per question, the notices on the
 * last; with no question, one card headed by the notices' count.
 * @param {HTMLElement} parent
 * @param {import('../layout').LabelsKit} kit
 * @param {import('../layout').FormInput} form
 */
function formCards(parent, kit, form) {
  const { questions, notices } = form;
  if (questions.length === 0) {
    kit.questionCard(parent, {
      headline: notices.length === 1 ? '1 notice' : `${notices.length} notices`,
      context: '',
      rationale: null,
      recommendAction: null,
      actionReasons: null,
      choices: [],
      notices,
    });
    return;
  }
  questions.forEach((question, index) => {
    const isLast = index === questions.length - 1;
    kit.questionCard(parent, { ...question, notices: isLast ? notices : [] });
  });
}

/**
 * One conversation entry: a turn divider, or a root marked by its `n`,
 * dimmed when the judge does not read it, edged when it is a moment.
 * @param {HTMLElement} root
 * @param {import('../layout').LabelsKit} kit
 * @param {import('../layout').ConversationEntry} entry
 */
function conversationEntry(root, kit, entry) {
  if (entry.kind === 'divider') {
    kit.el(
      root,
      'div',
      'labels-turn-divider',
      `Turn ended · ${kit.stepCount(entry.steps)}`,
    );
    return;
  }
  const shown = kit.el(root, 'div', `labels-entry labels-entry--${entry.kind}`);
  shown.dataset.n = String(entry.n);
  const isFocus =
    entry.kind === 'call' || (entry.kind !== 'steps' && entry.isFocus);
  shown.classList.toggle('is-focus', isFocus);
  shown.classList.toggle('is-unjudged', !entry.isJudged);
  if (isFocus || !entry.isJudged) {
    const tags = kit.el(shown, 'div', 'labels-entry-tags');
    if (isFocus) {
      kit.tag(tags, 'look here', 'accent');
    }
    if (!entry.isJudged) {
      kit.tag(tags, "judge doesn't read", 'neutral');
    }
  }
  switch (entry.kind) {
    case 'user': {
      const card = kit.card(shown, 'labels-user-card');
      kit.el(card, 'div', 'labels-user-head', `You · turn ${entry.turn}`);
      kit.markdown(card, entry.text, 'md labels-entry-text', {
        liveFences: false,
      });
      break;
    }
    case 'message':
    case 'final':
      kit.markdown(shown, entry.text, 'md labels-entry-text', {
        liveFences: false,
      });
      break;
    case 'steps':
      kit.stepLine(
        shown,
        { steps: entry.calls, durationMs: null },
        { calls: entry.calls },
      );
      break;
    case 'call':
      kit.toolRow(shown, entry.call);
      break;
    case 'question':
      formCards(shown, kit, entry.form);
      break;
  }
}

/**
 * One answer row: its key, its label and its meaning; the selected row in
 * the forms' selected look, reading its reason on a bad answer and carrying
 * `keep` while it waits to be re-confirmed.
 * @param {HTMLElement} rows
 * @param {import('../layout').LabelsKit} kit
 * @param {import('../layout').AnswerRowInput} row
 * @param {import('../layout').AnswersInput} input
 */
function answerRow(rows, kit, row, input) {
  const shown = kit.el(rows, 'li', 'labels-answer');
  shown.classList.toggle('is-selected', row.isSelected);
  kit.keyHint(shown, ANSWER_COMMANDS[row.value], {
    className: 'labels-answer-key',
  });
  const text = kit.el(shown, 'span', 'labels-answer-text');
  const hasReason =
    row.value === 'bad' && row.isSelected && input.badReason !== null;
  kit.el(
    text,
    'span',
    'labels-answer-label',
    hasReason
      ? `${ANSWER_LABELS.bad} · ${input.badReason}`
      : ANSWER_LABELS[row.value],
  );
  kit.el(text, 'span', 'labels-answer-meaning', row.meaning);
  if (row.isSelected && input.isReconfirm) {
    hint(shown, kit, 'keep', 'keep');
  }
  return shown;
}

/**
 * The bad-example reason pick: a numbered row per reason code, in the order
 * the input gives.
 * @param {HTMLElement} parent
 * @param {import('../layout').LabelsKit} kit
 * @param {readonly import('../layout').BadReason[]} reasons
 */
function badReasonPick(parent, kit, reasons) {
  const pick = kit.el(parent, 'ol', 'labels-bad-pick');
  reasons.forEach((code, index) => {
    const meaning = BAD_REASON_MEANINGS[code];
    const row = kit.el(pick, 'li', 'labels-answer labels-bad-reason');
    kit.el(row, 'span', 'labels-answer-number', String(index + 1));
    const text = kit.el(row, 'span', 'labels-answer-text');
    kit.el(text, 'span', 'labels-answer-label', code);
    kit.el(text, 'span', 'labels-answer-meaning', meaning);
  });
  return pick;
}

/**
 * A read's verdict as a Tag, else `—` before a read.
 * @param {HTMLElement} parent
 * @param {import('../layout').LabelsKit} kit
 * @param {'wrong' | 'fine' | null} verdict
 */
function verdictTag(parent, kit, verdict) {
  if (verdict === null) {
    return kit.el(parent, 'span', 'labels-answer-none', '—');
  }
  const [text, tone] = VERDICT_TAGS[verdict];
  return kit.tag(parent, text, tone);
}

/**
 * A criterion row's detail: each count above 0, in the order n/a, bad,
 * re-confirm, stale, dropped; null when every one is 0.
 * @param {import('../layout').CriterionRowInput} input
 */
function criterionDetail(input) {
  /** @type {[string, number][]} */
  const counts = [
    ['n/a', input.na],
    ['bad', input.bad.total],
    ['re-confirm', input.reconfirm],
    ['stale', input.stale],
    ['dropped', input.dropped],
  ];
  const shown = counts
    .filter(([, count]) => count > 0)
    .map(([word, count]) => `${word} ${count}`);
  return shown.length === 0 ? null : shown.join(' · ');
}

/**
 * The judge's note line, the first that holds: the note waiting for the next
 * answer or read (`noun`), the current one's note, else `No note.`.
 * @param {HTMLElement} parent
 * @param {import('../layout').LabelsKit} kit
 * @param {{ pendingNote: string | null; note: string }} input
 * @param {'answer' | 'read'} noun
 */
function noteLine(parent, kit, input, noun) {
  if (input.pendingNote !== null) {
    return kit.el(
      parent,
      'p',
      'labels-judge-note',
      `Note, sent with the next ${noun}: ${input.pendingNote}`,
    );
  }
  if (input.note !== '') {
    return kit.el(parent, 'p', 'labels-judge-note', `Note: ${input.note}`);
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
  readRow(parent, input, kit) {
    const row = kit.row(parent, {
      density: 'list',
      tag: 'li',
      label: 'Read',
      detail: input.target > 0 ? `${input.read} of ${input.target}` : null,
    });
    row.classList.add('labels-read-row');
    return row;
  },
  criterionRow(parent, input, kit) {
    const row = kit.row(parent, {
      density: 'list',
      tag: 'li',
      label: input.id,
      detail: criterionDetail(input),
    });
    row.classList.add('labels-criterion-row');
    const status = STATUS_TAGS[input.status];
    if (status !== null) {
      // The status Tag sits right after the id, before the detail.
      const tag = kit.tag(row, status[0], status[1]);
      const label = row.querySelector('.ui-row-label');
      row.insertBefore(tag, label?.nextElementSibling ?? null);
    }
    if (input.bad.line !== null) {
      kit.el(row, 'span', 'labels-criterion-bad', input.bad.line);
    }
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
  examples(parent, input, kit) {
    const root = paneRoot(parent, kit);
    const header = paneHeader(
      root,
      kit,
      input.isReading ? 'Queue' : 'Examples',
    );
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
      isReconfirm: input.isReconfirm,
      dropped: input.dropped,
    });
    if (input.isOverride) {
      kit.tag(facts, 'override', 'warning');
    }
    if (input.isNoMoment) {
      kit.tag(facts, 'no moment', 'neutral');
    }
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
  queueHeader(parent, input, kit) {
    const header = kit.el(parent, 'div', 'labels-filters labels-queue-header');
    hint(header, kit, 'rescan', 'rescan');
    kit.tag(header, `${input.read} of ${input.target}`, 'neutral');
    const kinds =
      input.kinds === 0
        ? 'no kinds yet'
        : input.kinds === 1
          ? '1 kind'
          : `${input.kinds} kinds`;
    kit.tag(header, kinds, 'neutral');
    if (input.addedInLast10 !== null && input.addedInLast10 > 0) {
      const added = `${input.addedInLast10} added in the last 10`;
      kit.tag(header, added, 'neutral');
    }
    return header;
  },
  queueRow(parent, input, kit) {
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
    row.classList.add('labels-queue-row');
    const facts = kit.el(row, 'span', 'labels-example-facts');
    if (input.isPrivate) {
      kit.tag(facts, 'private', 'neutral');
    }
    verdictTag(facts, kit, input.verdict);
    if (input.task !== null) {
      kit.el(row, 'span', 'labels-example-task', input.task);
    }
    if (input.prompt.length > 0) {
      promptHints(row, kit, input.prompt, 'labels-row-actions');
    }
    return row;
  },
  judge(parent, kit) {
    const root = paneRoot(parent, kit);
    const header = paneHeader(root, kit, null);
    edge(header, kit, 'start', 'panes.focusLeft', 'examples');
    kit.body(root);
    return { element: root };
  },
  judgeHead(parent, input, kit) {
    const { example } = input;
    if (input.kind !== 'shown' || example === null) {
      const kind = input.kind === 'shown' ? 'none' : input.kind;
      return kit.emptyState(parent, JUDGE_TEXTS[kind](input.problem));
    }
    const head = kit.el(parent, 'div', 'labels-judge-head');
    kit.el(head, 'span', 'labels-judge-id', example.id);
    if (example.isPrivate) {
      kit.icon(head, 'lock');
      kit.tag(head, 'private', 'neutral');
    }
    kit.tag(head, example.split, 'neutral');
    if (input.isReading) {
      if (example.dropped !== null) {
        kit.tag(head, 'dropped', 'neutral');
      }
      return head;
    }
    answerTags(head, kit, {
      label: input.label?.value ?? null,
      isStale: input.label?.isStale ?? false,
      isReconfirm: input.label?.isReconfirm ?? false,
      dropped: example.dropped,
    });
    return head;
  },
  gradingBlock(parent, input, kit) {
    const card = kit.el(parent, 'article', 'ui-finding-card labels-grading');
    const block = kit.el(
      card,
      'section',
      'ui-finding-card-block ui-finding-card-block--changes labels-grading-block',
    );
    const head = kit.el(
      block,
      'h3',
      'ui-finding-card-head labels-grading-head',
    );
    kit.el(head, 'span', 'labels-grading-title', "What you're grading");
    kit.el(head, 'span', 'labels-grading-id', input.criterion.id);
    kit.el(block, 'p', 'labels-grading-question', input.criterion.question);
    const compare = kit.el(
      block,
      'div',
      'ui-finding-card-compare labels-grading-compare',
    );
    lookPanel(compare, kit, 'Yes', 'success', input.criterion.yesWhen);
    lookPanel(compare, kit, 'No', 'error', input.criterion.noWhen);
    whereToLook(block, kit, input);
    if (input.isNoMoment) {
      flagLine(block, kit, 'no moment', 'neutral', NO_MOMENT_TEXT);
    }
    if (input.override !== null) {
      const { quote } = input.override;
      flagLine(
        block,
        kit,
        'override',
        'warning',
        quote === null ? null : `The task told the agent: “${quote}”`,
      );
    }
    if (input.reworded !== null) {
      rewording(block, kit, input.reworded);
    }
    return card;
  },
  conversation(parent, input, kit) {
    const root = kit.el(parent, 'div', 'labels-conversation');
    for (const entry of input.entries) {
      conversationEntry(root, kit, entry);
    }
    return root;
  },
  answers(parent, input, kit) {
    const root = kit.el(parent, 'section', 'labels-answers');
    kit.sectionHeader(root, 'Your answer');
    const rows = kit.el(root, 'ol', 'labels-answer-rows');
    for (const row of input.rows) {
      answerRow(rows, kit, row, input);
    }
    if (input.isBadPickOpen) {
      badReasonPick(root, kit, input.badReasons);
    }
    kit.noteBox(root);
    kit.dropBox(root);
    kit.badBox(root);
    if (input.dropped !== null) {
      kit.el(root, 'p', 'labels-judge-dropped', `Dropped: ${input.dropped}`);
    }
    noteLine(root, kit, input, 'answer');
    promptHints(root, kit, input.prompt, 'labels-judge-keys');
    return root;
  },
  readAnswers(parent, input, kit) {
    const root = kit.el(
      parent,
      'section',
      'labels-answers labels-read-answers',
    );
    kit.sectionHeader(root, 'Your read');
    const rows = kit.el(root, 'ol', 'labels-answer-rows');
    for (const [verdict, label, command] of VERDICT_ROWS) {
      const row = kit.el(rows, 'li', 'labels-answer');
      row.classList.toggle('is-selected', input.verdict === verdict);
      kit.keyHint(row, command, { className: 'labels-answer-key' });
      const text = kit.el(row, 'span', 'labels-answer-text');
      kit.el(text, 'span', 'labels-answer-label', label);
    }
    kit.noteBox(root);
    noteLine(root, kit, input, 'read');
    promptHints(root, kit, input.prompt, 'labels-judge-keys');
    return root;
  },
  judgeText(parent, input, kit) {
    const fold = kit.el(parent, 'section', 'labels-judge-fold');
    const head = kit.el(fold, 'div', 'labels-judge-fold-head');
    head.addEventListener('click', kit.command('labels.toggleJudgeText'));
    kit.icon(head, input.isShown ? 'chevron-down' : 'chevron-right');
    kit.sectionHeader(head, 'What the judge reads');
    kit.keyHint(head, 'toggleJudgeText', { className: 'labels-hint' });
    if (input.isShown) {
      kit.el(fold, 'pre', 'labels-judge-text', input.text);
    }
    return fold;
  },
};

export default layout;
