import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import { decisionKnowsNoDomain } from './decision-exit';
import type { DomainBlockSource } from './domain-blocks';
import { createHeldReads } from './held-reads';

// The file in a node's domain folder whose text every worker of a manager on the node's chain carries.
const WORKER_BRIEF_FILE = 'worker-brief.md';

// The block of a node's worker rules: `Rules from <node>:`, then `output` verbatim, its trailing whitespace trimmed;
// null when nothing is left.
export function workerRulesBlock(node: string, output: string): string | null {
  const rules = output.trimEnd();
  return rules === '' ? null : `Rules from ${node}:\n${rules}`;
}

// The worker rules a node's `worker-rules.md` holds, read with `decision worker-rules <node> --show`; a read logs
// `worker rules <node>: <n> lines` when the block changed.
export const WORKER_RULES: DomainBlockSource = {
  program: 'decision',
  runName: (node) => `decision worker-rules ${node}`,
  args: (node) => ['worker-rules', node, '--show'],
  knowsNoDomain: decisionKnowsNoDomain,
  block: workerRulesBlock,
  changedLine: (node, block) =>
    `worker rules ${node}: ${ruleLineCount(block)} lines`,
};

// The block's rule lines, its heading left out; 0 for no block.
function ruleLineCount(block: string | null): number {
  return block === null ? 0 : block.split('\n').length - 1;
}

// The block of a node's worker brief: `Brief from <node>:`, then `text` verbatim, its trailing whitespace trimmed;
// null when nothing is left.
export function workerBriefBlock(node: string, text: string): string | null {
  const brief = text.trimEnd();
  return brief === '' ? null : `Brief from ${node}:\n${brief}`;
}

// Holds each node's worker brief block, read from `worker-brief.md` in the node's domain folder, so a synchronous
// reader can pin it at a process start; its reads are held as `createHeldReads` holds them. A missing file or a node
// with no folder holds null, and a failed read keeps the last good block, its line logged once. A read logs
// `worker brief <node>: <n> lines` and tells `changed` when the held value was set for the first time or to another
// value.
export interface WorkerBriefs {
  refresh(nodes: readonly string[]): void;
  ensure(nodes: readonly string[]): void;
  // The node's last good block; null before its first read, when it holds no brief, or once it is forgotten.
  textOf(node: string): string | null;
  // Whether the node holds a value, null included.
  isRead(node: string): boolean;
  // Whether a read of the node has ended, failed or not, since it was last forgotten.
  isSettled(node: string): boolean;
  dispose(): void;
}

export function createWorkerBriefs(deps: {
  files: Pick<Files, 'read'>;
  paths: Pick<Paths, 'join'>;
  // The node's domain folder; null when none is known for it.
  folderOf(node: string): string | null;
  now(): number;
  log: PluginLog;
  changed?: () => void;
  endedUnread?: () => void;
}): WorkerBriefs {
  const { log } = deps;

  const readBrief = async (node: string): Promise<string | null> => {
    const folder = deps.folderOf(node);
    if (folder === null) {
      return null;
    }
    const text = await readIfPresent(
      deps.files,
      deps.paths.join(folder, WORKER_BRIEF_FILE),
    );
    return text === null ? null : workerBriefBlock(node, text);
  };

  const reads = createHeldReads<string | null>({
    read: async (node) => ({
      kind: 'held',
      value: await readBrief(node),
      line: null,
    }),
    name: (node) => `worker brief ${node}`,
    isSame: (before, after) => before === after,
    now: () => deps.now(),
    log,
    changed(node, _before, after) {
      log(`worker brief ${node}: ${ruleLineCount(after)} lines`);
      deps.changed?.();
    },
    endedUnread() {
      deps.endedUnread?.();
    },
  });

  return {
    refresh: (nodes) => reads.refresh(nodes),
    ensure: (nodes) => reads.ensure(nodes),
    textOf: (node) => reads.valueOf(node) ?? null,
    isRead: (node) => reads.valueOf(node) !== undefined,
    isSettled: (node) => reads.isSettled(node),
    dispose: () => reads.dispose(),
  };
}
