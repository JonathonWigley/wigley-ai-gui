import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ActivityInput,
  ChatKit,
  ChatLayout,
  CollapsibleCardOptions,
  CompactionInput,
  ComposerInput,
  ComposerKit,
  EntryInput,
  EntryKind,
  EntryView,
  InjectedRowInput,
  MailRowInput,
  PartView,
  PickerRowKit,
  QueuedMessageInput,
  RestartInput,
  SessionFactsInput,
  SignInKit,
  StatusLineKit,
  StepInput,
  WorkingInput,
  WorkingState,
} from '../layout';
import type {
  KitRowOptions,
  KitStepLineInput,
  KitStepLineOptions,
  KitToolCall,
} from '../../../../shared/page/layout-host/kit';
import layout from './layout.js';

// The main agent's id; this layer may not import the agent contract.
const MAIN_AGENT_ID = 'main';

// The DOM surface the default layout uses. This layer may not import the
// page's shared fake DOM.
class FakeElement {
  tagName: string;
  className = '';
  textContent = '';
  title = '';
  hidden = false;
  src = '';
  alt = '';
  dataset: Record<string, string> = {};
  parentNode: FakeElement | null = null;
  children: FakeElement[] = [];

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  get classList() {
    const names = () => this.className.split(' ').filter((name) => name !== '');
    return {
      toggle: (name: string, force?: boolean) => {
        const isOn = force ?? !names().includes(name);
        const rest = names().filter((held) => held !== name);
        this.className = (isOn ? [...rest, name] : rest).join(' ');
        return isOn;
      },
      contains: (name: string) => names().includes(name),
      add: (name: string) => {
        this.className = [
          ...names().filter((held) => held !== name),
          name,
        ].join(' ');
      },
    };
  }

  append(...nodes: FakeElement[]) {
    for (const node of nodes) {
      node.parentNode = this;
      this.children.push(node);
    }
  }

  insertBefore(node: FakeElement, reference: FakeElement | null) {
    node.remove();
    node.parentNode = this;
    const at =
      reference === null
        ? this.children.length
        : this.children.indexOf(reference);
    this.children.splice(at, 0, node);
    return node;
  }

  replaceChildren(...nodes: FakeElement[]) {
    for (const child of this.children) {
      child.parentNode = null;
    }
    this.children = [];
    this.append(...nodes);
  }

  remove() {
    if (this.parentNode !== null) {
      this.parentNode.children = this.parentNode.children.filter(
        (child) => child !== this,
      );
      this.parentNode = null;
    }
  }
}

function asHtml(element: FakeElement): HTMLElement {
  return element as unknown as HTMLElement;
}

function asFake(element: HTMLElement): FakeElement {
  return element as unknown as FakeElement;
}

// A fake kit part's element: tagged with the part and its argument
// (`markdown:hello`) and appended to `parent`, as every kit part appends.
function part(parent: HTMLElement, tag: string, name: string): HTMLElement {
  const node = new FakeElement(tag);
  node.dataset.part = name;
  asFake(parent).append(node);
  return asHtml(node);
}

// A fake builder's root: a `div.<className>` appended to `parent`.
function classedDiv(parent: HTMLElement, className: string): HTMLElement {
  const node = new FakeElement('div');
  node.className = className;
  asFake(parent).append(node);
  return asHtml(node);
}

// A kit whose parts append tagged fake elements and record each call; each
// collapsible row keeps its options and each expander its summary and body,
// so a test opens it by calling `body()`.
// `markdown` tags a draw with live fences off ` (fences off)` and records
// how many children its parent held when called. `toolRow` and `stepLine`
// append a `div.ui-tool-row` or `div.ui-step-line` and record their input and
// each update.
function fakeKit() {
  const calls = {
    collapsibleRows: [] as CollapsibleCardOptions[],
    expanders: [] as { summary: string; body: () => HTMLElement }[],
    setOpen: [] as boolean[],
    setDotStatus: [] as [string | undefined, string][],
    markdownSiblings: [] as number[],
    toolRows: [] as KitToolCall[],
    toolRowUpdates: [] as KitToolCall[],
    stepLines: [] as [KitStepLineInput, KitStepLineOptions | undefined][],
    stepLineUpdates: [] as KitStepLineInput[],
  };
  const parts: Partial<ChatKit> = {
    markdown(parent, text, _className, options) {
      calls.markdownSiblings.push(asFake(parent).children.length);
      const fencesOff = options?.liveFences === false ? ' (fences off)' : '';
      return part(parent, 'div', `markdown:${text}${fencesOff}`);
    },
    json: (parent, value) =>
      part(parent, 'pre', `json:${JSON.stringify(value)}`),
    collapsibleRow(parent, options) {
      calls.collapsibleRows.push(options);
      return {
        element: part(parent, 'div', `collapsibleRow:${options.summary}`),
        isOpen: () => false,
        setOpen(open) {
          calls.setOpen.push(open);
        },
      };
    },
    tag: (parent, text, tone) => part(parent, 'span', `tag:${text}:${tone}`),
    card: (parent) => part(parent, 'div', 'card:none'),
    edgeCard: (parent, edge) => part(parent, 'div', `card:${edge ?? 'none'}`),
    statusDot: (parent, status) => part(parent, 'span', `dot:${status}`),
    setDotStatus(dot, status) {
      calls.setDotStatus.push([dot.dataset.part, status]);
    },
    sectionHeader: (parent, text) => part(parent, 'h3', `section:${text}`),
    expander(parent, summary, body) {
      calls.expanders.push({ summary, body });
      return part(parent, 'div', `expander:${summary}`);
    },
    permissionActions: (parent) => part(parent, 'div', 'permissionActions'),
    entryParts(parent) {
      part(parent, 'div', 'entryParts');
    },
    images: (parent) => part(parent, 'div', 'images'),
    toolRow(parent, call) {
      calls.toolRows.push(call);
      return {
        element: classedDiv(parent, 'ui-tool-row'),
        update(next) {
          calls.toolRowUpdates.push(next);
        },
        isOpen: () => false,
        setOpen: () => undefined,
      };
    },
    stepLine(parent, input, options) {
      calls.stepLines.push([input, options]);
      return {
        element: classedDiv(parent, 'ui-step-line'),
        update(next) {
          calls.stepLineUpdates.push(next);
        },
        isOpen: () => false,
        setOpen: () => undefined,
      };
    },
    duration: (ms) => `${Math.floor(ms / 1000)}s`,
    tokens: (count) => `${Math.round(count / 1000)}k`,
    // The kit's step count, which this layer may not import.
    stepCount: (count) => (count === 1 ? '1 step' : `${count} steps`),
    // The kit's tool counts, in order of first use; the most-used-first order
    // is tested where it lives, in step-line.test.ts.
    toolCounts: (names) =>
      [...new Set(names)].map((name) => [
        name,
        names.filter((other) => other === name).length,
      ]),
  };
  return { kit: parts as ChatKit, calls };
}

type AnyBuilder = (
  parent: HTMLElement,
  input: EntryInput<EntryKind>,
  kit: ChatKit,
) => EntryView;

// Draws `input` with its kind's default builder into a fresh parent, and
// checks the element it returned is the parent's one child.
function draw<K extends EntryKind>(
  input: EntryInput<K>,
  kit: ChatKit,
): EntryView<K> {
  const parent = new FakeElement('li');
  // `EntryInput<K>` is conditional over the harness kinds, so its `kind` reads
  // wider than `K`.
  const builder = layout.entries[input.kind as EntryKind] as AnyBuilder;
  const view = builder(asHtml(parent), input, kit);
  expect(parent.children).toEqual([asFake(view.element)]);
  return view as EntryView<K>;
}

// The element as its kit part, or as its classes and text when the layout made it.
function describeElement(element: FakeElement): string {
  return (
    element.dataset.part ??
    `${element.tagName.toLowerCase()}.${element.className}:${element.textContent}`
  );
}

function describeChildren(element: FakeElement): string[] {
  return element.children.map(describeElement);
}

beforeEach(() => {
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const AGENT_MAIL: MailRowInput = {
  id: 7,
  from: 'Worker b',
  to: null,
  kind: 'result',
  subject: 'tests pass',
  body: 'tests pass\nall 40 green',
  copy: false,
  event: false,
};
const COPY_MAIL: MailRowInput = {
  ...AGENT_MAIL,
  id: 8,
  kind: 'note',
  to: 'Planner, Docs audit',
  copy: true,
};
const EVENT_MAIL: MailRowInput = {
  id: 9,
  from: 'app:managers',
  to: null,
  kind: 'worker-stopped',
  subject: 'Worker b stopped',
  body: 'Worker b stopped',
  copy: false,
  event: true,
};
const APP_NOTE: InjectedRowInput = {
  from: 'app:chat',
  kind: 'note',
  subject: 'Pins changed',
  body: 'Pins changed\nscope',
  event: true,
};
const APP_BRIEF: InjectedRowInput = {
  from: 'app:backlog',
  kind: 'brief',
  subject: 'Start the chunk',
  body: 'Start the chunk\nof two items',
  event: true,
};
const SESSION_BRIEF: InjectedRowInput = {
  from: 'Planner',
  kind: 'brief',
  subject: 'Fix the parser',
  body: 'Fix the parser\nand its tests',
  event: false,
};

describe('default chat layout', () => {
  it('user_cardHoldsMarkdown_updateReplacesIt', () => {
    const { kit } = fakeKit();
    const entry = {
      kind: 'user' as const,
      id: 'u1',
      mail: [],
      injected: [],
      text: 'hello',
      images: [] as { mediaType: string; data: string }[],
      delivery: null,
      isLatestDelivery: false,
      raw: [] as unknown[],
    };

    const view = draw(entry, kit);
    const root = asFake(view.element);
    const turn = root.children[0];
    expect(describeChildren(turn)).toEqual(['markdown:hello (fences off)']);

    view.update?.({ ...entry, text: 'hello there' });
    expect(asFake(view.element)).toBe(root);
    expect(root.children).toEqual([turn]);
    expect(describeChildren(turn)).toEqual([
      'markdown:hello there (fences off)',
    ]);
  });

  // Breaks if a message loses its row, a row starts open or draws its body
  // before it opens, the Tag names the wrong sender, or an agent's row dims.
  it('user_MailRows_OneCollapsedRowEachAboveTheText', () => {
    const { kit, calls } = fakeKit();
    const view = draw(
      {
        kind: 'user' as const,
        id: 'u3',
        mail: [AGENT_MAIL, COPY_MAIL, EVENT_MAIL],
        injected: [],
        text: 'go',
        images: [],
        delivery: null,
        isLatestDelivery: false,
        raw: [],
      },
      kit,
    );
    const turn = asFake(view.element).children[0];
    const rows = turn.children.slice(0, 3);
    const bodiesBeforeOpen = calls.markdownSiblings.length;
    const body = asFake(calls.collapsibleRows[0].body());

    expect({
      children: describeChildren(turn),
      opens: calls.collapsibleRows.map(({ open }) => open ?? false),
      tags: calls.collapsibleRows.map(({ leading }) =>
        leading === null || leading === undefined
          ? []
          : describeChildren(asFake(leading)),
      ),
      dimmed: rows.map((row) => row.classList.contains('chat-mail-row--event')),
      bodiesBeforeOpen,
      body: describeChildren(body),
    }).toEqual({
      children: [
        'collapsibleRow:result · tests pass',
        'collapsibleRow:note · tests pass',
        'collapsibleRow:worker-stopped · Worker b stopped',
        'markdown:go (fences off)',
      ],
      opens: [false, false, false],
      tags: [
        ['tag:from Worker b:neutral'],
        ['tag:copy from Worker b to Planner, Docs audit:neutral'],
        ['tag:from app:managers:neutral'],
      ],
      dimmed: [false, false, true],
      bodiesBeforeOpen: 1,
      body: ['markdown:tests pass\nall 40 green (fences off)'],
    });
    expect(rows.map((row) => row.title)).toEqual([
      '#7 · sent by the agent in session "Worker b", not typed by the user',
      '#8 · sent by the agent in session "Worker b", not typed by the user',
      '#9 · sent by the app (managers)',
    ]);
  });

  it('user_InjectedRows_NotesThenMailThenTheBrief', () => {
    const { kit } = fakeKit();
    const view = draw(
      {
        kind: 'user' as const,
        id: 'u6',
        mail: [AGENT_MAIL],
        injected: [SESSION_BRIEF, APP_NOTE],
        text: 'go',
        images: [],
        delivery: null,
        isLatestDelivery: false,
        raw: [],
      },
      kit,
    );

    expect(describeChildren(asFake(view.element).children[0])).toEqual([
      'collapsibleRow:note · Pins changed',
      'collapsibleRow:result · tests pass',
      'collapsibleRow:brief · Fix the parser',
      'markdown:go (fences off)',
    ]);
  });

  it.each([
    {
      row: APP_NOTE,
      summary: 'note · Pins changed',
      tag: 'tag:from the app:neutral',
      title: 'sent by the app (chat), not typed by the user',
      dimmed: true,
    },
    {
      row: APP_BRIEF,
      summary: 'brief · Start the chunk',
      tag: 'tag:from the app:neutral',
      title: 'sent by the app (backlog), not typed by the user',
      dimmed: true,
    },
    {
      row: SESSION_BRIEF,
      summary: 'brief · Fix the parser',
      tag: 'tag:from Planner:neutral',
      title: 'sent by the agent in session "Planner", not typed by the user',
      dimmed: false,
    },
  ])(
    'user_InjectedRow_NamesItsWriter ($row.kind from $row.from)',
    ({ row, summary, tag, title, dimmed }) => {
      const { kit, calls } = fakeKit();
      const view = draw(
        {
          kind: 'user' as const,
          id: 'u7',
          mail: [],
          injected: [row],
          text: '',
          images: [],
          delivery: null,
          isLatestDelivery: false,
          raw: [],
        },
        kit,
      );
      const drawn = asFake(view.element).children[0].children[0];
      const [{ leading }] = calls.collapsibleRows;

      expect({
        tags: leading ? describeChildren(asFake(leading)) : [],
        summary: calls.collapsibleRows[0].summary,
        title: drawn.title,
        dimmed: drawn.classList.contains('chat-mail-row--event'),
        body: describeChildren(asFake(calls.collapsibleRows[0].body())),
      }).toEqual({
        tags: [tag],
        summary,
        title,
        dimmed,
        body: [`markdown:${row.body} (fences off)`],
      });
    },
  );

  it.each([
    {
      case: 'mail',
      mail: [AGENT_MAIL],
      injected: [],
      row: 'collapsibleRow:result · tests pass',
    },
    {
      case: 'a brief',
      mail: [],
      injected: [SESSION_BRIEF],
      row: 'collapsibleRow:brief · Fix the parser',
    },
  ])('user_RowsOnly_DrawsNoText ($case)', ({ mail, injected, row }) => {
    const { kit } = fakeKit();
    const view = draw(
      {
        kind: 'user' as const,
        id: 'u5',
        mail,
        injected,
        text: '',
        images: [],
        delivery: null,
        isLatestDelivery: false,
        raw: [],
      },
      kit,
    );

    expect(describeChildren(asFake(view.element).children[0])).toEqual([row]);
  });

  it.each([
    {
      changed: 'mail',
      next: { mail: [{ ...AGENT_MAIL }] },
      row: 'collapsibleRow:result · tests pass',
    },
    {
      changed: 'injected rows',
      next: { injected: [{ ...APP_NOTE }] },
      row: 'collapsibleRow:note · Pins changed',
    },
  ])('user_UpdateWithOtherRows_RedrawsTheTurn ($changed)', ({ next, row }) => {
    const { kit } = fakeKit();
    const entry = {
      kind: 'user' as const,
      id: 'u4',
      mail: [] as MailRowInput[],
      injected: [] as InjectedRowInput[],
      text: 'go',
      images: [] as { mediaType: string; data: string }[],
      delivery: null,
      isLatestDelivery: false,
      raw: [] as unknown[],
    };
    const view = draw(entry, kit);
    const turn = asFake(view.element).children[0];

    view.update?.({ ...entry, ...next });

    expect(describeChildren(turn)).toEqual([row, 'markdown:go (fences off)']);
  });

  const userWithImage = {
    kind: 'user' as const,
    id: 'u2',
    mail: [],
    injected: [],
    text: 'look',
    images: [{ mediaType: 'image/png', data: 'cG5n' }],
    delivery: null,
    isLatestDelivery: false,
    raw: [] as unknown[],
  };

  it.each([
    { case: 'an image removed', images: [], refills: true },
    {
      case: 'an image with other data',
      images: [{ mediaType: 'image/png', data: 'b3RoZXI=' }],
      refills: true,
    },
    {
      case: 'an image with another type',
      images: [{ mediaType: 'image/webp', data: 'cG5n' }],
      refills: true,
    },
    {
      case: 'equal images in a new array',
      images: [{ mediaType: 'image/png', data: 'cG5n' }],
      refills: false,
    },
  ])(
    'user_updateRefillsTheCardOnlyWhenItsImagesDiffer ($case)',
    ({ images, refills }) => {
      const { kit } = fakeKit();
      const view = draw(userWithImage, kit);
      const turn = asFake(view.element).children[0];
      const firstFill = turn.children[0];

      view.update?.({ ...userWithImage, images });

      expect(turn.children[0] !== firstFill).toBe(refills);
    },
  );

  it.each([
    {
      images: [{ mediaType: 'image/png', data: 'cG5n' }],
      children: ['markdown:look (fences off)', 'images'],
    },
    { images: [], children: ['markdown:look (fences off)'] },
  ])(
    'user entry with $images.length images holds $children',
    ({ images, children }) => {
      const { kit } = fakeKit();

      const view = draw({ ...userWithImage, images }, kit);
      const turn = asFake(view.element).children[0];

      expect(describeChildren(turn)).toEqual(children);
    },
  );

  it.each([
    {
      delivery: 'sent',
      isLatestDelivery: false,
      label: 'div.chat-user-delivery:Sent',
    },
    {
      delivery: 'received',
      isLatestDelivery: true,
      label: 'div.chat-user-delivery:Received',
    },
    { delivery: 'received', isLatestDelivery: false, label: null },
    {
      delivery: 'notReceived',
      isLatestDelivery: false,
      label: 'div.chat-user-delivery is-not-received:Not received',
    },
    { delivery: null, isLatestDelivery: false, label: null },
  ] as const)(
    'userDelivery_LabelFollowsCardAndUpdateReplacesIt ($delivery, latest $isLatestDelivery)',
    ({ delivery, isLatestDelivery, label }) => {
      const { kit } = fakeKit();
      const labelled = label === null ? [] : [label];
      const entry = {
        ...userWithImage,
        images: [],
        delivery,
        isLatestDelivery,
      };

      const view = draw(entry, kit);
      const drawnChildren = describeChildren(asFake(view.element));
      const turn = asFake(view.element).children[0];
      const fill = turn.children[0];
      view.update?.({ ...entry, delivery: 'sent' });
      const sentChildren = describeChildren(asFake(view.element));
      view.update?.(entry);

      expect(turn.children[0]).toBe(fill);
      expect(drawnChildren).toEqual(['card:none', ...labelled]);
      expect(sentChildren).toEqual([
        'card:none',
        'div.chat-user-delivery:Sent',
      ]);
      expect(describeChildren(asFake(view.element))).toEqual([
        'card:none',
        ...labelled,
      ]);
    },
  );

  it('assistant_update_UpdatesInPlace', () => {
    const { kit, calls } = fakeKit();
    const entry = {
      kind: 'assistant' as const,
      id: 'a1',
      text: 'Hi',
      streaming: true,
      raw: [] as unknown[],
    };

    const view = draw(entry, kit);
    const root = asFake(view.element);

    view.update?.({ ...entry, text: 'Hi there', streaming: false });
    expect(asFake(view.element)).toBe(root);
    expect(calls.markdownSiblings.at(-1)).toBe(1);
    expect(describeChildren(root)).toEqual(['markdown:Hi there']);
  });

  it('thinking_rowBodyRefilledInPlace', () => {
    const { kit, calls } = fakeKit();
    const entry = {
      kind: 'thinking' as const,
      id: 't1',
      text: 'step 1',
      streaming: true,
      durationMs: null,
      raw: [] as unknown[],
    };

    const view = draw(entry, kit);
    expect(calls.collapsibleRows.map((row) => row.summary)).toEqual([
      'Thinking',
    ]);
    const body = asFake(calls.collapsibleRows[0].body());
    expect(describeChildren(body)).toEqual(['markdown:step 1']);

    view.update?.({ ...entry, text: 'step 1 step 2' });
    expect(calls.markdownSiblings.at(-1)).toBe(1);
    expect(asFake(calls.collapsibleRows[0].body())).toBe(body);
    expect(describeChildren(body)).toEqual(['markdown:step 1 step 2']);
    expect(calls.collapsibleRows).toHaveLength(1);
  });

  const toolEntry = {
    kind: 'tool' as const,
    id: 'tool1',
    agentId: MAIN_AGENT_ID,
    toolUseId: 'toolu_1',
    name: 'Bash',
    input: { command: 'ls -la' } as unknown,
    summary: 'ls -la',
    result: null as { text: string; isError: boolean } | null,
    durationMs: null as number | null,
    raw: [] as unknown[],
  };
  const thinkingEntry = {
    kind: 'thinking' as const,
    id: 'k1',
    text: 'step',
    streaming: false,
    durationMs: null as number | null,
    raw: [] as unknown[],
  };

  // The fake kit's `duration` is whole seconds; the kit owns the real format.
  it.each([
    { case: 'null', drawn: null, next: null, text: '', hidden: true },
    { case: '4200', drawn: 4200, next: 4200, text: '· 4s', hidden: false },
    {
      case: 'null then update 65000',
      drawn: null,
      next: 65000,
      text: '· 65s',
      hidden: false,
    },
  ])(
    'thinking duration: the trailing time shows and updates ($case)',
    ({ drawn, next, text, hidden }) => {
      const { kit, calls } = fakeKit();
      const view = draw<'thinking'>(
        { ...thinkingEntry, durationMs: drawn },
        kit,
      );
      const time = asFake(calls.collapsibleRows[0].trailing as HTMLElement);
      expect(time.className).toBe('chat-step-time');
      if (drawn === null) {
        expect([time.textContent, time.hidden]).toEqual(['', true]);
      }

      view.update?.({ ...thinkingEntry, durationMs: next });

      expect([time.textContent, time.hidden]).toEqual([text, hidden]);
    },
  );

  const runningCall: KitToolCall = {
    name: 'Bash',
    summary: 'ls -la',
    status: 'running',
    durationMs: null,
    input: { command: 'ls -la' },
    result: null,
  };

  it.each([
    {
      case: 'running',
      result: null,
      mapped: { ...runningCall, durationMs: 4200 },
    },
    {
      case: 'succeeded',
      result: { text: 'total 0', isError: false },
      mapped: {
        ...runningCall,
        status: 'success',
        durationMs: 4200,
        result: 'total 0',
      },
    },
    {
      case: 'failed',
      result: { text: 'denied', isError: true },
      mapped: {
        ...runningCall,
        status: 'error',
        durationMs: 4200,
        result: 'denied',
      },
    },
  ] satisfies {
    case: string;
    result: { text: string; isError: boolean } | null;
    mapped: KitToolCall;
  }[])('tool_Entry_DrawsTheKitsToolRow ($case)', ({ result, mapped }) => {
    const { kit, calls } = fakeKit();

    const view = draw(toolEntry, kit);
    view.update?.({ ...toolEntry, result, durationMs: 4200 });

    expect(describeChildren(asFake(view.element))).toEqual([
      'div.ui-tool-row:',
    ]);
    expect(calls.toolRows).toEqual([runningCall]);
    expect(calls.toolRowUpdates).toEqual([mapped]);
  });

  it('toolMapping_EveryEntry_IsNeverFlat', () => {
    const { kit, calls } = fakeKit();

    for (const result of [
      null,
      { text: '', isError: false },
      { text: '', isError: true },
    ]) {
      draw({ ...toolEntry, result }, kit);
    }

    expect(
      calls.toolRows.map(
        (call) => call.status === 'running' || call.result !== null,
      ),
    ).toEqual([true, true, true]);
  });

  const permissionEntry = {
    kind: 'permission' as const,
    id: 'p1',
    toolName: 'Bash',
    summary: 'rm x',
    input: { command: 'rm x' } as unknown,
    answer: null as { allowed: boolean; reason: string | null } | null,
    raw: [] as unknown[],
  };

  it.each([
    {
      case: 'a target line',
      summary: 'rm x',
      head: [
        'span.chat-permission-tool:Bash',
        'span.chat-permission-target:rm x',
      ],
    },
    {
      case: 'no target line',
      summary: '',
      head: ['span.chat-permission-tool:Bash'],
    },
  ])('permission_draws: $case', ({ summary, head }) => {
    const { kit } = fakeKit();

    const view = draw({ ...permissionEntry, summary }, kit);

    const card = asFake(view.element).children[0];
    expect(
      card.children.map(
        (child) =>
          child.dataset.part ??
          `${child.tagName.toLowerCase()}.${child.className}`,
      ),
    ).toEqual([
      'entryParts',
      'div.chat-permission-head',
      'expander:Full call',
      'permissionActions',
    ]);
    expect(describeChildren(card.children[1])).toEqual(head);
    expect(view.update).toBeUndefined();
  });

  it('permission_fullCallBody_holdsTheInputJson_sameElementEachOpen', () => {
    const { kit, calls } = fakeKit();
    draw(permissionEntry, kit);
    const [fullCall] = calls.expanders;

    const first = asFake(fullCall.body());
    const second = asFake(fullCall.body());

    expect(second).toBe(first);
    expect(first.className).toBe('chat-permission-call');
    expect(describeChildren(first)).toEqual([
      `json:${JSON.stringify({ command: 'rm x' })}`,
    ]);
  });

  it('permission_answeredPlainCard', () => {
    const { kit } = fakeKit();

    const view = draw(
      { ...permissionEntry, answer: { allowed: true, reason: null } },
      kit,
    );
    expect(describeChildren(asFake(view.element))).toEqual(['card:none']);
  });

  it.each([
    {
      stopReason: 'end_turn',
      durationMs: 4210,
      stepCount: 31,
      line: 'Turn ended · 4s · 31 steps',
    },
    {
      stopReason: 'success',
      durationMs: 9000,
      stepCount: 1,
      line: 'Turn ended · 9s · 1 step',
    },
    {
      stopReason: 'max_tokens',
      durationMs: null,
      stepCount: 2,
      line: 'max_tokens · 2 steps',
    },
    {
      stopReason: 'end_turn',
      durationMs: null,
      stepCount: 0,
      line: 'Turn ended',
    },
  ])(
    'result_lineFormats ($line)',
    ({ stopReason, durationMs, stepCount, line }) => {
      const { kit } = fakeKit();
      const entry = {
        kind: 'result' as const,
        id: 'r1',
        stopReason,
        costUsd: null,
        durationMs,
        stepCount,
        raw: [] as unknown[],
      };

      const view = draw(entry, kit);
      expect(asFake(view.element).textContent).toBe(line);
    },
  );

  it('raw_rowShowsTheEvents', () => {
    const { kit, calls } = fakeKit();
    const raw: unknown[] = [{ type: 'x' }];

    draw({ kind: 'raw', id: 'x1', raw }, kit);
    expect(calls.collapsibleRows[0].summary).toBe('Raw event');
    const body = asFake(calls.collapsibleRows[0].body());
    expect(describeChildren(body)).toEqual([
      `json:${JSON.stringify([{ type: 'x' }])}`,
    ]);
  });

  it.each([
    {
      trigger: 'app',
      beforeTokens: 182000,
      afterTokens: 24000,
      durationMs: 9000,
      line: 'Compacted 182k → 24k · auto · 9s',
    },
    {
      trigger: 'manual',
      beforeTokens: 182000,
      afterTokens: null,
      durationMs: 9000,
      line: 'Compacted 182k · manual · 9s',
    },
    {
      trigger: 'harness',
      beforeTokens: 182000,
      afterTokens: 24000,
      durationMs: null,
      line: 'Compacted 182k → 24k · autocompact',
    },
    {
      trigger: 'app',
      beforeTokens: null,
      afterTokens: null,
      durationMs: null,
      line: 'Compacted · auto',
    },
  ] satisfies (CompactionFields & { line: string })[])(
    'compaction_lineFormats ($line)',
    ({ line, ...fields }) => {
      const view = draw(compactionEntry(fields), fakeKit().kit);

      expect(asFake(view.element).className).toBe('chat-entry chat-compaction');
      expect(asFake(view.element).textContent).toBe(line);
    },
  );

  it('compaction_update_FillsTheAfterSizeInPlace', () => {
    const fields: CompactionFields = {
      trigger: 'app',
      beforeTokens: 182000,
      afterTokens: null,
      durationMs: 9000,
    };
    const view = draw(compactionEntry(fields), fakeKit().kit);
    const divider = view.element;

    view.update?.(compactionEntry({ ...fields, afterTokens: 24000 }));

    expect(view.element).toBe(divider);
    expect(asFake(divider).textContent).toBe(
      'Compacted 182k → 24k · auto · 9s',
    );
  });

  it.each([
    {
      beforeTokens: 202_000,
      afterTokens: 29_000,
      line: 'Restarted 202k → 29k · auto · 9s',
    },
    {
      beforeTokens: null,
      afterTokens: 29_000,
      line: 'Restarted → 29k · auto · 9s',
    },
    {
      beforeTokens: 202_000,
      afterTokens: null,
      line: 'Restarted 202k · auto · 9s',
    },
    {
      beforeTokens: null,
      afterTokens: null,
      line: 'Restarted · auto · 9s',
    },
  ])('restart_lineFormats ($line)', ({ line, ...sizes }) => {
    const { kit, calls } = fakeKit();

    const view = draw(
      { ...restartEntry(() => Promise.resolve(null)), ...sizes },
      kit,
    );

    expect(asFake(view.element).className).toBe('chat-entry chat-restart');
    expect(calls.collapsibleRows.map((row) => row.summary)).toEqual([line]);
  });

  it.each<{
    given: string;
    read(): Promise<string | null>;
    first: string;
    second: string;
    reads: number;
  }>([
    {
      given: 'a text',
      read: () => Promise.resolve('**Note**'),
      first: 'markdown:**Note** (fences off)',
      second: 'markdown:**Note** (fences off)',
      reads: 1,
    },
    {
      given: 'a text no longer kept',
      read: () => Promise.resolve(null),
      first: 'div.chat-restart-missing:The carried text is no longer kept',
      second: 'markdown:read again (fences off)',
      reads: 2,
    },
    {
      given: 'a failed read',
      read: () => Promise.reject(new Error('refused')),
      first: 'div.chat-restart-missing:The carried text could not be read',
      second: 'markdown:read again (fences off)',
      reads: 2,
    },
  ])(
    'restart_body_FillsOnceRead given $given',
    async ({ read, first, second, reads }) => {
      const { kit, calls } = fakeKit();
      const text = vi
        .fn<RestartInput['text']>(() => Promise.resolve('read again'))
        .mockImplementationOnce(read);
      draw(restartEntry(text), kit);
      const [row] = calls.collapsibleRows;
      expect(text).not.toHaveBeenCalled();

      const opened = asFake(row.body());
      expect(describeChildren(opened)).toEqual([]);
      await settle();
      const firstDrawn = describeChildren(opened);
      const reopened = asFake(row.body());
      await settle();

      expect(firstDrawn).toEqual([first]);
      expect(describeChildren(reopened)).toEqual([second]);
      expect(text).toHaveBeenCalledTimes(reads);
    },
  );
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function restartEntry(text: RestartInput['text']): RestartInput {
  return {
    kind: 'restart',
    id: 'r1',
    at: 1000,
    beforeTokens: 202_000,
    afterTokens: 29_000,
    reason: 'auto',
    durationMs: 9000,
    raw: [],
    text,
  };
}

type CompactionFields = Pick<
  CompactionInput,
  'trigger' | 'beforeTokens' | 'afterTokens' | 'durationMs'
>;

function compactionEntry(fields: CompactionFields): CompactionInput {
  return { kind: 'compaction', id: 'c1', at: 1000, raw: [], ...fields };
}

// A tool step named `name`, its result failed when `isError`; null leaves it
// running.
function toolStep(
  name: string,
  summary: string,
  isError: boolean | null = false,
): StepInput {
  return {
    kind: 'tool',
    id: `${name}-${summary}`,
    agentId: MAIN_AGENT_ID,
    toolUseId: `toolu-${name}-${summary}`,
    name,
    input: {},
    summary,
    result: isError === null ? null : { text: '', isError },
    raw: [],
  };
}

function thinkingStep(id: string): StepInput {
  return { kind: 'thinking', id, text: '', streaming: false, raw: [] };
}

// A finished, closed run of `steps` from 0 to `endedAt`.
function finishedRun(steps: StepInput[], endedAt: number): ActivityInput {
  return {
    steps,
    current: steps[steps.length - 1],
    live: false,
    open: false,
    startedAt: 0,
    endedAt,
    now: endedAt,
  };
}

// A live run of `steps`, started at 0, drawn at `now`.
function liveRun(
  steps: StepInput[],
  open: boolean,
  now: number,
): ActivityInput {
  return {
    steps,
    current: steps[steps.length - 1],
    live: true,
    open,
    startedAt: 0,
    endedAt: null,
    now,
  };
}

const sevenSteps = [
  toolStep('Read', 'a.ts'),
  toolStep('Read', 'b.ts'),
  thinkingStep('t1'),
  toolStep('Grep', 'todo', true),
  toolStep('Edit', 'a.ts'),
  { kind: 'raw', id: 'x1', raw: [] } as StepInput,
  toolStep('Bash', 'npm test', null),
];
// `sevenSteps` as the step line counts them.
const sevenKitSteps = [
  { name: 'Read', status: 'success' },
  { name: 'Read', status: 'success' },
  { name: null, status: 'success' },
  { name: 'Grep', status: 'error' },
  { name: 'Edit', status: 'success' },
  { name: null, status: 'success' },
  { name: 'Bash', status: 'running' },
] as const;

// Draws the activity part with a fresh fake kit, and checks the element it
// returned is the parent's one child.
function drawActivity(input: ActivityInput) {
  const { kit, calls } = fakeKit();
  const parent = new FakeElement('div');
  const view = layout.activity(asHtml(parent), input, kit);
  expect(parent.children).toEqual([asFake(view.element)]);
  return { view, calls };
}

describe('default chat layout activity', () => {
  beforeEach(() => {
    vi.stubGlobal('document', {
      createElement: (tag: string) => new FakeElement(tag),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const readStep = toolStep('Read', 'a.ts');

  // The step line counts and times; these rows pin the input the part maps
  // for it.
  it.each<{
    case: string;
    input: ActivityInput;
    root: string;
    mapped: KitStepLineInput;
  }>([
    {
      case: 'steps mapped',
      input: finishedRun(sevenSteps, 12000),
      root: 'chat-activity',
      mapped: { steps: sevenKitSteps, durationMs: 12000 },
    },
    {
      case: 'time from endedAt',
      input: { ...finishedRun([readStep], 42000), startedAt: 1000, now: 50000 },
      root: 'chat-activity',
      mapped: {
        steps: [{ name: 'Read', status: 'success' }],
        durationMs: 41000,
      },
    },
    {
      case: 'time from now while live',
      input: { ...liveRun(sevenSteps, true, 13000), startedAt: 1000 },
      root: 'chat-activity is-live',
      mapped: { steps: sevenKitSteps, durationMs: 12000 },
    },
    {
      case: 'no time with no startedAt',
      input: { ...liveRun(sevenSteps, false, 3000), startedAt: null },
      root: 'chat-activity is-live',
      mapped: { steps: sevenKitSteps, durationMs: null },
    },
  ])('activity_Default_MapsTheStepLine ($case)', ({ input, root, mapped }) => {
    const { view, calls } = drawActivity(input);

    expect(asFake(view.element).className).toBe(root);
    expect(calls.stepLines).toEqual([[mapped, undefined]]);
  });

  it('activity_UpdateAfterFinish_KeepsOneStepLineAndDropsIsLive', () => {
    const { view, calls } = drawActivity(liveRun(sevenSteps, false, 12000));
    const root = view.element;

    view.update?.(finishedRun(sevenSteps, 20000));

    expect(view.element).toBe(root);
    expect(asFake(root).className).toBe('chat-activity');
    expect(describeChildren(asFake(root))).toEqual(['div.ui-step-line:']);
    expect(calls.stepLines).toHaveLength(1);
    expect(calls.stepLineUpdates).toEqual([
      { steps: sevenKitSteps, durationMs: 20000 },
    ]);
  });
});

// A turn of `steps` in `state`, started at `startedAt`, drawn at `now`.
function workingTurn(
  state: WorkingState,
  steps: StepInput[],
  now: number,
  startedAt = 0,
): WorkingInput {
  return { state, steps, startedAt, now, compaction: null };
}

// A finished turn of `steps` from `startedAt` to `endedAt`.
function doneTurn(
  stopReason: string,
  steps: StepInput[],
  startedAt: number,
  endedAt: number,
  costUsd: number | null,
): WorkingInput {
  return { state: 'done', steps, startedAt, endedAt, stopReason, costUsd };
}

function drawWorking(input: WorkingInput): PartView<WorkingInput> {
  const parent = new FakeElement('div');
  const view = layout.working(asHtml(parent), input, fakeKit().kit);
  expect(parent.children).toEqual([asFake(view.element)]);
  return view;
}

// The part's root classes, then the header as its pieces, then each box line
// as its classes and text, then the count chips as each name and count.
function workingLines(view: PartView<WorkingInput>): string[] {
  const block = asFake(view.element);
  return [
    block.className,
    ...block.children.flatMap((child) => {
      if (child.className === 'chat-working-head') {
        return [describeChildren(child).join(' ')];
      }
      if (child.className === 'chat-working-counts') {
        const chips = child.children.map((chip) =>
          chip.children.map((piece) => piece.textContent).join(' '),
        );
        return [`counts:${chips.join(' ')}`];
      }
      return child.className === 'chat-working-box'
        ? describeChildren(child)
        : [describeElement(child)];
    }),
  ];
}

// A Read whose summary the adapter cut at 80 characters.
const chatKitRead: StepInput = {
  kind: 'tool',
  id: 'read-chat-kit',
  agentId: MAIN_AGENT_ID,
  toolUseId: 'toolu-read-chat-kit',
  name: 'Read',
  input: { file_path: '/a/b/chat-kit.ts' },
  summary: `/a/b/${'x'.repeat(74)}…`,
  result: { text: '', isError: false },
  raw: [],
};

describe('default chat layout working', () => {
  beforeEach(() => {
    vi.stubGlobal('document', {
      createElement: (tag: string) => new FakeElement(tag),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    {
      name: 'NoStep',
      input: workingTurn('thinking', [], 0),
      lines: [
        'chat-working',
        'span.chat-working-time:0:00 span.chat-working-state:Thinking…',
      ],
    },
    {
      name: 'NineSteps',
      input: workingTurn(
        'working',
        [
          toolStep('Read', 'a.ts'),
          thinkingStep('t1'),
          toolStep('Read', 'b.ts'),
          toolStep('Bash', 'ls'),
          toolStep('Edit', 'a.ts'),
          thinkingStep('t2'),
          toolStep('Read', 'c.ts'),
          toolStep('Grep', 'todo', true),
          toolStep('Bash', 'npm test', null),
        ],
        65000,
      ),
      lines: [
        'chat-working',
        'span.chat-working-time:1:05 span.chat-working-state:Working…',
        'div.chat-working-action:Read c.ts',
        'div.chat-working-action is-failed:Grep todo',
        'div.chat-working-action is-current:Bash npm test',
        'counts:Read 3 Bash 2 Edit 1 Grep 1',
      ],
    },
    {
      name: 'FilePathOverAnHour',
      input: workingTurn('waiting', [chatKitRead], 3725000),
      lines: [
        'chat-working',
        'span.chat-working-time:1:02:05 span.chat-working-state:Waiting…',
        'div.chat-working-action is-current:Read chat-kit.ts',
        'counts:Read 1',
      ],
    },
    {
      name: 'SummaryTarget',
      input: workingTurn('writing', [toolStep('Bash', 'npm test')], 59000),
      lines: [
        'chat-working',
        'span.chat-working-time:0:59 span.chat-working-state:Writing…',
        'div.chat-working-action is-current:Bash npm test',
        'counts:Bash 1',
      ],
    },
    {
      name: 'NowBeforeStart',
      input: workingTurn('thinking', [], 4000, 5000),
      lines: [
        'chat-working',
        'span.chat-working-time:0:00 span.chat-working-state:Thinking…',
      ],
    },
    {
      name: 'DoneWithCost',
      input: doneTurn(
        'end_turn',
        [
          toolStep('Bash', 'ls'),
          toolStep('Bash', 'npm test'),
          toolStep('Read', 'a.ts'),
        ],
        0,
        65000,
        0.574,
      ),
      lines: [
        'chat-working is-done',
        'div.chat-working-done:Done · 65s · $0.57',
        'counts:Bash 2 Read 1',
      ],
    },
    {
      name: 'DoneNoCostOtherReason',
      input: doneTurn('max_tokens', [toolStep('Read', 'a.ts')], 0, 4000, null),
      lines: [
        'chat-working is-done',
        'div.chat-working-done:max_tokens · 4s',
        'counts:Read 1',
      ],
    },
    {
      name: 'DoneSuccess',
      input: doneTurn('success', [toolStep('Bash', 'ls')], 0, 1000, null),
      lines: [
        'chat-working is-done',
        'div.chat-working-done:Done · 1s',
        'counts:Bash 1',
      ],
    },
    {
      name: 'DoneNoTools',
      input: doneTurn('end_turn', [thinkingStep('t1')], 0, 2000, 0.1),
      lines: [
        'chat-working is-done',
        'div.chat-working-done:Done · 2s · $0.10',
      ],
    },
    {
      name: 'CompactingWithATool',
      input: {
        state: 'compacting',
        steps: [toolStep('Read', 'a.ts')],
        startedAt: 0,
        now: 6000,
        compaction: 'auto · cache cold · 182k',
      } satisfies WorkingInput,
      lines: [
        'chat-working',
        'span.chat-working-time:0:06 span.chat-working-state:Compacting… span.chat-working-trigger:auto · cache cold · 182k',
        'div.chat-working-bar:',
      ],
    },
    {
      name: 'CompactingManual',
      input: {
        state: 'compacting',
        steps: [],
        startedAt: 0,
        now: 6000,
        compaction: '/compact',
      } satisfies WorkingInput,
      lines: [
        'chat-working',
        'span.chat-working-time:0:06 span.chat-working-state:Compacting… span.chat-working-trigger:/compact',
        'div.chat-working-bar:',
      ],
    },
    {
      name: 'Restarting',
      input: {
        state: 'restarting',
        steps: [toolStep('Read', 'a.ts')],
        startedAt: 0,
        now: 6000,
        compaction: 'auto',
      } satisfies WorkingInput,
      lines: [
        'chat-working',
        'span.chat-working-time:0:06 span.chat-working-state:Restarting… span.chat-working-trigger:auto',
        'div.chat-working-bar:',
      ],
    },
  ])('working_draws ($name)', ({ input, lines }) => {
    expect(workingLines(drawWorking(input))).toEqual(lines);
  });

  it.each([
    {
      name: 'Thinking',
      input: workingTurn('thinking', [toolStep('Read', 'a.ts')], 65000),
      lines: [
        'chat-working-line',
        'span.chat-working-time:1:05 span.chat-working-state:Thinking…',
      ],
    },
    {
      name: 'CompactingWithATrigger',
      input: {
        state: 'compacting',
        steps: [toolStep('Read', 'a.ts')],
        startedAt: 0,
        now: 6000,
        compaction: '/compact',
      } satisfies WorkingInput,
      lines: [
        'chat-working-line',
        'span.chat-working-time:0:06 span.chat-working-state:Compacting… span.chat-working-trigger:/compact',
      ],
    },
    {
      name: 'Restarting',
      input: {
        state: 'restarting',
        steps: [toolStep('Read', 'a.ts')],
        startedAt: 0,
        now: 6000,
        compaction: 'auto',
      } satisfies WorkingInput,
      lines: [
        'chat-working-line',
        'span.chat-working-time:0:06 span.chat-working-state:Restarting… span.chat-working-trigger:auto',
      ],
    },
    {
      name: 'Done',
      input: doneTurn('end_turn', [toolStep('Bash', 'ls')], 0, 5000, 0.57),
      lines: [
        'chat-working-line is-done',
        'div.chat-working-done:Done · 5s · $0.57 · Bash 1',
      ],
    },
  ])('workingLine_draws ($name)', ({ input, lines }) => {
    const parent = new FakeElement('div');

    const view = layout.workingLine(asHtml(parent), input, fakeKit().kit);

    expect(parent.children).toEqual([asFake(view.element)]);
    expect(workingLines(view)).toEqual(lines);
  });

  it('workingLine_update_LiveToDone_KeepsTheRootAndDrawsTheLine', () => {
    const parent = new FakeElement('div');
    const view = layout.workingLine(
      asHtml(parent),
      workingTurn('thinking', [], 3000),
      fakeKit().kit,
    );
    const line = view.element;

    view.update?.(doneTurn('end_turn', [], 0, 5000, null));

    expect(view.element).toBe(line);
    expect(workingLines(view)).toEqual([
      'chat-working-line is-done',
      'div.chat-working-done:Done · 5s',
    ]);
  });

  it('working_update_RedrawsTheTime', () => {
    const view = drawWorking(workingTurn('thinking', [], 0));
    const block = view.element;

    view.update?.(workingTurn('thinking', [], 61000));

    expect(view.element).toBe(block);
    expect(workingLines(view)[1]).toBe(
      'span.chat-working-time:1:01 span.chat-working-state:Thinking…',
    );
  });

  it('working_update_WhileCompacting_LeavesTheBarInTheDom', () => {
    const compacting = (now: number): WorkingInput => ({
      state: 'compacting',
      steps: [],
      startedAt: 0,
      now,
      compaction: '/compact',
    });
    const view = drawWorking(compacting(1000));
    const block = asFake(view.element);
    const bar = block.children[1];
    const emptied = vi.spyOn(block, 'replaceChildren');

    view.update?.(compacting(2000));

    expect(emptied).not.toHaveBeenCalled();
    expect(block.children[1]).toBe(bar);
    expect(workingLines(view)).toEqual([
      'chat-working',
      'span.chat-working-time:0:02 span.chat-working-state:Compacting… span.chat-working-trigger:/compact',
      'div.chat-working-bar:',
    ]);
  });

  it('working_update_CompactionEnds_DropsTheBar', () => {
    const view = drawWorking({
      state: 'compacting',
      steps: [],
      startedAt: 0,
      now: 1000,
      compaction: '/compact',
    });

    view.update?.(workingTurn('thinking', [], 2000));

    expect(workingLines(view)).toEqual([
      'chat-working',
      'span.chat-working-time:0:02 span.chat-working-state:Thinking…',
    ]);
  });

  it('working_update_LiveToDone_KeepsTheRootAndDrawsTheLine', () => {
    const view = drawWorking(
      workingTurn('working', [toolStep('Bash', 'ls', null)], 3000),
    );
    const block = view.element;

    view.update?.(
      doneTurn('end_turn', [toolStep('Bash', 'ls')], 0, 5000, null),
    );

    expect(view.element).toBe(block);
    expect(workingLines(view)).toEqual([
      'chat-working is-done',
      'div.chat-working-done:Done · 5s',
      'counts:Bash 1',
    ]);
  });
});

function drawQueued(
  input: Omit<QueuedMessageInput, 'pullsBack' | 'restarting'>,
  restarting = false,
): PartView<QueuedMessageInput> {
  const parent = new FakeElement('div');
  const view = layout.queuedMessage(
    asHtml(parent),
    { ...input, restarting, pullsBack: true },
    fakeKit().kit,
  );
  expect(parent.children).toEqual([asFake(view.element)]);
  return view;
}

describe('default chat layout queuedMessage', () => {
  beforeEach(() => {
    vi.stubGlobal('document', {
      createElement: (tag: string) => new FakeElement(tag),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    {
      imageCount: 0,
      sent: false,
      holdReason: null,
      skipKey: '⌃C',
      label: 'pending',
    },
    {
      imageCount: 1,
      sent: false,
      holdReason: null,
      skipKey: '⌃C',
      label: 'pending · 1 image',
    },
    {
      imageCount: 3,
      sent: false,
      holdReason: null,
      skipKey: '⌃C',
      label: 'pending · 3 images',
    },
    {
      imageCount: 0,
      sent: true,
      holdReason: null,
      skipKey: '⌃C',
      label: 'sending',
    },
    {
      imageCount: 2,
      sent: true,
      holdReason: null,
      skipKey: '⌃C',
      label: 'sending · 2 images',
    },
    {
      imageCount: 0,
      sent: false,
      holdReason: 'auto · cache cold · 182k',
      skipKey: '⌃C',
      label: 'sends after compaction · ⌃C skips',
    },
    {
      imageCount: 1,
      sent: false,
      holdReason: 'auto · cache cold · 182k',
      skipKey: '⌃C',
      label: 'sends after compaction · ⌃C skips · 1 image',
    },
    {
      imageCount: 0,
      sent: false,
      holdReason: 'auto · cache cold · 182k',
      skipKey: '',
      label: 'sends after compaction',
    },
    {
      imageCount: 0,
      sent: true,
      holdReason: 'auto · cache cold · 182k',
      skipKey: '⌃C',
      label: 'sending',
    },
  ])(
    'queuedMessage_Default_Label ($imageCount, sent $sent, hold $holdReason, key $skipKey → $label)',
    ({ imageCount, sent, holdReason, skipKey, label }) => {
      const view = drawQueued({
        mail: [],
        injected: [],
        text: 'fix the tests',
        imageCount,
        sent,
        holdReason,
        skipKey,
      });

      expect(describeChildren(asFake(view.element))).toEqual([
        `div.chat-queued-label:${label}`,
        'div.chat-queued-text:fix the tests',
      ]);
    },
  );

  it.each([
    {
      imageCount: 0,
      sent: false,
      holdReason: null,
      label: 'sends after restart',
    },
    {
      imageCount: 2,
      sent: false,
      holdReason: 'auto · cache cold · 182k',
      label: 'sends after restart · 2 images',
    },
    { imageCount: 0, sent: true, holdReason: null, label: 'sending' },
  ])(
    'queuedMessage_Restarting_Label (sent $sent, hold $holdReason → $label)',
    ({ imageCount, sent, holdReason, label }) => {
      const view = drawQueued(
        {
          mail: [],
          injected: [],
          text: 'fix the tests',
          imageCount,
          sent,
          holdReason,
          skipKey: '⌃C',
        },
        true,
      );

      expect(describeChildren(asFake(view.element))).toEqual([
        `div.chat-queued-label:${label}`,
        'div.chat-queued-text:fix the tests',
      ]);
    },
  );

  // Breaks if a queued message drops a head, draws one with no row, or a
  // head leaves the label and text out of order.
  it.each([
    {
      mail: [AGENT_MAIL, EVENT_MAIL],
      injected: [],
      children: [
        'div.chat-queued-label:pending',
        'div.chat-queued-mail:',
        'div.chat-queued-text:go',
      ],
      heads: [
        [
          'tag:from Worker b:neutral',
          'span.chat-mail-summary:result · tests pass',
        ],
        [
          'tag:from app:managers:neutral',
          'span.chat-mail-summary:worker-stopped · Worker b stopped',
        ],
      ],
    },
    {
      mail: [AGENT_MAIL],
      injected: [SESSION_BRIEF, APP_NOTE],
      children: [
        'div.chat-queued-label:pending',
        'div.chat-queued-mail:',
        'div.chat-queued-text:go',
      ],
      heads: [
        [
          'tag:from the app:neutral',
          'span.chat-mail-summary:note · Pins changed',
        ],
        [
          'tag:from Worker b:neutral',
          'span.chat-mail-summary:result · tests pass',
        ],
        [
          'tag:from Planner:neutral',
          'span.chat-mail-summary:brief · Fix the parser',
        ],
      ],
    },
    {
      mail: [],
      injected: [],
      children: ['div.chat-queued-label:pending', 'div.chat-queued-text:go'],
      heads: [],
    },
  ])(
    'queuedMessage_Rows_AHeadPerRow ($mail.length mail, $injected.length injected)',
    ({ mail, injected, children, heads }) => {
      const view = drawQueued({
        mail,
        injected,
        text: 'go',
        imageCount: 0,
        sent: false,
        holdReason: null,
        skipKey: '⌃C',
      });

      const row = asFake(view.element);
      expect(describeChildren(row)).toEqual(children);
      const drawnHeads =
        heads.length === 0
          ? []
          : row.children[1].children.map(describeChildren);
      expect(drawnHeads).toEqual(heads);
    },
  );

  it('queuedMessage_Default_UpdateRedrawsInPlace', () => {
    const view = drawQueued({
      mail: [],
      injected: [],
      text: 'fix the tests',
      imageCount: 0,
      sent: false,
      holdReason: null,
      skipKey: '⌃C',
    });
    const row = view.element;

    view.update?.({
      mail: [],
      injected: [],
      text: 'and the lint',
      imageCount: 2,
      sent: false,
      holdReason: null,
      skipKey: '⌃C',
      restarting: false,
      pullsBack: true,
    });

    expect(view.element).toBe(row);
    expect(describeChildren(asFake(row))).toEqual([
      'div.chat-queued-label:pending · 2 images',
      'div.chat-queued-text:and the lint',
    ]);

    for (const withMail of [true, false, true]) {
      view.update?.({
        mail: withMail ? [AGENT_MAIL] : [],
        injected: [],
        text: 'go',
        imageCount: 0,
        sent: false,
        holdReason: null,
        skipKey: '⌃C',
        restarting: false,
        pullsBack: true,
      });

      const children = describeChildren(asFake(row));
      expect(view.element).toBe(row);
      expect(children).toEqual(
        withMail
          ? [
              'div.chat-queued-label:pending',
              'div.chat-queued-mail:',
              'div.chat-queued-text:go',
            ]
          : ['div.chat-queued-label:pending', 'div.chat-queued-text:go'],
      );
    }
  });
});

// The kit parts of the surfaces beside the entries, each appending a tagged
// fake element; `row` keeps its options.
function fakeSurfaceKit() {
  const rows: KitRowOptions[] = [];
  const parts = {
    floatingPanel: (parent: HTMLElement) =>
      part(parent, 'div', 'floatingPanel'),
    box: (parent: HTMLElement) => part(parent, 'div', 'box'),
    working: (parent: HTMLElement) => part(parent, 'div', 'working'),
    attachments: (parent: HTMLElement) => part(parent, 'div', 'attachments'),
    contributedParts: (parent: HTMLElement) =>
      part(parent, 'div', 'contributedParts'),
    statusLine: (parent: HTMLElement) => part(parent, 'div', 'statusLine'),
    typeHint: (parent: HTMLElement) => part(parent, 'span', 'typeHint'),
    modelEffortChip: (parent: HTMLElement) =>
      part(parent, 'button', 'modelEffort'),
    controlChip: (parent: HTMLElement, control: { id: string }) =>
      part(parent, 'button', `chip:${control.id}`),
    statusParts: (parent: HTMLElement) => part(parent, 'span', 'statusParts'),
    running: (parent: HTMLElement) => part(parent, 'span', 'running'),
    sendButton: (parent: HTMLElement) => part(parent, 'button', 'send'),
    row(parent: HTMLElement, options: KitRowOptions) {
      rows.push(options);
      return part(parent, 'li', `row:${options.label}`);
    },
    sectionHeader: (parent: HTMLElement, text: string) =>
      part(parent, 'h3', `section:${text}`),
    copyButton: (parent: HTMLElement) => part(parent, 'button', 'copy'),
    codeBox: (parent: HTMLElement) => part(parent, 'div', 'codeBox'),
    actions: (parent: HTMLElement) => part(parent, 'div', 'actions'),
    reasonBox: (parent: HTMLElement) => part(parent, 'textarea', 'reasonBox'),
    keyHint: (parent: HTMLElement, command: string) =>
      part(parent, 'span', `hint:${command}`),
    tag(parent: HTMLElement, text: string, tone = 'neutral') {
      const tag = part(parent, 'span', `tag:${tone}`);
      tag.textContent = text;
      return tag;
    },
    icon: (parent: HTMLElement, name: string) =>
      part(parent, 'span', `icon:${name}`),
  };
  const kit = parts as unknown as ComposerKit &
    StatusLineKit &
    PickerRowKit &
    SignInKit;
  return { kit, rows };
}

type SurfacePart = Exclude<
  keyof ChatLayout,
  'entries' | 'activityInTranscript'
>;

// Every part beside the entries; a part left out fails to compile.
const SURFACE_PARTS: Record<SurfacePart, true> = {
  activity: true,
  working: true,
  workingLine: true,
  queuedMessage: true,
  composer: true,
  statusLine: true,
  attachments: true,
  pickerRow: true,
  pickerHeading: true,
  completionDescription: true,
  signIn: true,
  reasonBox: true,
  dialogFrame: true,
  closeConfirm: true,
  imageViewer: true,
  rowClock: true,
  rowProfile: true,
  sideSection: true,
  sessionFacts: true,
};

// Draws `input` with the default layout's `name` part into a fresh parent,
// and checks the element it returned is the parent's one child.
function drawSurface<I>(
  name: SurfacePart,
  input: I,
  kit: ReturnType<typeof fakeSurfaceKit>['kit'],
): PartView<I> {
  const parent = new FakeElement('div');
  const builder = layout[name] as unknown as (
    parent: HTMLElement,
    input: I,
    kit: unknown,
  ) => PartView<I>;
  const view = builder(asHtml(parent), input, kit);
  expect(parent.children).toEqual([asFake(view.element)]);
  return view;
}

describe('default chat layout surfaces', () => {
  it.each(Object.keys(SURFACE_PARTS) as SurfacePart[])(
    'default_DefinesEveryPart (%s)',
    (name) => {
      expect(typeof (layout as ChatLayout)[name]).toBe('function');
    },
  );

  beforeEach(() => {
    vi.stubGlobal('document', {
      createElement: (tag: string) => new FakeElement(tag),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const model = {
    id: 'model',
    label: 'Model',
    value: 'Small',
    enabled: true,
    role: 'model',
  };
  const effort = {
    id: 'effort',
    label: 'Effort',
    value: 'High',
    enabled: true,
    role: 'effort',
  };
  const composerInput: ComposerInput = {
    session: 'repo',
    repo: 'repo',
    branch: 'main',
    isBoxFocused: false,
    running: true,
    working: false,
    modelEffort: { model, effort },
    controls: [
      {
        id: 'mode',
        label: 'Mode',
        value: 'Auto',
        enabled: true,
        role: 'permissionMode',
      },
    ],
    chatOnly: false,
  };

  it('rowClock_Default_UpdateChangesTextAndRunningInPlace', () => {
    const { kit } = fakeSurfaceKit();

    const view = drawSurface(
      'rowClock',
      { text: '1m 05s', isRunning: false },
      kit,
    );
    const clock = asFake(view.element);

    expect(clock.tagName).toBe('SPAN');
    expect(clock.textContent).toBe('1m 05s');
    expect(clock.classList.contains('is-running')).toBe(false);

    view.update?.({ text: '1m 06s', isRunning: true });

    expect(asFake(view.element)).toBe(clock);
    expect(clock.textContent).toBe('1m 06s');
    expect(clock.classList.contains('is-running')).toBe(true);
  });

  // Breaks if a slot is placed twice or out of order, or a chat-only row's composer draws more than the images and box.
  it.each([
    {
      row: 'full',
      chatOnly: false,
      slots: [
        'contributedParts',
        'working',
        'attachments',
        'box',
        'statusLine',
      ],
    },
    { row: 'chat-only', chatOnly: true, slots: ['attachments', 'box'] },
  ])('composer_Default_PlacesEachSlotOnce ($row)', ({ chatOnly, slots }) => {
    const { kit } = fakeSurfaceKit();

    const view = drawSurface('composer', { ...composerInput, chatOnly }, kit);

    const panel = asFake(view.element);
    expect(panel.dataset.part).toBe('floatingPanel');
    expect(describeChildren(panel)).toEqual(slots);
  });

  it.each<{ name: SurfacePart; text: string }>([
    {
      name: 'reasonBox',
      text: 'Optional: tell the agent why. It reads your reason.',
    },
    {
      name: 'closeConfirm',
      text: 'The agent is still working. Ending the session stops it.',
    },
  ])('dialogText_Default_NamesTheAgent ($name)', ({ name, text }) => {
    const { kit } = fakeSurfaceKit();

    const view = drawSurface(name, {}, kit);

    const dialogText = asFake(view.element).children.find(
      (child) =>
        child.tagName === 'P' && child.classList.contains('chat-dialog-text'),
    );
    expect(dialogText?.textContent).toBe(text);
  });

  it.each([
    {
      case: 'full input',
      input: composerInput,
      line: [
        'span.chat-status-repo:repo',
        'span.chat-status-branch:main',
        'typeHint',
        'modelEffort',
        'chip:mode',
        'statusParts',
        'div.chat-status-end:',
      ],
    },
    {
      case: 'branch null',
      input: { ...composerInput, branch: null },
      line: [
        'span.chat-status-repo:repo',
        'typeHint',
        'modelEffort',
        'chip:mode',
        'statusParts',
        'div.chat-status-end:',
      ],
    },
    {
      case: 'modelEffort null',
      input: { ...composerInput, modelEffort: null },
      line: [
        'span.chat-status-repo:repo',
        'span.chat-status-branch:main',
        'typeHint',
        'chip:mode',
        'statusParts',
        'div.chat-status-end:',
      ],
    },
  ])(
    'statusLine_Default_RepoBranchChipsPartsRunning ($case)',
    ({ input, line }) => {
      const { kit } = fakeSurfaceKit();

      const view = drawSurface('statusLine', input, kit);

      const root = asFake(view.element);
      expect(describeChildren(root)).toEqual(line);
      expect(describeChildren(root.children[line.length - 1])).toEqual([
        'running',
      ]);
    },
  );

  it('pickerRow_Default_DrawsNoTrailingWithoutAPrompt', () => {
    const { kit, rows } = fakeSurfaceKit();

    drawSurface(
      'pickerRow',
      {
        item: { list: 'session', kind: 'new' },
        label: 'New session',
        prompt: [],
      },
      kit,
    );

    expect(rows).toEqual([
      {
        density: 'list',
        tag: 'li',
        label: 'New session',
        trailing: null,
      },
    ]);
  });

  it('pickerRow_Default_DrawsEachPromptActionAsAKeyHintInItsTrailing', () => {
    const { kit, rows } = fakeSurfaceKit();

    drawSurface(
      'pickerRow',
      {
        item: { list: 'session', kind: 'new' },
        label: 'New session',
        prompt: [{ command: 'chat.toggleArchive', label: 'archive' }],
      },
      kit,
    );

    const trailing = asFake(rows[0].trailing as HTMLElement);
    expect(trailing.className).toBe('chat-picker-key');
    expect(describeChildren(trailing)).toEqual(['hint:chat.toggleArchive']);
  });

  it('pickerRow_SectionRow_DrawsTitleAndDetail', () => {
    const { kit, rows } = fakeSurfaceKit();

    drawSurface(
      'pickerRow',
      {
        prompt: [],
        item: {
          list: 'session',
          kind: 'section',
          title: 'Fix the picker',
          detail: 'Today · 3 messages',
          at: 1700000000000,
        },
        label: 'Fix the picker Today · 3 messages',
      },
      kit,
    );

    expect(rows).toEqual([
      {
        density: 'list',
        tag: 'li',
        label: 'Fix the picker',
        detail: 'Today · 3 messages',
        trailing: null,
      },
    ]);
  });

  it('pickerRow_RoleRow_DrawsItsLabelOnly', () => {
    const { kit, rows } = fakeSurfaceKit();
    const item = { list: 'role' as const, name: 'game_worker-two' };

    drawSurface(
      'pickerRow',
      { item, label: 'Game worker two', prompt: [] },
      kit,
    );

    expect(rows).toEqual([
      {
        density: 'list',
        tag: 'li',
        label: 'Game worker two',
        detail: undefined,
        trailing: null,
      },
    ]);
  });

  it('pickerHeading_Default_DrawsTitle', () => {
    const { kit } = fakeSurfaceKit();

    const view = drawSurface('pickerHeading', { title: 'Today' }, kit);

    expect(describeElement(asFake(view.element))).toBe('section:Today');
  });

  it('completionDescription_Default_DrawsDescription', () => {
    const { kit } = fakeSurfaceKit();

    const view = drawSurface(
      'completionDescription',
      { description: 'Plan a change' },
      kit,
    );

    const drawn = asFake(view.element);
    expect(drawn.tagName).toBe('SPAN');
    expect(drawn.className).toBe('chat-completion-description');
    expect(drawn.textContent).toBe('Plan a change');
  });

  it('signIn_Default_PlacesCopyCodeBoxAndActions', () => {
    const { kit } = fakeSurfaceKit();

    const view = drawSurface(
      'signIn',
      { profile: 'work', link: 'https://example.com/a' },
      kit,
    );

    const root = asFake(view.element);
    expect(describeChildren(root).slice(-2)).toEqual(['codeBox', 'actions']);
    const linkRow = root.children.find(
      (child) => child.className === 'chat-sign-in-link-row',
    );
    expect(describeChildren(linkRow!)).toEqual([
      'span.chat-sign-in-link:https://example.com/a',
      'copy',
    ]);
  });

  it.each<{
    case: string;
    input: SessionFactsInput;
    shown: { title: string[]; folder: string; tags: string[] };
  }>([
    {
      case: 'EveryFact_RepoBranchFolderAndATagEach',
      input: {
        repo: 'app',
        branch: 'main',
        folder: '~/dev/app',
        worktrees: ['app-fix'],
        harness: 'claude',
        harnessLabel: 'Claude Code',
        modelEffort: 'Opus 5 · high',
        tags: [],
      },
      shown: {
        title: ['span.chat-session-repo:app', 'span.chat-session-branch:'],
        folder: '~/dev/app',
        tags: [
          'tag:accent:app-fix',
          'tag:neutral:Claude Code',
          'tag:neutral:Opus 5 · high',
        ],
      },
    },
    {
      case: 'HeaderTags_AfterTheModelInTheirTones',
      input: {
        repo: 'app',
        branch: null,
        folder: '~/dev/app',
        worktrees: [],
        harness: 'claude',
        harnessLabel: 'Claude Code',
        modelEffort: 'Opus 5 · high',
        tags: [
          { text: 'Answers forms', tone: 'accent-outline' },
          { text: 'Review', tone: 'info' },
        ],
      },
      shown: {
        title: ['span.chat-session-repo:app'],
        folder: '~/dev/app',
        tags: [
          'tag:neutral:Claude Code',
          'tag:neutral:Opus 5 · high',
          'tag:accent-outline:Answers forms',
          'tag:info:Review',
        ],
      },
    },
    {
      case: 'NoBranchWorktreeOrModel_RepoFolderAndHarnessOnly',
      input: {
        repo: 'app',
        branch: null,
        folder: '~/dev/app',
        worktrees: [],
        harness: 'claude',
        harnessLabel: 'Claude Code',
        modelEffort: null,
        tags: [],
      },
      shown: {
        title: ['span.chat-session-repo:app'],
        folder: '~/dev/app',
        tags: ['tag:neutral:Claude Code'],
      },
    },
  ])('sessionFacts_Default_$case', ({ input, shown }) => {
    const { kit } = fakeSurfaceKit();

    const view = drawSurface('sessionFacts', input, kit);

    const [title, folder, tags] = asFake(view.element).children;
    expect({
      title: describeChildren(title),
      folder: folder.textContent,
      tags: tags.children.map(
        (tag) => `${tag.dataset.part}:${tag.textContent}`,
      ),
    }).toEqual(shown);
  });

  it('sessionFacts_Default_UpdateRedrawsInTheSameHeader', () => {
    const { kit } = fakeSurfaceKit();
    const facts: SessionFactsInput = {
      repo: 'app',
      branch: 'main',
      folder: '~/dev/app',
      worktrees: [],
      harness: 'claude',
      harnessLabel: 'Claude Code',
      modelEffort: null,
      tags: [],
    };
    const view = drawSurface('sessionFacts', facts, kit);
    const header = view.element;

    view.update?.({ ...facts, branch: 'feature' });

    expect(view.element).toBe(header);
    const [title] = asFake(header).children;
    const [, branchName] = title.children[1].children;
    expect(branchName.textContent).toBe('feature');
  });

  it('sessionFacts_Default_UnchangedUpdateKeepsEveryChild', () => {
    const { kit } = fakeSurfaceKit();
    const facts: SessionFactsInput = {
      repo: 'app',
      branch: 'main',
      folder: '~/dev/app',
      worktrees: ['app-fix'],
      harness: 'claude',
      harnessLabel: 'Claude Code',
      modelEffort: null,
      tags: [{ text: 'Answers forms', tone: 'accent-outline' }],
    };
    const view = drawSurface('sessionFacts', facts, kit);
    const before = [...asFake(view.element).children];

    view.update?.({
      ...facts,
      worktrees: ['app-fix'],
      tags: [{ text: 'Answers forms', tone: 'accent-outline' }],
    });

    expect(
      asFake(view.element).children.map((child, i) => child === before[i]),
    ).toEqual([true, true, true]);
  });

  it('sessionFacts_Default_LabelOnlyUpdate_RedrawsTheHarnessTag', () => {
    const { kit } = fakeSurfaceKit();
    const facts: SessionFactsInput = {
      repo: 'app',
      branch: 'main',
      folder: '~/dev/app',
      worktrees: [],
      harness: 'claude',
      harnessLabel: 'claude',
      modelEffort: null,
      tags: [],
    };
    const view = drawSurface('sessionFacts', facts, kit);

    view.update?.({ ...facts, harnessLabel: 'Claude Code' });

    const [, , tags] = asFake(view.element).children;
    expect(
      tags.children.map((tag) => `${tag.dataset.part}:${tag.textContent}`),
    ).toEqual(['tag:neutral:Claude Code']);
  });

  it('imageViewer_Default_UpdateMovesCounterAndHidesItForOneAndTheRemoveHintWhenNotRemovable', () => {
    const { kit } = fakeSurfaceKit();
    const view = drawSurface(
      'imageViewer',
      { src: 'data:a', index: 0, count: 2, removable: true },
      kit,
    );
    const [picture, line] = asFake(view.element).children;
    const [counter, remove] = line.children;
    const shown = () => [
      picture.src,
      counter.textContent,
      counter.hidden,
      remove.dataset.part,
      remove.hidden,
    ];
    expect(shown()).toEqual([
      'data:a',
      '1 of 2',
      false,
      'hint:removeShownImage',
      false,
    ]);

    view.update?.({ src: 'data:b', index: 1, count: 2, removable: true });
    expect(shown()).toEqual([
      'data:b',
      '2 of 2',
      false,
      'hint:removeShownImage',
      false,
    ]);

    view.update?.({ src: 'data:c', index: 0, count: 1, removable: false });
    expect(shown()).toEqual([
      'data:c',
      '1 of 1',
      true,
      'hint:removeShownImage',
      true,
    ]);
  });
});
