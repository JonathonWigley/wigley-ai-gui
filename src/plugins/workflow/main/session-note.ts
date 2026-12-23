// The note every agent session starts with, through chat's `addInstructions`.
export const SESSION_NOTE =
  'Before your first edit, write your task list with intake task batch: a JSON array of {"op": "add", "text": "…"} ops on stdin, one concrete item per step. Run intake task start `<id>` and intake task done `<id>` as you work. Call set_workflow_step only where a running skill names it. The auri:workflows-and-checklist skill holds the rules.';
