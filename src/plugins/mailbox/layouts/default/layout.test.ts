import { describe, expect, it } from 'vitest';
import type { MessageItem, MessagesInput, MessagesKit } from '../layout';
import layout from './layout.js';

// The DOM surface the default messages use. This layer may not import the
// page's shared fake DOM.
class FakeElement {
  className = '';
  children: FakeElement[] = [];
  // What a click on it runs, from the kit's `toggle`, `showAll` or `openRow`.
  click = '';
  title = '';

  constructor(readonly part: string) {}
}

function asFake(element: HTMLElement): FakeElement {
  return element as unknown as FakeElement;
}

// A fake kit part's element, named after the part and its arguments and
// appended to `parent`, as every kit part appends.
function fakePart(
  parent: HTMLElement,
  name: string,
  className = '',
): HTMLElement {
  const node = new FakeElement(name);
  node.className = className;
  asFake(parent).children.push(node);
  return node as unknown as HTMLElement;
}

const fakeKit = {
  el: (parent: HTMLElement, tag: string, className = '', text = '') =>
    fakePart(parent, `${tag}:${text}`, className),
  markdown: (parent: HTMLElement, text: string, className = '') =>
    fakePart(parent, `markdown:${text}`, className),
  tag: (parent: HTMLElement, text: string, tone = 'neutral') =>
    fakePart(parent, `tag:${tone}:${text}`),
  toggle(element: HTMLElement, id: number) {
    asFake(element).click = `toggle ${id}`;
  },
  showAll(element: HTMLElement) {
    asFake(element).click = 'show all';
  },
  openRow(element: HTMLElement, rowId: string) {
    asFake(element).click = `open ${rowId}`;
  },
} as unknown as MessagesKit;

// Every element under `root`, depth first, as `<class> <part>`, then its
// title and click, indented two spaces per level below `root`'s children.
function treeLines(root: FakeElement): string[] {
  const lines: string[] = [];
  const pending = root.children
    .map((node) => ({ node, depth: 0 }))
    .toReversed();
  while (pending.length > 0) {
    const { node, depth } = pending.pop()!;
    const line = `${'  '.repeat(depth)}${node.className} ${node.part}`;
    const title = node.title === '' ? '' : ` [${node.title}]`;
    const click = node.click === '' ? '' : ` (${node.click})`;
    lines.push(`${line.trimEnd()}${title}${click}`);
    pending.push(
      ...node.children
        .map((child) => ({ node: child, depth: depth + 1 }))
        .toReversed(),
    );
  }
  return lines;
}

// Message `id` from `Ann` (row `row-ann`) at 09:05 today, a received note
// taken in and closed, unless `overrides` says otherwise.
function item(id: number, overrides: Partial<MessageItem> = {}): MessageItem {
  return {
    id,
    time: '09:05',
    day: 'Today',
    side: 'left',
    from: 'Ann',
    fromRowId: 'row-ann',
    kind: 'note',
    warn: false,
    dim: false,
    notTakenIn: false,
    subject: `subject ${id}`,
    open: false,
    body: null,
    tags: [],
    reply: null,
    replyBy: 'Me',
    ...overrides,
  };
}

function input(
  items: MessageItem[],
  overrides: Partial<MessagesInput> = {},
): MessagesInput {
  return {
    items,
    earlier: 0,
    firstNotTakenIn: null,
    notTakenIn: 0,
    ...overrides,
  };
}

describe('default mailbox layout', () => {
  // Breaks if the earlier link draws at 0 or loses its click, a day line repeats within a day, the divider lands beside
  // the wrong message, an own send loses its side, the kind leaves the sender's run, a warning kind loses its class, a
  // dim or new message loses its mark, a gone sender gets a click, a bubble loses its toggle, an open bubble loses its
  // body, its tags or a tag's full-text title, a path tag loses its head and tail split at the last `/` (so it would
  // shorten from the end and cut the file name), a tag with no `/` gets split, an open bubble with nothing under its
  // subject draws an empty body, or the reply drops.
  it.each<{ case: string; input: MessagesInput; expected: string[] }>([
    {
      case: 'earlier link, day lines, divider and sides',
      input: input(
        [
          item(1, { day: 'Yesterday' }),
          item(2, {
            side: 'right',
            from: 'Me',
            fromRowId: null,
            kind: 'question',
            warn: true,
          }),
          item(3, { notTakenIn: true, kind: 'blocker', warn: true }),
        ],
        { earlier: 4, firstNotTakenIn: 3, notTakenIn: 1 },
      ),
      expected: [
        'mailbox-messages-earlier div:Show 4 earlier (show all)',
        'mailbox-messages-day div:Yesterday',
        'mailbox-messages-message div:',
        '  mailbox-messages-head div:',
        '    mailbox-messages-who span:',
        '      mailbox-messages-from is-link span:Ann (open row-ann)',
        '      mailbox-messages-kind span:note',
        '    mailbox-messages-time span:09:05',
        '  mailbox-messages-bubble div: (toggle 1)',
        '    mailbox-messages-subject div:subject 1',
        'mailbox-messages-day div:Today',
        'mailbox-messages-message is-own div:',
        '  mailbox-messages-head div:',
        '    mailbox-messages-who span:',
        '      mailbox-messages-from span:Me',
        '      mailbox-messages-kind is-warn span:question',
        '    mailbox-messages-time span:09:05',
        '  mailbox-messages-bubble div: (toggle 2)',
        '    mailbox-messages-subject div:subject 2',
        'mailbox-messages-divider div:',
        '   span:not taken in',
        'mailbox-messages-message is-new div:',
        '  mailbox-messages-head div:',
        '    mailbox-messages-who span:',
        '      mailbox-messages-from is-link span:Ann (open row-ann)',
        '      mailbox-messages-kind is-warn span:blocker',
        '    mailbox-messages-time span:09:05',
        '  mailbox-messages-bubble div: (toggle 3)',
        '    mailbox-messages-subject div:subject 3',
      ],
    },
    {
      case: 'a dim app event, opened, with a reply',
      input: input([
        item(1, {
          from: 'app:managers',
          fromRowId: null,
          kind: 'worker-stopped',
          dim: true,
          open: true,
          body: 'Forms Task stopped.',
          tags: ['file src/plugins/a.ts', 're #4'],
          reply: 'Moves to review next.',
        }),
      ]),
      expected: [
        'mailbox-messages-day div:Today',
        'mailbox-messages-message is-dim div:',
        '  mailbox-messages-head div:',
        '    mailbox-messages-who span:',
        '      mailbox-messages-from span:app:managers',
        '      mailbox-messages-kind span:worker-stopped',
        '    mailbox-messages-time span:09:05',
        '  mailbox-messages-bubble div: (toggle 1)',
        '    mailbox-messages-subject div:subject 1',
        '    mailbox-messages-body div:',
        '      mailbox-messages-markdown markdown:Forms Task stopped.',
        '      mailbox-messages-tags div:',
        '         is-path tag:neutral: [file src/plugins/a.ts]',
        '          mailbox-messages-tag-head span:file src/plugins',
        '          mailbox-messages-tag-tail span:/a.ts',
        '         tag:neutral:re #4 [re #4]',
        '  mailbox-messages-reply div:',
        '    mailbox-messages-reply-label span:Me',
        '    mailbox-messages-reply-text span:Moves to review next.',
      ],
    },
    {
      case: 'opened, nothing under its subject',
      input: input([item(1, { open: true, body: '' })]),
      expected: [
        'mailbox-messages-day div:Today',
        'mailbox-messages-message div:',
        '  mailbox-messages-head div:',
        '    mailbox-messages-who span:',
        '      mailbox-messages-from is-link span:Ann (open row-ann)',
        '      mailbox-messages-kind span:note',
        '    mailbox-messages-time span:09:05',
        '  mailbox-messages-bubble div: (toggle 1)',
        '    mailbox-messages-subject div:subject 1',
      ],
    },
  ])(
    'messages_DrawsEachMessageAndMarker ($case)',
    ({ input: messagesInput, expected }) => {
      const parent = new FakeElement('parent') as unknown as HTMLElement;

      const { element } = layout.messages(parent, messagesInput, fakeKit);

      expect(asFake(element).className).toBe('mailbox-messages');
      expect(treeLines(asFake(element))).toEqual(expected);
    },
  );
});
