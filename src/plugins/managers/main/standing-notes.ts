import type { PluginLog } from '../../../contracts/log';
import type { MailboxMainExports } from '../../mailbox/contract';
import type { RowNode } from './domain-tree';
import { sendEvent } from './send-event';

// What a manager row's pin held for one node at its process start: the node's block, null when it had none then.
export interface PinnedNode {
  node: string;
  text: string | null;
}

export interface StandingNotesDeps {
  mailbox: Pick<MailboxMainExports, 'send'>;
  // Every real manager row.
  managers(): readonly string[];
  // The nodes on the row's chains, root first.
  nodesOf(rowId: string): readonly RowNode[];
  // Whether the node's block has been read, through the source its `owned` picks.
  isRead(node: RowNode): boolean;
  // The node's block as last read, through the source its `owned` picks; null for none.
  blockOf(node: RowNode): string | null;
  // Whether the row's process runs: false for a resting row.
  processRuns(rowId: string): boolean;
  title(rowId: string): string;
  log: PluginLog;
}

// The note telling a manager that a node's standing instructions changed: the new block, or that none are left.
export function standingChangedNote(
  node: string,
  block: string | null,
): string {
  return `Standing instructions changed (${node}):\n${block ?? `No standing instructions from ${node} now.`}`;
}

// Tells each manager whose process runs, once, of each node on its chains whose block differs from what the row was
// last given for it: its pin at the process start, else its last note. One `standing-changed` event through the
// mailbox per row and `check`, which leads the row's next turn and never wakes it. A node not read yet is skipped, and
// a node the row was never given counts as given null, so its first read reaches the row; a node the row was given a
// block for that leaves its chains is told as null. A resting row is sent nothing and what it was given is forgotten,
// since its next process start pins the current blocks. A note the mailbox refuses is logged and not sent again. `forget` drops what a row was given: a closed row, or one whose process ended.
export function createStandingNotes(deps: StandingNotesDeps): {
  pinned(rowId: string, nodes: readonly PinnedNode[]): void;
  check(): void;
  forget(rowId: string): void;
} {
  const { log } = deps;
  // Row id → node → the text the row was last given for it.
  const told = new Map<string, Map<string, string | null>>();

  // Each read node of the row whose block differs from what the row was told, in the row's node order, then each node
  // the row was told a block for that has left its chains, as null; each now counted as told.
  const changedNodesOf = (rowId: string): PinnedNode[] => {
    let rowTold = told.get(rowId);
    if (rowTold === undefined) {
      rowTold = new Map();
      told.set(rowId, rowTold);
    }
    const changed: PinnedNode[] = [];
    const nodes = deps.nodesOf(rowId);
    for (const node of nodes) {
      if (!deps.isRead(node)) {
        continue;
      }
      const block = deps.blockOf(node);
      if (block !== (rowTold.get(node.node) ?? null)) {
        changed.push({ node: node.node, text: block });
        rowTold.set(node.node, block);
      }
    }
    const onChains = new Set(nodes.map(({ node }) => node));
    for (const [node, text] of rowTold) {
      if (onChains.has(node)) {
        continue;
      }
      if (text !== null) {
        changed.push({ node, text: null });
      }
      rowTold.delete(node);
    }
    return changed;
  };

  const send = (rowId: string, changed: readonly PinnedNode[]): void => {
    const title = deps.title(rowId);
    log(`standing note: ${title}`);
    sendEvent(
      deps.mailbox,
      rowId,
      changed
        .map(({ node, text }) => standingChangedNote(node, text))
        .join('\n\n'),
      { kind: 'standing-changed', nodes: changed.map(({ node }) => node) },
      (reason) => log(`standing note not sent to ${title}: ${reason}`),
    );
  };

  return {
    pinned(rowId, nodes) {
      told.set(rowId, new Map(nodes.map(({ node, text }) => [node, text])));
    },
    check() {
      for (const rowId of deps.managers()) {
        if (!deps.processRuns(rowId)) {
          told.delete(rowId);
          continue;
        }
        const changed = changedNodesOf(rowId);
        if (changed.length > 0) {
          send(rowId, changed);
        }
      }
    },
    forget(rowId) {
      told.delete(rowId);
    },
  };
}
