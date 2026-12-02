# 10 — A worker's two-line entry drops its project and shows its compact workflow chip

Status: done
Type: Task
Rung: hard · a new sessions seam through the contract, the layout kit and the default layout, used by workflow's chip
Wave: 2 · Depends on: 09 (both list `src/plugins/workflow/page/workflow-view.ts` and the workflow layout files)
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/sessions/contract.ts`
- modify `src/plugins/sessions/page/layout/sessions-parts.ts`
- modify `src/plugins/sessions/page/sidebar-view.ts`
- modify `src/plugins/sessions/layouts/layout.d.ts`
- modify `src/plugins/sessions/layouts/default/layout.js`
- modify `src/plugins/sessions/layouts/default/layout.css`
- modify `src/plugins/workflow/page/workflow-view.ts`
- modify `src/plugins/workflow/layouts/layout.d.ts`
- modify `src/plugins/workflow/layouts/default/layout.js`
- modify `src/plugins/workflow/layouts/default/layout.css`
- modify `src/plugins/managers/page/worker-line.ts`
- modify `src/plugins/managers/manifest.ts` (the page `workflow` read, and the header comment and `layout` setting
  description, which no longer name the project)
- modify `src/plugins/managers/page/start.ts` (the call to `workerLineFacts`, and the demo wiring that shows sample
  flows through the workflow page's `showSample`)
- modify `src/plugins/managers/layouts/layout.d.ts`
- modify `src/plugins/managers/layouts/default/layout.js`
- modify `src/plugins/managers/page/demo-steps.ts` (the demo's workers carry sample flows)
- test `src/plugins/sessions/page/layout/sessions-parts.test.ts`
- test `src/plugins/sessions/page/sidebar-view.test.ts`
- test `src/plugins/workflow/page/workflow-view.test.ts`
- test `src/plugins/workflow/layouts/default/layout.test.ts`
- test `src/plugins/managers/page/worker-line.test.ts`
- test `src/plugins/managers/page/demo-steps.test.ts`
Bookkeeping: `CHANGELOG.md` — a line under `## Unreleased`: a worker under its manager shows its workflow tag, and its line no longer names its project. The main agent writes it when it commits the group, so groups of one wave never clash on the file.

Consumes: `ChipInput` with its `nested` field in `src/plugins/workflow/layouts/layout.d.ts` ← 09.

Produces:
- `SessionPart.slimBuild?(parent: HTMLElement, sessionId: string): { dispose?(): void }` in
  `src/plugins/sessions/contract.ts`.
- The sessions layout kit's `slimParts(parent: HTMLElement): HTMLElement` in `src/plugins/sessions/layouts/layout.d.ts`.
- `ChipInput.slim: boolean` in `src/plugins/workflow/layouts/layout.d.ts`.
- `workerLineFacts(controls, usage, activeTime, now)` with no `project` parameter, and `WorkerLineInput` with no
  `project` field, in `src/plugins/managers/page/worker-line.ts` and `src/plugins/managers/layouts/layout.d.ts`.

The design is `docs/features/session-groups/design.md` (a row part on a slim row), `docs/features/workflow/design.md`
§ Where it draws ("Slim row chip"), and `docs/features/managers/design.md` § The side bar (the worker row).

## Decisions

**The worker entry keeps its two lines.** The title line (status dot, title, tags, then the chip, then a Needs you Tag)
over the worker line. A worker never draws on one line.

**The worker line.** `12m 04s · 126k · Opus · High`: running time or `idle`, context tokens, model, effort. The
project piece and the `project` field go; update the comments in `worker-line.ts` and the managers `layout.d.ts`
that name it.

**The seam.**
- A slim row still draws no contributed parts; it draws each contributed `SessionPart` that has a `slimBuild`, in the
  parts' usual order, inside the element `slimParts` returns. A part with no `slimBuild` draws nothing on a slim row.
- `slimParts` throws on a row that is not slim and when placed twice, the same words and rule as `slimLine`.
- A slim row whose layout leaves `slimParts` out gets the parts appended just before its `slimLine` element.
- The default layout places `slimParts` on the title line after the row's tags and before the needs-you `Tag…`.
- A `slimBuild` that throws is logged and draws nothing, as `build` does; its `dispose` runs when the row redraws or
  goes.

**The compact chip.**
- Workflow's chip part gains `slimBuild`, drawing the chip with `slim: true`: the size badge and the stage tag, as on a
  full card's chip (`S Make 2/5`). No nested run tag, no running or Headless tag.
- A flow with a base draws the base's badge and stage. A flow with no stage, or no flow, draws nothing.

- The slim input sets `countdown: null` and `mainAction: null`, so the default layout's chip draws no countdown or
  main-action button. A held slim part reports no countdown to the ticker.

**Demo.** The managers demo step's workers carry sample flows, so their entries show the chip. The managers page reads
`workflow` (added to `reads.page` in `manifest.ts`) and shows each sample through `WorkflowPageExports.showSample`,
which the workflow page exports. The manifest's header comment and `layout` setting description say "context, project,
model and effort"; both drop the project.

## Tests

- `slimParts_PartsWithSlimBuild_DrawOnTheSlimRow ($case)` in `sessions-parts.test.ts`, an `it.each`: `placed by the
  layout`, `left out: appended before the line`, `a part with no slimBuild`, `placed twice throws`, `on a full row
  throws`, `slimBuild throws: logged, others draw`. Breaks if a part without `slimBuild` leaks onto a slim row, or a
  layout that skips `slimParts` loses the chip.
- A `sidebar-view.test.ts` case: a slim row redraw disposes the previous `slimBuild`. Breaks on a leaked part.
- A `workflow-view.test.ts` case: chip input has `slim: true` and `nested` null on the slim build; a stageless flow
  draws nothing. Breaks if the full chip, with its nested and running tags, draws on a worker entry.
- `slimChip_FlowWithABase_DrawsTheBasesBadgeAndStage` in `workflow-view.test.ts`: a flow with a base and a claimed run
  gives the slim input the base's badge and stage. Breaks if the claimed run's tag shows.
- A default-layout case in `src/plugins/workflow/layouts/default/layout.test.ts`: a slim chip draws badge and stage tag
  only, and no countdown or main-action button even when the input carries none to draw. Breaks if a countdown draws on
  a slim row.
- `worker-line.test.ts` rows lose the project piece: `3m 05s · 126k · Opus · High`. Breaks if the project returns.

Done when: compiles; `npm run typecheck` and `npm run lint` pass; the test gate runs the tests above.

Commit: one commit for the group.

## Proof

Commit 0f27ec8c · proof: diff read: SessionPart.slimBuild, kit.slimParts, workflow slim chip, worker line without project, demo samples; wave 2 typecheck clean · concerns: demo reads worker ids from managers.state in the beat's show and may race main's reply; empty slimParts holder in custom layouts; AGENTS.md managers/sessions entries unchecked for slimParts and the workflow dependency
