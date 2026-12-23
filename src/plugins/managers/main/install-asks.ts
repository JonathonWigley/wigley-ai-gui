import type { CardId, Initiative } from '../contract';

export type InstallCard = Pick<Initiative, 'id' | 'open' | 'ask' | 'waits'>;

type Version = readonly [number, number, number];

const TARGET = /^(?:install )?Auri (\d+)\.(\d+)\.(\d+)(?: \([^()]*\))?$/i;
const RUNNING = /^(\d+)\.(\d+)\.(\d+)$/;

export function installsDone(
  cards: readonly InstallCard[],
  version: string,
): CardId[] {
  const running = versionOf(RUNNING, version);
  if (running === null) {
    return [];
  }
  return cards
    .filter((card) => {
      const asked = askedVersion(card);
      return card.open && asked !== null && isAtOrBelow(asked, running);
    })
    .map((card) => card.id);
}

function askedVersion({ ask, waits }: InstallCard): Version | null {
  let target: string | null | undefined;
  if (ask === null) {
    target = waits.find((wait) => wait.kind === 'install')?.text;
  } else if (ask.kind === 'install') {
    target = ask.target;
  }
  return target ? versionOf(TARGET, target.trim()) : null;
}

function versionOf(pattern: RegExp, text: string): Version | null {
  const match = pattern.exec(text);
  return match && [Number(match[1]), Number(match[2]), Number(match[3])];
}

function isAtOrBelow(asked: Version, running: Version): boolean {
  const differing = asked.findIndex((part, index) => part !== running[index]);
  return differing === -1 || asked[differing] < running[differing];
}
