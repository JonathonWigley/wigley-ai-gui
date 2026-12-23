import { type Initiative, isOpenState } from './contract';

// The `open` flag the intake tool prints for an item in `state`.
export function intakeOpen(state: Initiative['state']): boolean {
  return isOpenState(state);
}

export function initiativeOf(over: Partial<Initiative> = {}): Initiative {
  const state = over.state ?? 'routed';
  return {
    id: 'managers/I1',
    text: 'Fix the dock',
    title: null,
    route: null,
    rank: null,
    state,
    open: intakeOpen(state),
    owner: null,
    waits: [],
    updated: '2026-12-02T10:00:00Z',
    rows: [],
    decisions: [],
    until: null,
    origin: null,
    closed: null,
    unrouted: false,
    when: null,
    due: null,
    verdict: null,
    note: null,
    goal: null,
    doneWhen: [],
    plan: null,
    ask: null,
    for: [],
    ...over,
  };
}
