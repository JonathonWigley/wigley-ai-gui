import { describe, expect, it } from 'vitest';
import type {
  AgentFormListener,
  AgentFormPresenter,
  PresentedAgentForm,
} from '../../../contracts/agent-forms';
import { createSlotStore } from '../../../shared/state/slot-store';
import { formsCardsSlot, type Round } from '../contract';
import { withRoundCards } from './round-cards';

const OWNER = 'row-m';
const OTHER_OWNER = 'row-n';
const SHOWN_IN = 'row-reviewer';

const NO_LISTENER: AgentFormListener<unknown> = {
  draft: () => Promise.resolve(),
  finish: () => undefined,
  cancel: () => undefined,
};

function presented(
  formId: string,
  cards: readonly string[] | undefined,
  ownerSessionId = OWNER,
): PresentedAgentForm<Round, unknown> {
  const form: Round = {
    heading: `Heading ${formId}`,
    overview: '',
    layout: null,
    items: {},
    bodyKeys: {},
    ...(cards === undefined ? {} : { cards }),
  };
  return {
    formId,
    sessionId: SHOWN_IN,
    ownerSessionId,
    label: formId,
    ownerLabel: formId,
    form,
    draft: null,
  };
}

type Step = { show: PresentedAgentForm<Round, unknown> } | { close: string };

describe('withRoundCards', () => {
  // Breaks if the slot keys on the showing session, writes a round with no
  // cards, loses show order, keeps a closed round or an empty key, writes on an
  // unknown close, or stops passing show and close through.
  it.each<{
    case: string;
    steps: Step[];
    slot: Record<string, unknown>;
    writes: number;
  }>([
    {
      case: 'a round with cards shown',
      steps: [{ show: presented('r1', ['managers/I29']) }],
      slot: {
        [OWNER]: [
          { roundId: 'r1', heading: 'Heading r1', cards: ['managers/I29'] },
        ],
      },
      writes: 1,
    },
    {
      case: 'a round with none',
      steps: [{ show: presented('r1', undefined) }],
      slot: {},
      writes: 0,
    },
    {
      case: 'two rounds of one owner',
      steps: [
        { show: presented('r1', ['managers/I29']) },
        { show: presented('r2', ['managers/I30', 'game/I4']) },
      ],
      slot: {
        [OWNER]: [
          { roundId: 'r1', heading: 'Heading r1', cards: ['managers/I29'] },
          {
            roundId: 'r2',
            heading: 'Heading r2',
            cards: ['managers/I30', 'game/I4'],
          },
        ],
      },
      writes: 2,
    },
    {
      case: 'close of one',
      steps: [
        { show: presented('r1', ['managers/I29']) },
        { show: presented('r2', ['managers/I30']) },
        { show: presented('r3', ['game/I2'], OTHER_OWNER) },
        { close: 'r1' },
      ],
      slot: {
        [OWNER]: [
          { roundId: 'r2', heading: 'Heading r2', cards: ['managers/I30'] },
        ],
        [OTHER_OWNER]: [
          { roundId: 'r3', heading: 'Heading r3', cards: ['game/I2'] },
        ],
      },
      writes: 4,
    },
    {
      case: 'close of the last',
      steps: [{ show: presented('r1', ['managers/I29']) }, { close: 'r1' }],
      slot: {},
      writes: 2,
    },
    {
      case: 'close of an unknown id',
      steps: [{ show: presented('r1', ['managers/I29']) }, { close: 'r9' }],
      slot: {
        [OWNER]: [
          { roundId: 'r1', heading: 'Heading r1', cards: ['managers/I29'] },
        ],
      },
      writes: 1,
    },
  ])(
    'withRoundCards_HoldsEachShownRoundsCardsUntilItCloses: $case',
    ({ steps, slot, writes }) => {
      const store = createSlotStore(() => undefined).publish(formsCardsSlot);
      let written = 0;
      const inner: string[] = [];
      const presenter: AgentFormPresenter<Round, unknown> = {
        show: (form) => inner.push(`show ${form.formId}`),
        close: (formId) => inner.push(`close ${formId}`),
      };
      const wrapped = withRoundCards(presenter, {
        get: (key) => store.get(key),
        all: () => store.all(),
        set: (key, value) => {
          written += 1;
          store.set(key, value);
        },
        delete: (key) => {
          written += 1;
          store.delete(key);
        },
        dispose: () => store.dispose(),
      });

      for (const step of steps) {
        if ('show' in step) {
          wrapped.show(step.show, NO_LISTENER);
        } else {
          wrapped.close(step.close);
        }
      }

      expect({
        slot: Object.fromEntries(store.all()),
        writes: written,
        inner,
      }).toEqual({
        slot,
        writes,
        inner: steps.map((step) =>
          'show' in step ? `show ${step.show.formId}` : `close ${step.close}`,
        ),
      });
    },
  );
});
