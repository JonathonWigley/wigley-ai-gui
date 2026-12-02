import type { Question } from '../contract';
import { kindItems, QUESTION_KIND, type RoundState } from './round-model';

// The model rules of a blind question's probe: what the reducer and the card
// both read, kept apart from the card's DOM.

// The choice the agent would take on a blind question: its recommendation
// (a settle audit's would-be pick always equals it).
export function agentPickOf(question: Question): number {
  return question.recommend;
}

// Whether blind question `index` (0-based) has its first pick recorded, so
// its card shows the agent's pick.
export function isRevealed(round: RoundState, index: number): boolean {
  return round.probePicks.some((pick) => pick.index === index);
}

// Whether blind question `index` (0-based) offers Keep and Switch: revealed,
// picked with a choice other than the agent's, and not yet kept. `pick` is
// the question's 1-based pick number (`pickNumber`), 0 for none. The Keep key
// acts only while this holds.
export function isKeepOffered(
  round: RoundState,
  index: number,
  pick: number,
): boolean {
  const question = kindItems(round.round, QUESTION_KIND)[index] as
    | Question
    | undefined;
  if (question === undefined || round.keptPicks.includes(index)) {
    return false;
  }
  return (
    isRevealed(round, index) && pick >= 1 && pick !== agentPickOf(question)
  );
}
