import { describe, expect, it } from 'vitest';
import type { DemoStep } from '../../../contracts/demo';
import type { PageServices } from '../../../contracts/plugin';
import { createDemoStepRegistry } from '../../../shared/demo-step-registry';
import { registerDemoSteps } from './demo-steps';

// The step over fakes: `holds` lists each section `showOnly` holds, and `hubHolds` each hub section `showHubForNow`
// expands, in order, each dropped at its dispose; `workers` answers `workersOf`; `samples` lists each sample shown by
// its session, `<session>:stageless` for one with no checklist to draw, dropped at its dispose; `initiatives` lists
// each manager's shown initiatives as `<manager>: <state> <rows> <title> <waits kinds>` lines, rows joined by `,` and
// waits kinds by `+`, `-` for no rows or title and `none` for no waits, each dropped at its dispose; `toggled` lists
// each row `toggleFold` folds or unfolds.

function startManagersStep(workers: Record<string, string[]> = {}) {
  const registry = createDemoStepRegistry<DemoStep>();
  const workerListeners = new Set<() => void>();
  const holds: string[] = [];
  const hubHolds: string[] = [];
  const activated: string[] = [];
  const samples: string[] = [];
  const initiatives: string[][] = [];
  const toggled: string[] = [];
  const services = {
    demoSteps: registry,
    clock: { now: () => new Date('2026-12-02T12:00:00').getTime() },
  };
  registerDemoSteps(services as unknown as PageServices, {
    showOnly(sectionId) {
      holds.push(sectionId);
      return {
        dispose: () => {
          holds.splice(holds.indexOf(sectionId), 1);
        },
      };
    },
    activate: (sessionId) => activated.push(sessionId),
    workersOf: (managerId) => workers[managerId] ?? [],
    workersChanged(listener) {
      workerListeners.add(listener);
      return { dispose: () => workerListeners.delete(listener) };
    },
    showInitiatives(managerId, shown) {
      const lines = shown.map(
        ({ state, rows, title, waits }) =>
          `${managerId}: ${state} ${rows.join(',') || '-'} ${title ?? '-'} ${waits.map(({ kind }) => kind).join('+') || 'none'}`,
      );
      initiatives.push(lines);
      return {
        dispose: () => {
          initiatives.splice(initiatives.indexOf(lines), 1);
        },
      };
    },
    showHeld(managerId, waiting) {
      const shown = `${managerId}: ${waiting} held`;
      initiatives.push([shown]);
      return {
        dispose: () => {
          const index = initiatives.findIndex(([line]) => line === shown);
          expect(index).not.toBe(-1);
          initiatives.splice(index, 1);
        },
      };
    },
    showHubForNow(sectionId) {
      hubHolds.push(sectionId);
      return {
        dispose: () => {
          hubHolds.splice(hubHolds.indexOf(sectionId), 1);
        },
      };
    },
    toggleFold: (rowId) => toggled.push(rowId),
    showSample(flow) {
      const hasStage = flow.checklist !== null && flow.checklist.length > 0;
      const shown = hasStage ? flow.sessionId : `${flow.sessionId}:stageless`;
      samples.push(shown);
      return {
        dispose: () => {
          samples.splice(samples.indexOf(shown), 1);
        },
      };
    },
  });
  const [step] = registry.list();
  // Sets the manager's workers and tells each listener, as a rows or state change does.
  const setWorkers = (managerId: string, rowIds: string[]) => {
    workers[managerId] = rowIds;
    for (const listener of workerListeners) {
      listener();
    }
  };
  return {
    step,
    holds,
    hubHolds,
    activated,
    samples,
    initiatives,
    toggled,
    setWorkers,
    workerListeners,
  };
}

describe('managers demo steps', () => {
  // Breaks on a step that shows every section, shows another session, keeps a hold or a sample past its end, leaves
  // a worker with no sample flow to draw its chip, leaves the hub's Initiatives without a card in each state or a card
  // the user owes, an answer card on the first worker's row, a card on the second worker's row or a parked one, or
  // expands any other hub section.
  it('enter_HoldsTheSectionAndShowsEachWorkersSample', async () => {
    const { step, holds, hubHolds, activated, samples, initiatives } =
      startManagersStep({
        b1: ['w1', 'w2'],
        a1: ['w3'],
      });

    const stage = await step.enter({
      scratchDir: '/scratch',
      sessions: { boss: 'b1', audit: 'a1' },
    });
    const heldWhileEntered = [...holds];
    const hubHeldWhileEntered = [...hubHolds];
    await stage.beats[0].show();
    await stage.beats[0].show();
    const shown = [...samples];
    const shownInitiatives = [...initiatives];
    stage.dispose();

    expect({
      heldWhileEntered,
      hubHeldWhileEntered,
      activated,
      shown,
      shownInitiatives,
      holdsAfter: [...holds, ...hubHolds],
      samplesAfter: [...samples, ...initiatives],
    }).toEqual({
      heldWhileEntered: ['managers'],
      hubHeldWhileEntered: ['managers.initiatives'],
      activated: ['b1', 'b1'],
      shown: ['w1', 'w2', 'w3'],
      shownInitiatives: [
        [
          'b1: offered - Retro build: stop-hook check pick',
          'b1: in progress w1 Shop popup layout answer',
          'b1: routed - Install Auri 1.131.0 install',
          'b1: routed - Send the audio brief owed',
          'b1: in progress w1 Worker status fix none',
          'b1: in progress w2 Weekly cost report none',
          'b1: routed - Quieter build alerts none',
          'b1: routed - Search in past sessions none',
          'b1: routed - Theme the forms popup none',
          'b1: routed - Shorter build log none',
          'b1: routed - Pin a session to the top none',
          'b1: routed - Rename a worker in place none',
          'b1: routed - Copy a card as text none',
          'b1: routed - Check the usage limits on Mondays none',
          'b1: parked - Queue the weekly retro none',
          'b1: parked - Theme the settings page none',
          'b1: done - Wake rule fix none',
          'b1: done - Old capture fix none',
        ],
        ['b1: 2 held'],
      ],
      holdsAfter: [],
      samplesAfter: [],
    });
  });

  // Breaks if the folded beat misses the fold, stepping back leaves the manager folded, a beat shown twice folds it
  // back open, or the end leaves it folded.
  it('foldedBeat_FoldsTheBossUntilSteppedBackOrEnded', async () => {
    const { step, toggled } = startManagersStep({ b1: ['w1'] });
    const stage = await step.enter({
      scratchDir: '/scratch',
      sessions: { boss: 'b1' },
    });

    await stage.beats[1].show();
    await stage.beats[1].show();
    const folded = [...toggled];
    await stage.beats[0].show();
    const steppedBack = [...toggled];
    await stage.beats[1].show();
    stage.dispose();

    expect({
      names: stage.beats.map((beat) => beat.name),
      folded,
      steppedBack,
      ended: toggled,
    }).toEqual({
      names: ['Managers and workers', 'A folded manager'],
      folded: ['b1'],
      steppedBack: ['b1', 'b1'],
      ended: ['b1', 'b1', 'b1', 'b1'],
    });
  });

  // Breaks if samples built before the demo rows arrived stay as built, or the stage keeps listening past its end.
  it('workersChanged_ShowsTheSamplesAgainWhileTheStageIsUp', async () => {
    const {
      step,
      samples,
      initiatives,
      activated,
      setWorkers,
      workerListeners,
    } = startManagersStep({ b1: [] });
    const stage = await step.enter({
      scratchDir: '/scratch',
      sessions: { boss: 'b1' },
    });
    await stage.beats[0].show();
    const shownBefore = [...samples];

    setWorkers('b1', ['w1', 'w2']);
    const shownAfter = [...samples];
    const workerCardLine = initiatives
      .flat()
      .find((line) => line.includes('Shop popup layout'));
    stage.dispose();

    expect({
      shownBefore,
      shownAfter,
      workerCardLine,
      activated,
      listenersAfter: workerListeners.size,
    }).toEqual({
      shownBefore: [],
      shownAfter: ['w1', 'w2'],
      workerCardLine: 'b1: in progress w1 Shop popup layout answer',
      activated: ['b1'],
      listenersAfter: 0,
    });
  });

  it('enter_WithNoBoss_Rejects', async () => {
    const { step, holds, hubHolds } = startManagersStep();

    await expect(
      step.enter({ scratchDir: '/scratch', sessions: {} }),
    ).rejects.toThrow('managers.section: no demo session');
    expect([...holds, ...hubHolds]).toEqual([]);
  });
});
