import { describe, expect, it } from 'vitest';
import { createRegistrations } from '../../../shared/registrations';
import {
  reportsStep,
  startsSkill,
  type WorkflowMainExports,
} from '../contract';
import { samplePlan } from '../declared/sample-fixtures.test-support';
import { startEngineMainPart } from './engine-fakes.test-support';

const settled = () => new Promise((settle) => setImmediate(settle));

// The real engine with a drive host and a workflow `stub` holding `s1`, at
// `scope`; `stub` keeps the progress of each `planChanged` as its plan.
async function startEngine() {
  const { engine: part } = startEngineMainPart({ drive: true });
  const engine = part
    .started()
    .exports?.(createRegistrations()) as WorkflowMainExports;
  engine.addWorkflow({
    id: 'stub',
    order: 10,
    claims: (signal) => startsSkill(signal, 'x:stub'),
    firstStage: 'scope',
    foldFields: (flow, signal) =>
      signal.type === 'planChanged'
        ? { ...flow, plan: samplePlan(signal.progress) }
        : flow,
    stages: [
      { id: 'scope', order: 10, enter: () => null },
      {
        id: 'build',
        order: 20,
        reportedAs: 'build',
        enter: (_flow, signal) =>
          reportsStep(signal, 'build') ? 'build' : null,
      },
    ],
  });
  part.emit('chat.sessionOpened', {
    sessionId: 's1',
    profileDir: '~/.c',
    hostSessionId: 'h1',
    projectDir: '/r',
    profile: 'personal',
    origin: 'new',
  });
  await settled();
  engine.signal(
    's1',
    { type: 'skillStarted', skill: 'x:stub', args: '', argsPath: null },
    'live',
  );
  const drive = part.drive;
  if (drive === null) {
    throw new Error('the harness has no drive host');
  }
  return { engine, drive };
}

describe('workflow drive actions', () => {
  it.each([
    { name: 'Small', step: 'build', accepted: true, stage: 'build' },
    { name: 'UnknownStep', step: 'review', accepted: false, stage: 'scope' },
  ])('reportStep_$name', async ({ step, accepted, stage }) => {
    const { engine, drive } = await startEngine();

    const result = await drive.run('reportStep', { sessionId: 's1', step });

    expect(result).toEqual({ accepted });
    expect(engine.flowOf('s1')?.stage).toBe(stage);
  });

  it.each([
    { action: 'reportStep', args: { step: 'build' }, names: 'sessionId' },
    { action: 'reportStep', args: { sessionId: 's1' }, names: 'step' },
    { action: 'foldTasks', args: { items: [] }, names: 'sessionId' },
  ])('reportStep_BadArgs $action $names', async ({ action, args, names }) => {
    const { drive } = await startEngine();

    await expect(drive.run(action, args)).rejects.toThrow(names);
  });

  it.each([
    { name: 'no array', items: 'a' },
    { name: 'empty text', items: [{ text: '', done: false }] },
    { name: 'a done of no boolean', items: [{ text: 'a', done: 'yes' }] },
    { name: 'an id of no string', items: [{ id: 7, text: 'a', done: false }] },
    {
      name: 'a note of no string',
      items: [{ id: 'T1', text: 'a', done: false, note: null }],
    },
  ])('foldTasks_BadItems: $name', async ({ items }) => {
    const { engine, drive } = await startEngine();

    await expect(
      drive.run('foldTasks', { sessionId: 's1', items }),
    ).rejects.toThrow('items');
    expect(engine.flowOf('s1')?.checklist).toBeNull();
  });

  it.each([
    { name: 'set', sessionId: 's1', accepted: true },
    { name: 'noFlow', sessionId: 's9', accepted: false },
  ])('foldTasks_$name', async ({ sessionId, accepted }) => {
    const { engine, drive } = await startEngine();
    const items = [
      { id: 'T1', text: 'a', done: true, running: false },
      { id: 'T2', text: 'b', done: false, running: true, note: 'n' },
    ];

    const result = await drive.run('foldTasks', { sessionId, items });

    expect(result).toEqual({ accepted });
    expect(engine.flowOf('s1')?.checklist).toEqual(accepted ? items : null);
  });
});
