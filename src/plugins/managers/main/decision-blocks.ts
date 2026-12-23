import type { DomainBlocks } from './domain-blocks';
import type { RowNode } from './domain-tree';

export const STANDING_HEADING = 'Standing instructions';
export const DECISIONS_HEADING = 'Pinned and open decisions';

export interface NodeBlock {
  text: string;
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

export function isReadWell(read: NodeRead, node: string): boolean {
  return read.isRead(node) && !read.isProgramMissing(node);
}

export function notReadBlock({ node, owned }: RowNode): NodeBlock {
  const scope = owned ? '--own' : '--own --passed-down';
  const text = `Not read: run decision show ${node} ${scope} --brief`;
  return { text, loud: text };
}

export function blockWithNotShown(
  { node, owned }: RowNode,
  heading: string,
  kinds: RecordKinds,
  loud: string | null,
  notShown: number,
): NodeBlock | null {
  if (notShown === 0) {
    return loud === null ? null : { text: loud, loud };
  }
  const show = `decision show ${node}${owned ? '' : ' --passed-down'}${KIND_ARGS[kinds]}`;
  const line = `Not shown: ${notShown} more in force. Find one with \`decision search ${node} "<words>"\`, or list them all with \`${show}\`.`;
  return { text: `${loud ?? `${heading} (${node})`}\n${line}`, loud };
}

export function managerDecisionBlocks(
  nodes: readonly RowNode[],
  standingOf: (node: RowNode) => NodeRead,
  beyondOf: (node: RowNode) => NodeRead,
): NodeBlock[] {
  const standing = nodes.map((node) =>
    blockWithNotShown(
      node,
      STANDING_HEADING,
      'process',
      standingOf(node).textOf(node.node),
      standingOf(node).notShownOf(node.node),
    ),
  );
  const beyond = nodes.flatMap((node) => {
    const isRead =
      isReadWell(standingOf(node), node.node) &&
      isReadWell(beyondOf(node), node.node);
    return [
      blockWithNotShown(
        node,
        DECISIONS_HEADING,
        'not-process',
        beyondOf(node).textOf(node.node),
        beyondOf(node).notShownOf(node.node),
      ),
      isRead ? null : notReadBlock(node),
    ];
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
