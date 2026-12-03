# 07 — widget-overlap lint rule (pending the user's answer)

Status: done
Type: Task
Rung: hard · new pairwise geometry in a per-element rule framework, with dedup across a pair
Wave: 1 · Depends on: none (Unity phase: it needs the editor for its `.meta` and its test run; the pending answer is a precondition)
Plan: [plan.md](plan.md)

**Pending.** The rule's shape and the version part are the assumed picks (Work Harness question 5043: Q1 option 1,
Q2 option 1). Read the answer before starting (plan.md Preconditions). On Q1 option 2 the severity is Error. On Q1
option 3, images that draw a graphic count as content too. On Q2 option 2 the bump is PATCH.

Repo: new-games-prototypes, branch `main`, worked in the pool clone a `unity-pool claim --branch main` lease names
(`~/.agents/AGENTS.local.md` § Projects). Commit on `main`, and do not push. `PKG` below is
`NewGamesPrototypes/Packages/com.peoplefun.unity-agent-tools`.

Files (new-games-prototypes):  create `PKG/Editor/UiLint/Rules/WidgetOverlapRule.cs` and its `.meta` (Unity CLI only) · modify `PKG/Editor/UiLint/UiLintRuleIds.cs` · modify `PKG/Editor/UiLint/UiLint.cs` · modify `PKG/Editor/UiLint/UiLintGeometry.cs` · test `PKG/Editor/Tests/UiLintGeometryRuleTests.cs` · modify `PKG/CHANGELOG.md` · modify `PKG/package.json` · modify `.agents/skills/prefab-authoring/SKILL.md` · modify `.agents/skills/playtesting/reference.md`
Consumes:  nothing from this plan. From the tree: `IUiLintRule` (`Id`, `Check(RectTransform, UiLintContext, ICollection<UiFinding>)`), `UiLintGeometry.ScreenRect`, `UiLintGeometry.IsClipped`, `UiLintRoles.IsContent`, `UiFinding`, `UiSeverity`, and `UiLint.EffectiveAlpha` (private static at plan time; this task moves it).
Produces:  `UiLintRuleIds.WidgetOverlap = "widget-overlap"` and `WidgetOverlapRule : IUiLintRule` in `PeopleFun.AgentTools`

## What it does

The rule flags two content widgets drawn over each other: the collision the R33 incident's lint missed.

For the checked `element`:

1. Skip it unless `UiLintRoles.IsContent(element)` and it is not clipped, the same entry test as
   `OutsideParentRule`. Skip it too when one of its ancestors is content: a button's label never reports, so one
   collision gives one finding, on the outer widget.
2. Its canvas is `element.GetComponentInParent<Canvas>()`. The candidates are the active `RectTransform`s under that
   canvas (`canvas.GetComponentsInChildren<RectTransform>(false)`) that:
   - have the same nearest `Canvas` as `element`
   - pass the same entry test as step 1 (content, not clipped, no content ancestor)
   - have `UiLintGeometry.EffectiveAlpha(candidate) > 0`, the test `UiLint.Run` uses to skip elements
   - are neither an ancestor nor a descendant of `element`
3. `element` is drawn on top of a candidate when it comes later in that `GetComponentsInChildren` order (the draw
   order of one canvas). The rule checks only candidates that come **before** `element`, so each pair is reported
   once, on the element drawn on top.
4. The overlap is the intersection of the two `UiLintGeometry.ScreenRect`s. It counts when both its width and its
   height are more than 2 px (`OverlapTolerancePx = 2f`, the tolerance `UiLintOvershoot` uses).
5. Among the overlaps that count, take the largest by area. Add one finding: `Rule` the id, `Severity` Warn,
   `ScreenRect` the intersection rect, `Message`
   `overlaps '<other name>' by <w>x<h> px`, where `<other name>` is `other.name` (the form `OutsideParentRule` uses:
   a rule never sees the lint root, so a path would start from a different base than the finding's own `Path`) and
   `w`, `h` are rounded to whole pixels.

## Decisions

- Move `UiLint.EffectiveAlpha` to `UiLintGeometry` as `public static float EffectiveAlpha(Transform)`, unchanged, and
  make `UiLint.Run` call it there. The rule then skips exactly what `Run` skips, from one source.
- In the consuming repo, `.agents/skills/prefab-authoring/SKILL.md` and `.agents/skills/playtesting/reference.md` say
  every other rule still runs below a mask (measured at plan time, re-verify). Add to each: `widget-overlap` also
  skips clipped elements.
- Pairs across two canvases are not compared. A nested canvas with its own sorting draws in an order this rule does
  not model, and `UiLint.Run` already skips an element covered by a higher canvas.
- The finding's rect is the overlap, so the `.lint.png` box shows where the collision is.
- Cost: each check walks its canvas once. The rule runs in an editor command, once per render or lint, so it keeps
  no cache.
- The class doc comment states the pair rule in one line: reported once, on the element drawn on top.
- Version: MINOR (assumed pick). Read the current version from `origin/main`'s `PKG/package.json` after a fetch, and
  bump its MINOR part. Add a `## <new version> — <date>` section at the top of `PKG/CHANGELOG.md` with a
  `### pf.ui lint: widget-overlap` topic: one bullet saying what the rule flags and what it skips (an element and its
  own child, clipped elements, pairs on two canvases). No `docs/Migration.md` entry: no branch's code consumes the
  rule.
- Generate the `.meta` with the Unity CLI (an asset refresh), never by hand.

## Tests

One parameterised test in `UiLintGeometryRuleTests`, in the shape of
`OutsideParent_ContentPastItsNearestDrawnAncestor_WarnsUnlessClipped`, built with its `CreateRoot`, `CreateContext`,
`CreateButton`, `CreateLabel`, `CreateImage`, `Lint` and `AssertExpected` helpers:
`WidgetOverlap_TwoContentWidgetsDrawnOverEachOther_WarnsOnTheTopOne`. Rows (x, y, w, h in the root's pixels):

| TestName | Setup | Checked element | Expected |
|---|---|---|---|
| `…_ButtonsOverlap20px_WarnsOnTheLaterOne` | button A at 100,100,200,80; button B at 280,100,200,80 | B | Warn; message contains `'A' by 20x80 px`; `ScreenRect` is the 20x80 intersection |
| `…_EarlierOfThePair_ReportsNothing` | the same two buttons | A | Nothing |
| `…_Touching2px_ReportsNothing` | A at 100,100,200,80; B at 298,100,200,80 | B | Nothing |
| `…_LabelInsideItsButton_ReportsNothing` | a label child of button A, filling it | the label | Nothing |
| `…_LabelOverASiblingButton_Warns` | button A; a label sibling after A at 150,110,100,40 | the label | Warn |
| `…_ImageUnderAButton_ReportsNothing` | an image (no text, not a button) at 100,100,400,200; a button after it inside that area | the button | Nothing |
| `…_ClippedUnderAMask_ReportsNothing` | the overlapping B inside a `RectMask2D` parent | B | Nothing |
| `…_ViaRun_Warns` | the first row's setup through `UiLint.Run` (`viaRun: true`) | B | Warn |
| `…_LabelOfTheTopButton_ReportsNothing` | the first row's buttons, B with a label child over the overlap | B's label | Nothing |
| `…_VerticalTouching2px_ReportsNothing` | A at 100,100,200,80; B at 100,178,200,80 | B | Nothing |
| `…_ClippedCandidate_ReportsNothing` | A inside a `RectMask2D` parent; B after it, overlapping | B | Nothing |
| `…_CandidateAtAlpha0_ReportsNothing` | A under a `CanvasGroup` with alpha 0; B overlapping | B | Nothing |
| `…_NestedCanvasPair_ReportsNothing` | A under a nested `Canvas`; B on the root canvas, overlapping | B | Nothing |
| `…_NonInteractableButton_ReportsNothing` | A not interactable (not content); B overlapping | B | Nothing |
| `…_LargestOfTwoOverlaps_NamesTheLarger` | A at 100,100,200,80; C at 100,190,200,40; B at 280,100,200,150 | B | Warn; message names A by 20x80, not C (20x40) |

Run: `PKG/Tools~/pf-run-tests UiLintGeometryRuleTests` (the package's one sanctioned runner). Never run the whole
`PhysicsFunCore.Sim.Tests` assembly.

Done when: the class passes, the `.meta` exists, and `git -C <clone> log --oneline -1` shows the commit on `main`.
Commit: one commit for the group, on new-games-prototypes `main`, not pushed. Then `unity-pool release`.

## Proof

Commit ngp 608732520e (main, unpushed) · proof: diff read: WidgetOverlapRule and UiLintRuleIds.WidgetOverlap present, EffectiveAlpha moved; .meta from a Unity recompile; compile clean; UiLintGeometryRuleTests 94/94 · concerns: no explicit ancestor/descendant test (the loop stops at the element, content ancestors already skip it); O(n^2) per lint; CHANGELOG also names alpha 0
