// @ts-check

// The built-in explain look: a running dot and a line of text while a block
// streams; a block at fault as one `<path>: <message>` line per error (the
// message alone for the body's) over its source; the decision lens (its
// problem and why side by side, owners, constraints and defaults, a tab per
// option with Today first, and the selected tab's body), the proposal compare
// (a table, a column per proposal and a row per stage with its verdict), the
// mechanism walkthrough (an svg of lanes and messages stepped with Back and
// Next) and the change tour (its stamp, staleness and each stop's code); the
// shared text with its amber mark, diagram svg, image and closed sources list;
// and the preview sheet.

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

// The space between an svg label and the line or bar it names, in abstract
// units.
const LABEL_GAP = 8;
// The room kept clear at each free end of an svg label, in abstract units.
const LABEL_END_ROOM = 8;
// The width of one character of an svg label, in abstract units.
const LABEL_CHAR_WIDTH = 7;
// The height of one line of svg labels, in abstract units.
const LABEL_LINE_HEIGHT = 14;

// Each drawn svg's arrowhead markers get their own ids, so two svgs on a page
// never share one.
let markerCount = 0;

/** @typedef {import('../../../../shared/page/layout-host/kit').BaseKit} BaseKit */
/** @typedef {import('../layout').TextInput} TextInput */
/** @typedef {import('../layout').PointInput} PointInput */
/** @typedef {import('../layout').ExplainKit} ExplainKit */
/** @typedef {import('../layout').LensTabInput} LensTabInput */
/** @typedef {import('../../../../shared/page/layout-host/kit').TagTone} TagTone */

/** @type {Record<'new' | 'changed' | 'removed', TagTone>} */
const STOP_TONES = { new: 'success', changed: 'neutral', removed: 'error' };

/** @type {Record<'agree' | 'clash' | 'only-one', { label: string, tone: TagTone }>} */
const VERDICTS = {
  agree: { label: 'agree', tone: 'success' },
  clash: { label: 'clash', tone: 'warning' },
  'only-one': { label: 'only one', tone: 'neutral' },
};

/** @type {import('../layout').CompleteLayout} */
const layout = {
  card(parent, _input, kit) {
    const card = kit.card(parent, 'explain-card');
    kit.statusDot(card, 'running');
    kit.el(card, 'span', 'explain-card-text', 'drawing explanation…');
    return card;
  },
  error(parent, input, kit) {
    const root = kit.el(parent, 'div', 'explain-error');
    for (const error of input.errors) {
      const line = kit.el(root, 'p', 'explain-error-line');
      if (error.path === '') {
        line.append(error.message);
      } else {
        kit.el(line, 'span', 'explain-error-path', error.path);
        line.append(`: ${error.message}`);
      }
    }
    const source = kit.el(root, 'pre', 'explain-error-source');
    kit.el(source, 'code', '', input.source);
    return root;
  },
  lens(parent, input, kit) {
    const root = kit.el(parent, 'div', 'explain-format explain-lens');
    drawHead(root, input, kit);
    const boxes = kit.el(root, 'div', 'explain-lens-boxes');
    drawBox(boxes, 'The problem', input.problem, kit);
    drawBox(boxes, "Why it's set up this way", input.why, kit);
    if (input.owners.length > 0) {
      const owners = kit.el(root, 'p', 'explain-lens-owners', 'Owners: ');
      input.owners.forEach((owner, index) => {
        if (index > 0) {
          owners.append(' · ');
        }
        kit.text(owners, owner.who);
        owners.append(' owns ');
        kit.text(owners, owner.owns);
      });
    }
    drawFacts(root, 'Constraints', input.constraints, '— ', kit);
    drawFacts(root, 'Defaults', input.defaults, '— chosen by ', kit);
    const strip = kit.el(
      root,
      'nav',
      'ui-tabs ui-tabs--scroll explain-lens-tabs',
    );
    input.tabs.forEach((tab, index) => {
      const button = drawLensTab(strip, tab, index === input.selected, kit);
      button.addEventListener('click', () => input.select(index));
      if (index === input.selected) {
        scrollTabIntoStrip(strip, button);
      }
    });
    drawLensBody(root, input.tabs[input.selected], kit);
    kit.sources(root, input.sources);
    return root;
  },
  compare(parent, input, kit) {
    const root = kit.el(parent, 'div', 'explain-format explain-compare');
    drawHead(root, input, kit);
    kit.text(root, input.summary, 'explain-summary');
    const scroll = kit.el(root, 'div', 'explain-table-scroll');
    const table = kit.el(
      scroll,
      'table',
      'explain-table explain-compare-table',
    );
    const columnCount = input.proposals.length + 2;
    const head = kit.el(kit.el(table, 'thead'), 'tr');
    kit.el(head, 'th');
    for (const proposal of input.proposals) {
      const cell = kit.el(head, 'th', 'explain-compare-proposal');
      kit.text(cell, proposal.who);
      cell.append(' · ');
      kit.text(cell, proposal.label);
      kit.text(cell, proposal.source, 'explain-compare-source');
    }
    kit.el(head, 'th');
    const body = kit.el(table, 'tbody');
    for (const stage of input.stages) {
      const row = kit.el(body, 'tr', 'explain-compare-stage');
      kit.text(kit.el(row, 'th', 'explain-compare-name'), stage.name);
      for (const value of stage.cells) {
        kit.text(kit.el(row, 'td'), value);
      }
      const verdict = VERDICTS[stage.verdict];
      kit.tag(kit.el(row, 'td'), verdict.label, verdict.tone);
      if (stage.note !== null) {
        const noteCell = kit.el(
          kit.el(body, 'tr', 'explain-compare-note'),
          'td',
        );
        noteCell.setAttribute('colspan', String(columnCount));
        kit.text(noteCell, stage.note);
      }
    }
    const hasDiagram = input.proposals.some(
      (proposal) => proposal.diagram !== null,
    );
    if (hasDiagram) {
      const row = kit.el(body, 'tr', 'explain-compare-diagrams');
      kit.el(row, 'th');
      for (const proposal of input.proposals) {
        const cell = kit.el(row, 'td');
        if (proposal.diagram !== null) {
          kit.diagram(cell, proposal.diagram);
        }
      }
      kit.el(row, 'td');
    }
    kit.sources(root, input.sources);
    return root;
  },
  walk(parent, input, kit) {
    const root = kit.el(parent, 'div', 'explain-format explain-walk');
    drawHead(root, input, kit);
    kit.text(root, input.summary, 'explain-summary');
    if (input.scenarios.length >= 2) {
      const strip = kit.el(root, 'nav', 'ui-tabs ui-tabs--scroll');
      input.scenarios.forEach((name, index) => {
        const tab = kit.el(
          strip,
          'button',
          index === input.scenario ? 'ui-tab is-active' : 'ui-tab',
        );
        tab.setAttribute('type', 'button');
        kit.el(tab, 'span', 'ui-tab-label', name.text);
        if (name.tag !== null) {
          kit.tag(tab, name.tag, 'warning');
        }
        tab.addEventListener('click', () => input.selectScenario(index));
      });
    }
    drawWalkSvg(root, input, kit);
    const current = input.steps[input.step];
    kit.text(root, current.message, 'explain-walk-message');
    kit.text(root, current.note, 'explain-walk-note');
    const bar = kit.el(root, 'div', 'explain-walk-bar');
    const back = walkButton(bar, 'Back', input.step === 0, kit);
    back.addEventListener('click', () => input.goTo(input.step - 1));
    kit.el(
      bar,
      'span',
      'explain-walk-count',
      `Step ${input.step + 1} of ${input.stepCount}`,
    );
    const next = walkButton(
      bar,
      'Next',
      input.step === input.stepCount - 1,
      kit,
    );
    next.addEventListener('click', () => input.goTo(input.step + 1));
    kit.sources(root, input.sources);
    return root;
  },
  tour(parent, input, kit) {
    const root = kit.el(parent, 'div', 'explain-format explain-tour');
    kit.text(root, input.title, 'explain-title');
    kit.sectionHeader(root, 'Why');
    kit.text(root, input.why, 'explain-tour-why');
    kit.sectionHeader(root, 'What changed');
    kit.text(root, input.what, 'explain-tour-what');
    kit.el(
      root,
      'p',
      'explain-tour-stamp',
      `${input.commit} · ${input.branch} · ${input.at}`,
    );
    if (input.status === 'loading') {
      kit.el(root, 'p', 'explain-tour-size', 'reading git…');
    } else if (input.size !== null) {
      const { files, added, removed } = input.size;
      const fileCount = files === 1 ? '1 file' : `${files} files`;
      kit.el(
        root,
        'p',
        'explain-tour-size',
        `${fileCount} · +${added} −${removed}`,
      );
    }
    if (input.status === 'behind') {
      const commits =
        input.commitsPast === 1 ? '1 commit' : `${input.commitsPast} commits`;
      drawStaleLine(root, `${input.branch} is ${commits} past this tour`, kit);
    } else if (input.status === 'no-branch') {
      drawStaleLine(
        root,
        `branch ${input.branch} not found: staleness unknown`,
        kit,
      );
    } else if (input.status === 'unreachable') {
      kit.el(
        root,
        'p',
        'explain-tour-unreachable',
        `Code not shown: ${input.reason}`,
      );
    }
    for (const stop of input.stops) {
      const section = kit.el(root, 'section', 'explain-tour-stop');
      const head = kit.el(section, 'div', 'explain-tour-stop-head');
      kit.tag(head, stop.kind, STOP_TONES[stop.kind]);
      kit.el(head, 'span', 'explain-tour-path', `${stop.path}:${stop.lines}`);
      kit.text(section, stop.title, 'explain-tour-stop-title');
      kit.text(section, stop.note, 'explain-tour-stop-note');
      if (stop.code === 'loading') {
        kit.el(section, 'p', 'explain-tour-loading', 'reading git…');
      } else if (stop.code !== null) {
        const code = kit.el(section, 'pre', 'explain-code');
        const { start, lines } = stop.code;
        lines.forEach((text, offset) => {
          const line = kit.el(code, 'div', 'explain-code-line');
          kit.el(line, 'span', 'explain-code-number', String(start + offset));
          kit.el(line, 'span', 'explain-code-text', text);
        });
      }
    }
    return root;
  },
  preview(parent, input, kit) {
    const sheet = kit.el(parent, 'div', 'explain-preview-sheet');
    kit.markdown(sheet, input.markdown);
    return sheet;
  },
  text(parent, input, kit) {
    const root = kit.el(parent, 'span', 'explain-text');
    kit.el(root, 'span', 'explain-text-body', input.text);
    if (input.tag !== null) {
      kit.tag(root, input.tag, 'warning');
    }
    return root;
  },
  diagram(parent, input, kit) {
    const root = kit.el(parent, 'div', 'explain-diagram');
    const svg = svgRoot(root, input.width, input.height, 'explain-diagram-svg');
    const heads = arrowheads(svg, ['new', 'removed', 'same']);
    for (const box of input.boxes) {
      const rect = svgNode('rect', `explain-box explain-box--${box.kind}`);
      setNumbers(rect, {
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        rx: 6,
      });
      svg.append(rect);
      const middle = box.y + box.height / 2;
      const labelY = box.sub === null ? middle : middle - 8;
      svgLabel(
        svg,
        box.label,
        { x: box.x + box.width / 2, y: labelY },
        box.width,
        'explain-box-label',
      );
      if (box.sub !== null) {
        svgLabel(
          svg,
          box.sub,
          { x: box.x + box.width / 2, y: middle + 10 },
          box.width,
          'explain-box-sub',
        );
      }
    }
    for (const arrow of input.arrows) {
      const line = svgNode(
        'polyline',
        `explain-arrow explain-arrow--${arrow.kind}`,
      );
      line.setAttribute('points', pointsText(arrow.points));
      line.setAttribute('marker-end', `url(#${heads[arrow.kind]})`);
      svg.append(line);
      if (
        arrow.label !== null &&
        arrow.labelAt !== null &&
        arrow.labelWidth !== null
      ) {
        svgLabel(
          svg,
          arrow.label,
          arrow.labelAt,
          arrow.labelWidth,
          'explain-arrow-label',
        );
      }
    }
    return root;
  },
  image(parent, input, kit) {
    if (input.url === null) {
      return kit.el(
        parent,
        'p',
        'explain-image-missing',
        `Image not shown: ${input.path}`,
      );
    }
    const image = kit.el(parent, 'img', 'explain-image');
    image.setAttribute('src', input.url);
    image.setAttribute('alt', input.path);
    return image;
  },
  sources(parent, input, kit) {
    if (input.sources.length === 0) {
      return kit.el(parent, 'div', 'explain-sources', `As of ${input.asOf}`);
    }
    const details = kit.el(parent, 'details', 'explain-sources');
    kit.el(
      details,
      'summary',
      '',
      `Sources (${input.sources.length}) · as of ${input.asOf}`,
    );
    for (const source of input.sources) {
      const row = kit.el(details, 'div', 'explain-source');
      kit.text(row, source.label);
      if (source.path !== null) {
        kit.el(row, 'span', 'explain-source-path', source.path);
      }
    }
    return details;
  },
};

/**
 * The eyebrow and title a format opens with.
 * @param {HTMLElement} root
 * @param {{ eyebrow: TextInput, title: TextInput }} input
 * @param {ExplainKit} kit
 */
function drawHead(root, input, kit) {
  kit.text(root, input.eyebrow, 'explain-eyebrow');
  kit.text(root, input.title, 'explain-title');
}

/**
 * A headed box of one text.
 * @param {HTMLElement} parent
 * @param {string} heading
 * @param {TextInput} text
 * @param {ExplainKit} kit
 */
function drawBox(parent, heading, text, kit) {
  const box = kit.el(parent, 'div', 'explain-lens-box');
  kit.sectionHeader(box, heading);
  kit.text(box, text);
}

/**
 * A headed list of facts, each `<text>` then `<lead><source>`; nothing when
 * there are none.
 * @param {HTMLElement} parent
 * @param {string} heading
 * @param {readonly { text: TextInput, source: TextInput }[]} facts
 * @param {string} lead
 * @param {ExplainKit} kit
 */
function drawFacts(parent, heading, facts, lead, kit) {
  if (facts.length === 0) {
    return;
  }
  const section = kit.el(parent, 'div', 'explain-lens-facts');
  kit.sectionHeader(section, heading);
  const list = kit.el(section, 'ul', 'explain-list');
  for (const fact of facts) {
    const item = kit.el(list, 'li');
    kit.text(item, fact.text);
    const source = kit.el(item, 'span', 'explain-fact-source', ` ${lead}`);
    kit.text(source, fact.source);
  }
}

/**
 * Scrolls a strip sideways, and only sideways, until a tab sits fully inside it.
 * @param {HTMLElement} strip
 * @param {HTMLElement} tab
 */
function scrollTabIntoStrip(strip, tab) {
  if (!(strip.scrollWidth > strip.clientWidth)) {
    return;
  }
  const stripBox = strip.getBoundingClientRect();
  const tabBox = tab.getBoundingClientRect();
  if (tabBox.right > stripBox.right) {
    strip.scrollLeft += tabBox.right - stripBox.right;
  } else if (tabBox.left < stripBox.left) {
    strip.scrollLeft -= stripBox.left - tabBox.left;
  }
}

/**
 * One lens tab button: `<number> · <title>`, or `Today`, and its tags.
 * @param {HTMLElement} strip
 * @param {LensTabInput} tab
 * @param {boolean} isSelected
 * @param {ExplainKit} kit
 */
function drawLensTab(strip, tab, isSelected, kit) {
  const button = kit.el(
    strip,
    'button',
    isSelected ? 'ui-tab is-active' : 'ui-tab',
  );
  button.setAttribute('type', 'button');
  const label =
    tab.number === null ? tab.title.text : `${tab.number} · ${tab.title.text}`;
  kit.el(button, 'span', 'ui-tab-label', label);
  if (tab.title.tag !== null) {
    kit.tag(button, tab.title.tag, 'warning');
  }
  if (tab.recommended) {
    kit.tag(button, 'recommended', 'accent');
  }
  if (tab.kind === 'take-theirs') {
    kit.tag(button, 'take theirs');
  } else if (tab.kind === 'lift-default') {
    kit.tag(button, 'lift default');
  }
  return button;
}

/**
 * The selected tab's body.
 * @param {HTMLElement} root
 * @param {LensTabInput} tab
 * @param {ExplainKit} kit
 */
function drawLensBody(root, tab, kit) {
  const body = kit.el(root, 'div', 'explain-lens-body');
  kit.text(body, tab.summary, 'explain-lens-summary');
  const hasGets = tab.gets.length > 0;
  const hasCosts = tab.costs.length > 0;
  if (hasGets || hasCosts) {
    const grid = kit.el(body, 'div', 'explain-lens-weigh');
    drawTextList(grid, 'Gets you', tab.gets, kit);
    drawTextList(grid, 'Costs you', tab.costs, kit);
  }
  if (tab.why !== null) {
    const why = kit.el(body, 'div', 'explain-lens-why');
    kit.sectionHeader(why, 'Why pick it / why not');
    kit.text(why, tab.why);
  }
  if (tab.diagram !== null) {
    kit.diagram(body, tab.diagram);
  } else if (tab.image !== null) {
    kit.image(body, tab.image);
  }
  if (tab.caption !== null) {
    kit.text(body, tab.caption, 'explain-caption');
  }
  if (tab.changes.length > 0) {
    drawChanges(body, tab.changes, kit);
  }
}

/**
 * A headed column of texts; nothing when there are none.
 * @param {HTMLElement} parent
 * @param {string} heading
 * @param {readonly TextInput[]} texts
 * @param {ExplainKit} kit
 */
function drawTextList(parent, heading, texts, kit) {
  if (texts.length === 0) {
    return;
  }
  const column = kit.el(parent, 'div', 'explain-lens-column');
  kit.sectionHeader(column, heading);
  const list = kit.el(column, 'ul', 'explain-list');
  for (const text of texts) {
    kit.text(kit.el(list, 'li'), text);
  }
}

/**
 * The settings an approval writes, as a table.
 * @param {HTMLElement} parent
 * @param {LensTabInput['changes']} changes
 * @param {ExplainKit} kit
 */
function drawChanges(parent, changes, kit) {
  const scroll = kit.el(parent, 'div', 'explain-table-scroll');
  const table = kit.el(scroll, 'table', 'explain-table explain-changes');
  const head = kit.el(kit.el(table, 'thead'), 'tr');
  for (const heading of ['Setting', 'Before', 'After']) {
    kit.el(head, 'th', '', heading);
  }
  const body = kit.el(table, 'tbody');
  for (const change of changes) {
    const row = kit.el(body, 'tr');
    kit.el(row, 'td', 'explain-change-value', change.setting);
    kit.el(row, 'td', 'explain-change-value', change.before);
    const after = kit.el(row, 'td', 'explain-change-value', change.after);
    if (change.reset) {
      kit.tag(after, 'reset to default', 'warning');
    }
  }
}

/**
 * A walk button, disabled at its end.
 * @param {HTMLElement} bar
 * @param {string} label
 * @param {boolean} isDisabled
 * @param {ExplainKit} kit
 */
function walkButton(bar, label, isDisabled, kit) {
  const button = /** @type {HTMLButtonElement} */ (
    kit.el(bar, 'button', 'ui-button ui-button--ghost', label)
  );
  button.type = 'button';
  button.disabled = isDisabled;
  return button;
}

/**
 * The walk's svg: lanes, holds, then each step's arrow and message; a click on
 * an arrow goes to its step.
 * @param {HTMLElement} root
 * @param {import('../layout').WalkInput} input
 * @param {ExplainKit} kit
 */
function drawWalkSvg(root, input, kit) {
  const frame = kit.el(root, 'div', 'explain-walk-frame');
  const svg = svgRoot(frame, input.width, input.height, 'explain-walk-svg');
  const heads = arrowheads(svg, ['past', 'current', 'future']);
  const laneGap =
    input.lanes.length > 1
      ? input.lanes[1].x - input.lanes[0].x
      : 2 * input.lanes[0].x;
  for (const lane of input.lanes) {
    svgLabel(
      svg,
      lane.label,
      { x: lane.x, y: input.headerHeight / 2 },
      laneGap,
      'explain-lane-label',
    );
    const line = svgNode('line', 'explain-lane');
    setNumbers(line, {
      x1: lane.x,
      y1: input.headerHeight,
      x2: lane.x,
      y2: input.height,
    });
    svg.append(line);
  }
  for (const hold of input.holds) {
    const bar = svgNode('rect', 'explain-hold');
    setNumbers(bar, {
      x: hold.x,
      y: hold.y1,
      width: hold.width,
      height: Math.max(hold.y2 - hold.y1, 0),
    });
    svg.append(bar);
    svgLabel(
      svg,
      hold.label,
      {
        x: hold.labelX,
        y: hold.y1 + LABEL_GAP + hold.depth * LABEL_LINE_HEIGHT,
      },
      hold.labelWidth,
      'explain-hold-label',
      'start',
    );
  }
  input.steps.forEach((step, index) => {
    const line = svgNode(
      'polyline',
      `explain-step explain-step--${step.place}`,
    );
    line.setAttribute('points', pointsText(step.points));
    line.setAttribute('marker-end', `url(#${heads[step.place]})`);
    line.addEventListener('click', () => input.goTo(index));
    svg.append(line);
    const label = svgLabel(
      svg,
      step.message,
      { x: step.labelAt.x, y: step.labelAt.y - LABEL_GAP },
      step.labelWidth,
      `explain-step-label explain-step-label--${step.place}`,
      step.labelAnchor,
    );
    label.addEventListener('click', () => input.goTo(index));
  });
}

/**
 * A staleness warning line with its dot.
 * @param {HTMLElement} root
 * @param {string} text
 * @param {ExplainKit} kit
 */
function drawStaleLine(root, text, kit) {
  const line = kit.el(root, 'p', 'explain-tour-stale');
  kit.statusDot(line, 'warning');
  kit.el(line, 'span', '', text);
}

/**
 * An svg appended to `parent`, drawing `0 0 <width> <height>` and never wider
 * than `width` pixels.
 * @param {HTMLElement} parent
 * @param {number} width
 * @param {number} height
 * @param {string} className
 */
function svgRoot(parent, width, height, className) {
  const svg = svgNode('svg', className);
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  parent.append(svg);
  return svg;
}

/**
 * An svg element of `tag` with `className`.
 * @param {string} tag
 * @param {string} className
 */
function svgNode(tag, className) {
  const node = /** @type {SVGElement} */ (
    document.createElementNS(SVG_NAMESPACE, tag)
  );
  node.setAttribute('class', className);
  return node;
}

/**
 * Sets each of `numbers` as an attribute.
 * @param {SVGElement} node
 * @param {Record<string, number>} numbers
 */
function setNumbers(node, numbers) {
  for (const [name, value] of Object.entries(numbers)) {
    node.setAttribute(name, String(value));
  }
}

/**
 * `points` as a polyline's `points` attribute.
 * @param {readonly PointInput[]} points
 */
function pointsText(points) {
  return points.map((point) => `${point.x},${point.y}`).join(' ');
}

/**
 * A `defs` of one arrowhead marker per kind, appended to `svg`; the marker id
 * of each kind, its class `explain-head--<kind>`.
 * @template {string} K
 * @param {SVGElement} svg
 * @param {readonly K[]} kinds
 * @returns {Record<K, string>}
 */
function arrowheads(svg, kinds) {
  markerCount += 1;
  const defs = svgNode('defs', 'explain-heads');
  /** @type {Record<string, string>} */
  const ids = {};
  for (const kind of kinds) {
    const id = `explain-head-${markerCount}-${kind}`;
    const marker = svgNode('marker', `explain-head explain-head--${kind}`);
    marker.setAttribute('id', id);
    marker.setAttribute('viewBox', '0 0 10 10');
    marker.setAttribute('refX', '10');
    marker.setAttribute('refY', '5');
    marker.setAttribute('markerWidth', '8');
    marker.setAttribute('markerHeight', '8');
    marker.setAttribute('orient', 'auto');
    const head = svgNode('path', 'explain-head-path');
    head.setAttribute('d', 'M 0 0 L 10 5 L 0 10 z');
    marker.append(head);
    defs.append(marker);
    ids[kind] = id;
  }
  svg.append(defs);
  return /** @type {Record<K, string>} */ (ids);
}

/**
 * `text` cut to fit `width` with room kept clear at each free end (both ends
 * of a centred label, the far end of one that starts at its point), a cut one
 * ending in `…`.
 * @param {string} text
 * @param {number} width
 * @param {'middle' | 'start'} anchor
 */
function fitLabel(text, width, anchor) {
  const freeEnds = anchor === 'middle' ? 2 : 1;
  const room = width - freeEnds * LABEL_END_ROOM;
  const most = Math.max(Math.floor(room / LABEL_CHAR_WIDTH), 1);
  return text.length <= most ? text : `${text.slice(0, most - 1)}…`;
}

/**
 * A one-line svg label at `at`, centred there for `middle` or starting there
 * for `start`, cut to `width`; its full text, and its tag's words, in a
 * `title` child shown on hover. A tagged label takes the class
 * `explain-svg-label--tagged`.
 * @param {SVGElement} svg
 * @param {TextInput} input
 * @param {PointInput} at
 * @param {number} width
 * @param {string} className
 * @param {'middle' | 'start'} [anchor]
 */
function svgLabel(svg, input, at, width, className, anchor = 'middle') {
  const tagged = input.tag === null ? '' : ' explain-svg-label--tagged';
  const label = svgNode('text', `explain-svg-label ${className}${tagged}`);
  setNumbers(label, { x: at.x, y: at.y });
  label.setAttribute('text-anchor', anchor);
  label.setAttribute('dominant-baseline', 'middle');
  label.append(fitLabel(input.text, width, anchor));
  const title = svgNode('title', '');
  title.textContent =
    input.tag === null ? input.text : `${input.text} (${input.tag})`;
  label.append(title);
  svg.append(label);
  return label;
}

export default layout;
