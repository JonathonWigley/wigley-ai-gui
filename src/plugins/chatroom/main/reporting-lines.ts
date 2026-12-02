import { type Participant, sessionThread } from '../contract';

// Who reports to whom, by session row id. Names no role: chatroom's start
// builds it from another plugin's published state.
export interface ReportingLines {
  reportsTo(rowId: string): string | null; // the row the session reports to, null for none
  isReportedTo(rowId: string): boolean; // true for a session others may report to, also with none yet
  name(rowId: string): string; // the session's main agent's participant name
}

interface ReportingPost {
  from: Participant;
  to: readonly Participant[];
  thread: string;
}

function isMainAgentOf(target: Participant, rowId: string): boolean {
  return (
    target.kind === 'agent' && target.rowId === rowId && target.agentId === null
  );
}

// Whether `target` is the main agent of `reportsTo` or of a session that
// also reports to it.
function isInLineOf(
  target: Participant,
  reportsTo: string,
  lines: ReportingLines,
): boolean {
  if (target.kind !== 'agent' || target.rowId === null) {
    return false;
  }
  const isAbove = target.rowId === reportsTo;
  const isAlongside = lines.reportsTo(target.rowId) === reportsTo;
  return isAbove || isAlongside;
}

// A subagent of row `rowId` addresses only that row's main agent, and posts
// with an empty `to` only in that row's own thread.
function subagentRefusal(
  post: ReportingPost,
  rowId: string,
  lines: ReportingLines,
): string | null {
  const starter = lines.name(rowId);
  const refusedTarget = post.to.find(
    (target) => !isMainAgentOf(target, rowId),
  );
  if (refusedTarget !== undefined) {
    return `a subagent posts only to the session that started it: address "${starter}" instead of "${refusedTarget.name}".`;
  }
  const isOwnThread = post.thread === sessionThread(rowId);
  if (post.to.length === 0 && !isOwnThread) {
    return `a subagent posts with an empty to only in thread ${sessionThread(rowId)}: leave thread and replyTo out, or address "${starter}".`;
  }
  return null;
}

// A session that reports to `reportsTo` addresses that session and the
// sessions that also report to it, and posts with an empty `to` only in its
// own thread.
function reportingSessionRefusal(
  post: ReportingPost,
  rowId: string,
  reportsTo: string,
  lines: ReportingLines,
): string | null {
  const above = lines.name(reportsTo);
  const refusedTarget = post.to.find(
    (target) => !isInLineOf(target, reportsTo, lines),
  );
  if (refusedTarget !== undefined) {
    return `"${refusedTarget.name}" is outside your reporting line: you report to "${above}". Address "${above}", or a session that also reports to "${above}".`;
  }
  const isOwnThread = post.thread === sessionThread(rowId);
  if (post.to.length === 0 && !isOwnThread) {
    return `a session that reports to "${above}" posts with an empty to only in its own thread ${sessionThread(rowId)}: leave thread and replyTo out, or address "${above}".`;
  }
  return null;
}

// A session others report to addresses anyone but a session that reports to
// another.
function reportedToRefusal(
  post: ReportingPost,
  rowId: string,
  lines: ReportingLines,
): string | null {
  for (const target of post.to) {
    const targetReportsTo =
      target.rowId === null ? null : lines.reportsTo(target.rowId);
    if (targetReportsTo !== null && targetReportsTo !== rowId) {
      const other = lines.name(targetReportsTo);
      return `"${target.name}" reports to "${other}": address "${other}" instead.`;
    }
  }
  return null;
}

// Why an agent's post leaves the sender's reporting lines, naming whom to
// address instead, or null when it stays inside them. Every other sender, and
// a session that neither reports nor is reported to, is never refused.
export function reportingRefusal(
  post: { from: Participant; to: readonly Participant[]; thread: string },
  lines: ReportingLines,
): string | null {
  const { from } = post;
  if (from.kind !== 'agent' || from.rowId === null) {
    return null;
  }
  if (from.agentId !== null) {
    return subagentRefusal(post, from.rowId, lines);
  }
  const reportsTo = lines.reportsTo(from.rowId);
  if (reportsTo !== null) {
    return reportingSessionRefusal(post, from.rowId, reportsTo, lines);
  }
  return lines.isReportedTo(from.rowId)
    ? reportedToRefusal(post, from.rowId, lines)
    : null;
}
