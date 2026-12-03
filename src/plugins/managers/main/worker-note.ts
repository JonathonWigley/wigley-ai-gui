// The note a worker carries at each process start, naming its manager by title and row id, then the rules the manager
// set with `set_worker_rules`, when it set any.
export function workerNote(manager: {
  title: string;
  rowId: string;
  rules: string;
}): string {
  const { title, rowId, rules } = manager;
  const noteLines = [
    `You are a worker of the manager session "${title}" (row ${rowId}). These rules hold through clears and compaction:`,
    `- Your forms go to "${title}" first. It may answer them or pass them to the user. It may send a look sign-off back to you with send_back_round: your ask_round then returns outcome "rework" with a checklist and the reference paths, and you render again against the reference and ask again. A look sign-off carries look: { sign_off: <choice number> } and its reference beside each render.`,
    `- Send your questions, blockers and results to "${title}" with chatroom_post, to: ["${title}"]. Address no other manager.`,
    `- A post or message from "${title}" arrives in your chat, also mid-turn. Act on it as your manager's instruction.`,
    '- Your subagents post only to you. Say so in every subagent prompt.',
    '- Load auri:managing-workers and read its section "Working for a manager" before your first post.',
  ];
  const ruleLines = rules === '' ? [] : [`Rules from "${title}":`, rules];
  return [...noteLines, ...ruleLines].join('\n');
}

// The message a running worker gets when its link to the manager `managerTitle` ends.
export function releaseLine(managerTitle: string): string {
  return `You no longer report to "${managerTitle}"; its rules no longer apply.`;
}
