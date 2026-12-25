import type { PluginLog } from '../../../contracts/log';
import type { ChatFocus } from '../../chat/contract';
import { isPicture, picturesIn, pictureSource } from './picture';
import type { VisualOverlay } from './visual-overlay';
import type { VisualRegistry } from './visual-registry';
import { toggleWidth } from './visual-width';

export interface VisualCommandsDeps {
  focus(): ChatFocus | null;
  registry: VisualRegistry;
  overlay: VisualOverlay;
  // The page's document, whose drawn pictures `openVisuals` opens too.
  page: Pick<ParentNode, 'querySelectorAll'>;
  log: PluginLog;
}

// The visual plugin's page commands: `openVisuals` opens the overlay on the
// visuals and pictures of the chat entry `focus` names, at the first one in its
// block, else at the entry's first; `toggleWidth` flips the visual found the
// same way among the entry's visuals alone between the reading width and wide.
// Both log `no focused entry` or `no visuals in the focused entry` when there
// is none; the rest step and close the overlay.
export function createVisualCommands(
  deps: VisualCommandsDeps,
): Record<
  'openVisuals' | 'toggleWidth' | 'nextVisual' | 'prevVisual' | 'closeVisual',
  () => void
> {
  // The nodes `nodesIn` finds in the focused entry, `all` being every such node
  // of the page, and the index of the first in the focused block, else 0; null,
  // logged, when there is no focus or no such node in its entry.
  const focusedAmong = (
    all: Iterable<HTMLElement>,
    nodesIn: (root: HTMLElement) => HTMLElement[],
  ): { nodes: HTMLElement[]; index: number } | null => {
    const focus = deps.focus();
    if (focus === null) {
      deps.log('no focused entry');
      return null;
    }
    const entry = entryAround(focus, all);
    if (entry === null) {
      deps.log('no visuals in the focused entry');
      return null;
    }
    const nodes = nodesIn(entry);
    const block =
      focus.block === null
        ? undefined
        : entry.querySelectorAll<HTMLElement>('[data-md-lines]')[focus.block];
    const [inBlock] = block === undefined ? [] : nodesIn(block);
    return {
      nodes,
      index: inBlock === undefined ? 0 : nodes.indexOf(inBlock),
    };
  };
  const { registry } = deps;
  const shownIn = (root: HTMLElement) =>
    [...registry.hostsIn(root), ...picturesIn(root)].toSorted(documentOrder);
  const sourceOf = (node: HTMLElement) =>
    isPicture(node) ? pictureSource(node) : registry.sourceOf(node);

  return {
    openVisuals() {
      const focused = focusedAmong(
        [...registry.hosts(), ...picturesIn(deps.page)],
        shownIn,
      );
      if (focused !== null) {
        deps.overlay.open(focused.nodes.map(sourceOf), focused.index);
      }
    },
    toggleWidth() {
      const focused = focusedAmong(registry.hosts(), registry.hostsIn);
      if (focused !== null) {
        toggleWidth(focused.nodes[focused.index], deps.log);
      }
    },
    nextVisual: () => deps.overlay.next(),
    prevVisual: () => deps.overlay.previous(),
    closeVisual: () => deps.overlay.close(),
  };
}

// Sorts elements as they stand in the document.
function documentOrder(a: HTMLElement, b: HTMLElement): number {
  // DOCUMENT_POSITION_FOLLOWING, as `b` follows `a`.
  return (a.compareDocumentPosition(b) & 4) === 0 ? 1 : -1;
}

// The slot of the entry `focus` names, found from one of `nodes`: the node's
// `[data-chat-entry]` slot whose id is the entry's, inside the
// `[data-chat-session]` tab of the focus's session. Null when no node sits in
// that entry.
function entryAround(
  focus: ChatFocus,
  nodes: Iterable<HTMLElement>,
): HTMLElement | null {
  for (const node of nodes) {
    const entry = node.closest<HTMLElement>('[data-chat-entry]');
    const tab = entry?.closest<HTMLElement>('[data-chat-session]');
    const isFocusedEntry = entry?.dataset.chatEntry === focus.entryId;
    const isFocusedSession = tab?.dataset.chatSession === focus.sessionId;
    if (entry !== null && isFocusedEntry && isFocusedSession) {
      return entry;
    }
  }
  return null;
}
