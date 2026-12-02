import type { ActiveTime } from '../../../contracts/active-time';
import {
  CONTROL_ROLES,
  type SessionControl,
  type UsageAgentEvent,
} from '../../../contracts/agent';
import { activeMsAt } from '../../../shared/active-time';
import type { WorkerLineInput } from '../layouts/layout';

// A worker's line facts: its project; the shown choice of its model and effort controls; its context tokens and
// spend from its usage, null for none; and its active ms at `now` while its clock runs, null while paused or with no
// clock.
export function workerLineFacts(
  project: string,
  controls: readonly SessionControl[],
  usage: UsageAgentEvent | null,
  activeTime: ActiveTime | null,
  now: number,
): Omit<WorkerLineInput, 'text'> {
  return {
    project,
    model: controlText(controls, CONTROL_ROLES.model),
    effort: controlText(controls, CONTROL_ROLES.effort),
    contextTokens: usage?.contextTokens ?? null,
    activeMs:
      activeTime === null || activeTime.since === null
        ? null
        : activeMsAt(activeTime, now),
    spendUsd: usage?.spendUsd ?? null,
  };
}

// The line the default draws: running time or `idle`, context tokens, project, model and effort, the pieces that
// change first, each known piece joined by ` · `. Spend is a fact for a custom layout, never in this text.
export function workerLineText(
  facts: Omit<WorkerLineInput, 'text'>,
  duration: (ms: number) => string,
): string {
  const pieces = [
    facts.activeMs === null ? 'idle' : duration(facts.activeMs),
    facts.contextTokens === null ? null : tokenCount(facts.contextTokens),
    facts.project,
    facts.model,
    facts.effort,
  ];
  return pieces.filter((piece) => piece !== null).join(' · ');
}

// The label of the chosen value of the control whose role is `role`, else the value; null with no such control or
// no value.
function controlText(
  controls: readonly SessionControl[],
  role: string,
): string | null {
  const control = controls.find((each) => each.role === role);
  if (control === undefined || control.value === null) {
    return null;
  }
  const { value } = control;
  return (
    control.choices.find((choice) => choice.value === value)?.label ?? value
  );
}

// The agent box's token count: `126k`, `1.2M` from 999 500 up.
function tokenCount(tokens: number): string {
  return tokens >= 999_500
    ? `${(tokens / 1_000_000).toFixed(1)}M`
    : `${Math.round(tokens / 1000)}k`;
}
