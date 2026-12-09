import { describe, expect, it } from 'vitest';
import type { SessionControl } from '../../../contracts/agent';
import type { KeyedSlotReader } from '../../../contracts/state';
import type { ChatSessionInfo } from '../../chat/contract';
import { createManagerControls } from './manager-controls';

const MODEL: SessionControl = {
  id: 'model',
  label: 'Model',
  role: 'model',
  choices: [
    { value: 'fable', label: 'Fable' },
    { value: 'opus', label: 'Opus' },
  ],
  value: 'opus',
};

const EFFORT: SessionControl = {
  id: 'effort',
  label: 'Effort',
  role: 'effort',
  choices: [
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' },
  ],
  value: 'low',
};

const BOTH = [MODEL, EFFORT];

type Call = [string, string, string];

const MODEL_CALL: Call = ['row-m', 'model', 'fable'];
const EFFORT_CALL: Call = ['row-m', 'effort', 'medium'];
const TWO_CALLS = [MODEL_CALL, EFFORT_CALL];

const SET_MODEL = 'set model to fable on Boss';
const SET_EFFORT = 'set effort to medium on Boss';
const TWO_LINES = [SET_MODEL, SET_EFFORT];
const WAIT_CONTROLS =
  'model and effort wait for the controls of Boss; a relaunch before they come drops them';
const WAIT_TURN = 'model and effort wait for the turn to end on Boss';

// How chat holds `row-m`: not at all, resting, running idle, or running a turn.
type SessionState = 'none' | 'resting' | 'idle' | 'working';

const SESSIONS: Record<SessionState, ChatSessionInfo | undefined> = {
  none: undefined,
  resting: { running: false, activity: 'idle' } as ChatSessionInfo,
  idle: { running: true, activity: 'idle' } as ChatSessionInfo,
  working: { running: true, activity: 'working' } as ChatSessionInfo,
};

function mapReader<V>(values: Map<string, V>): KeyedSlotReader<V> {
  return {
    get: (key) => values.get(key),
    all: () => values,
    on: () => ({ dispose: () => undefined }),
  };
}

interface Fake {
  setSession(state: SessionState): void;
  setControls(controls: SessionControl[] | undefined): void;
  untag(): void;
  finished(how: 'idle' | 'rested'): void;
  controlsChanged(): void;
}

interface TagRow {
  given: string;
  session: SessionState;
  // `row-m`'s controls at the tag; absent, chat holds none for it.
  controls?: SessionControl[];
  settings?: { model: string; effort: string };
  // Control id → the text `pickControl` throws on its first call for it.
  refuseOnce?: Record<string, string>;
  // The control id whose pick starts a turn: chat marks the row working, and a pick while it works throws.
  pickStartsTurn?: string;
  // The picks `row-m`'s launch named, heard before the tag.
  launchPicks?: Record<string, string>;
  // The opened row's first reconcile ran before the tag, so the launch's picks are forgotten.
  launchForgotten?: true;
  // Set these values in place of the tag.
  set?: { model: string; effort: string };
  // What happens after the tag.
  after?: (fake: Fake) => void;
  calls: Call[];
  log: string[];
}

// Tags `row-m` (title `Boss`) over fakes of every dependency, runs the row's steps after the tag, and returns every
// `pickControl` call and log line.
function runTag(row: TagRow): { calls: Call[]; log: string[] } {
  const calls: Call[] = [];
  const log: string[] = [];
  const sessions = new Map<string, ChatSessionInfo>();
  const controls = new Map<string, SessionControl[]>();
  const refusals = new Map(Object.entries(row.refuseOnce ?? {}));
  let isManager = true;
  const setSession = (state: SessionState) => {
    const session = SESSIONS[state];
    if (session === undefined) {
      sessions.delete('row-m');
    } else {
      sessions.set('row-m', session);
    }
  };
  const setControls = (list: SessionControl[] | undefined) => {
    if (list === undefined) {
      controls.delete('row-m');
    } else {
      controls.set('row-m', list);
    }
  };
  setSession(row.session);
  setControls(row.controls);
  const managerControls = createManagerControls({
    settings: () => row.settings ?? { model: 'fable', effort: 'medium' },
    isManager: (rowId) => rowId === 'row-m' && isManager,
    chat: {
      pickControl: (sessionId, controlId, value) => {
        calls.push([sessionId, controlId, value]);
        if (sessions.get('row-m')?.activity === 'working') {
          throw new Error('The agent is working; change it when the turn ends');
        }
        if (controlId === row.pickStartsTurn) {
          setSession('working');
        }
        const refusal = refusals.get(controlId);
        if (refusal !== undefined) {
          refusals.delete(controlId);
          throw new Error(refusal);
        }
      },
    },
    chatSessions: mapReader(sessions),
    controls: mapReader(controls),
    title: (rowId) => (rowId === 'row-m' ? 'Boss' : rowId),
    log: (line) => log.push(line),
  });

  if (row.launchPicks !== undefined) {
    managerControls.launched('row-m', row.launchPicks);
  }
  if (row.launchForgotten) {
    managerControls.forgetLaunch('row-m');
  }
  if (row.set === undefined) {
    managerControls.tagged('row-m');
  } else {
    managerControls.set('row-m', row.set);
  }
  row.after?.({
    setSession,
    setControls,
    untag: () => {
      isManager = false;
    },
    finished: (how) => managerControls.finished({ sessionId: 'row-m', how }),
    controlsChanged: () => managerControls.controlsChanged('row-m'),
  });

  return { calls, log };
}

describe('createManagerControls', () => {
  // Breaks if a control is picked by id, a value the harness lacks is set, or a throw undoes the rest of the tag.
  it.each<TagRow>([
    {
      given: 'a resting row',
      session: 'resting',
      controls: BOTH,
      calls: TWO_CALLS,
      log: TWO_LINES,
    },
    {
      given: 'a running idle row',
      session: 'idle',
      controls: BOTH,
      calls: TWO_CALLS,
      log: TWO_LINES,
    },
    {
      given: 'controls whose ids differ from their roles',
      session: 'idle',
      controls: [
        { ...MODEL, id: 'm' },
        { ...EFFORT, id: 'e' },
      ],
      calls: [
        ['row-m', 'm', 'fable'],
        ['row-m', 'e', 'medium'],
      ],
      log: TWO_LINES,
    },
    {
      given: 'no effort role',
      session: 'idle',
      controls: [
        MODEL,
        {
          id: 'effort',
          label: 'Effort',
          choices: EFFORT.choices,
          value: 'low',
        },
      ],
      calls: [MODEL_CALL],
      log: [SET_MODEL, 'effort left as it is on Boss: no effort control'],
    },
    {
      given: 'model choices without the setting',
      session: 'idle',
      controls: [
        { ...MODEL, choices: [{ value: 'opus', label: 'Opus' }] },
        EFFORT,
      ],
      calls: [EFFORT_CALL],
      log: ['model left as it is on Boss: no choice fable', SET_EFFORT],
    },
    {
      given: 'a refused model pick',
      session: 'idle',
      controls: BOTH,
      refuseOnce: { model: 'refused' },
      calls: TWO_CALLS,
      log: ['model not set on Boss: refused', SET_EFFORT],
    },
    {
      given: 'an empty model setting',
      session: 'idle',
      controls: BOTH,
      settings: { model: '', effort: 'medium' },
      calls: [EFFORT_CALL],
      log: [SET_EFFORT],
    },
    {
      given: 'a row chat does not hold',
      session: 'none',
      calls: [],
      log: [
        'model left as it is on Boss: no model control',
        'effort left as it is on Boss: no effort control',
      ],
    },
  ])('tagged_SetsByRoleOrLogs: $given', (row) => {
    expect(runTag(row)).toEqual({ calls: row.calls, log: row.log });
  });

  // Breaks if a tag on a never-started, resumed or attaching row is lost, or a pending pick applies twice.
  it.each<TagRow>([
    {
      given: 'controls come to an idle row',
      session: 'resting',
      controls: [],
      after: (fake) => {
        fake.setSession('idle');
        fake.setControls(BOTH);
        fake.controlsChanged();
      },
      calls: TWO_CALLS,
      log: [WAIT_CONTROLS, ...TWO_LINES],
    },
    {
      given: 'a second controls change',
      session: 'resting',
      controls: [],
      after: (fake) => {
        fake.setSession('idle');
        fake.setControls(BOTH);
        fake.controlsChanged();
        fake.controlsChanged();
      },
      calls: TWO_CALLS,
      log: [WAIT_CONTROLS, ...TWO_LINES],
    },
    {
      given: 'controls come while the first turn runs',
      session: 'resting',
      controls: [],
      after: (fake) => {
        fake.setSession('working');
        fake.setControls(BOTH);
        fake.controlsChanged();
        fake.setSession('idle');
        fake.finished('idle');
      },
      calls: TWO_CALLS,
      log: [WAIT_CONTROLS, WAIT_TURN, ...TWO_LINES],
    },
    {
      given: 'a row still attaching at the tag',
      session: 'idle',
      controls: BOTH,
      refuseOnce: { model: 'session row-m is still attaching' },
      after: (fake) => fake.controlsChanged(),
      calls: [MODEL_CALL, ...TWO_CALLS],
      log: [WAIT_CONTROLS, ...TWO_LINES],
    },
    {
      given: 'untagged before the controls come',
      session: 'resting',
      controls: [],
      after: (fake) => {
        fake.untag();
        fake.setControls(BOTH);
        fake.controlsChanged();
      },
      calls: [],
      log: [WAIT_CONTROLS],
    },
    {
      given: 'controls still empty, then filled',
      session: 'resting',
      controls: [],
      after: (fake) => {
        fake.controlsChanged();
        fake.setControls(BOTH);
        fake.controlsChanged();
      },
      calls: TWO_CALLS,
      log: [WAIT_CONTROLS, ...TWO_LINES],
    },
    {
      given: 'chat no longer holds the controls',
      session: 'resting',
      controls: [],
      after: (fake) => {
        fake.setControls(undefined);
        fake.controlsChanged();
        fake.setControls(BOTH);
        fake.controlsChanged();
      },
      calls: [],
      log: [WAIT_CONTROLS],
    },
  ])('tagged_NoControlsYet_PicksWhenTheyCome: $given', (row) => {
    expect(runTag(row)).toEqual({ calls: row.calls, log: row.log });
  });

  // Breaks if a set is sent mid-turn, which Claude refuses.
  it.each<TagRow>([
    {
      given: 'the turn ends idle',
      session: 'working',
      controls: BOTH,
      after: (fake) => {
        fake.setSession('idle');
        fake.finished('idle');
      },
      calls: TWO_CALLS,
      log: [WAIT_TURN, ...TWO_LINES],
    },
    {
      given: 'the process ends',
      session: 'working',
      controls: BOTH,
      after: (fake) => {
        fake.setSession('resting');
        fake.finished('rested');
      },
      calls: TWO_CALLS,
      log: [WAIT_TURN, ...TWO_LINES],
    },
    {
      given: 'untagged before the turn ends',
      session: 'working',
      controls: BOTH,
      after: (fake) => {
        fake.untag();
        fake.setSession('idle');
        fake.finished('idle');
      },
      calls: [],
      log: [WAIT_TURN],
    },
    {
      given: 'a next turn already running at the turn end',
      session: 'working',
      controls: BOTH,
      after: (fake) => {
        fake.finished('idle');
        fake.setSession('idle');
        fake.finished('idle');
      },
      calls: TWO_CALLS,
      log: [WAIT_TURN, ...TWO_LINES],
    },
    {
      given: 'a second turn end',
      session: 'working',
      controls: BOTH,
      after: (fake) => {
        fake.setSession('idle');
        fake.finished('idle');
        fake.finished('idle');
      },
      calls: TWO_CALLS,
      log: [WAIT_TURN, ...TWO_LINES],
    },
    {
      given: 'the model pick starts a turn',
      session: 'idle',
      controls: BOTH,
      pickStartsTurn: 'model',
      after: (fake) => {
        fake.setSession('idle');
        fake.finished('idle');
      },
      calls: TWO_CALLS,
      log: [SET_MODEL, WAIT_TURN, SET_EFFORT],
    },
    {
      given: 'the effort pick is refused as working while activity reads idle',
      session: 'idle',
      controls: BOTH,
      refuseOnce: {
        effort: 'The agent is working; change Effort when the turn ends',
      },
      after: (fake) => fake.finished('idle'),
      calls: [MODEL_CALL, EFFORT_CALL, EFFORT_CALL],
      log: [SET_MODEL, WAIT_TURN, SET_EFFORT],
    },
    {
      given: 'the model pick starts a turn and a next turn ends first',
      session: 'idle',
      controls: BOTH,
      pickStartsTurn: 'model',
      after: (fake) => {
        fake.finished('idle');
        fake.setSession('idle');
        fake.finished('idle');
      },
      calls: TWO_CALLS,
      log: [SET_MODEL, WAIT_TURN, SET_EFFORT],
    },
  ])('tagged_WorkingWaitsForTheTurn: $given', (row) => {
    expect(runTag(row)).toEqual({ calls: row.calls, log: row.log });
  });

  // Breaks if a manager started on a named model is switched to the managers setting, or a launch's picks outlive
  // their tag.
  it.each<TagRow>([
    {
      given: 'the launch named the model',
      session: 'idle',
      controls: BOTH,
      launchPicks: { model: 'opus' },
      calls: [EFFORT_CALL],
      log: [SET_EFFORT],
    },
    {
      given: 'the launch named both, by ids unlike their roles',
      session: 'idle',
      controls: [
        { ...MODEL, id: 'm' },
        { ...EFFORT, id: 'e' },
      ],
      launchPicks: { m: 'opus', e: 'low' },
      calls: [],
      log: [],
    },
    {
      given: 'the launch named only the permission mode',
      session: 'idle',
      controls: BOTH,
      launchPicks: { mode: 'auto' },
      calls: TWO_CALLS,
      log: TWO_LINES,
    },
    {
      given: 'a worker launched on a model, tagged later by a toggle',
      session: 'idle',
      controls: BOTH,
      launchPicks: { model: 'opus' },
      launchForgotten: true,
      calls: TWO_CALLS,
      log: TWO_LINES,
    },
  ])('tagged_LaunchNamedPicks_KeepsThem: $given', (row) => {
    expect(runTag(row)).toEqual({ calls: row.calls, log: row.log });
  });

  // Breaks if a set picks the managers settings, drops its wait for not being a manager, or picks a blank role.
  it.each<TagRow>([
    {
      given: 'an idle row',
      session: 'idle',
      controls: BOTH,
      set: { model: 'opus', effort: 'low' },
      calls: [
        ['row-m', 'model', 'opus'],
        ['row-m', 'effort', 'low'],
      ],
      log: ['set model to opus on Boss', 'set effort to low on Boss'],
    },
    {
      given: 'a blank effort',
      session: 'idle',
      controls: BOTH,
      set: { model: 'opus', effort: '' },
      calls: [['row-m', 'model', 'opus']],
      log: ['set model to opus on Boss'],
    },
    {
      given: 'a worker, not a manager, whose turn ends',
      session: 'working',
      controls: BOTH,
      set: { model: 'fable', effort: 'medium' },
      after: (fake) => {
        fake.untag();
        fake.setSession('idle');
        fake.finished('idle');
      },
      calls: TWO_CALLS,
      log: [WAIT_TURN, ...TWO_LINES],
    },
    {
      given: 'a worker, not a manager, whose controls come',
      session: 'resting',
      controls: [],
      set: { model: 'fable', effort: 'medium' },
      after: (fake) => {
        fake.untag();
        fake.setSession('idle');
        fake.setControls(BOTH);
        fake.controlsChanged();
      },
      calls: TWO_CALLS,
      log: [WAIT_CONTROLS, ...TWO_LINES],
    },
  ])('set_PicksItsValuesOnAnyRow: $given', (row) => {
    expect(runTag(row)).toEqual({ calls: row.calls, log: row.log });
  });
});
