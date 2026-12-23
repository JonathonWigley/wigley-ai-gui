import { EditorState } from '@codemirror/state';
import { Vim } from '@replit/codemirror-vim';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FuzzyMatcher } from '../../contracts/fuzzy';
import { CHIP_DRAWING, CHIP_PATHS } from './chip-paths.test-support';
import { fileChipExtension } from './chip-decorations';
import {
  createCodeMirrorVimHost,
  editsTextOutsideInsert,
  insertionOf,
} from './codemirror-vim-host';

// The view every hosted editor gets: node has no DOM to build a real one on.
const hostedView = vi.hoisted(() => ({ current: {} as object }));

vi.mock('codemirror', async (importOriginal) => {
  const real = await importOriginal<typeof import('codemirror')>();
  function FakeEditorView() {
    return hostedView.current;
  }
  Object.setPrototypeOf(FakeEditorView, real.EditorView);
  return { ...real, EditorView: FakeEditorView };
});

type VimEditor = Parameters<typeof Vim.handleEx>[0];

interface FakeNode {
  readonly textContent: string;
  children: FakeNode[];
}

// The DOM vim builds its message from: an element's text is its children's.
function fakeNode(text = ''): FakeNode {
  const node = {
    style: {},
    children: [] as FakeNode[],
    nodeType: 1,
    get textContent(): string {
      return text + node.children.map((child) => child.textContent).join('');
    },
    setAttribute: () => undefined,
    appendChild: (child: FakeNode) => node.children.push(child),
  };
  return node;
}

// An editor as far as vim's ex dispatch reads one, with each message vim
// shows collected in `messages`; the host hosts no such editor.
function promptEditor(messages: string[]): VimEditor {
  const editor = {
    state: { vim: { visualMode: false } },
    operation: (run: () => void) => run(),
    getCursor: () => ({ line: 0, ch: 0 }),
    openNotification: (message: FakeNode) => {
      messages.push(message.textContent);
    },
  };
  return editor as unknown as VimEditor;
}

describe('defineEx', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    {
      name: 'a disposed command is unknown to vim, which says so itself',
      typed: 'hostgone',
      disposes: true,
      messages: ['Not an editor command ":hostgone"'],
      logged: [],
    },
    {
      name: 'a disposed command typed with an argument shows all of it',
      typed: 'hostgone! hi',
      disposes: true,
      messages: ['Not an editor command ":hostgone! hi"'],
      logged: [],
    },
    {
      name: 'a throw from a live command is logged and leaves vim silent',
      typed: 'hostgone',
      disposes: false,
      messages: [],
      logged: [
        'editor: ex command hostgone failed: A bound key or ex command ran in an editor this host did not create',
      ],
    },
  ])('$name', ({ typed, disposes, messages, logged }) => {
    vi.stubGlobal('document', {
      createElement: () => fakeNode(),
      createTextNode: (text: string) => fakeNode(text),
    });
    const lines: string[] = [];
    const host = createCodeMirrorVimHost(
      { leader: '<Space>', remaps: [], binds: [] },
      () => false,
      (source, message) => lines.push(`${source}: ${message}`),
      CHIP_DRAWING,
      {} as FuzzyMatcher,
    );
    const handle = host.defineEx('hostgone', 'hostg', () => undefined);
    if (disposes) {
      handle.dispose();
    }
    const shown: string[] = [];

    Vim.handleEx(promptEditor(shown), typed);

    expect({ shown, lines }).toEqual({ shown: messages, lines: logged });
    if (!disposes) {
      handle.dispose();
    }
  });
});

// An editor in visual mode, as far as the host and vim's ex dispatch read one.
function visualEditor() {
  const start = { line: 0, ch: 0 };
  return {
    state: {
      vim: {
        visualMode: true,
        insertMode: false,
        inputState: { keyBuffer: [] },
        sel: { anchor: start, head: { line: 0, ch: 3 } },
        marks: {},
      },
    },
    on: () => undefined,
    operation: (run: () => void) => run(),
    getCursor: () => start,
    setCursor: () => undefined,
    setBookmark: () => undefined,
    firstLine: () => 0,
    lastLine: () => 0,
    getLine: () => 'one two',
  };
}

describe('setKeymap', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('drops the default bind of each leader once', () => {
    const unmap = vi.spyOn(Vim, 'unmap');
    const leaderKeymap = (leader: string) => ({
      leader,
      remaps: [],
      binds: [],
    });
    const host = createCodeMirrorVimHost(
      leaderKeymap(','),
      () => false,
      () => undefined,
      CHIP_DRAWING,
      {} as FuzzyMatcher,
    );

    host.setKeymap(leaderKeymap(','));
    host.setKeymap(leaderKeymap('Q'));
    host.setKeymap(leaderKeymap(' '));

    const leaders = unmap.mock.calls
      .map(([keys]) => keys)
      .filter((keys) => keys === ',' || keys === 'Q' || keys === ' ');
    unmap.mockRestore();
    expect(leaders).toEqual([',', 'Q']);
  });

  it('logs a remap whose keys name an ex command', () => {
    const log = vi.fn();

    createCodeMirrorVimHost(
      {
        leader: '<Space>',
        remaps: [{ mode: 'normal', keys: ':W', to: ':w' }],
        binds: [],
      },
      () => false,
      log,
      CHIP_DRAWING,
      {} as FuzzyMatcher,
    );

    expect(log).toHaveBeenCalledWith(
      'editor',
      'vim cannot map :W, which names an ex command',
    );
  });

  it('keeps the visual selection and the last ex command of an open editor', () => {
    vi.stubGlobal('document', { body: {} });
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
      },
    );
    const cm = visualEditor();
    hostedView.current = {
      cm,
      dom: { addEventListener: () => undefined },
      scrollDOM: {},
    };
    const host = createCodeMirrorVimHost(
      { leader: '<Space>', remaps: [], binds: [] },
      () => false,
      () => undefined,
      CHIP_DRAWING,
      {} as FuzzyMatcher,
    );
    host.create({} as HTMLElement, '', {
      changed: () => undefined,
      modeChanged: () => undefined,
      focused: () => undefined,
      blurred: () => undefined,
    });
    cm.state.vim.visualMode = true;
    const lastEx = Vim.getRegisterController().getRegister(':');
    lastEx.setText('nohlsearch');

    host.setKeymap({
      leader: '<Space>',
      remaps: [{ mode: 'normal', keys: 'gz', to: 'gg' }],
      binds: [],
    });

    expect({
      visualMode: cm.state.vim.visualMode,
      lastEx: lastEx.toString(),
      held: Vim.unmap('gz', 'normal'),
    }).toEqual({ visualMode: true, lastEx: 'nohlsearch', held: true });
  });
});

describe('insertionOf', () => {
  it.each([
    {
      name: 'normal mode inserts after the character under the cursor, spaced off the next',
      doc: 'ab',
      selection: { anchor: 0 },
      mode: 'normal' as const,
      text: ' /p/q.md',
      insertion: { from: 1, to: 1, insert: ' /p/q.md ', cursor: 2 },
    },
    {
      name: 'normal mode on a chip inserts after the whole chip',
      doc: 'see /a/b now',
      selection: { anchor: 4 },
      mode: 'normal' as const,
      text: ' /p/q.md',
      insertion: { from: 8, to: 8, insert: ' /p/q.md', cursor: 9 },
    },
    {
      name: 'normal mode on an empty line inserts at the cursor',
      doc: 'one\n\ntwo',
      selection: { anchor: 4 },
      mode: 'normal' as const,
      text: '/p/q.md',
      insertion: { from: 4, to: 4, insert: '/p/q.md', cursor: 4 },
    },
    {
      name: 'normal mode on the last character adds no space after',
      doc: 'ab',
      selection: { anchor: 1 },
      mode: 'normal' as const,
      text: ' /p/q.md',
      insertion: { from: 2, to: 2, insert: ' /p/q.md', cursor: 3 },
    },
    {
      name: 'normal mode puts the cursor on the last character of text with no chip',
      doc: 'ab',
      selection: { anchor: 0 },
      mode: 'normal' as const,
      text: ' word',
      insertion: { from: 1, to: 1, insert: ' word ', cursor: 5 },
    },
    {
      name: 'insert mode inserts at the cursor and puts it after the text and its space',
      doc: 'ab',
      selection: { anchor: 1 },
      mode: 'insert' as const,
      text: ' /p/q.md',
      insertion: { from: 1, to: 1, insert: ' /p/q.md ', cursor: 10 },
    },
    {
      name: 'visual mode replaces the selection and puts the cursor on the chip',
      doc: 'one two three',
      selection: { anchor: 4, head: 7 },
      mode: 'visual' as const,
      text: '/p/q.md',
      insertion: { from: 4, to: 7, insert: '/p/q.md', cursor: 4 },
    },
  ])('$name', ({ doc, selection, mode, text, insertion }) => {
    const state = EditorState.create({
      doc,
      selection,
      extensions: fileChipExtension(CHIP_DRAWING),
    });
    expect(insertionOf(state, mode, text, CHIP_PATHS)).toEqual(insertion);
  });
});

describe('editsTextOutsideInsert', () => {
  const unheld = {
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
  };

  it.each([
    { event: { key: ' ' }, edits: true },
    { event: { key: 'x' }, edits: true },
    { event: { key: 'X', shiftKey: true }, edits: true },
    { event: { key: ' ', shiftKey: true }, edits: true },
    { event: { key: 'Enter' }, edits: true },
    { event: { key: 'Backspace' }, edits: true },
    { event: { key: 'Delete' }, edits: true },
    { event: { key: 'Enter', shiftKey: true }, edits: false },
    { event: { key: 'Backspace', shiftKey: true }, edits: false },
    { event: { key: 'Delete', shiftKey: true }, edits: false },
    { event: { key: 'v', ctrlKey: true }, edits: false },
    { event: { key: 'v', metaKey: true }, edits: false },
    { event: { key: ' ', altKey: true }, edits: false },
    { event: { key: 'Enter', metaKey: true }, edits: false },
    { event: { key: 'ArrowLeft' }, edits: false },
    { event: { key: 'Tab' }, edits: false },
    { event: { key: 'Escape' }, edits: false },
  ])('outside insert, $event gives $edits', ({ event, edits }) => {
    expect(editsTextOutsideInsert({ ...unheld, ...event }, false)).toBe(edits);
  });

  it.each(['x', ' ', 'Enter', 'Backspace', 'Delete'])(
    'leaves %j to insert mode',
    (key) => {
      expect(editsTextOutsideInsert({ ...unheld, key }, true)).toBe(false);
    },
  );
});
