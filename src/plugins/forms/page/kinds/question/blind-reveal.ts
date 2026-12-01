import { element } from '../../../../../shared/page/dom';
import { textButton } from '../../../../../shared/page/ui/button';
import { tag } from '../../../../../shared/page/ui/tag';
import type { Question, SavedProbe } from '../../../contract';
import type { RoundState } from '../../round-model';
import {
  appendChoiceReason,
  appendRecommendedTag,
  type ChoiceList,
  type ReasonDeps,
} from '../card-parts';

export { blindProbeOf } from '../../../contract';

const SETTLE_AUDIT_CHIP = 'The agent would have settled this';

// The choice the agent would take on a blind question: a settle audit's
// would-be pick, else its recommendation.
export function agentPickOf(question: Question, probe: SavedProbe): number {
  const isSettleAudit = probe.probe === 'settle_audit';
  return isSettleAudit && question.settle_audit !== undefined
    ? question.settle_audit.would_pick
    : question.recommend;
}

// Whether blind question `index` (0-based) has its first pick recorded, so
// its card shows the agent's pick.
export function isRevealed(round: RoundState, index: number): boolean {
  return round.probePicks.some((pick) => pick.index === index);
}

// What the reveal draws its reasons through, the Switch button's run of
// `forms.chooseAt` on the agent's pick, obtained while the card builds, and
// the card item's current pick, 1-based, 0 for none.
export interface RevealDeps extends ReasonDeps {
  switchToAgentPick: () => void;
  pickOf(round: RoundState): number;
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
  const agentPick = agentPickOf(question, probe);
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
  let isKept = false;
  let shown: RoundState | null = null;
  const update = (round: RoundState) => {
    shown = round;
    const revealed = isRevealed(round, probe.index);
    const pick = deps.pickOf(round);
    const isSwitchOffered =
      revealed && !isKept && pick >= 1 && pick !== agentPick;
    entry.classList.toggle('is-recommended', revealed);
    recommendedTag.hidden = !revealed;
    if (reason !== null) {
      reason.hidden = !revealed;
    }
    buttons.hidden = !isSwitchOffered;
    row.hidden = !revealed || (chip === null && !isSwitchOffered);
  };
  const keep = textButton(
    'Keep',
    () => {
      isKept = true;
      if (shown !== null) {
        update(shown);
      }
    },
    { variant: 'secondary' },
  );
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
