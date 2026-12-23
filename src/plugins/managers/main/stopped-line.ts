import { firstLine } from '../../../shared/first-line';

const LAST_SAID_MAX = 200;

export function stoppedLineOf(facts: {
  step: string | null;
  plan: string | null;
  lastSent: string | null;
}): string {
  const { step, plan, lastSent } = facts;
  const lastSaid = firstLine(lastSent ?? '', LAST_SAID_MAX);
  return [
    step === null ? 'closed' : `closed at ${step}`,
    ...(plan === null ? [] : [`plan ${plan}`]),
    ...(lastSaid === '' ? [] : [`last said: ${lastSaid}`]),
  ].join('; ');
}
