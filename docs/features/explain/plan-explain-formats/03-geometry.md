# 03 — Diagram and lane geometry

Status: done
Type: Batch
Rung: hard · adds the geometry types that 05 and 06 consume, and pins the arrow router
Wave: 2 · Depends on: 02
Plan: [plan.md](plan.md)

Files:     create `src/plugins/explain/page/geometry/grid.ts` · create `src/plugins/explain/page/geometry/lanes.ts` · test `src/plugins/explain/page/geometry/grid.test.ts` · test `src/plugins/explain/page/geometry/lanes.test.ts`
Consumes:  `Diagram`, `DiagramBox`, `DiagramArrow` in `page/model/shared.ts` ← 02 · `WalkPart`, `WalkStep`, `WalkHold` in `page/model/walk.ts` ← 02
Produces:
- in `src/plugins/explain/page/geometry/grid.ts`:
  - `export interface Point { x: number; y: number }`
  - `export interface BoxRect { box: DiagramBox; x: number; y: number; width: number; height: number }` (x and y are the top-left corner)
  - `export interface ArrowPath { arrow: DiagramArrow; points: Point[]; labelAt: Point | null }` (points run from the source box's edge to the target box's edge; the head is drawn at the last point)
  - `export interface DiagramGeometry { width: number; height: number; boxes: BoxRect[]; arrows: ArrowPath[] }` (boxes and arrows keep the diagram's order)
  - `export const CELL_WIDTH`, `CELL_HEIGHT`, `COL_GAP`, `ROW_GAP` (numbers, in abstract units)
  - `export function layoutDiagram(diagram: Diagram): DiagramGeometry`
- in `src/plugins/explain/page/geometry/lanes.ts`:
  - `export interface WalkLane { part: WalkPart; x: number }` (x is the lane's centre line)
  - `export interface WalkMessage { step: WalkStep; index: number; y: number; isSelf: boolean; points: Point[]; labelAt: Point }` (one per step; the head is drawn at the last point)
  - `export interface HoldSpan { hold: WalkHold; fromStep: number; toStep: number; released: boolean; depth: number; x: number; y1: number; y2: number }`
  - `export interface WalkGeometry { width: number; height: number; headerHeight: number; lanes: WalkLane[]; messages: WalkMessage[]; holds: HoldSpan[] }`
  - `export const LANE_WIDTH`, `HEADER_HEIGHT`, `STEP_HEIGHT`, `SELF_LOOP_WIDTH`, `HOLD_WIDTH` (numbers, in abstract units)
  - `export function layoutWalk(parts: WalkPart[], steps: WalkStep[]): WalkGeometry`

Decisions:
- Both functions are pure. They take no DOM and no measured text. Follow `sparklineShape` in `src/shared/page/ui/sparkline.ts` and its table test: geometry in abstract units, drawn later through an SVG `viewBox`. 05's layout scales the units. A label longer than a box is the layout's concern (clip or wrap), not geometry's.
- Values at plan time: `CELL_WIDTH = 160`, `CELL_HEIGHT = 64`, `COL_GAP = 80`, `ROW_GAP = 56`; `LANE_WIDTH = 160`, `HEADER_HEIGHT = 48`, `STEP_HEIGHT = 56`, `SELF_LOOP_WIDTH = 32`, `HOLD_WIDTH = 8`. These are design values. Tests never assert them.
- Inputs are already checked by 02. `layoutDiagram` gets at least one box, unique ids, no two boxes in one cell, and arrows that name two different existing boxes. `layoutWalk` gets steps and holds that name existing parts. Geometry adds no checks of its own.

**Grid** (`layoutDiagram`).
- The grid has `cols = max(col) + 1` columns and `rows = max(row) + 1` rows. An empty row or column keeps its space, so the agent's positions hold as written.
- A gutter surrounds every cell, the outer edge included. Box rect: `x = COL_GAP + col * (CELL_WIDTH + COL_GAP)`, `y = ROW_GAP + row * (CELL_HEIGHT + ROW_GAP)`, `width = CELL_WIDTH`, `height = CELL_HEIGHT`.
- `width = cols * CELL_WIDTH + (cols + 1) * COL_GAP`. `height = rows * CELL_HEIGHT + (rows + 1) * ROW_GAP`.
- Gutter lines run through the middle of each gutter. The vertical gutter line right of column `c` is at `x = (c + 1) * (CELL_WIDTH + COL_GAP) + COL_GAP / 2`, and left of `c` it is that of column `c - 1` (for `c = 0`, `x = COL_GAP / 2`). Horizontal gutter lines follow the same rule with `ROW_GAP` and `CELL_HEIGHT`. No box touches a gutter line, so a route along one never crosses a box.
- **Arrow routes.** Every segment is horizontal or vertical. Every route starts at the midpoint of one of the source box's edges and ends at the midpoint of one of the target box's edges. Let `s` be the source cell and `t` the target cell.

  | Case | Route | Points |
  |---|---|---|
  | same row, no box in a cell between them | straight, from the facing side edge of `s` to the facing side edge of `t` | 2 |
  | same column, no box in a cell between them | straight, from the facing top or bottom edge of `s` to that of `t` | 2 |
  | same row, a box between them | out of `s`'s bottom edge, down to the gutter line below the row, across to `t`'s centre x, up into `t`'s bottom edge | 4 |
  | same column, a box between them | out of `s`'s right edge, across to the gutter line right of the column, along to `t`'s centre y, back into `t`'s right edge | 4 |
  | different row and column | out of `s`'s side edge that faces `t`, across to the vertical gutter line on that side of `s`; along it to the horizontal gutter line on the side of `t` that faces `s`; across to `t`'s centre x; into `t`'s facing top or bottom edge | 5 |

  "A box between them" means a box in a cell of the same row (or column) strictly between `s` and `t`.
- **A reciprocal pair** (two arrows between the same two boxes in opposite directions, the usual request and response) would share one route and one `labelAt`. The router offsets them: the pair's first arrow in input order moves every point and its `labelAt` by `+RECIPROCAL_OFFSET` on the axis across each segment (y for a horizontal segment, x for a vertical one), and the second by `-RECIPROCAL_OFFSET`. `RECIPROCAL_OFFSET` is exported beside the cell constants, at a quarter of the smaller gap. Any other two arrows that share a gutter line still overlap: that case needs crossing routes, and no format example has one.
- `labelAt` is null when the arrow has no label. Otherwise it is the midpoint of the route's longest segment. On a tie, it is the first longest. 05 draws the label centred there.

**Lanes** (`layoutWalk`, for one scenario's steps).
- Lane `i` (in `parts` order) has `x = LANE_WIDTH / 2 + i * LANE_WIDTH`. `width = parts.length * LANE_WIDTH`.
- The header band holds the part labels: `headerHeight = HEADER_HEIGHT`. Step `j` has `y = HEADER_HEIGHT + (j + 0.5) * STEP_HEIGHT`. `height = HEADER_HEIGHT + steps.length * STEP_HEIGHT`.
- A message between two lanes has `points = [(fromX, y), (toX, y)]` and `labelAt = ((fromX + toX) / 2, y)`. It runs left or right as the lanes lie.
- A self step (`from` equals `to`, so `isSelf` is true) loops to the right of its lane. With `q = STEP_HEIGHT / 4`, `points = [(x, y - q), (x + SELF_LOOP_WIDTH, y - q), (x + SELF_LOOP_WIDTH, y + q), (x, y + q)]` and `labelAt = (x + SELF_LOOP_WIDTH, y)`. `SELF_LOOP_WIDTH < LANE_WIDTH / 2`, so the last lane's loop stays inside `width`.
- **Hold spans.** This is the skill's hold rule (§ Mechanism walkthrough). A hold in step `i`'s `holds` on part `P` with label text `L` opens a span. The span ends at the first later step `j > i` whose `holds` names the same `P` with the same label text. That later entry is the release. It closes the span and opens no new one. A span with no release runs to the last step.
  - `fromStep = i`, `y1 = y(i)`.
  - Released: `toStep = j`, `released = true`, `y2 = y(j)`.
  - Not released: `toStep = steps.length - 1`, `released = false`, `y2 = height`.
  - `depth` is the number of spans on the same part that are still open when this span opens. A span counts as open through its release step, since its bar reaches that step's y: a hold opened in the step that releases another on the same part sits beside it. `x = laneX(P) - HOLD_WIDTH / 2 + depth * HOLD_WIDTH`, so nested holds on one part sit side by side.
  - `holds` lists spans in the order they open, by step, then by position in the step's `holds`.

GIVEN boxes at general cells WHEN `layoutDiagram` runs THEN no two rects overlap, boxes in one row share y, boxes in one column share x, a larger col has a larger x, and every rect lies inside `width` and `height` with a gutter around it
GIVEN an arrow of each routing case WHEN `layoutDiagram` runs THEN its segments are axis-aligned, its turn sequence matches the case, it starts on the source rect's edge midpoint, ends on the target rect's edge midpoint, and crosses no other box's rect
GIVEN a labelled arrow WHEN it is routed THEN `labelAt` is the midpoint of its longest segment; GIVEN no label THEN null
GIVEN parts and steps WHEN `layoutWalk` runs THEN lanes are spaced evenly left to right in parts order, step y values grow evenly down from the header, and a self step loops right of its lane
GIVEN holds that are open, released, nested on one part, and given on another part with the same label WHEN `layoutWalk` runs THEN each span's `fromStep`, `toStep`, `released` and `depth` match the hold rule

Tests: the inputs are built in the tests. Expected values come from the rules as properties, or from shapes. A literal constant value is never asserted, so a retune keeps the tests green.
- `grid.test.ts`:
  - `layoutDiagram_GeneralCells_RectsInGridOrderWithinBounds`: boxes at (0,0), (0,2), (1,1) and (3,2), with row 2 empty. Assert, with a helper over every pair of rects: no overlap; a horizontal gap of at least `COL_GAP` between neighbours in a row and a vertical gap of at least `ROW_GAP` between neighbours in a column; equal y in one row and equal x in one column; x ordered by col and y ordered by row. Assert every rect lies at least one gap inside `width` and `height`. Assert that row 3 sits lower than row 1 by more than one row pitch, which proves the empty row 2 kept its space.
  - `layoutDiagram routes $case` table. Each row has a diagram of three or more boxes, one arrow under test, the expected turn sequence (the direction of each segment, `R`, `L`, `U` or `D`) and the expected point count:

    | case | source → target | blocker | directions |
    |---|---|---|---|
    | same row, right | (1,0) → (1,1) | none | `R` |
    | same row, left, gap empty | (0,3) → (0,1) | none at (0,2) | `L` |
    | same column, down | (0,2) → (1,2) | none | `D` |
    | same column, up | (2,1) → (0,1) | none at (1,1) | `U` |
    | same row, box between | (1,0) → (1,2) | box at (1,1) | `D`, `R`, `U` |
    | same column, box between | (0,1) → (2,1) | box at (1,1) | `R`, `D`, `L` |
    | down-right | (0,0) → (2,3) | boxes at (1,1), (2,2) | `R`, `D`, `R`, `D` |
    | up-left | (2,3) → (0,1) | box at (1,2) | `L`, `U`, `L`, `U` |

    In every row, assert: each segment is axis-aligned; the first point is the midpoint of an edge of the source rect, and the last point is the midpoint of an edge of the target rect; no segment passes through the interior of any other box's rect. Arrows that leave and enter the same row or column must stay right-angled.
  - `layoutDiagram_ArrowLabel_AtLongestSegmentMidpoint`: assert `labelAt` for a labelled 4-segment route equals the midpoint of its longest segment, computed in the test from the returned points. Assert an unlabelled arrow's `labelAt` is null. Assert the `arrow` and `box` fields are the input objects, in input order.
- `lanes.test.ts`:
  - `layoutWalk_PartsAndSteps_EvenLanesAndRows`: three parts and four steps, one of them a self step on the middle part. Assert: lane x values strictly increase with equal spacing; step y values strictly increase with equal spacing, and the first lies below `headerHeight`; every message's ends are at its lanes' x; the self step has 4 points with every point x at or right of its lane and inside `width`, and `isSelf` true; `height` lies below the last step's y. One of the four steps runs right to left: its `points[0].x > points[1].x`. Assert each lane message's `labelAt` is `((fromX + toX) / 2, y)` and the self step's is `(x + SELF_LOOP_WIDTH, y)`.
  - `layoutDiagram_ReciprocalPair_OffsetToOppositeSides`: `A→B` then `B→A` between neighbours in a row: the two routes differ by `2 * RECIPROCAL_OFFSET` in y at every point, the first one lower (larger y), and their `labelAt` values differ the same way. A lone `A→B` has no offset.
  - `layoutWalk holds $case` table, over four steps on parts `a`, `b`, `c`. Assert the spans' `[part, fromStep, toStep, released, depth]` lists:

    | case | holds by step | spans |
    |---|---|---|
    | never released | step 1: a/lock | `[a, 1, 3, false, 0]` |
    | released later | step 0: b/lock · step 2: b/lock | `[b, 0, 2, true, 0]` |
    | nested on one part | step 0: a/lock · step 1: a/token · step 3: a/lock | `[a, 0, 3, true, 0]`, `[a, 1, 3, false, 1]` |
    | same label on another part | step 0: a/lock · step 2: c/lock | `[a, 0, 3, false, 0]`, `[c, 2, 3, false, 0]` |
    | opened at a release step | step 0: b/lock · step 2: b/lock, b/token | `[b, 0, 2, true, 0]`, `[b, 2, 3, false, 1]` |
    | release does not reopen | step 0: b/lock · step 1: b/lock · step 3: b/lock | `[b, 0, 1, true, 0]`, `[b, 3, 3, false, 0]` |

    In the released row, assert `y2` equals step 2's message `y`. In the open row, assert `y2` equals `height`. In the nested row, assert the second span's `x` is greater than the first's.

Done when: `npm run typecheck` and `npm run lint` pass in full; the test gate runs `grid.test.ts` and `lanes.test.ts`
Commit:    one commit for the group

## Proof

Commit d0a0e525 · proof: diff read: every Produces export present in grid.ts and lanes.ts; wave 2 typecheck passes; lint clean (README.md and agent-plugin/skills/explain/SKILL.md oxfmt failures pre-exist on main) · concerns: label test derives its expected midpoint the same way the router picks it; geometry adds no runtime check for an unknown box or part id (per Decisions)
