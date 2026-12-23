// @ts-check

// The built-in chat look: the entries, the activity lines (each the kit's step line, live or finished), the activity
// dock, its one line and that line's place just above the composer's box, the pending messages' rows, the composer,
// the list rows and headings, a / completion row's description, the dialogs' frames and bodies, the image viewer, the
// run time under a session's row, and the session hub's section frames and Session header. Every collapsible row's
// body is built on its first open and kept, so an update refills it in place whether it is open or closed.

// The tool calls the activity dock's box lists; a user layout sets its own
// box's length.
const WORKING_ACTION_LINES = 3;

// The side part the hub frames as its header, with no head.
const SESSION_PART_ID = 'chat.session';

// The input field holding the file a tool acts on, by tool name.
/** @type {Record<string, string | undefined>} */
const TARGET_PATH_FIELDS = {
  Read: 'file_path',
  Edit: 'file_path',
  Write: 'file_path',
  MultiEdit: 'file_path',
  NotebookEdit: 'notebook_path',
};

const WORKING_STATE_WORDS = {
  thinking: 'Thinking…',
  writing: 'Writing…',
  working: 'Working…',
  waiting: 'Waiting…',
  compacting: 'Compacting…',
  restarting: 'Restarting…',
};

const USER_DELIVERY_WORDS = {
  sent: 'Sent',
  received: 'Received',
  notReceived: 'Not received',
};

// The divider's word for what started the compaction.
const COMPACTION_TRIGGER_WORDS = {
  app: 'auto',
  manual: 'manual',
  harness: 'autocompact',
};

/**
 * @param {string} tag
 * @param {string} className
 * @param {string} [text]
 */
function el(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

// Running until the result arrives, then the result's outcome.
/**
 * @param {import('../layout').ToolInput} input
 * @returns {'running' | 'success' | 'error'}
 */
function toolCallStatus(input) {
  if (input.result === null) {
    return 'running';
  }
  return isFailedStep(input) ? 'error' : 'success';
}

// The call a tool entry's row draws: its input always, its result once it
// arrives.
/** @param {import('../layout').EntryInputs['tool']} input */
function toolCall(input) {
  return {
    name: input.name,
    summary: input.summary,
    status: toolCallStatus(input),
    durationMs: input.durationMs,
    input: input.input,
    result: input.result?.text ?? null,
  };
}

// The thinking row's time after its summary, hidden and empty until its end is known.
/**
 * @param {HTMLElement} time
 * @param {number | null} durationMs
 * @param {import('../layout').BaseKit} kit
 */
function fillStepTime(time, durationMs, kit) {
  time.textContent = durationMs === null ? '' : `· ${kit.duration(durationMs)}`;
  time.hidden = durationMs === null;
}

// Whether the turn stopped because the agent finished, not on a limit or error.
/** @param {string} stopReason */
function isFinishedStop(stopReason) {
  return stopReason === 'end_turn' || stopReason === 'success';
}

// The turn break's line: how the turn stopped, then its time and steps when known.
/**
 * @param {import('../layout').ResultInput} input
 * @param {import('../layout').ChatKit} kit
 */
function resultLine(input, kit) {
  const parts = [
    isFinishedStop(input.stopReason) ? 'Turn ended' : input.stopReason,
  ];
  if (input.durationMs !== null) {
    parts.push(kit.duration(input.durationMs));
  }
  if (input.stepCount > 0) {
    parts.push(kit.stepCount(input.stepCount));
  }
  return parts.join(' · ');
}

// The rows of the user entry, then the text when there is any or no row, then
// the thumbnails of any images under it, in place of what `turn` held. The
// user's own html block stays code.
/**
 * @param {HTMLElement} turn
 * @param {import('../layout').UserInput} input
 * @param {import('../layout').ChatKit} kit
 */
function fillUserTurn(turn, input, kit) {
  turn.replaceChildren();
  const rows = messageRows(input);
  for (const row of rows) {
    drawMessageRow(turn, row, kit);
  }
  if (input.text !== '' || rows.length === 0) {
    kit.markdown(turn, input.text, 'md', { liveFences: false });
  }
  if (input.images.length > 0) {
    kit.images(turn);
  }
}

// What one row above a message's text draws: the sender Tag's text, the summary
// beside it, the hover title, the body and whether the app sent it.
/**
 * @typedef {{ tag: string, summary: string, title: string, body: string, event: boolean }} MessageRow
 */

// The rows of a message in the order drawn: the app notes, the mail, then the
// brief.
/**
 * @param {import('../layout').UserInput | import('../layout').QueuedMessageInput} input
 * @returns {MessageRow[]}
 */
function messageRows(input) {
  const notes = input.injected.filter((row) => row.kind === 'note');
  const briefs = input.injected.filter((row) => row.kind === 'brief');
  return [
    ...notes.map(injectedMessageRow),
    ...input.mail.map(mailMessageRow),
    ...briefs.map(injectedMessageRow),
  ];
}

// A collapsed row whose head is the sender Tag and the summary, and which opens
// to the body.
/**
 * @param {HTMLElement} parent
 * @param {MessageRow} message
 * @param {import('../layout').ChatKit} kit
 * @returns {HTMLElement}
 */
function drawMessageRow(parent, message, kit) {
  const leading = el('span', 'chat-mail-from');
  kit.tag(leading, message.tag, 'neutral');
  /** @type {HTMLElement | null} */
  let body = null;
  const row = kit.collapsibleRow(parent, {
    summary: message.summary,
    leading,
    body: () => {
      if (body === null) {
        body = el('div', 'chat-mail-body');
        kit.markdown(body, message.body, 'md', { liveFences: false });
      }
      return body;
    },
  });
  row.element.classList.add('chat-mail-row');
  row.element.classList.toggle('chat-mail-row--event', message.event);
  row.element.title = message.title;
  return row.element;
}

// A pending message's head for a row: the sender Tag and the summary on one
// line.
/**
 * @param {HTMLElement} parent
 * @param {MessageRow} message
 * @param {import('../layout').BaseKit} kit
 */
function drawMessageHead(parent, message, kit) {
  const head = el('div', 'chat-mail-head');
  head.classList.toggle('chat-mail-row--event', message.event);
  head.title = message.title;
  parent.append(head);
  kit.tag(head, message.tag, 'neutral');
  head.append(el('span', 'chat-mail-summary', message.summary));
}

// The Tag reads `from <from>`, or `copy from <from> to <to>` on a manager's
// copy; the title names who sent the message, under its id.
/**
 * @param {import('../layout').MailRowInput} mail
 * @returns {MessageRow}
 */
function mailMessageRow(mail) {
  return {
    tag:
      mail.copy && mail.to !== null
        ? `copy from ${mail.from} to ${mail.to}`
        : `from ${mail.from}`,
    summary: `${mail.kind} · ${mail.subject}`,
    title: mail.event
      ? `#${mail.id} · sent by the app (${appName(mail.from)})`
      : `#${mail.id} · sent by the agent in session "${mail.from}", not typed by the user`,
    body: mail.body,
    event: mail.event,
  };
}

/**
 * @param {import('../layout').InjectedRowInput} row
 * @returns {MessageRow}
 */
function injectedMessageRow(row) {
  return {
    tag: row.event ? 'from the app' : `from ${row.from}`,
    summary: `${row.kind} · ${row.subject}`,
    title: row.event
      ? `sent by the app (${appName(row.from)}), not typed by the user`
      : `sent by the agent in session "${row.from}", not typed by the user`,
    body: row.body,
    event: row.event,
  };
}

// The plugin an `app:<plugin>` sender names.
/** @param {string} from */
function appName(from) {
  return from.replace(/^app:/u, '');
}

// Whether `next` holds other mail, injected rows, text or images than `last`,
// compared by value since each input arrives over IPC.
/**
 * @param {import('../layout').UserInput} last
 * @param {import('../layout').UserInput} next
 */
function isUserTurnChanged(last, next) {
  return (
    JSON.stringify(last.mail) !== JSON.stringify(next.mail) ||
    JSON.stringify(last.injected) !== JSON.stringify(next.injected) ||
    last.text !== next.text ||
    last.images.length !== next.images.length ||
    next.images.some(
      (image, index) =>
        image.data !== last.images[index].data ||
        image.mediaType !== last.images[index].mediaType,
    )
  );
}

// The delivery the label shows: `received` only on the latest delivery message.
/**
 * @param {import('../layout').UserInput} input
 * @returns {import('../layout').UserDelivery | null}
 */
function shownUserDelivery(input) {
  const isPastReceived =
    input.delivery === 'received' && !input.isLatestDelivery;
  return isPastReceived ? null : input.delivery;
}

// The delivery label as the last child of `entry`, in place of `drawn`; null
// when `delivery` draws none.
/**
 * @param {HTMLElement} entry
 * @param {HTMLElement | null} drawn
 * @param {import('../layout').UserDelivery | null} delivery
 * @returns {HTMLElement | null}
 */
function replaceUserDelivery(entry, drawn, delivery) {
  drawn?.remove();
  if (delivery === null) {
    return null;
  }
  const label = root(
    entry,
    'chat-user-delivery',
    USER_DELIVERY_WORDS[delivery],
  );
  label.classList.toggle('is-not-received', delivery === 'notReceived');
  return label;
}

/**
 * @param {import('../layout').CompactionInput | import('../layout').RestartInput} input
 * @param {import('../layout').ChatKit} kit
 */
function tokenChange(input, kit) {
  const before =
    input.beforeTokens === null ? '' : ` ${kit.tokens(input.beforeTokens)}`;
  const after =
    input.afterTokens === null ? '' : ` → ${kit.tokens(input.afterTokens)}`;
  return `${before}${after}`;
}

// The sizes known so far, the trigger word, then the time when known.
/**
 * @param {import('../layout').CompactionInput} input
 * @param {import('../layout').ChatKit} kit
 */
function compactionLine(input, kit) {
  const parts = [
    `Compacted${tokenChange(input, kit)}`,
    COMPACTION_TRIGGER_WORDS[input.trigger],
  ];
  if (input.durationMs !== null) {
    parts.push(kit.duration(input.durationMs));
  }
  return parts.join(' · ');
}

/**
 * @param {import('../layout').RestartInput} input
 * @param {import('../layout').ChatKit} kit
 */
function restartLine(input, kit) {
  return [
    `Restarted${tokenChange(input, kit)}`,
    input.reason,
    kit.duration(input.durationMs),
  ].join(' · ');
}

/**
 * @param {HTMLElement} box
 * @param {import('../layout').RestartInput} input
 * @param {import('../layout').ChatKit} kit
 * @returns {Promise<boolean>}
 */
async function fillRestartBox(box, input, kit) {
  let text = null;
  let missing = 'The carried text is no longer kept';
  try {
    text = await input.text();
  } catch {
    missing = 'The carried text could not be read';
  }
  box.replaceChildren();
  if (text === null) {
    root(box, 'chat-restart-missing', missing);
    return false;
  }
  kit.markdown(box, text, 'md', { liveFences: false });
  return true;
}

/** @param {'info' | 'error'} tone */
function noticeClass(tone) {
  return `chat-entry chat-notice chat-notice-${tone}`;
}

/**
 * @param {HTMLElement} parent
 * @param {string} className
 * @param {string} [text]
 */
function root(parent, className, text) {
  const element = el('div', className, text);
  parent.append(element);
  return element;
}

/** @param {import('../layout').StepInput} step */
function isFailedStep(step) {
  return step.kind === 'tool' && step.result !== null && step.result.isError;
}

// The activity dock's tools: each tool's name with its count, in the kit's
// order.
/**
 * @param {import('../layout').StepInput[]} steps
 * @param {import('../layout').BaseKit} kit
 */
function toolCounts(steps, kit) {
  return kit.toolCounts(
    steps.flatMap((step) => (step.kind === 'tool' ? [step.name] : [])),
  );
}

// The step line's input for a run: each tool step by its name and status,
// each other step unnamed; a live run's time runs to now, and a run with no
// known start draws no time.
/** @param {import('../layout').ActivityInput} input */
function stepLineInput(input) {
  return {
    steps: input.steps.map((step) =>
      step.kind === 'tool'
        ? { name: step.name, status: toolCallStatus(step) }
        : { name: null, status: /** @type {const} */ ('success') },
    ),
    durationMs:
      input.startedAt === null
        ? null
        : (input.endedAt ?? input.now) - input.startedAt,
  };
}

// `m:ss` under an hour, `h:mm:ss` from one; a negative span is 0:00.
/** @param {number} ms */
function turnTime(ms) {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  if (hours === 0) {
    return `${minutes}:${seconds}`;
  }
  return `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`;
}

// The file name in the tool's path field, else its summary.
/** @param {import('../layout').ToolInput} step */
function actionTarget(step) {
  const field = TARGET_PATH_FIELDS[step.name];
  const fields =
    typeof step.input === 'object' && step.input !== null
      ? /** @type {Record<string, unknown>} */ (step.input)
      : {};
  const path = field === undefined ? undefined : fields[field];
  if (typeof path !== 'string') {
    return step.summary;
  }
  return path.slice(
    Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1,
  );
}

/** @param {import('../layout').ToolInput} step */
function actionLine(step) {
  const target = actionTarget(step);
  return target === '' ? step.name : `${step.name} ${target}`;
}

// The latest tool calls, oldest first, the newest current.
/** @param {import('../layout').ToolInput[]} tools */
function workingBox(tools) {
  const box = el('div', 'chat-working-box');
  const shown = tools.slice(-WORKING_ACTION_LINES);
  shown.forEach((step, index) => {
    const line = el('div', 'chat-working-action', actionLine(step));
    line.classList.toggle('is-current', index === shown.length - 1);
    line.classList.toggle('is-failed', isFailedStep(step));
    box.append(line);
  });
  return box;
}

// The finished turn's word, its time and its cost when known.
/**
 * @param {import('../layout').DoneWorkingInput} input
 * @param {import('../layout').BaseKit} kit
 * @returns {string[]}
 */
function doneParts(input, kit) {
  const parts = [
    isFinishedStop(input.stopReason) ? 'Done' : input.stopReason,
    kit.duration(input.endedAt - input.startedAt),
  ];
  if (input.costUsd !== null) {
    parts.push(`$${input.costUsd.toFixed(2)}`);
  }
  return parts;
}

// The finished turn's one line: the word, the time, the cost when known, then
// each tool's count, all joined with ` · `.
/**
 * @param {import('../layout').DoneWorkingInput} input
 * @param {import('../layout').BaseKit} kit
 */
function doneLine(input, kit) {
  const counts = toolCounts(input.steps, kit).map(
    ([name, count]) => `${name} ${count}`,
  );
  return [...doneParts(input, kit), ...counts].join(' · ');
}

// A chip per tool with its count, most used first.
/**
 * @param {import('../layout').StepInput[]} steps
 * @param {import('../layout').BaseKit} kit
 */
function toolCountChips(steps, kit) {
  const chips = el('div', 'chat-working-counts');
  for (const [name, count] of toolCounts(steps, kit)) {
    const chip = el('span', 'chat-working-count');
    chip.append(
      el('span', 'chat-working-count-name', name),
      el('span', 'chat-working-count-number', String(count)),
    );
    chips.append(chip);
  }
  return chips;
}

// The running turn's or compaction's header: its time, its state, and what
// started a compaction.
/** @param {import('../layout').LiveWorkingInput} input */
function workingHead(input) {
  const head = el('div', 'chat-working-head');
  head.append(
    el('span', 'chat-working-time', turnTime(input.now - input.startedAt)),
    el('span', 'chat-working-state', WORKING_STATE_WORDS[input.state]),
  );
  if (input.compaction !== null) {
    head.append(el('span', 'chat-working-trigger', input.compaction));
  }
  return head;
}

// A compaction's header over its bar. A redraw swaps only the header: removing
// the bar from the DOM, even to put it straight back, restarts its slide.
/**
 * @param {HTMLElement} block
 * @param {import('../layout').LiveWorkingInput} input
 * @param {HTMLElement} bar
 */
function fillCompacting(block, input, bar) {
  if (bar.parentNode === block) {
    block.children[0]?.remove();
    block.insertBefore(workingHead(input), bar);
    return;
  }
  block.replaceChildren(workingHead(input), bar);
}

// A finished turn's word, time and cost over its tool count chips; a
// compaction's header over `bar`; a running turn's header, then, once the turn
// has a tool call, the box and the tool count chips.
/**
 * @param {HTMLElement} block
 * @param {import('../layout').WorkingInput} input
 * @param {import('../layout').BaseKit} kit
 * @param {HTMLElement} bar
 */
function fillWorking(block, input, kit, bar) {
  block.classList.toggle('is-done', input.state === 'done');
  if (input.state !== 'done' && input.compaction !== null) {
    fillCompacting(block, input, bar);
    return;
  }
  block.replaceChildren();
  if (input.state === 'done') {
    block.append(
      el('div', 'chat-working-done', doneParts(input, kit).join(' · ')),
    );
    if (input.steps.some((step) => step.kind === 'tool')) {
      block.append(toolCountChips(input.steps, kit));
    }
    return;
  }
  block.append(workingHead(input));
  /** @type {import('../layout').ToolInput[]} */
  const tools = [];
  for (const step of input.steps) {
    if (step.kind === 'tool') {
      tools.push(step);
    }
  }
  if (tools.length === 0) {
    return;
  }
  block.append(workingBox(tools), toolCountChips(tools, kit));
}

// A finished turn's one line, else the running turn's or compaction's header.
/**
 * @param {HTMLElement} line
 * @param {import('../layout').WorkingInput} input
 * @param {import('../layout').BaseKit} kit
 */
function fillWorkingLine(line, input, kit) {
  line.replaceChildren();
  line.classList.toggle('is-done', input.state === 'done');
  line.append(
    input.state === 'done'
      ? el('div', 'chat-working-done', doneLine(input, kit))
      : workingHead(input),
  );
}

// What the row waits on: `sending` once it is sent, the session's restart, the
// compaction it asked for while held, else `pending`.
/** @param {import('../layout').QueuedMessageInput} input */
function queuedState(input) {
  if (input.sent) {
    return 'sending';
  }
  if (input.restarting) {
    return 'sends after restart';
  }
  if (input.holdReason === null) {
    return 'pending';
  }
  return input.skipKey === ''
    ? 'sends after compaction'
    : `sends after compaction · ${input.skipKey} skips`;
}

// The row's state, then its image count: `sending · 2 images`.
/** @param {import('../layout').QueuedMessageInput} input */
function queuedLabel(input) {
  const state = queuedState(input);
  if (input.imageCount === 0) {
    return state;
  }
  const noun = input.imageCount === 1 ? 'image' : 'images';
  return `${state} · ${input.imageCount} ${noun}`;
}

// The label and text, with a head for each row the message carries between
// them, in place of `drawn`, the heads drawn before; the heads now drawn, or
// null.
/**
 * @param {HTMLElement} row
 * @param {HTMLElement} label
 * @param {HTMLElement} text
 * @param {HTMLElement | null} drawn
 * @param {import('../layout').QueuedMessageInput} input
 * @param {import('../layout').BaseKit} kit
 * @returns {HTMLElement | null}
 */
function showQueued(row, label, text, drawn, input, kit) {
  label.textContent = queuedLabel(input);
  text.textContent = input.text;
  drawn?.remove();
  const rows = messageRows(input);
  if (rows.length === 0) {
    return null;
  }
  const heads = el('div', 'chat-queued-mail');
  for (const message of rows) {
    drawMessageHead(heads, message, kit);
  }
  row.insertBefore(heads, text);
  return heads;
}

/**
 * @param {HTMLElement} clock
 * @param {import('../layout').RowClockInput} input
 */
function showRowClock(clock, input) {
  clock.textContent = input.text;
  clock.classList.toggle('is-running', input.isRunning);
}

/**
 * @param {HTMLElement} chevron
 * @param {HTMLElement} summary
 * @param {HTMLElement} section
 * @param {import('../layout').SideSectionInput} input
 * @param {import('../layout').SideSectionKit} kit
 */
function showSideSection(chevron, summary, section, input, kit) {
  section.classList.toggle('is-collapsed', input.collapsed);
  chevron.replaceChildren();
  kit.icon(chevron, input.collapsed ? 'chevron-right' : 'chevron-down');
  summary.textContent = input.summary ?? '';
  summary.classList.toggle('is-accent', input.summaryTone === 'accent');
}

/**
 * @param {HTMLElement} header
 * @param {import('../layout').SessionFactsInput} input
 * @param {import('../layout').BaseKit} kit
 */
function fillSessionHeader(header, input, kit) {
  header.replaceChildren();
  const title = el('div', 'chat-session-title');
  const repo = el('span', 'chat-session-repo', input.repo);
  repo.title = input.repo;
  title.append(repo);
  if (input.branch !== null) {
    const branch = el('span', 'chat-session-branch');
    kit.icon(branch, 'git-branch');
    branch.append(el('span', 'chat-session-branch-name', input.branch));
    branch.title = input.branch;
    title.append(branch);
  }
  const folder = el('div', 'chat-session-folder', input.folder);
  folder.title = input.folder;
  const tags = el('div', 'chat-session-tags');
  for (const worktree of input.worktrees) {
    kit.tag(tags, worktree, 'accent').title = `Worktree ${worktree}`;
  }
  kit.tag(tags, input.harnessLabel);
  if (input.modelEffort !== null) {
    kit.tag(tags, input.modelEffort);
  }
  for (const tag of input.tags) {
    kit.tag(tags, tag.text, tag.tone);
  }
  header.append(title, folder, tags);
}

/**
 * @param {import('../layout').SessionFactsInput} a
 * @param {import('../layout').SessionFactsInput} b
 */
function sameSessionFacts(a, b) {
  const sameFields =
    a.repo === b.repo &&
    a.branch === b.branch &&
    a.folder === b.folder &&
    a.harness === b.harness &&
    a.harnessLabel === b.harnessLabel &&
    a.modelEffort === b.modelEffort;
  const sameWorktrees =
    a.worktrees.length === b.worktrees.length &&
    a.worktrees.every((worktree, index) => worktree === b.worktrees[index]);
  const sameTags =
    a.tags.length === b.tags.length &&
    a.tags.every(
      (tag, index) =>
        tag.text === b.tags[index].text && tag.tone === b.tags[index].tone,
    );
  return sameFields && sameWorktrees && sameTags;
}

const WAITING_TEXT = 'Waiting for the sign-in link…';

/** @param {string | null} link */
function linkText(link) {
  return link ?? WAITING_TEXT;
}

// The image, then its place under it, hidden for a single image.
/**
 * @param {HTMLImageElement} picture
 * @param {HTMLElement} counter
 * @param {import('../layout').ImageViewerInput} input
 */
function showImage(picture, counter, input) {
  const place = `${input.index + 1} of ${input.count}`;
  picture.src = input.src;
  picture.alt = `Image ${place}`;
  counter.textContent = place;
  counter.hidden = input.count < 2;
}

/** @type {import('../layout').CompleteChatLayout} */
const layout = {
  activityInTranscript: false,
  entries: {
    // An update refills the card only when its content changed, so a delivery
    // change keeps a selection in the bubble and the decoded images.
    user(parent, input, kit) {
      const entry = root(parent, 'chat-entry chat-user');
      const turn = kit.card(entry);
      fillUserTurn(turn, input, kit);
      let drawn = input;
      let delivery = replaceUserDelivery(entry, null, shownUserDelivery(input));
      return {
        element: entry,
        update(next) {
          if (isUserTurnChanged(drawn, next)) {
            fillUserTurn(turn, next, kit);
          }
          drawn = next;
          delivery = replaceUserDelivery(
            entry,
            delivery,
            shownUserDelivery(next),
          );
        },
      };
    },
    // An update draws the new markdown before removing the old, so each
    // unchanged visual moves across and stays loaded.
    assistant(parent, input, kit) {
      const entry = root(parent, 'chat-entry chat-assistant');
      let md = kit.markdown(entry, input.text, 'md');
      entry.classList.toggle('chat-streaming', input.streaming);
      return {
        element: entry,
        update(next) {
          const drawn = kit.markdown(entry, next.text, 'md');
          md.remove();
          md = drawn;
          entry.classList.toggle('chat-streaming', next.streaming);
        },
      };
    },
    // An update draws the new markdown before removing the old, as the
    // assistant's does.
    thinking(parent, input, kit) {
      let current = input;
      /** @type {HTMLElement | null} */
      let body = null;
      /** @type {HTMLElement | null} */
      let md = null;
      const entry = root(parent, 'chat-entry chat-thinking');
      const time = el('span', 'chat-step-time');
      fillStepTime(time, input.durationMs, kit);
      kit.collapsibleRow(entry, {
        summary: 'Thinking',
        trailing: time,
        body: () => {
          if (body === null) {
            body = el('div', 'chat-thinking-body');
            md = kit.markdown(body, current.text, 'md');
          }
          return body;
        },
      });
      entry.classList.toggle('chat-streaming', input.streaming);
      return {
        element: entry,
        update(next) {
          current = next;
          if (body !== null) {
            const drawn = kit.markdown(body, next.text, 'md');
            md?.remove();
            md = drawn;
          }
          entry.classList.toggle('chat-streaming', next.streaming);
          fillStepTime(time, next.durationMs, kit);
        },
      };
    },
    // The kit's tool row, built closed; the result arriving sets its dot and
    // refills its body, leaving it open or closed as it was, and the step's
    // end arriving shows its time.
    tool(parent, input, kit) {
      const entry = root(parent, 'chat-entry chat-tool');
      const row = kit.toolRow(entry, toolCall(input));
      return {
        element: entry,
        update(next) {
          row.update(toolCall(next));
        },
      };
    },
    // No update: an answer builds the entry again, its card losing the
    // attention edge and its parts built anew.
    permission(parent, input, kit) {
      const entry = root(parent, 'chat-entry chat-permission');
      const prompt = kit.edgeCard(
        entry,
        input.answer === null ? 'attention' : null,
      );
      kit.entryParts(prompt);
      const head = el('div', 'chat-permission-head');
      head.append(el('span', 'chat-permission-tool', input.toolName));
      if (input.summary !== '') {
        head.append(el('span', 'chat-permission-target', input.summary));
      }
      prompt.append(head);
      /** @type {HTMLElement | null} */
      let call = null;
      kit.expander(prompt, 'Full call', () => {
        if (call === null) {
          call = el('div', 'chat-permission-call');
          kit.json(call, input.input);
        }
        return call;
      });
      kit.permissionActions(prompt);
      return { element: entry };
    },
    // A turn break: one line between two rules.
    result(parent, input, kit) {
      const entry = root(
        parent,
        'chat-entry chat-result',
        resultLine(input, kit),
      );
      return {
        element: entry,
        update(next) {
          entry.textContent = resultLine(next, kit);
        },
      };
    },
    notice(parent, input) {
      const entry = root(parent, noticeClass(input.tone), input.text);
      return {
        element: entry,
        update(next) {
          entry.className = noticeClass(next.tone);
          entry.textContent = next.text;
        },
      };
    },
    raw(parent, input, kit) {
      let current = input;
      /** @type {HTMLElement | null} */
      let body = null;
      const entry = root(parent, 'chat-entry chat-raw');
      kit.collapsibleRow(entry, {
        summary: 'Raw event',
        body: () => {
          if (body === null) {
            body = el('div', 'chat-raw-body');
            kit.json(body, current.raw);
          }
          return body;
        },
      });
      return {
        element: entry,
        update(next) {
          current = next;
          if (body !== null) {
            body.replaceChildren();
            kit.json(body, next.raw);
          }
        },
      };
    },
    // One line between two rules; the after-size arriving fills it in place.
    compaction(parent, input, kit) {
      const entry = root(
        parent,
        'chat-entry chat-compaction',
        compactionLine(input, kit),
      );
      return {
        element: entry,
        update(next) {
          entry.textContent = compactionLine(next, kit);
        },
      };
    },
    restart(parent, input, kit) {
      const box = el('div', 'chat-restart-box');
      let isReadOrReading = false;
      const readText = async () => {
        isReadOrReading = true;
        isReadOrReading = await fillRestartBox(box, input, kit);
      };
      const entry = root(parent, 'chat-entry chat-restart');
      kit.collapsibleRow(entry, {
        summary: restartLine(input, kit),
        body: () => {
          if (!isReadOrReading) {
            void readText();
          }
          return box;
        },
      });
      return { element: entry };
    },
  },
  // The kit's step line, live or finished, open or closed. Every update
  // redraws its summary, so a run turning finished or a tick moving `now`
  // redraws only this line.
  activity(parent, input, kit) {
    const activity = root(parent, 'chat-activity');
    activity.classList.toggle('is-live', input.live);
    const line = kit.stepLine(activity, stepLineInput(input));
    return {
      element: activity,
      update(next) {
        activity.classList.toggle('is-live', next.live);
        line.update(stepLineInput(next));
      },
    };
  },
  // The activity dock: every update draws it afresh, as `activity` does, except
  // a compaction's or restart's bar, which stays in place; a `done` input draws
  // the finished turn's one line.
  working(parent, input, kit) {
    const block = root(parent, 'chat-working');
    const bar = el('div', 'chat-working-bar');
    fillWorking(block, input, kit, bar);
    return {
      element: block,
      update(next) {
        fillWorking(block, next, kit, bar);
      },
    };
  },
  // The dock's one line, in the composer and under the last entry; every update
  // draws it afresh.
  workingLine(parent, input, kit) {
    const line = root(parent, 'chat-working-line');
    fillWorkingLine(line, input, kit);
    return {
      element: line,
      update(next) {
        fillWorkingLine(line, next, kit);
      },
    };
  },
  // The dim label, with the image count when there are images, over the text
  // as typed. A held row's label names the skip key, not the reason: the dock
  // shows that.
  queuedMessage(parent, input, kit) {
    const row = root(parent, 'chat-queued');
    const label = el('div', 'chat-queued-label');
    const text = el('div', 'chat-queued-text');
    row.append(label, text);
    let mailHeads = showQueued(row, label, text, null, input, kit);
    return {
      element: row,
      update(next) {
        mailHeads = showQueued(row, label, text, mailHeads, next, kit);
      },
    };
  },
  // The dim run time; `is-running` draws the same as paused here, for a user
  // layout's CSS to tell them apart.
  rowClock(parent, input) {
    const clock = el('span', 'chat-row-clock');
    parent.append(clock);
    showRowClock(clock, input);
    return {
      element: clock,
      update(next) {
        showRowClock(clock, next);
      },
    };
  },
  // The profile as a neutral tag.
  rowProfile(parent, input, kit) {
    const tag = kit.tag(parent, input.name, 'neutral');
    tag.classList.add('chat-row-profile');
    return { element: tag };
  },
  // A session hub section: the head (chevron, title, summary), then the body;
  // the Session part's frame is the hub's header, its body alone, which never
  // collapses.
  sideSection(parent, input, kit) {
    if (input.partId === SESSION_PART_ID) {
      const header = el('section', 'chat-side-section chat-side-header');
      parent.append(header);
      kit.body(header);
      return { element: header, update() {} };
    }
    const section = el('section', 'chat-side-section');
    parent.append(section);
    const head = kit.head(section);
    const chevron = el('span', 'chat-side-section-chevron');
    const summary = el('span', 'chat-side-section-summary');
    head.append(
      chevron,
      el('span', 'chat-side-section-title', input.title),
      summary,
    );
    kit.body(section);
    showSideSection(chevron, summary, section, input, kit);
    return {
      element: section,
      update(next) {
        showSideSection(chevron, summary, section, next, kit);
      },
    };
  },
  // The session hub's header: the repo with its branch, the folder, then a tag
  // per worktree, the harness's label, the model · effort and each tag other
  // plugins put on the header, in its tone. An update that
  // changes nothing draws nothing, keeping an open tooltip and a selection.
  sessionFacts(parent, input, kit) {
    const header = el('div', 'chat-session-header');
    parent.append(header);
    fillSessionHeader(header, input, kit);
    let shown = input;
    return {
      element: header,
      update(next) {
        if (sameSessionFacts(shown, next)) {
          return;
        }
        shown = next;
        fillSessionHeader(header, next, kit);
      },
    };
  },
  // The glass panel: other plugins' parts, the working slot, the attached
  // images, the box, then the status line; on a chat-only row the attached
  // images and the box alone.
  composer(parent, input, kit) {
    const panel = kit.floatingPanel(parent);
    panel.classList.add('chat-composer');
    if (input.chatOnly) {
      kit.attachments(panel);
      kit.box(panel);
      return { element: panel };
    }
    kit.contributedParts(panel);
    kit.working(panel);
    kit.attachments(panel);
    kit.box(panel);
    kit.statusLine(panel);
    return { element: panel };
  },
  // The repo and branch, the type hint, the model · effort chip, a chip per
  // other control, other plugins' status parts, then the running keys, which
  // end the line on whichever row it wraps to.
  statusLine(parent, input, kit) {
    const line = root(parent, 'chat-status-line');
    line.append(el('span', 'chat-status-repo', input.repo));
    if (input.branch !== null) {
      line.append(el('span', 'chat-status-branch', input.branch));
    }
    kit.typeHint(line);
    if (input.modelEffort !== null) {
      kit.modelEffortChip(line, input.modelEffort);
    }
    for (const control of input.controls) {
      kit.controlChip(line, control);
    }
    kit.statusParts(line);
    const end = el('div', 'chat-status-end');
    line.append(end);
    kit.running(end);
    return { element: line };
  },
  attachments(parent, input, kit) {
    const strip = root(parent, 'chat-attachments');
    for (const image of input.images) {
      const held = el('div', 'chat-attachment');
      const thumbnail = /** @type {HTMLImageElement} */ (
        el('img', 'chat-attachment-image')
      );
      thumbnail.src = image.src;
      thumbnail.alt = `Attached image ${image.index + 1}`;
      held.append(thumbnail);
      kit.removeButton(held, image.index);
      strip.append(held);
    }
    return { element: strip };
  },
  // A section row draws its title and detail, and every other row its label.
  pickerRow(parent, input, kit) {
    const { item } = input;
    const section = 'kind' in item && item.kind === 'section' ? item : null;
    let trailing = null;
    if (input.prompt.length > 0) {
      trailing = el('span', 'chat-picker-key');
      for (const action of input.prompt) {
        kit.keyHint(trailing, action.command, { label: action.label });
      }
    }
    const row = kit.row(parent, {
      density: 'list',
      tag: 'li',
      label: section?.title ?? input.label,
      detail: section?.detail,
      trailing,
    });
    if (section !== null) {
      row.classList.add('chat-picker-section-row');
    }
    return { element: row };
  },
  pickerHeading(parent, input, kit) {
    return { element: kit.sectionHeader(parent, input.title) };
  },
  completionDescription(parent, input) {
    const description = el(
      'span',
      'chat-completion-description',
      input.description,
    );
    parent.append(description);
    return { element: description };
  },
  // The link beside Copy, then the code box and the actions.
  signIn(parent, input, kit) {
    const body = root(parent, 'chat-dialog-part');
    body.append(el('p', 'chat-dialog-text', 'Finish sign-in in your browser.'));
    const linkRow = el('div', 'chat-sign-in-link-row');
    const link = el('span', 'chat-sign-in-link', linkText(input.link));
    linkRow.append(link);
    kit.copyButton(linkRow);
    body.append(
      linkRow,
      el('p', 'chat-dialog-text', 'If the page shows a code, paste it here.'),
    );
    kit.codeBox(body);
    kit.actions(body);
    return {
      element: body,
      update(next) {
        link.textContent = linkText(next.link);
      },
    };
  },
  reasonBox(parent, _input, kit) {
    const body = root(parent, 'chat-dialog-part');
    body.append(
      el(
        'p',
        'chat-dialog-text',
        'Optional: tell the agent why. It reads your reason.',
      ),
    );
    kit.reasonBox(body);
    kit.actions(body);
    return { element: body };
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
  closeConfirm(parent, _input, kit) {
    const body = root(parent, 'chat-dialog-part');
    body.append(
      el(
        'p',
        'chat-dialog-text',
        'The agent is still working. Ending the session stops it.',
      ),
    );
    kit.actions(body);
    return { element: body };
  },
  // The remove key's hint shares the counter's line, shown while the images
  // can be removed.
  imageViewer(parent, input, kit) {
    const frame = root(parent, 'chat-image-viewer-frame');
    const picture = /** @type {HTMLImageElement} */ (
      el('img', 'chat-image-viewer-image')
    );
    const line = el('div', 'chat-image-viewer-line');
    const counter = el('div', 'chat-image-viewer-count');
    line.append(counter);
    const remove = kit.keyHint(line, 'removeShownImage', {
      label: 'remove',
      className: 'chat-image-viewer-remove',
    });
    frame.append(picture, line);
    const show = (/** @type {import('../layout').ImageViewerInput} */ next) => {
      showImage(picture, counter, next);
      remove.hidden = !next.removable;
    };
    show(input);
    return { element: frame, update: show };
  },
};

export default layout;
