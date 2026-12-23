import { appNoteBlock } from '../../../shared/app-note';
import type { SendPrefix } from '../../chat/contract';
import type { MailboxMainExports } from '../../mailbox/contract';
import { type DecisionPinsDeps, decisionsText } from './decision-pins';
import {
  type createReviewReminder,
  reviewReminderText,
  type TakenIn,
} from './review-reminder';

type ReviewReminder = ReturnType<typeof createReviewReminder>;

export interface CarriedPrefixDeps
  extends
    Pick<DecisionPinsDeps, 'isManager' | 'nodesOf' | 'blockOf' | 'isEmpty'>,
    Pick<ReviewReminder, 'takenIn' | 'markReminded' | 'unmarkReminded'> {
  mailbox: Pick<MailboxMainExports, 'dropOwed'>;
}

export interface CarriedPrefix {
  carried(rowId: string): void;
  forget(rowId: string): void;
  isMarked(rowId: string): boolean;
  read(row: { rowId: string }): SendPrefix | null;
}

export function createCarriedPrefix(deps: CarriedPrefixDeps): CarriedPrefix {
  const marked = new Set<string>();

  return {
    carried(rowId) {
      if (!deps.isManager(rowId)) {
        return;
      }
      marked.add(rowId);
      deps.mailbox.dropOwed(rowId, 'decisions-pinned');
      deps.mailbox.dropOwed(rowId, 'review-reminder');
    },
    forget(rowId) {
      marked.delete(rowId);
    },
    isMarked: (rowId) => marked.has(rowId),
    read({ rowId }) {
      if (!marked.has(rowId)) {
        return null;
      }
      const items = deps.takenIn(rowId);
      const text = carriedText(rowId, items, deps);
      if (text === null) {
        marked.delete(rowId);
        return null;
      }
      deps.markReminded(rowId, items);
      return {
        text: appNoteBlock('managers', text),
        delivered: () => {
          marked.delete(rowId);
        },
        returned: () => deps.unmarkReminded(rowId, items),
      };
    },
  };
}

function carriedText(
  rowId: string,
  { forms, stages }: TakenIn,
  deps: Pick<CarriedPrefixDeps, 'nodesOf' | 'blockOf' | 'isEmpty'>,
): string | null {
  const nodes = deps.nodesOf(rowId);
  const parts: string[] = [];
  if (nodes.length > 0) {
    parts.push(decisionsText('restart', nodes, deps));
  }
  if (forms.length > 0 || stages.length > 0) {
    parts.push(reviewReminderText(forms, stages));
  }
  return parts.length === 0 ? null : parts.join('\n\n');
}
