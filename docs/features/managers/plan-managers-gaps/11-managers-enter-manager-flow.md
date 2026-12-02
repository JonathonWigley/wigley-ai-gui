# 11 — Each tagged manager row runs on the Manager flow, its stage and open count set by the managers plugin

Status: done
Type: Task
Rung: deep · joins three live sources (initiatives, held forms, the page's Needs you) into one base per manager row, with a waiting state that must stay true across page reloads, untag and row close
Wave: 5 · Depends on: 09, 12, 14, 18 (12, 14 and 18 list `src/plugins/managers/main/start.ts`)
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/managers/main/manager-flow.ts`
- modify `src/plugins/managers/main/start.ts`
- modify `src/plugins/managers/manifest.ts`
- modify `src/plugins/managers/contract.ts`
- modify `src/plugins/managers/page/start.ts`
- test `src/plugins/managers/main/manager-flow.test.ts`
- test `src/plugins/managers/main/start.test.ts`
- test `src/plugins/managers/page/start.test.ts`
Bookkeeping: `CHANGELOG.md` — a line under `## Unreleased`: a manager row reads `Mg Managing · N open`, Reviewing and Waiting on you. The main agent writes it when it commits the group, so groups of one wave never clash on the file.

Consumes:
- `WorkflowMainExports.setBase(sessionId: string, base: FlowBase | null): void`, `FlowBase` and
  `MANAGER_WORKFLOW_ID` in `src/plugins/workflow/contract.ts` ← 09
- `Initiative`, `isOpenInitiative` and `managersInitiativesSlot` in `src/plugins/managers/contract.ts` ← 12
- `formsHeldSlot` (`HeldRound { roundId, presentIn, stop }`) in `src/plugins/forms/contract.ts` (tree)

Produces:
- `managerBase(input: { initiatives: readonly Initiative[]; reviewing: boolean; waiting: boolean }): FlowBase` in
  `src/plugins/managers/main/manager-flow.ts`: `{ workflow: MANAGER_WORKFLOW_ID, stage, open }`.
- `ManagersChannel.invoke.waiting(rowId: string, waiting: boolean): Promise<void>` in `src/plugins/managers/contract.ts`.

The design is `docs/features/managers/design.md` § The Manager flow.

## Decisions

**Stage.** The first that applies: `waiting` when the page reports the manager row waiting; `reviewing` when
`forms.held` holds a round whose `presentIn` is the manager row, at either stop; else `managing`.

**Open.** `open` is the count of the manager's initiatives for which `isOpenInitiative` is true. The base carries no
items: the initiatives themselves draw in the manager session's hub (task 13).

**When it is set.** Main calls `setBase(rowId, managerBase(…))` for each tagged manager row once managers.json is
read, on a tag, and on each change of `managers.initiatives`, `forms.held` or a waiting report, only when the base
changed. It calls `setBase(rowId, null)` on an untag. It sets no base on a worker row. A manager row the demo step's
state holds gets a base too, from that state, so the demo's manager card shows its chip (task 20 drops the card's
`Manager` tag); it has no ledger, so it reads `Mg Managing`, and the base comes off when the demo state goes.

**Waiting reports.** Managers page watches the rows' top activity (`sessions.activity`), which starts with
none on every page load, and reports every manager row's current value with `waiting(rowId, true | false)` at page
start, at a tag and on each change. Main keeps the set for the app run, drops a row's entry on an untag and on a closed
row, and ignores a report for a row that is no manager.

**Manifest.** Move `workflow` from `reads.main` to `dependsOn.main`, since main calls its exports.

**A size run nests.** Managers never claims or clears the claimed workflow; a Small or Large run in a manager session
draws as the nested tag in the full chip and keeps its own pane section (09's rules). The manager's card in the
sessions side bar draws no nested tag (task 20).

## Tests

- `managerBase ($case)` in `manager-flow.test.ts`, an `it.each`: `nothing pending: managing`, `a held round:
  reviewing`, `waiting beats reviewing`, `open counts new, routed and in progress`, `parked, done and dropped not
  counted`, `no initiatives: open 0`. Breaks if the priority flips, or a closed initiative counts as open.
- `start.test.ts` cases: `tag sets the base`, `untag clears it`, `managers.json read sets it on every manager`, `an
  initiatives change resets it`, `a held round for another row does not move it`, `an unchanged base is not set
  again`, `a worker row gets none`, `a demo manager gets one and loses it with the demo state`. Breaks if a manager loses its base after a restart, or an untagged row keeps it.
- A managers `page/start.test.ts` case: a manager row's Needs you invokes `waiting(rowId, true)` then `false`; a
  worker row's does not; at page start every manager row reports its current value. Breaks if a worker's Needs you
  moves the manager's stage, or a reload leaves a stale `waiting`.
- `start.test.ts` cases: `waiting_PageReload_ReportsAgainAndClearsTheStaleEntry`, `untag drops the waiting entry (a
  re-tag starts on managing)`, `a closed row drops the waiting entry`, `a report for a row that is no manager is
  ignored`. Breaks if a re-tagged row starts on `waiting`.

Done when: compiles; `npm run typecheck` and `npm run lint` pass; the test gate runs the tests above.

Commit: one commit for the group.

## Proof

Commit 2f718785 · proof: diff read: managerBase, setBases on load/commit/demo/initiatives/rows/held/waiting, bases off at untag and stop, page waiting reports; wave 5 typecheck clean · concerns: a main-only restart loses the waiting set until the page's next activity change; no log line for a stage change or a waiting report; topActivity exported from manager-foot.ts outside Files; oxfmt not run
