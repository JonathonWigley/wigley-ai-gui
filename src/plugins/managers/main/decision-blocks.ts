import type { PinnedBlock, UnreadPins } from '../../chat/contract';
import type { DomainBlocks } from './domain-blocks';
import type { RowNode } from './domain-tree';

export const STANDING_HEADING = 'Standing instructions';
export const DECISIONS_HEADING = 'Pinned and open decisions';

export type ListState = 'reading' | 'failed' | 'listed';

export interface NodeBlock {
  block: PinnedBlock;
  loud: string | null;
}

export type NodeRead = Pick<
  DomainBlocks,
  'textOf' | 'notShownOf' | 'isRead' | 'isProgramMissing' | 'isSettled'
>;

type RecordKinds = 'process' | 'not-process' | 'all';

const KIND_ARGS: Readonly<Record<RecordKinds, string>> = {
  process: ' --kind process',
  'not-process': ' --not-kind process',
  all: '',
};

const NO_LIST_TEXT = `${DECISIONS_HEADING} (your nodes)\nNot read: no domain ledger could be listed. Run decision show <node> --own --brief for a node you know.`;

export function isReadWell(
  read: Pick<DomainBlocks, 'isRead' | 'isProgramMissing'>,
  node: string,
): boolean {
  return read.isRead(node) && !read.isProgramMissing(node);
}

export function unreadKey(unread: string): string {
  return `Not read: ${unread}`;
}

export function unreadBlock(
  { node, owned }: RowNode,
  heading: string,
  saysNotRead: boolean,
): NodeBlock {
  const unread = `${heading} (${node})`;
  const scope = owned ? '--own' : '--own --passed-down';
  const text = saysNotRead
    ? `${unread}\nNot read: run decision show ${node} ${scope} --brief`
    : null;
  return { block: { unread, text }, loud: unreadKey(unread) };
}

export function unlistedDecisions(list: ListState): NodeBlock {
  const unread = `${DECISIONS_HEADING} (`;
  return {
    block: { unread, text: list === 'failed' ? NO_LIST_TEXT : null },
    loud: unreadKey(unread),
  };
}

export const UNLISTED_STANDING: UnreadPins = {
  unread: `${STANDING_HEADING} (`,
  text: null,
};

export function blockWithNotShown(
  { node, owned }: RowNode,
  heading: string,
  kinds: RecordKinds,
  loud: string | null,
  notShown: number,
): NodeBlock | null {
  if (notShown === 0) {
    return loud === null ? null : { block: loud, loud };
  }
  const show = `decision show ${node}${owned ? '' : ' --passed-down'}${KIND_ARGS[kinds]}`;
  const line = `Not shown: ${notShown} more in force. Find one with \`decision search ${node} "<words>"\`, or list them all with \`${show}\`.`;
  return { block: `${loud ?? `${heading} (${node})`}\n${line}`, loud };
}

export function managerDecisionBlocks(
  nodes: readonly RowNode[],
  standingOf: (node: RowNode) => NodeRead,
  beyondOf: (node: RowNode) => NodeRead,
): NodeBlock[] {
  const hasFailed = (read: NodeRead, node: string): boolean =>
    read.isSettled(node) && !isReadWell(read, node);
  const blockOf = (
    node: RowNode,
    heading: string,
    kinds: RecordKinds,
    read: NodeRead,
    saysNotRead: boolean,
  ): NodeBlock | null =>
    isReadWell(read, node.node)
      ? blockWithNotShown(
          node,
          heading,
          kinds,
          read.textOf(node.node),
          read.notShownOf(node.node),
        )
      : unreadBlock(node, heading, saysNotRead);
  const standing = nodes.map((node) => {
    const read = standingOf(node);
    return blockOf(
      node,
      STANDING_HEADING,
      'process',
      read,
      hasFailed(read, node.node) && !hasFailed(beyondOf(node), node.node),
    );
  });
  const beyond = nodes.map((node) => {
    const read = beyondOf(node);
    return blockOf(
      node,
      DECISIONS_HEADING,
      'not-process',
      read,
      hasFailed(read, node.node),
    );
  });
  return [...standing, ...beyond].filter((block) => block !== null);
}

export function areDecisionsSettled(
  nodes: readonly RowNode[],
  standingOf: (node: RowNode) => NodeRead,
  beyondOf: (node: RowNode) => NodeRead,
): boolean {
  return nodes.every(
    (node) =>
      standingOf(node).isSettled(node.node) &&
      beyondOf(node).isSettled(node.node),
  );
}

export function loudTexts(blocks: readonly NodeBlock[]): string[] {
  return blocks.map(({ loud }) => loud).filter((loud) => loud !== null);
}
