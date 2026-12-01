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

// A `run` that applies the Labels commands the step sends to a place, as the
// view does: the two filter setters, `/` opening the id filter with its text
// and Esc clearing it, and a click on an example row.
function placeCommands(place: LabelsPlace): Pick<PluginCommands, 'run'> {
  let isFilterOpen = false;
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
        isFilterOpen = true;
        return;
      case 'labels.boxCancel':
        if (isFilterOpen) {
          place.filter = '';
        }
        isFilterOpen = false;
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
};

describe('labels demo step', () => {
  it('sampleRowSelected_DuringStep_LeavesSavedPlace', async () => {
    const written: LabelsPlace[] = [];
    const place = placeWrites((value: LabelsPlace) => written.push(value));
    const step = registeredStep((services) =>
      registerDemoSteps(services, {
        commands: { run: async () => undefined } as never,
        holdPlace: () => place.hold(),
      }),
    );

    const stage = await step.enter({ scratchDir: '/scratch', sessions: {} });
    place.write({ ...SAVED, example: 'ex-101' });
    await stage.dispose();

    expect(written).toEqual([]);
  });

  it('exampleBeat_SavedFiltersHideTheSample_ShowsEx101UnderEveryExampleToLabel', async () => {
    const shown: LabelsPlace = { ...SAVED };
    const step = registeredStep((services) =>
      registerDemoSteps(services, {
        commands: placeCommands(shown),
        holdPlace: () => ({ dispose: () => undefined }),
      }),
    );
    const stage = await step.enter({ scratchDir: '/scratch', sessions: {} });

    await stage.beats[stage.beats.length - 1].show();

    expect(shown).toEqual({
      criterion: 'settles-or-asks',
      example: 'ex-101',
      home: 'all',
      state: 'toLabel',
      filter: '',
    });
  });
});
