import type { PluginLog } from '../../../contracts/log';
import type { MailboxMainExports } from '../../mailbox/contract';
import type { RowNode } from './domain-tree';
import { sendEvent } from './send-event';

// What a manager row's pin held for one node at its process start: the node's block, null when it had none then.
export interface PinnedNode {
  node: string;
  text: string | null;
}

// A node a check tells a row of, and whether it is told as the current block re-read after an app restart.
interface ChangedNode extends PinnedNode {
  reread: boolean;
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
  // Whether the row's running process was already running when chat attached to it, not one this app run started.
  attached(rowId: string): boolean;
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

// The note giving an attached manager a node's current standing instructions, first read after an app restart: the
// process may already hold them, so it is not worded as a change.
export function standingRereadNote(node: string, block: string | null): string {
  return `Current standing instructions (${node}), re-read after an app restart; they may match what you hold:\n${block ?? `No standing instructions from ${node}.`}`;
}

// Tells each manager whose process runs, once, of each node on its chains whose block differs from what the row was
// last given for it: its pin at the process start, else its last note. One `standing-changed` event through the
// mailbox per row and `check`, which leads the row's next turn and never wakes it. A node not read yet is skipped, and
// a node the row was never given counts as given null, so its first read reaches the row; a node the row was given a
// block for that leaves its chains is told as null. A pinned node's first read for an `attached` row is worded as the
// current block re-read after an app restart, since the pin of an attach holds blocks not read yet; it is still sent,
// so a change made while the app was down reaches the row. A resting row is sent nothing and what it was given is
// forgotten, since its next process start pins the current blocks. A note the mailbox refuses is logged and not sent
// again. `forget` drops what a row was given: a closed row, or one whose process ended.
export function createStandingNotes(deps: StandingNotesDeps): {
  pinned(rowId: string, nodes: readonly PinnedNode[]): void;
  check(): void;
  forget(rowId: string): void;
} {
  const { log } = deps;
  // Row id → node → the text the row was last given for it.
  const told = new Map<string, Map<string, string | null>>();
  // Row id → the nodes its pin named that have not been read since.
  const unreadPins = new Map<string, Set<string>>();

  const drop = (rowId: string): void => {
    told.delete(rowId);
    unreadPins.delete(rowId);
  };

  // Each read node of the row whose block differs from what the row was told, in the row's node order, then each node
  // the row was told a block for that has left its chains, as null; each now counted as told. `reread` marks a pinned
  // node's first read for an attached row.
  const changedNodesOf = (rowId: string): ChangedNode[] => {
    let rowTold = told.get(rowId);
    if (rowTold === undefined) {
      rowTold = new Map();
      told.set(rowId, rowTold);
    }
    const changed: ChangedNode[] = [];
    const nodes = deps.nodesOf(rowId);
    const rowUnread = unreadPins.get(rowId);
    const isAttached = deps.attached(rowId);
    for (const node of nodes) {
      if (!deps.isRead(node)) {
        continue;
      }
      const isFirstRead = rowUnread?.delete(node.node) === true;
      const block = deps.blockOf(node);
      if (block !== (rowTold.get(node.node) ?? null)) {
        changed.push({
          node: node.node,
          text: block,
          reread: isFirstRead && isAttached,
        });
        rowTold.set(node.node, block);
      }
    }
    const onChains = new Set(nodes.map(({ node }) => node));
    for (const [node, text] of rowTold) {
      if (onChains.has(node)) {
        continue;
      }
      if (text !== null) {
        changed.push({ node, text: null, reread: false });
      }
      rowTold.delete(node);
      rowUnread?.delete(node);
    }
    return changed;
  };

  const send = (rowId: string, changed: readonly ChangedNode[]): void => {
    const title = deps.title(rowId);
    log(`standing note: ${title}`);
    sendEvent(
      deps.mailbox,
      rowId,
      changed
        .map(({ node, text, reread }) =>
          reread
            ? standingRereadNote(node, text)
            : standingChangedNote(node, text),
        )
        .join('\n\n'),
      { kind: 'standing-changed', nodes: changed.map(({ node }) => node) },
      (reason) => log(`standing note not sent to ${title}: ${reason}`),
    );
  };

  return {
    pinned(rowId, nodes) {
      told.set(rowId, new Map(nodes.map(({ node, text }) => [node, text])));
      unreadPins.set(rowId, new Set(nodes.map(({ node }) => node)));
    },
    check() {
      for (const rowId of deps.managers()) {
        if (!deps.processRuns(rowId)) {
          drop(rowId);
          continue;
        }
        const changed = changedNodesOf(rowId);
        if (changed.length > 0) {
          send(rowId, changed);
        }
      }
    },
    forget(rowId) {
      drop(rowId);
    },
  };
}
