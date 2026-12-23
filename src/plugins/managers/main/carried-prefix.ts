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
  'takenIn' | 'markReminded' | 'unmarkReminded' | 'unremind'
> {
  isManager(rowId: string): boolean;
  isRestarting(rowId: string): boolean;
  mailbox: Pick<MailboxMainExports, 'dropOwed'>;
}

export interface CarriedPrefix {
  carried(rowId: string): void;
  forget(rowId: string): void;
  sessionChanged(rowId: string): void;
  isMarked(rowId: string): boolean;
  read(row: { rowId: string }): SendPrefix | null;
}

export function createCarriedPrefix(deps: CarriedPrefixDeps): CarriedPrefix {
  const marked = new Set<string>();
  const inFlight = new Set<string>();

  return {
    carried(rowId) {
      if (!deps.isManager(rowId) || !deps.isRestarting(rowId)) {
        return;
      }
      marked.add(rowId);
      deps.unremind(rowId);
      deps.mailbox.dropOwed(rowId, 'review-reminder');
    },
    forget(rowId) {
      marked.delete(rowId);
      inFlight.delete(rowId);
    },
    sessionChanged(rowId) {
      if (!inFlight.has(rowId) && !deps.isRestarting(rowId)) {
        marked.delete(rowId);
      }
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
      inFlight.add(rowId);
      return {
        text: appNoteBlock('managers', reviewReminderText(forms, stages)),
        delivered: () => {
          marked.delete(rowId);
          inFlight.delete(rowId);
        },
        returned: () => {
          inFlight.delete(rowId);
          deps.unmarkReminded(rowId, items);
        },
      };
    },
  };
}
