import type { Disposable } from '../../../contracts/disposable';
import type { CardId, Initiative } from '../contract';
import type { CardWants } from './card-wants';
import type { PlanFolders } from './plan-folders';

type PlanCard = Pick<Initiative, 'id' | 'open' | 'ask' | 'plan'>;

export interface PlanLinksDeps {
  folders: PlanFolders;
  wants: Pick<CardWants, 'cardsOf' | 'setPlan'>;
  cards(): readonly PlanCard[];
  takesCards(row: string): boolean;
  link(row: string, cards: readonly CardId[]): void;
  firstListShown: Promise<void>;
}

export interface PlanLinks {
  reported(row: string, folder: string): void;
  gone(row: string): void;
  back(row: string, folder: string): void;
  linked(row: string, cards: readonly CardId[]): void;
  forget(row: string): void;
  rename(renamed: ReadonlyMap<CardId, CardId>): void;
}

interface Report {
  folder: string;
  isGone: boolean;
}

export function createPlanLinks(deps: PlanLinksDeps): PlanLinks & Disposable {
  const { folders, wants } = deps;
  const reports = new Map<string, Report>();
  let lastSetBy = new Map<CardId, string>();

  const reportOf = (row: string): Report | undefined =>
    deps.takesCards(row) ? reports.get(row) : undefined;

  const openCardsOf = (row: string): CardId[] => {
    const held = wants.cardsOf(row);
    return deps
      .cards()
      .filter((card) => card.open && held.includes(card.id))
      .map(({ id }) => id);
  };

  const setPlans = (
    row: string,
    cards: readonly CardId[],
    folder: string | null,
  ): void => {
    for (const card of cards) {
      lastSetBy.set(card, row);
      wants.setPlan(card, folder);
    }
  };

  const linkMatches = async (row: string, report: Report): Promise<void> => {
    await deps.firstListShown;
    const named = new Set(plannedCardsOf(deps.cards()).map(({ plan }) => plan));
    const matched = await folders.matching(report.folder, [...named]);
    if (reportOf(row) !== report) {
      return;
    }
    const held = wants.cardsOf(row);
    const linking = plannedCardsOf(deps.cards())
      .filter(({ id, plan }) => matched.has(plan) && !held.includes(id))
      .map(({ id }) => id);
    if (linking.length > 0) {
      deps.link(row, linking);
    }
    if (!report.isGone) {
      setPlans(row, openCardsOf(row), report.folder);
    }
  };

  return {
    reported(row, folder) {
      if (!deps.takesCards(row)) {
        reports.delete(row);
        return;
      }
      const report: Report = { folder, isGone: false };
      reports.set(row, report);
      void linkMatches(row, report);
    },
    gone(row) {
      const report = reportOf(row);
      if (report === undefined || report.isGone) {
        return;
      }
      report.isGone = true;
      const setByRow = openCardsOf(row).filter(
        (card) => lastSetBy.get(card) === row,
      );
      setPlans(row, setByRow, null);
    },
    back(row, folder) {
      const report = reportOf(row);
      if (report === undefined || !report.isGone) {
        return;
      }
      report.folder = folder;
      report.isGone = false;
      const notSetByOthers = openCardsOf(row).filter(
        (card) => (lastSetBy.get(card) ?? row) === row,
      );
      setPlans(row, notSetByOthers, folder);
    },
    linked(row, cards) {
      const report = reportOf(row);
      if (report === undefined || report.isGone) {
        return;
      }
      const taking = openCardsOf(row).filter((card) => cards.includes(card));
      setPlans(row, taking, report.folder);
    },
    forget(row) {
      reports.delete(row);
      for (const [card, setter] of lastSetBy) {
        if (setter === row) {
          lastSetBy.delete(card);
        }
      }
    },
    rename(renamed) {
      lastSetBy = new Map(
        [...lastSetBy].map(([card, row]) => [renamed.get(card) ?? card, row]),
      );
    },
    dispose() {
      reports.clear();
      lastSetBy.clear();
    },
  };
}

function plannedCardsOf(
  cards: readonly PlanCard[],
): { id: CardId; plan: string }[] {
  return cards.flatMap(({ id, open, ask, plan }) =>
    open && ask === null && plan !== null ? [{ id, plan }] : [],
  );
}
