import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_FENCES } from '../../../shared/page/markdown-mount.test-support';
import { installFocusFakeDom } from '../../../shared/page/test-dom';
import {
  noCounts,
  startPagePart,
} from '../../../shared/plugin-part-harness.test-support';
import { createSlotStore } from '../../../shared/state/slot-store';
import {
  type LabelsCriterion,
  type LabelsExampleRow,
  type LabelsExampleView,
  labelsPlaceSlot,
  labelsStateSlot,
} from '../contract';
import { READ_REST_MS } from './labels-view';
import { labelsPagePart } from './start';

function criterion(id: string): LabelsCriterion {
  return {
    id,
    status: 'active',
    pool: { test: 100, dev: 20 },
    labels: {
      test: { yes: 0, no: 0, na: 0, bad: 0 },
      dev: { yes: 0, no: 0, na: 0, bad: 0 },
    },
    stale: 0,
    dropped: 0,
    bad: {
      total: 0,
      byReason: { instruction: 0, 'no-moment': 0, cut: 0, other: 0 },
    },
    reconfirm: 0,
    calibration: null,
  };
}

function row(id: string, label: 'yes' | null = null): LabelsExampleRow {
  return {
    id,
    private: false,
    split: 'test',
    label,
    stale: false,
    staleReason: null,
    reconfirm: false,
    flags: { noMoment: false, override: false },
    dropped: null,
    task: `${id} task`,
  };
}

// b-far's f1 is labelled, f2 is not.
const ROWS: Record<string, LabelsExampleRow[]> = {
  'a-near': [row('e1'), row('e2')],
  'b-far': [row('f1', 'yes'), row('f2')],
};

// Main's answers: each criterion's `ROWS`, and a view of any example.
async function answer(method: string, ...args: unknown[]): Promise<unknown> {
  const [criterionId, example] = args.map(String);
  switch (method) {
    case 'examples':
      return ROWS[criterionId] ?? [];
    case 'show':
      return {
        criterion: {
          id: criterionId,
          body: 'The body.',
          question: 'The question?',
          yesWhen: [],
          noWhen: [],
          lookAt: null,
          notFor: null,
          focus: [],
          status: 'active',
          previousBody: null,
        },
        example: {
          id: example,
          private: false,
          split: 'test',
          dropped: null,
          task: 'task',
        },
        evidence: [],
        flags: { noMoment: false, override: null },
        text: 'record',
        textSha: '',
        label: null,
      } satisfies LabelsExampleView;
    default:
      return undefined;
  }
}

// A Labels page over a `labels.state` holding a-near and b-far.
function startLabelsPage() {
  installFocusFakeDom(vi.stubGlobal);
  const state = createSlotStore(() => undefined);
  state.publish(labelsStateSlot).set({
    status: 'ready',
    problem: null,
    need: 30,
    criteria: [criterion('a-near'), criterion('b-far')],
  });
  return startPagePart(labelsPagePart, {
    firstModeTaken: true,
    state,
    services: {
      markdown: {
        block: (text) => text,
        inline: (text) => text,
        document: async (text) => text,
        ...NO_FENCES,
      },
    },
    invoke: answer,
  });
}

type Harness = ReturnType<typeof startLabelsPage>;

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

// Fires the read waits and lets the replies land, twice: the examples read,
// then the view read of the cursor it placed.
async function rest(harness: Harness) {
  harness.advance(READ_REST_MS);
  await settle();
  harness.advance(READ_REST_MS);
  await settle();
}

describe('labels page part lifecycle', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stop_LeavesNoLiveRegistration', async () => {
    const harness = startLabelsPage();
    expect(harness.counts().observers).toBeGreaterThan(0);

    await harness.stop();

    expect(harness.counts()).toEqual(noCounts);
  });

  it('stopThenStart_StartsAgain', async () => {
    const harness = startLabelsPage();

    await harness.restart();

    expect(harness.started().commands).toHaveProperty('showMode');
  });

  it('reload_RestoresTheCursorsAndFilters', async () => {
    const harness = startLabelsPage();
    await rest(harness);
    const commands = harness.started().commands;
    commands.showMode({ arg: undefined });
    commands.listDown({ arg: undefined });
    commands.cycleState({ arg: undefined });
    await rest(harness);
    const logsBefore = harness.logs.length;

    await harness.restart();
    await rest(harness);

    expect(harness.state.read(labelsPlaceSlot, 'test').get()).toEqual({
      criterion: 'b-far',
      example: 'f1',
      home: 'all',
      state: 'labelled',
      filter: '',
      read: false,
    });
    const logs = harness.logs.slice(logsBefore).map((line) => line.message);
    expect(logs).toContain('example f1');
  });

  it('showMode_WhileShown_DoesNothing', async () => {
    const harness = startLabelsPage();
    await settle();
    const commands = harness.started().commands;
    commands.showMode({ arg: undefined });
    await settle();

    commands.showMode({ arg: undefined });
    await settle();

    const messages = harness.logs.map((line) => line.message);
    expect(messages.filter((message) => message === 'shown')).toHaveLength(1);
  });
});
