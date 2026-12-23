import { type CardId, cardIdOf, cardRefOf } from '../contract';

export function ledgerFolderOf(
  ledger: string,
  aliases: ReadonlyMap<string, string>,
): string {
  return aliases.get(ledger) ?? ledger;
}

export function folderCardIdOf(
  card: CardId,
  aliases: ReadonlyMap<string, string>,
): CardId | null {
  const ref = cardRefOf(card);
  if (ref === null || !aliases.has(ref.ledger)) {
    return null;
  }
  return cardIdOf(ledgerFolderOf(ref.ledger, aliases), ref.id);
}
