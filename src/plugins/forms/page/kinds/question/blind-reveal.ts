import { element } from '../../../../../shared/page/dom';
import { textButton } from '../../../../../shared/page/ui/button';
import { tag } from '../../../../../shared/page/ui/tag';
import type { Question, SavedProbe } from '../../../contract';
import { pickNumber } from '../../round-answers';
import { kindItems, QUESTION_KIND, type RoundState } from '../../round-model';
import {
  appendChoiceReason,
  appendRecommendedTag,
  type ChoiceList,
  type ReasonDeps,
} from '../card-parts';

const SETTLE_AUDIT_CHIP = 'The agent would have settled this';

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
// picked with a choice other than the agent's, and not yet kept. The Keep
// key acts only while this holds.
export function isKeepOffered(round: RoundState, index: number): boolean {
  const question = kindItems(round.round, QUESTION_KIND)[index] as
    | Question
    | undefined;
  if (question === undefined || round.keptPicks.includes(index)) {
    return false;
  }
  const pick = pickNumber(round, { kind: QUESTION_KIND, index: index + 1 });
  return (
    isRevealed(round, index) && pick >= 1 && pick !== agentPickOf(question)
  );
}

// What the reveal draws its reasons through, the Switch button's run of
// `forms.chooseAt` on the agent's pick and the Keep button's run of
// `forms.keepPickAt`, both obtained while the card builds, `showKeepKeys`,
// which appends the Keep key's hint to the Keep button.
export interface RevealDeps extends ReasonDeps {
  switchToAgentPick: () => void;
  keepPick: () => void;
  showKeepKeys: (keep: HTMLElement) => void;
}

// The reveal of the blind question `probe` names, built hidden over its drawn
// `choiceList`: the Recommended tag on the agent's choice, under it the
// rationale (blind) or the settle audit's rule under `Rule`, and a row
// appended to `answerArea` holding the settle audit's chip and the Keep and
// Switch buttons. The returned updater shows them once the question is
// revealed, and never hides them again; Keep and Switch show only while the
// pick is a choice other than the agent's, and never again once Keep is
// pressed, which saves nothing.
export function buildRevealPart(
  answerArea: HTMLElement,
  choiceList: ChoiceList,
  question: Question,
  probe: SavedProbe,
  deps: RevealDeps,
): (round: RoundState) => void {
  const agentPick = agentPickOf(question);
  const entry = choiceList.entries[agentPick - 1];
  const recommendedTag = appendRecommendedTag(choiceList.picks[agentPick - 1]);
  const isSettleAudit = probe.probe === 'settle_audit';
  const reason = isSettleAudit
    ? appendChoiceReason(entry, 'Rule', question.settle_audit?.rule ?? '', deps)
    : appendChoiceReason(entry, null, question.rationale, deps);
  const row = element('div', 'blind-reveal');
  const chip = isSettleAudit ? tag(SETTLE_AUDIT_CHIP, 'accent') : null;
  if (chip !== null) {
    row.append(chip);
  }
  const buttons = element('div', 'blind-reveal-buttons');
  const update = (round: RoundState) => {
    const revealed = isRevealed(round, probe.index);
    const isSwitchOffered = isKeepOffered(round, probe.index);
    entry.classList.toggle('is-recommended', revealed);
    recommendedTag.hidden = !revealed;
    if (reason !== null) {
      reason.hidden = !revealed;
    }
    buttons.hidden = !isSwitchOffered;
    row.hidden = !revealed || (chip === null && !isSwitchOffered);
  };
  const keep = textButton('Keep', deps.keepPick, { variant: 'secondary' });
  deps.showKeepKeys(keep);
  const switchPick = textButton('Switch', deps.switchToAgentPick, {
    variant: 'secondary',
  });
  buttons.append(keep, switchPick);
  row.append(buttons);
  answerArea.append(row);
  recommendedTag.hidden = true;
  row.hidden = true;
  if (reason !== null) {
    reason.hidden = true;
  }
  return update;
}
