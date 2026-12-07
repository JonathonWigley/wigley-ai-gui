// A stage's declared review subject, rendered for a flow.

import type { Paths } from '../../../contracts/paths';
import type { DeclaredWorkflow, SessionFlow } from '../contract';
import { planFileName } from '../plan/read-plan';
import { renderTemplate } from './templates';

// `subject`, a stage's `review.subject`, rendered for `flow`: `{plan.file}` is
// the flow's plan folder joined with the workflow's plan file. '' with no
// subject.
export function renderReviewSubject(
  subject: string | undefined,
  workflow: DeclaredWorkflow,
  flow: SessionFlow,
  paths: Pick<Paths, 'join'>,
): string {
  if (subject === undefined) {
    return '';
  }
  const dir = flow.plan?.dir ?? null;
  const planFile =
    dir === null ? null : paths.join(dir, planFileName(workflow.planFormat));
  return renderTemplate(subject, flow, { planFile });
}
