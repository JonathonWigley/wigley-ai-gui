import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import { errorText } from '../../../shared/error-text';
import { decisionKnowsNoDomain } from './decision-exit';
import type { DomainBlockSource } from './domain-blocks';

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
// reader can pin it at a process start. `refresh` reads every listed node again and forgets each node not listed;
// `ensure` reads only listed nodes holding no value with no read in flight. Only a node's latest read is held: a
// missing file or a node with no folder holds null, and a failed read keeps the last good block, its line logged
// once. A read logs `worker brief <node>: <n> lines` and tells `changed` when the held value was set for the first
// time or to another value. `dispose` drops every read still in flight.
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

// What one read found: a block to hold, null to hold, or a failure that keeps the last good block.
type BriefOutcome =
  | { kind: 'read'; block: string | null }
  | { kind: 'kept'; line: string };

export function createWorkerBriefs(deps: {
  files: Pick<Files, 'read'>;
  paths: Pick<Paths, 'join'>;
  // The node's domain folder; null when none is known for it.
  folderOf(node: string): string | null;
  log: PluginLog;
  changed?: () => void;
}): WorkerBriefs {
  const { log } = deps;
  const blocks = new Map<string, string | null>();
  const settled = new Set<string>();
  // Each node's latest read in flight, by its number; a read that is no longer the latest holds nothing.
  const inFlight = new Map<string, number>();
  const logged = new Set<string>();
  let reads = 0;
  let disposed = false;

  const logOnce = (line: string) => {
    if (!logged.has(line)) {
      logged.add(line);
      log(line);
    }
  };

  const readBrief = async (node: string): Promise<BriefOutcome> => {
    const folder = deps.folderOf(node);
    if (folder === null) {
      return { kind: 'read', block: null };
    }
    try {
      const text = await readIfPresent(
        deps.files,
        deps.paths.join(folder, WORKER_BRIEF_FILE),
      );
      return {
        kind: 'read',
        block: text === null ? null : workerBriefBlock(node, text),
      };
    } catch (error) {
      return {
        kind: 'kept',
        line: `worker brief ${node} not read: ${errorText(error)}`,
      };
    }
  };

  const hold = (node: string, outcome: BriefOutcome): void => {
    settled.add(node);
    if (outcome.kind === 'kept') {
      logOnce(outcome.line);
      return;
    }
    const isChanged = !blocks.has(node) || blocks.get(node) !== outcome.block;
    blocks.set(node, outcome.block);
    if (!isChanged) {
      return;
    }
    log(`worker brief ${node}: ${ruleLineCount(outcome.block)} lines`);
    try {
      deps.changed?.();
    } catch (error) {
      logOnce(
        `worker brief ${node} changed callback failed: ${errorText(error)}`,
      );
    }
  };

  const requestRead = (node: string): void => {
    reads += 1;
    const readNumber = reads;
    inFlight.set(node, readNumber);
    void readBrief(node).then((outcome) => {
      if (disposed || inFlight.get(node) !== readNumber) {
        return;
      }
      inFlight.delete(node);
      hold(node, outcome);
    });
  };

  return {
    refresh(nodes) {
      if (disposed) {
        return;
      }
      const listed = new Set(nodes);
      const held = new Set([...blocks.keys(), ...settled, ...inFlight.keys()]);
      for (const node of held) {
        if (!listed.has(node)) {
          blocks.delete(node);
          settled.delete(node);
          inFlight.delete(node);
        }
      }
      for (const node of listed) {
        requestRead(node);
      }
    },
    ensure(nodes) {
      if (disposed) {
        return;
      }
      for (const node of new Set(nodes)) {
        if (!blocks.has(node) && !inFlight.has(node)) {
          requestRead(node);
        }
      }
    },
    textOf: (node) => blocks.get(node) ?? null,
    isRead: (node) => blocks.has(node),
    isSettled: (node) => settled.has(node),
    dispose() {
      disposed = true;
    },
  };
}
