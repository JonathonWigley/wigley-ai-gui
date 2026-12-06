import type { AgentSender, LinesState } from '../contract';

export function isManager(rowId: string, lines: LinesState): boolean {
  return Object.hasOwn(lines.managers, rowId);
}

// The row's manager: null for a manager, and for a row no manager holds.
export function managerOf(rowId: string, lines: LinesState): string | null {
  if (isManager(rowId, lines)) {
    return null;
  }
  return lines.workers[rowId] ?? null;
}

function subagentRefusal(from: AgentSender, target: string): string | null {
  return target === from.rowId
    ? null
    : `a subagent writes only to the session that started it: write to "${from.title}"`;
}

// Why a main agent may not write to `target`, naming whom to write to; null
// when it may.
function mainAgentRefusal(
  rowId: string,
  target: string,
  lines: LinesState,
  titleOf: (rowId: string) => string,
): string | null {
  if (target === rowId) {
    return 'write to another session';
  }
  const ownManager = managerOf(rowId, lines);
  const targetManager = managerOf(target, lines);
  if (ownManager !== null) {
    const isInOwnTeam = target === ownManager || targetManager === ownManager;
    if (isInOwnTeam) {
      return null;
    }
    return targetManager !== null
      ? `"${titleOf(target)}" reports to "${titleOf(targetManager)}": write to your manager "${titleOf(ownManager)}"`
      : `you report to "${titleOf(ownManager)}": write to "${titleOf(ownManager)}" or another of its workers`;
  }
  const isOwnWorker = isManager(rowId, lines) && targetManager === rowId;
  const isUnmanaged = targetManager === null;
  if (isUnmanaged || isOwnWorker) {
    return null;
  }
  return `"${titleOf(target)}" reports to "${titleOf(targetManager)}": write to "${titleOf(targetManager)}"`;
}

// Why `from` may not write to `to` along the reporting lines, naming whom to
// write to instead; null when it may write to every target. The first
// target refused, in `to` order, gives the refusal.
export function refusalOf(
  from: AgentSender,
  to: readonly string[],
  lines: LinesState,
  titleOf: (rowId: string) => string,
): string | null {
  for (const target of to) {
    const refusal =
      from.agentId !== null
        ? subagentRefusal(from, target)
        : mainAgentRefusal(from.rowId, target, lines, titleOf);
    if (refusal !== null) {
      return refusal;
    }
  }
  return null;
}

// The manager rows a message from `from` to `to` is copied to: a main agent
// that is a worker of M, writing to another worker of M, copies M unless M is
// among the targets.
export function managerCopiesOf(
  from: AgentSender,
  to: readonly string[],
  lines: LinesState,
): readonly string[] {
  const manager = managerOf(from.rowId, lines);
  const isSubagent = from.agentId !== null;
  const isManagerWrittenTo = manager !== null && to.includes(manager);
  if (isSubagent || manager === null || isManagerWrittenTo) {
    return [];
  }
  const isToPeer = to.some(
    (target) => target !== from.rowId && managerOf(target, lines) === manager,
  );
  return isToPeer ? [manager] : [];
}
