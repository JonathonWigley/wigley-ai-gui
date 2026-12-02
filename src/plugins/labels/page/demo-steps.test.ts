import { describe, expect, it } from 'vitest';
import type { CommandId, CommandKey } from '../../../contracts/commands';
import type { DemoStep } from '../../../contracts/demo';
import type { PageServices, PluginCommands } from '../../../contracts/plugin';
import { placeWrites } from '../../../shared/page/place-slot';
import type { LabelsPlace } from '../contract';
import { registerDemoSteps } from './demo-steps';

function registeredStep(register: (services: PageServices) => void): DemoStep {
  let step: DemoStep | null = null;
  register({
    demoSteps: {
      register(registered: DemoStep) {
        step = registered;
        return { dispose: () => undefined };
      },
    },
  } as unknown as PageServices);
  if (step === null) {
    throw new Error('no step registered');
  }
  return step;
}

// A box open over Labels: the id filter, or the note or drop box.
type OpenBox = 'filter' | 'note' | 'drop';

// A `run` that applies the Labels commands the step sends to a place, as the
// view does, from `openBox` open: the two filter setters, `/` opening the id
// filter only while no box is open, Esc closing the open box and clearing the
// id filter's text, a click on a criterion row, which leaves Read mode, a click
// on the Read row, and a click on an example row.
function placeCommands(
  place: LabelsPlace,
  openBox: OpenBox | null,
): Pick<PluginCommands, 'run'> {
  let shownBox = openBox;
  const run = async (key: CommandId | CommandKey<unknown>, arg?: unknown) => {
    const id = typeof key === 'string' ? key : key.id;
    switch (id) {
      case 'labels.setHomeFilter':
        place.home = arg as LabelsPlace['home'];
        return;
      case 'labels.setStateFilter':
        place.state = arg as LabelsPlace['state'];
        return;
      case 'labels.filter':
        if (shownBox === null) {
          shownBox = 'filter';
        }
        return;
      case 'labels.boxCancel':
        if (shownBox === 'filter') {
          place.filter = '';
        }
        shownBox = null;
        return;
      case 'labels.selectCriterion':
        place.criterion = arg as string;
        place.read = false;
        return;
      case 'labels.selectRead':
        place.criterion = null;
        place.read = true;
        return;
      case 'labels.selectExample':
        place.example = arg as string;
        return;
    }
  };
  return { run } as Pick<PluginCommands, 'run'>;
}

const SAVED: LabelsPlace = {
  criterion: 'settles-or-asks',
  example: 'ex-104',
  home: 'private',
  state: 'dropped',
  filter: 'zzz',
  read: false,
};

describe('labels demo step', () => {
  it('sampleRowSelected_DuringStep_LeavesSavedPlace', async () => {
    const written: LabelsPlace[] = [];
    const place = placeWrites((value: LabelsPlace) => written.push(value));
    const step = registeredStep((services) =>
      registerDemoSteps(services, {
        commands: { run: async () => undefined } as never,
        holdPlace: () => place.hold(),
        readsSettled: async () => undefined,
      }),
    );

    const stage = await step.enter({ scratchDir: '/scratch', sessions: {} });
    place.write({ ...SAVED, example: 'ex-101' });
    await stage.dispose();

    expect(written).toEqual([]);
  });

  it.each([
    { openBox: null },
    { openBox: 'note' },
    { openBox: 'filter' },
  ] as const)(
    'exampleBeat_SavedFiltersHideTheSample_ShowsEx101UnderEveryExampleToLabel_$openBox',
    async ({ openBox }) => {
      const shown: LabelsPlace = { ...SAVED };
      const step = registeredStep((services) =>
        registerDemoSteps(services, {
          commands: placeCommands(shown, openBox),
          holdPlace: () => ({ dispose: () => undefined }),
          readsSettled: async () => undefined,
        }),
      );
      const stage = await step.enter({ scratchDir: '/scratch', sessions: {} });
      const example = stage.beats.find((beat) => beat.name === 'example');

      await example?.show();

      expect(shown).toEqual({
        criterion: 'settles-or-asks',
        example: 'ex-101',
        home: 'all',
        state: 'toLabel',
        filter: '',
        read: false,
      });
    },
  );

  it.each([
    { beat: 'criteria', example: 'ex-104' },
    { beat: 'example', example: 'ex-101' },
  ])(
    'beat_SavedPlaceInReadMode_LeavesReadModeOnTheSampleCriterion_$beat',
    async ({ beat, example }) => {
      const shown: LabelsPlace = { ...SAVED, criterion: null, read: true };
      const step = registeredStep((services) =>
        registerDemoSteps(services, {
          commands: placeCommands(shown, null),
          holdPlace: () => ({ dispose: () => undefined }),
          readsSettled: async () => undefined,
        }),
      );
      const stage = await step.enter({ scratchDir: '/scratch', sessions: {} });

      await stage.beats.find((shownBeat) => shownBeat.name === beat)?.show();

      expect(shown).toMatchObject({
        criterion: 'settles-or-asks',
        example,
        read: false,
      });
    },
  );
});
