import { describe, expect, it } from 'vitest';
import { type InstallCard, installsDone } from './install-asks';

const asks = (id: string, target: string, kind = 'install'): InstallCard => ({
  id,
  open: true,
  ask: { kind, target },
  waits: [{ kind: 'install', text: target }],
});

const waits = (id: string, text: string | null): InstallCard => ({
  id,
  open: true,
  ask: null,
  waits: [{ kind: 'install', text }],
});

describe('installsDone', () => {
  it.each([
    {
      case: 'at_or_below_the_running_version_compared_as_numbers',
      version: '1.130.0',
      cards: [
        asks('a', 'Auri 1.129.9'),
        asks('b', 'Auri 1.130.0'),
        asks('c', 'Auri 1.130.1'),
        asks('d', 'Auri 1.9.0'),
        asks('e', 'Auri 2.0.0'),
        asks('f', 'Auri 0.200.5'),
      ],
      done: ['a', 'b', 'd', 'f'],
    },
    {
      case: 'the_wait_of_a_card_with_no_ask',
      version: '1.130.0',
      cards: [waits('a', 'install Auri 1.129.0 (restarts every session)')],
      done: ['a'],
    },
    {
      case: 'any_letter_case_and_outer_space',
      version: '1.130.0',
      cards: [asks('a', '  INSTALL auri 1.2.3  ')],
      done: ['a'],
    },
    {
      case: 'none_that_is_not_an_open_install_of_the_app_alone',
      version: '1.130.0',
      cards: [
        asks('do', 'Auri 1.0.0', 'do'),
        { ...asks('closed', 'Auri 1.0.0'), open: false },
        asks('second', 'Auri 1.130.0 and the plugin'),
        asks(
          'bracketed-second',
          'install Auri 1.129.0 (restarts every session) and wigley 4.2.0 (plugin)',
        ),
        asks('other', 'install wigley 4.2.0'),
        waits('short', 'Auri 1.0'),
        waits('bare', null),
        {
          ...waits('not-install', 'Auri 1.0.0'),
          waits: [{ kind: 'input' as const, text: 'Auri 1.0.0' }],
        },
      ],
      done: [],
    },
    {
      case: 'none_on_a_version_that_is_not_three_numbers',
      version: '1.130.0-dev',
      cards: [asks('a', 'Auri 1.0.0')],
      done: [],
    },
  ])('installsDone_$case', ({ version, cards, done }) => {
    expect(installsDone(cards, version)).toEqual(done);
  });
});
