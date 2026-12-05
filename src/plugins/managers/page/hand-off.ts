import type { AgentHarnessInfo } from '../../../contracts/agent';

// One hand-off picker choice: the profile the successor starts on.
export interface HandOffChoice {
  profile: string;
  label: string;
}

// Every profile of every listed harness, in harness then profile order, the row's own profile first as its restart.
// An own profile no listed harness declares offers no restart.
export function handOffChoices(
  harnesses: Iterable<AgentHarnessInfo>,
  ownProfile: string | null,
): HandOffChoice[] {
  const profiles = [...harnesses]
    .filter((info) => info.unlisted !== true)
    .flatMap((info) => info.profiles.map(({ name }) => name));
  const others = profiles
    .filter((profile) => profile !== ownProfile)
    .map((profile) => ({ profile, label: profile }));
  if (ownProfile === null || !profiles.includes(ownProfile)) {
    return others;
  }
  return [
    { profile: ownProfile, label: `${ownProfile} · restart here` },
    ...others,
  ];
}
