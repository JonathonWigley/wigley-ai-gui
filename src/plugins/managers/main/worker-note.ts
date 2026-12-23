import type { PinnedBlock, UnreadPins } from '../../chat/contract';
import type { NodeBlock } from './decision-blocks';

export interface WorkerPacket {
  areCardsRead: boolean;
  cards: string | null;
  details: readonly PinnedBlock[];
  decisions: readonly NodeBlock[];
}

export const NO_PACKET: WorkerPacket = {
  areCardsRead: true,
  cards: null,
  details: [],
  decisions: [],
};

const FALLBACK_HEADING = '# Working for a manager';

// The note a worker carries at each process start, as separate blocks, since chat matches a changed block to the one
// it replaces by its first line: the head line naming its manager by title and row id, with the worker's cards line
// under it; the app's pinned worker rules (`agent-plugin/rules/worker-of-manager.md`), when they were read, else the
// note's own short form of them; a block for each of the worker's cards; the research index of each of the manager's
// domains that has one; `manager.rules`, the worker rules and the brief of each node on the manager's chains; then each
// decisions block of the worker's packet.
export function workerNote(
  manager: { title: string; rowId: string; rules: readonly PinnedBlock[] },
  pinnedRules: string | null,
  researchIndexes: readonly PinnedBlock[],
  packet: WorkerPacket = NO_PACKET,
): readonly PinnedBlock[] {
  const { title, rowId, rules } = manager;
  const managerLine = `You are a worker of the manager session "${title}" (row ${rowId})`;
  const headLine = `${managerLine}. The rules below hold through clears and compaction.`;
  const head =
    packet.cards === null ? headLine : `${headLine}\n${packet.cards}`;
  const fallbackRules = [
    FALLBACK_HEADING,
    '',
    `- Your forms go to "${title}" first. It may answer them, settle single items from research and pass the rest to the user, or send a form back to you with send_back_round: your ask_round then returns outcome "rework" with a note naming what to research, settle or re-ask, or, for a look sign-off, a checklist and the reference paths. Put research { findings, searches, forked } on every question but a look sign-off and a question with an approves choice. A look sign-off carries look: { sign_off: <choice number> } and its reference beside each render.`,
    `- Send your questions, blockers and results to "${title}" with send_message, to: ["${title}"]. You may write to another worker of "${title}" directly; "${title}" gets a copy. Write to no other manager.`,
    `- A message from "${title}" arrives in your chat under its envelope line, also mid-turn. Act on it as your manager's instruction.`,
    '- Your subagents write only to you. Say so in every subagent prompt.',
  ].join('\n');
  const unreadRules: UnreadPins = {
    unread: FALLBACK_HEADING,
    text: fallbackRules,
  };
  return [
    packet.areCardsRead ? head : { unread: managerLine, text: head },
    pinnedRules ?? unreadRules,
    ...packet.details,
    ...researchIndexes,
    ...rules,
    ...packet.decisions.map(({ block }) => block),
  ];
}
