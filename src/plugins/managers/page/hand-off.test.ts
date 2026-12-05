import { describe, expect, it } from 'vitest';
import type { AgentHarnessInfo } from '../../../contracts/agent';
import { harnessInfo } from '../../../shared/agent-harness-registry.test-support';
import { type HandOffChoice, handOffChoices } from './hand-off';

// A harness declaring `profiles`, unlisted when `unlisted` is set.
function harness(
  profiles: readonly string[],
  unlisted = false,
): AgentHarnessInfo {
  return harnessInfo({
    profiles: profiles.map((name) => ({ name, configDir: `~/.${name}` })),
    ...(unlisted ? { unlisted: true as const } : {}),
  });
}

describe('handOffChoices', () => {
  // Breaks if the own profile is not first or not labelled the restart, an unlisted harness is offered, or an own
  // profile no listed harness declares adds a choice.
  it.each<{
    given: string;
    harnesses: AgentHarnessInfo[];
    ownProfile: string | null;
    expected: HandOffChoice[];
  }>([
    {
      given: 'own profile among the listed',
      harnesses: [harness(['personal', 'work']), harness(['team'])],
      ownProfile: 'work',
      expected: [
        { profile: 'work', label: 'work · restart here' },
        { profile: 'personal', label: 'personal' },
        { profile: 'team', label: 'team' },
      ],
    },
    {
      given: 'no own profile',
      harnesses: [harness(['work', 'personal']), harness(['team'])],
      ownProfile: null,
      expected: [
        { profile: 'work', label: 'work' },
        { profile: 'personal', label: 'personal' },
        { profile: 'team', label: 'team' },
      ],
    },
    {
      given: "an unlisted harness's profiles left out",
      harnesses: [harness(['demo'], true), harness(['work', 'personal'])],
      ownProfile: 'work',
      expected: [
        { profile: 'work', label: 'work · restart here' },
        { profile: 'personal', label: 'personal' },
      ],
    },
    {
      given: 'own profile in an unlisted harness',
      harnesses: [harness(['demo'], true), harness(['work', 'personal'])],
      ownProfile: 'demo',
      expected: [
        { profile: 'work', label: 'work' },
        { profile: 'personal', label: 'personal' },
      ],
    },
    {
      given: 'no harness at all',
      harnesses: [],
      ownProfile: 'work',
      expected: [],
    },
  ])(
    'handOffChoices_OwnProfileFirst: $given',
    ({ harnesses, ownProfile, expected }) => {
      expect(handOffChoices(harnesses, ownProfile)).toEqual(expected);
    },
  );
});
