import { describe, expect, it } from 'vitest';
import type { DemoStep } from '../../../contracts/demo';
import type { PageServices } from '../../../contracts/plugin';
import { createDemoStepRegistry } from '../../../shared/demo-step-registry';
import { registerDemoSteps } from './demo-steps';

// The step over fakes: `holds` lists each section `showOnly` holds, and `hubHolds` each hub section `showHubForNow`
// expands, in order, each dropped at its dispose; `workers` answers `workersOf`, and `titleOf` reads a row `w1` as
// `Title w1`; `samples` lists each sample shown by its session, `<session>:stageless` for one with no checklist to
// draw, dropped at its dispose; `initiatives` lists each manager's shown initiatives as
// `<manager>: <state> <owner> <title> <waits kind>` lines, `-` for no owner or title and `none` for no waits, and `notifications` each manager's shown notifications in time order as
// `<manager>: <kind> <from> <taken in|not taken in> <minutes ago>` lines, each dropped at its dispose; `toggled` lists
// each row `toggleFold` folds or unfolds. The clock reads `NOW`.
const NOW = Date.UTC(2026, 11, 2, 15, 0);

function startManagersStep(workers: Readonly<Record<string, string[]>> = {}) {
  const registry = createDemoStepRegistry<DemoStep>();
  const holds: string[] = [];
  const hubHolds: string[] = [];
  const activated: string[] = [];
  const samples: string[] = [];
  const initiatives: string[][] = [];
  const notifications: string[][] = [];
  const toggled: string[] = [];
  const services = { demoSteps: registry, clock: { now: () => NOW } };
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
    titleOf: (rowId) => `Title ${rowId}`,
    showInitiatives(managerId, shown) {
      const lines = shown.map(
        ({ state, owner, title, waits }) =>
          `${managerId}: ${state} ${owner ?? '-'} ${title ?? '-'} ${waits?.kind ?? 'none'}`,
      );
      initiatives.push(lines);
      return {
        dispose: () => {
          initiatives.splice(initiatives.indexOf(lines), 1);
        },
      };
    },
    showNotifications(managerId, shown) {
      const lines = [...shown]
        .reverse()
        .map(
          ({ kind, from, takenIn, at }) =>
            `${managerId}: ${kind} ${from} ${takenIn ? 'taken in' : 'not taken in'} ${(NOW - at) / 60_000}`,
        );
      notifications.push(lines);
      return {
        dispose: () => {
          notifications.splice(notifications.indexOf(lines), 1);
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
  return {
    step,
    holds,
    hubHolds,
    activated,
    samples,
    initiatives,
    notifications,
    toggled,
  };
}

describe('managers demo steps', () => {
  // Breaks on a step that shows every section, shows another session, keeps a hold or a sample past its end, leaves
  // a worker with no sample flow to draw its chip, leaves the hub's Initiatives without a review item with its
  // worker's row, an answer item, an open item that waits on nothing or a parked one, or leaves the Worker chat folded, or without the seven samples (more than five,
  // for its earlier link) of which only the newest is not taken in (its divider, with the seen mark above).
  it('enter_HoldsTheSectionAndShowsEachWorkersSample', async () => {
    const {
      step,
      holds,
      hubHolds,
      activated,
      samples,
      initiatives,
      notifications,
    } = startManagersStep({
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
    const shownNotifications = [...notifications];
    stage.dispose();

    expect({
      heldWhileEntered,
      hubHeldWhileEntered,
      activated,
      shown,
      shownInitiatives,
      shownNotifications,
      holdsAfter: [...holds, ...hubHolds],
      samplesAfter: [...samples, ...initiatives, ...notifications],
    }).toEqual({
      heldWhileEntered: ['managers'],
      hubHeldWhileEntered: ['managers.initiatives', 'managers.workerChat'],
      activated: ['b1', 'b1'],
      shown: ['w1', 'w2', 'w3'],
      shownInitiatives: [
        [
          'b1: in progress Title w1 Remove the TUI review',
          'b1: routed Title w2 Transport to relay answer',
          'b1: new - - none',
          'b1: parked - Theme the settings page none',
        ],
      ],
      shownNotifications: [
        [
          'b1: result Title w1 taken in 95',
          'b1: result Title w2 taken in 80',
          'b1: result Title w1 taken in 62',
          'b1: handoff Title w2 taken in 45',
          'b1: stopped Title w1 taken in 30',
          'b1: question Title w1 taken in 12',
          'b1: result Title w2 not taken in 3',
        ],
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

  it('enter_WithNoBoss_Rejects', async () => {
    const { step, holds, hubHolds } = startManagersStep();

    await expect(
      step.enter({ scratchDir: '/scratch', sessions: {} }),
    ).rejects.toThrow('managers.section: no demo session');
    expect([...holds, ...hubHolds]).toEqual([]);
  });
});
