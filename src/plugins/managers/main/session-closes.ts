import type { Timers } from '../../../contracts/ambient';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { firstLine } from '../../../shared/first-line';
import { TIMED_OUT, withinDeadline } from '../../../shared/within-deadline';
import {
  type MailboxMainExports,
  type RowMail,
  senderRowOf,
} from '../../mailbox/contract';
import {
  CHECKLIST_DECLARED,
  type DeclaredWorkflow,
  type SessionFlow,
} from '../../workflow/contract';
import type { CardId, Initiative } from '../contract';
import type { CardSync } from './card-sync';
import type { CardWants } from './card-wants';
import { sendEvent } from './send-event';
import { stoppedLineOf } from './stopped-line';

const CLOSE_READS_DEADLINE_MS = 5_000;
const CARD_LABEL_MAX = 200;

export interface SessionClosesDeps {
  sync: Pick<CardSync, 'isLedgerHeld'> &
    Pick<CardWants, 'cardsOf' | 'rowsOf' | 'forget' | 'takeKept'>;
  mailbox: Pick<MailboxMainExports, 'messagesOf' | 'send'>;
  isOpenRow(rowId: string): boolean;
  isManager(rowId: string): boolean;
  titleOf(rowId: string): string;
  flowOf(rowId: string): SessionFlow | undefined;
  declaredWorkflowOf(workflow: string): DeclaredWorkflow | undefined;
  managerOfWorker(rowId: string): string | null;
  managerOfCard(card: CardId): string | null;
  shownCard(card: CardId): Initiative | null;
  refreshCardsOf(managerRow: string): Promise<unknown>;
  linkResumed(rowId: string, cards: readonly CardId[]): void;
  firstListShown: Promise<void>;
  queued(change: () => void): Promise<void>;
  now(): number;
  timers: Timers;
  log: PluginLog;
}

export interface SessionCloses {
  seen(rowId: string, title: string, hostSessionId: string | null): void;
  lastTitleOf(rowId: string): string | null;
  closed(rowId: string): void;
  isClosing(rowId: string): boolean;
  stopMovingCards(rowId: string): void;
  movesCards(rowId: string): boolean;
  whileResultCloses(
    workerRow: string,
    work: (willClose: (cards: readonly CardId[]) => void) => Promise<void>,
  ): Promise<void>;
  resumed(rowId: string, hostSessionId: string): void;
}

interface SeenRow {
  title: string;
  hostSessionId: string | null;
}

interface RunningClose {
  hostSessionId: string | null;
  movesCards: boolean;
  ended: Promise<void>;
}

interface Resume {
  hostSessionId: string;
}

export function createSessionCloses(deps: SessionClosesDeps): SessionCloses {
  const { sync, log } = deps;
  const seenRows = new Map<string, SeenRow>();
  const closes = new Map<string, RunningClose>();
  const resuming = new Map<string, Resume>();
  const resultsInHand = new Map<string, Set<Promise<readonly CardId[]>>>();

  const stageLabelOf = (flow: SessionFlow): string | null => {
    const declared =
      flow.workflow === CHECKLIST_DECLARED.id
        ? CHECKLIST_DECLARED
        : deps.declaredWorkflowOf(flow.workflow);
    const stage = declared?.decl.stages.find(({ id }) => id === flow.stage);
    return stage?.label ?? null;
  };

  const readForClose = async <T>(
    closedTitle: string,
    subject: string,
    work: Promise<T>,
  ): Promise<T | null> => {
    try {
      const read = await withinDeadline(
        work,
        deps.timers,
        CLOSE_READS_DEADLINE_MS,
      );
      if (read !== TIMED_OUT) {
        return read;
      }
      log(`close of ${closedTitle}: ${subject} not read: timed out`);
    } catch (error) {
      log(`close of ${closedTitle}: ${subject} not read: ${errorText(error)}`);
    }
    return null;
  };

  const tellManagersOfStoppedCards = (
    closedRow: string,
    closedTitle: string,
    line: string,
    managersAtClose: ReadonlyMap<CardId, string | null>,
    closedByResult: ReadonlySet<CardId>,
  ): void => {
    const stoppedByManager = new Map<string, Initiative[]>();
    for (const cardId of sync.cardsOf(closedRow)) {
      const card = deps.shownCard(cardId);
      const isWorkInProgress =
        card !== null &&
        card.open &&
        card.state === 'in progress' &&
        card.ask === null;
      const isHeldByOtherRow = sync
        .rowsOf(cardId)
        .some((row) => row !== closedRow);
      if (!isWorkInProgress || isHeldByOtherRow || closedByResult.has(cardId)) {
        continue;
      }
      const manager = managersAtClose.get(cardId) ?? deps.managerOfCard(cardId);
      if (manager === null) {
        log(
          `close of ${closedTitle}: cards-stopped on ${cardId} not sent: no manager`,
        );
        continue;
      }
      const stopped = stoppedByManager.get(manager) ?? [];
      stoppedByManager.set(manager, [...stopped, card]);
    }
    for (const [manager, cards] of stoppedByManager) {
      const body = [
        `"${closedTitle}" closed. No session works on these cards now:`,
        ...cards.map(
          ({ id, title, text }) =>
            `- ${id} · ${title ?? firstLine(text, CARD_LABEL_MAX)}: ${line}`,
        ),
      ].join('\n');
      sendEvent(
        deps.mailbox,
        manager,
        body,
        {
          kind: 'cards-stopped',
          workerTitle: closedTitle,
          cards: cards.map(({ id }) => ({ id, stopped: line })),
        },
        (reason) =>
          log(
            `close of ${closedTitle}: cards-stopped to ${manager} not sent: ${reason}`,
          ),
      );
    }
  };

  const unlinkClosedRow = async (
    rowId: string,
    hostSessionId: string | null,
  ): Promise<void> => {
    const flow = deps.flowOf(rowId);
    const step = flow === undefined ? null : stageLabelOf(flow);
    const plan = flow?.plan?.dir ?? null;
    const title = deps.titleOf(rowId);
    const managerRow = deps.managerOfWorker(rowId);
    const closingByResult = Promise.all(resultsInHand.get(rowId) ?? []);
    const managersAtClose = new Map(
      sync
        .cardsOf(rowId)
        .map((card): [CardId, string | null] => [
          card,
          deps.managerOfCard(card),
        ]),
    );
    const cardManagers = [...new Set(managersAtClose.values())].filter(
      (manager) => manager !== null,
    );
    const lastSentRead =
      managerRow === null || managersAtClose.size === 0
        ? null
        : readForClose(
            title,
            'last message',
            deps.mailbox
              .messagesOf(rowId, deps.now())
              .then((mail) => lastSentOf(mail, rowId, managerRow)),
          );
    await Promise.all(
      cardManagers.map((manager) =>
        readForClose(
          title,
          `cards of ${deps.titleOf(manager)}`,
          deps.refreshCardsOf(manager),
        ),
      ),
    );
    const line = stoppedLineOf({ step, plan, lastSent: await lastSentRead });
    const closedByResult = new Set((await closingByResult).flat());
    await deps.queued(() => {
      tellManagersOfStoppedCards(
        rowId,
        title,
        line,
        managersAtClose,
        closedByResult,
      );
      sync.forget(rowId, { session: hostSessionId, stoppedOf: () => line });
      closes.delete(rowId);
      if (!deps.isOpenRow(rowId)) {
        seenRows.delete(rowId);
      }
    });
  };

  const runningClosesOf = (hostSessionId: string): Promise<void>[] =>
    [...closes.values()]
      .filter((close) => close.hostSessionId === hostSessionId)
      .map(({ ended }) => ended);

  const linkKeptCards = async (
    rowId: string,
    resume: Resume,
  ): Promise<void> => {
    await deps.firstListShown;
    await Promise.all(runningClosesOf(resume.hostSessionId));
    await deps.queued(() => {
      if (resuming.get(rowId) !== resume) {
        return;
      }
      resuming.delete(rowId);
      if (deps.isManager(rowId)) {
        return;
      }
      const cards = sync
        .takeKept(resume.hostSessionId)
        .filter(
          (card) =>
            deps.shownCard(card)?.open === true || sync.isLedgerHeld(card),
        );
      if (cards.length > 0) {
        deps.linkResumed(rowId, cards);
      }
    });
  };

  return {
    seen(rowId, title, hostSessionId) {
      seenRows.set(rowId, {
        title,
        hostSessionId:
          hostSessionId ?? seenRows.get(rowId)?.hostSessionId ?? null,
      });
    },
    lastTitleOf: (rowId) => seenRows.get(rowId)?.title ?? null,
    closed(rowId) {
      resuming.delete(rowId);
      if (closes.has(rowId)) {
        return;
      }
      const hostSessionId = seenRows.get(rowId)?.hostSessionId ?? null;
      const close: RunningClose = {
        hostSessionId,
        movesCards: true,
        ended: Promise.resolve(),
      };
      closes.set(rowId, close);
      close.ended = unlinkClosedRow(rowId, hostSessionId);
    },
    isClosing: (rowId) => closes.has(rowId),
    stopMovingCards(rowId) {
      const close = closes.get(rowId);
      if (close !== undefined) {
        close.movesCards = false;
      }
    },
    movesCards: (rowId) => closes.get(rowId)?.movesCards ?? true,
    async whileResultCloses(workerRow, work) {
      let settleCards: (cards: readonly CardId[]) => void = () => undefined;
      const cards = new Promise<readonly CardId[]>((resolve) => {
        settleCards = resolve;
      });
      const inHand =
        resultsInHand.get(workerRow) ?? new Set<Promise<readonly CardId[]>>();
      inHand.add(cards);
      resultsInHand.set(workerRow, inHand);
      try {
        await work(settleCards);
      } finally {
        settleCards([]);
        inHand.delete(cards);
        if (inHand.size === 0) {
          resultsInHand.delete(workerRow);
        }
      }
    },
    resumed(rowId, hostSessionId) {
      const resume: Resume = { hostSessionId };
      resuming.set(rowId, resume);
      void linkKeptCards(rowId, resume);
    },
  };
}

function lastSentOf(
  mail: readonly RowMail[],
  fromRow: string,
  toRow: string,
): string | null {
  const last = mail.findLast(
    ({ message }) =>
      senderRowOf(message) === fromRow && message.to.includes(toRow),
  );
  return last?.message.subject ?? null;
}
