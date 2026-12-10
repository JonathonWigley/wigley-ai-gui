// @ts-check

// The built-in mailbox look: a session's messages as a running conversation,
// oldest at the top. A `Show <n> earlier` link while older messages are held
// back; a day line above the first message of each day and the `not taken in`
// divider above the oldest not taken in; each message a head of sender, kind
// and time over a bubble of its subject, the session's own sends on the right,
// every other message on the left. An opened bubble adds the body and its
// tags, each tag titled with its full text and a path tag shortened from the
// middle; a reply goes set in under its message. What blocks a row's turns is a
// line in its tone under a card's title, and a Tag on a slim row.

/** @type {import('../layout').CompleteLayout} */
const layout = {
  messages(parent, input, kit) {
    const element = kit.el(parent, 'div', 'mailbox-messages');
    if (input.earlier > 0) {
      const earlier = kit.el(
        element,
        'div',
        'mailbox-messages-earlier',
        `Show ${input.earlier} earlier`,
      );
      kit.showAll(earlier);
    }
    /** @type {string | null} */
    let day = null;
    for (const item of input.items) {
      if (item.day !== day) {
        day = item.day;
        kit.el(element, 'div', 'mailbox-messages-day', day);
      }
      if (item.id === input.firstNotTakenIn) {
        const divider = kit.el(element, 'div', 'mailbox-messages-divider');
        kit.el(divider, 'span', '', 'not taken in');
      }
      drawMessage(element, item, kit);
    }
    return { element };
  },
  blockLine(parent, input, kit) {
    const element = kit.el(parent, 'div', 'mailbox-block-line', input.text);
    element.dataset.tone = input.tone;
    return { element };
  },
  blockTag(parent, input, kit) {
    return { element: kit.tag(parent, input.short, input.tone) };
  },
};

/** @param {import('../layout').MessageItem} item */
function messageClass(item) {
  const classes = ['mailbox-messages-message'];
  if (item.side === 'right') {
    classes.push('is-own');
  }
  if (item.notTakenIn) {
    classes.push('is-new');
  }
  if (item.dim) {
    classes.push('is-dim');
  }
  return classes.join(' ');
}

/**
 * @param {HTMLElement} parent
 * @param {import('../layout').MessageItem} item
 * @param {import('../layout').MessagesKit} kit
 */
function drawMessage(parent, item, kit) {
  const message = kit.el(parent, 'div', messageClass(item));
  const head = kit.el(message, 'div', 'mailbox-messages-head');
  const who = kit.el(head, 'span', 'mailbox-messages-who');
  const from = kit.el(
    who,
    'span',
    item.fromRowId === null
      ? 'mailbox-messages-from'
      : 'mailbox-messages-from is-link',
    item.from,
  );
  if (item.fromRowId !== null) {
    kit.openRow(from, item.fromRowId);
  }
  kit.el(
    who,
    'span',
    item.warn ? 'mailbox-messages-kind is-warn' : 'mailbox-messages-kind',
    item.kind,
  );
  kit.el(head, 'span', 'mailbox-messages-time', item.time);
  const bubble = kit.el(message, 'div', 'mailbox-messages-bubble');
  kit.el(bubble, 'div', 'mailbox-messages-subject', item.subject);
  if (item.open) {
    drawOpened(bubble, item, kit);
  }
  kit.toggle(bubble, item.id);
  if (item.reply !== null) {
    const reply = kit.el(message, 'div', 'mailbox-messages-reply');
    kit.el(reply, 'span', 'mailbox-messages-reply-label', item.replyBy);
    kit.el(reply, 'span', 'mailbox-messages-reply-text', item.reply);
  }
}

/**
 * @param {HTMLElement} bubble
 * @param {import('../layout').MessageItem} item
 * @param {import('../layout').MessagesKit} kit
 */
function drawOpened(bubble, item, kit) {
  const hasText = item.body !== null && item.body !== '';
  if (!hasText && item.tags.length === 0) {
    return;
  }
  const body = kit.el(bubble, 'div', 'mailbox-messages-body');
  if (hasText && item.body !== null) {
    kit.markdown(body, item.body, 'mailbox-messages-markdown');
  }
  if (item.tags.length > 0) {
    const tags = kit.el(body, 'div', 'mailbox-messages-tags');
    for (const tag of item.tags) {
      drawTag(tags, tag, kit);
    }
  }
}

/**
 * A tag titled with its full text. One holding a `/` (a path) is a head, the
 * text before its last `/`, and a tail from that `/` on, so a tag wider than
 * its room shortens from the middle and keeps its file name whole.
 *
 * @param {HTMLElement} tags
 * @param {string} text
 * @param {import('../layout').MessagesKit} kit
 */
function drawTag(tags, text, kit) {
  const lastSlash = text.lastIndexOf('/');
  if (lastSlash < 0) {
    kit.tag(tags, text, 'neutral').title = text;
    return;
  }
  const tag = kit.tag(tags, '', 'neutral');
  tag.className = `${tag.className} is-path`;
  tag.title = text;
  kit.el(tag, 'span', 'mailbox-messages-tag-head', text.slice(0, lastSlash));
  kit.el(tag, 'span', 'mailbox-messages-tag-tail', text.slice(lastSlash));
}

export default layout;
