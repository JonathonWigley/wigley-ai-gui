import { appNoteBlock } from '../../../shared/app-note';
import type { SendPrefix } from '../../chat/contract';
import type { MailboxMainExports } from '../../mailbox/contract';
import {
  type createReviewReminder,
  reviewReminderText,
} from './review-reminder';

type ReviewReminder = ReturnType<typeof createReviewReminder>;

export interface CarriedPrefixDeps extends Pick<
  ReviewReminder,
  'takenIn' | 'markReminded' | 'unmarkReminded'
> {
  isManager(rowId: string): boolean;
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
      const { forms, stages } = items;
      if (forms.length === 0 && stages.length === 0) {
        marked.delete(rowId);
        return null;
      }
      deps.markReminded(rowId, items);
      return {
        text: appNoteBlock('managers', reviewReminderText(forms, stages)),
        delivered: () => {
          marked.delete(rowId);
        },
        returned: () => deps.unmarkReminded(rowId, items),
      };
    },
  };
}
