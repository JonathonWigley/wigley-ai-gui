// @ts-check

// The built-in Sessions look: the side bar's "Sessions" header over its
// sections, the plugin sections placed at the top, Favorites then Recent, each
// a label beside a hairline and a drop hint over its groups, each group a
// project's header (name, count, star and grip) over its rows, then each other
// plugin section, each plugin section's label always shown with its header part
// at the hairline's end, over its claimed rows,
// each row a compact card of three lines: its title (`New Chat` for a row with no
// title; no harness name), after the fold chevron on a row with nested rows,
// with its tags and then its activity's label or, with no
// activity, a needs you label while `marked` (a running activity draws no
// label: the workflow chip's tag in the footer says it), a status edge for an
// activity with an emphasis, its on-screen mark, a nested row indented behind a
// vertical rule, and for a row a plugin section placed at the end claimed, a
// muted title and card with a dashed accent edge (a top section's rows draw as
// plain cards),
// over a footer holding other plugins' row parts (`contributedParts`): the parts
// ordered below 2 on the second line, and those ordered 2 and later always on
// a third; a slim row (`slim`) instead draws no card and no status edge: a
// status dot in its activity's tone, its title in regular weight, its tags,
// other plugins' slim row parts (`slimParts`) and a Tag only for an activity
// that needs the user, over its section's line (`slimLine`); a brief row (`brief`) is a card whose title line holds
// the title, then its tags and a Tag only for an activity that needs the user at the line's end, with a status edge
// only with that Tag, over a footer of the parts' brief builds; then, on the list cursor's row, the cursor prompt on a line of
// its own (one key hint per action of `prompt`),
// each chat pane's frame and focus edges, the tab bar's prompts around its
// strip, other plugins' bar parts (`contributedParts`) after them, then its
// close prompt, split prompts and close-pane control, each tab's icon with no label, each session
// popup's sheet around its body, the hidden popups' bar (each entry's icon and
// status, or its title with no status, then the toggle key), each session
// drawer's frame (its handle over its body), and the rename
// dialog's frame (its panel and title) and its title box over why a title was
// refused and the hint, in the class names its `layout.css` styles, and each split picker row as the kit's list
// row holding its label alone.

const UNTITLED_ROW_TEXT = 'New Chat';

/** @type {import('../layout').ActivityInput} */
const MARKED_ROW_ACTIVITY = {
  word: 'needs you',
  tone: 'attention',
  emphasis: 'urgent',
};

// The tones with a status edge colour (`session-row-edge--<tone>`).
const EDGE_TONES = new Set([
  'running',
  'success',
  'warning',
  'attention',
  'error',
]);

// The row's tags on its title line, in order: a tag with an emphasis in a
// tone with an edge solid when urgent, giving the row a status edge in its
// tone; any other draws plain.
/**
 * @param {HTMLElement} element
 * @param {HTMLElement} trailing
 * @param {readonly import('../layout').RowTag[]} tags
 * @param {Parameters<import('../layout').CompleteLayout['row']>[2]} kit
 */
function drawTags(element, trailing, tags, kit) {
  for (const { text, tone, emphasis } of tags) {
    const tag = kit.tag(trailing, text, tone);
    if (emphasis !== undefined && EDGE_TONES.has(tone)) {
      tag.classList.toggle('session-row-tag--solid', emphasis === 'urgent');
      element.classList.add(`session-row-edge--${tone}`);
    }
  }
}

// A state the user should act on, or one with an emphasis, takes a Tag, solid
// when urgent; a success Tag opens on a check. Any other is plain text.
/**
 * @param {HTMLElement} parent
 * @param {import('../layout').ActivityInput} activity
 * @param {Parameters<import('../layout').CompleteLayout['row']>[2]} kit
 */
function drawActivityLabel(parent, { word, tone, emphasis }, kit) {
  const text = word.charAt(0).toUpperCase() + word.slice(1);
  if (
    emphasis !== null ||
    tone === 'attention' ||
    tone === 'warning' ||
    tone === 'error'
  ) {
    const tag = kit.tag(parent, text, tone === 'idle' ? 'neutral' : tone);
    tag.classList.toggle('session-row-tag--solid', emphasis === 'urgent');
    if (tone === 'success') {
      tag.prepend(kit.icon(tag, 'check', 'session-row-activity-check'));
    }
    return;
  }
  kit.el(
    parent,
    'span',
    `session-row-activity session-row-activity--${tone}`,
    text,
  );
}

// A card row's title line ends in its tags and its activity's label, a running
// activity drawing none, with a status edge for an activity with an emphasis,
// over the footer holding other plugins' row parts; a reorderable row's line
// ends in the grip.
/**
 * @param {HTMLElement} element
 * @param {readonly import('../layout').RowTag[]} tags
 * @param {import('../layout').ActivityInput | null} activity
 * @param {boolean} reorderable
 * @param {Parameters<import('../layout').CompleteLayout['row']>[2]} kit
 */
function drawCardRow(element, tags, activity, reorderable, kit) {
  const drawsActivity = activity !== null && activity.tone !== 'running';
  if (tags.length > 0 || drawsActivity || reorderable) {
    const trailing = kit.rowTrailing(element);
    drawTags(element, trailing, tags, kit);
    if (activity !== null && drawsActivity) {
      drawActivityLabel(trailing, activity, kit);
      if (activity.emphasis !== null) {
        element.classList.add(`session-row-edge--${activity.tone}`);
      }
    }
    if (reorderable) {
      kit.dragHandle(trailing);
    }
  }
  const foot = kit.el(element, 'div', 'session-row-foot');
  kit.contributedParts(foot);
}

// A brief row's title line ends in its tags and a Tag only for an activity
// that needs the user, with its status edge, over the footer holding the
// parts' brief builds; a reorderable row's title line ends in the grip.
/**
 * @param {HTMLElement} element
 * @param {readonly import('../layout').RowTag[]} tags
 * @param {import('../layout').ActivityInput | null} activity
 * @param {boolean} needsYou
 * @param {boolean} reorderable
 * @param {Parameters<import('../layout').CompleteLayout['row']>[2]} kit
 */
function drawBriefRow(element, tags, activity, needsYou, reorderable, kit) {
  element.classList.add('session-row--brief');
  const trailing = kit.rowTrailing(element);
  drawTags(element, trailing, tags, kit);
  if (activity !== null && needsYou) {
    drawActivityLabel(trailing, activity, kit);
    element.classList.add(`session-row-edge--${activity.tone}`);
  }
  if (reorderable) {
    kit.dragHandle(trailing);
  }
  const foot = kit.el(element, 'div', 'session-row-foot');
  kit.contributedParts(foot);
}

// A slim row's first line starts with a dot in its activity's tone and ends in
// its tags, the slim parts and a Tag only for an activity that needs the user;
// its section's line goes under it. The edge class colours a solid Tag; the
// slim row's CSS draws no edge.
/**
 * @param {HTMLElement} element
 * @param {readonly import('../layout').RowTag[]} tags
 * @param {import('../layout').ActivityInput | null} activity
 * @param {boolean} needsYou
 * @param {Parameters<import('../layout').CompleteLayout['row']>[2]} kit
 */
function drawSlimRow(element, tags, activity, needsYou, kit) {
  element.classList.add('session-row--slim');
  element.prepend(kit.statusDot(element, activity?.tone ?? 'idle'));
  const trailing = kit.rowTrailing(element);
  drawTags(element, trailing, tags, kit);
  kit.slimParts(trailing);
  if (activity !== null && needsYou) {
    drawActivityLabel(trailing, activity, kit);
    element.classList.add(`session-row-edge--${activity.tone}`);
  }
  kit.slimLine(element);
}

/** @type {import('../layout').CompleteLayout} */
const layout = {
  sideBar(parent, kit) {
    const element = kit.el(parent, 'div', 'session-side');
    const header = kit.sectionHeader(element, 'Sessions');
    kit.sessionEdge(header);
    kit.keyHint(header, 'chat.startNewSession', { label: 'new' });
    const rows = kit.el(element, 'nav', 'session-sidebar');
    rows.setAttribute('aria-label', 'Sessions');
    return { element, rows };
  },

  section(parent, input, kit) {
    const element = kit.el(parent, 'div', 'session-section');
    element.dataset.section = input.id;
    const label = kit.el(element, 'div', 'session-section-label', input.label);
    if (input.kind === 'plugin') {
      element.classList.add(
        'session-section--plugin',
        input.placement === 'top'
          ? 'session-section--top'
          : 'session-section--end',
      );
      kit.headerPart(label);
    } else {
      kit.el(element, 'div', 'session-section-drop-hint', input.dropHint);
    }
    const groups = kit.el(element, 'div', 'session-section-groups');
    return { element, groups };
  },

  group(parent, input, kit) {
    const element = kit.el(parent, 'div', 'session-group');
    const header = kit.el(element, 'div', 'session-group-header');
    kit.el(header, 'span', 'session-group-name', input.project);
    kit.el(header, 'span', 'session-group-count', String(input.count));
    kit.favoriteToggle(header);
    kit.dragHandle(header);
    const rows = kit.el(element, 'div', 'session-group-rows');
    return { element, header, rows };
  },

  row(parent, input, kit) {
    const element = kit.row(parent, {
      density: 'list',
      label: input.title ?? UNTITLED_ROW_TEXT,
    });
    element.classList.add('session-row');
    element.classList.toggle('is-on-screen', input.onScreen);
    element.classList.toggle('session-row--claimed', input.section !== null);
    element.classList.toggle('session-row--nested', input.depth > 0);
    if (input.fold !== null) {
      element.classList.add('session-row--foldable');
      element.prepend(kit.foldToggle(element));
    }
    const activity =
      input.activity ?? (input.marked ? MARKED_ROW_ACTIVITY : null);
    if (input.slim) {
      drawSlimRow(element, input.tags, activity, input.needsYou, kit);
    } else if (input.brief) {
      drawBriefRow(
        element,
        input.tags,
        activity,
        input.needsYou,
        input.reorderable,
        kit,
      );
    } else {
      drawCardRow(element, input.tags, activity, input.reorderable, kit);
    }
    if (input.prompt.length > 0) {
      const prompt = kit.el(element, 'span', 'session-row-actions');
      for (const action of input.prompt) {
        kit.keyHint(prompt, action.command, { label: action.label });
      }
    }
    return { element };
  },

  pane(parent, input, kit) {
    const element = kit.el(parent, 'div', 'session-pane');
    const body = kit.el(element, 'div', 'session-pane-body');
    /** @type {Map<import('../layout').PaneInput['edges'][number], HTMLElement>} */
    const edges = new Map();
    /** @param {import('../layout').PaneInput} next */
    const update = (next) => {
      element.classList.toggle('is-focused', next.isFocused);
      for (const [direction, edge] of edges) {
        if (!next.edges.includes(direction)) {
          edge.remove();
        }
      }
      for (const direction of next.edges) {
        const edge = edges.get(direction) ?? kit.focusEdge(element, direction);
        edges.set(direction, edge);
        element.append(edge);
      }
    };
    update(input);
    return { element, body, update };
  },

  tabBar(parent, kit) {
    const element = kit.el(parent, 'div', 'session-tabs-bar');
    kit.prevTabEdge(element);
    const strip = kit.el(
      element,
      'nav',
      'ui-tabs ui-tabs--scroll session-tabs',
    );
    strip.setAttribute('aria-label', 'Tabs');
    kit.nextTabEdge(element);
    kit.contributedParts(element);
    kit.closeHint(element);
    kit.splitRightHint(element);
    kit.splitDownHint(element);
    kit.closePaneHint(element);
    return { element, strip };
  },

  tab(parent, input, kit) {
    const element = /** @type {HTMLButtonElement} */ (
      kit.el(parent, 'button', 'ui-tab')
    );
    element.type = 'button';
    element.tabIndex = -1;
    kit.icon(element, input.icon, 'session-tab-icon');
    return { element };
  },

  emptyText(parent, input, kit) {
    const element = kit.el(parent, 'div', 'sessions-empty');
    const text = kit.emptyState(element, input.text);
    if (input.hasHint) {
      kit.pickHint(text);
    }
    return { element };
  },

  popup(parent, input, kit) {
    const element = kit.el(parent, 'div', 'session-popup');
    element.setAttribute('aria-label', input.title);
    const body = kit.el(element, 'div', 'session-popup-body');
    return { element, body };
  },

  popupBar(parent, input, kit) {
    const element = kit.el(parent, 'div', 'session-popup-bar');
    const entries = input.entries.map((entry) => {
      const drawn = kit.el(element, 'div', 'session-popup-bar-entry');
      drawn.title = entry.title;
      kit.icon(drawn, entry.icon, 'session-popup-bar-icon');
      kit.el(
        drawn,
        'span',
        'session-popup-bar-text',
        entry.status === '' ? entry.title : entry.status,
      );
      return drawn;
    });
    kit.toggleHint(element);
    return { element, entries };
  },

  drawer(parent, _input, kit) {
    const element = kit.el(parent, 'div', 'session-drawer');
    const handle = kit.el(element, 'div', 'session-drawer-handle');
    const body = kit.el(element, 'div', 'session-drawer-body');
    return { element, body, handle };
  },

  renameDialog(parent, input, kit) {
    const element = kit.el(parent, 'div', 'session-rename');
    kit.textBox(element);
    if (input.problem !== null) {
      kit.el(element, 'p', 'session-rename-problem', input.problem);
    }
    kit.el(element, 'p', 'session-rename-hint', input.hint);
    return { element };
  },

  pickerRow(parent, input, kit) {
    const element = kit.row(parent, {
      density: 'list',
      tag: 'li',
      label: input.label,
      trailing: kit.trailing(),
    });
    return { element };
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
