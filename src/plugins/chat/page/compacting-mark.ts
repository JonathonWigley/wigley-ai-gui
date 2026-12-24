import { element } from '../../../shared/page/dom';
import type { ChatSessionState } from '../contract';
import type { WorkingInput } from '../layouts/layout';
import { dockSummary } from './working-turn';

// A chat-only row's compacting mark on its message box: while the session
// compacts the box takes `is-compacting`, and while the box also holds
// no text, its `chat-box-compacting-hint` reads `Compacting… <m:ss>`, or
// `Restarting… <m:ss>` for a restart, where the draft starts. A full row draws
// neither, and no row does in the note step before a restart.
export interface CompactingMark {
  // Shows the mark for the row's state, the activity dock's input, whose time
  // the hint reads, and the box's text.
  show(
    state: Pick<ChatSessionState, 'chatOnly' | 'compaction'>,
    dock: WorkingInput | null,
    text: string,
  ): void;
}

export function createCompactingMark(box: HTMLElement): CompactingMark {
  const hint = element('span', 'chat-box-compacting-hint');
  hint.hidden = true;
  box.append(hint);
  return {
    show(state, dock, text) {
      const isCompacting =
        state.chatOnly &&
        state.compaction !== null &&
        state.compaction.trigger !== 'note';
      box.classList.toggle('is-compacting', isCompacting);
      const time = isCompacting ? dockSummary(dock) : null;
      const isHintShown = time !== null && text === '';
      hint.hidden = !isHintShown;
      const word =
        state.compaction?.trigger === 'restart' ? 'Restarting…' : 'Compacting…';
      hint.textContent = isHintShown ? `${word} ${time}` : '';
    },
  };
}
