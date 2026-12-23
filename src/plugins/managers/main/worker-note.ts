// What a worker's note carries of the worker's own cards: its cards line and its
// cards block, each null for none, and one decisions block per node on its cards' domains' chains.
export interface WorkerPacket {
  cards: string | null;
  details: string | null;
  decisions: readonly string[];
}

export const NO_PACKET: WorkerPacket = {
  cards: null,
  details: null,
  decisions: [],
};

// The note a worker carries at each process start, as separate blocks: the head line naming its manager by title and
// row id, the worker's cards line and the app's pinned worker rules (`agent-plugin/rules/worker-of-manager.md`), when
// they were read, else the note's own short form of them; then the worker's cards block, when it has one; then the
// research index of the manager's domains, when they have one; then `manager.rules`, the worker rules and briefs of the nodes on the manager's chains, when any holds
// rules; then each decisions block of the worker's packet.
export function workerNote(
  manager: { title: string; rowId: string; rules: string },
  pinnedRules: string | null,
  researchIndex: string | null,
  packet: WorkerPacket = NO_PACKET,
): readonly string[] {
  const { title, rowId, rules } = manager;
  const headLine = `You are a worker of the manager session "${title}" (row ${rowId}). These rules hold through clears and compaction:`;
  const cardsLines = packet.cards === null ? [] : [packet.cards];
  const fallbackLines = [
    `- Your forms go to "${title}" first. It may answer them, settle single items from research and pass the rest to the user, or send a form back to you with send_back_round: your ask_round then returns outcome "rework" with a note naming what to research, settle or re-ask, or, for a look sign-off, a checklist and the reference paths. Put research { findings, searches, forked } on every question but a look sign-off and a question with an approves choice. A look sign-off carries look: { sign_off: <choice number> } and its reference beside each render.`,
    `- Send your questions, blockers and results to "${title}" with send_message, to: ["${title}"]. You may write to another worker of "${title}" directly; "${title}" gets a copy. Write to no other manager.`,
    `- A message from "${title}" arrives in your chat under its envelope line, also mid-turn. Act on it as your manager's instruction.`,
    '- Your subagents write only to you. Say so in every subagent prompt.',
  ];
  const pinnedLines = pinnedRules === null ? fallbackLines : ['', pinnedRules];
  return [
    [headLine, ...cardsLines, ...pinnedLines].join('\n'),
    ...(packet.details === null ? [] : [packet.details]),
    ...(researchIndex === null ? [] : [researchIndex]),
    ...(rules === '' ? [] : [rules]),
    ...packet.decisions,
  ];
}

// The note giving an attached worker its current `note`, first read after an app restart: the process may already
// hold it, so it is not worded as a change.
export function workerRereadNote(note: string): string {
  return `Current worker rules, re-read after an app restart; they may match what you hold:\n${note}`;
}

// The message a running worker gets when its link to the manager `managerTitle` ends.
export function releaseLine(managerTitle: string): string {
  return `You no longer report to "${managerTitle}"; its rules no longer apply.`;
}
