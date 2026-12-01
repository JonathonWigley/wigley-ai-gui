# Explanation formats

**Contents**

- **Intent** — why the app draws explanations from data.
- **Shape** — the plugin's parts and the flow from a fenced block to the drawn view.
- **The four formats** — what each one shows.
- **Decisions** — what the interview settled, and why.
- **Out of scope** — what this work leaves alone.

## Intent

An agent often has to explain a situation to a user who was not in the session: a choice between options, two
proposals for one thing, how a mechanism works, a diff to review. Written as an html visual each time, the same kind
of explanation came out in a different shape every time, cost hundreds of lines of output, and could slip in ways no
check caught. The `explain` plugin draws four fixed formats from JSON the agent writes, so every explanation of a kind
looks the same, the agent's output stays small, and a slip in the data shows where it is. A good outcome: a user
reads a lens in a form and can decide without opening the session it came from.

## Shape

```
agent reply or form context
  ```explain-lens { …json… } ```
        │ markdown mount hydrates the fence (live: false; an open block shows a drawing card)
        ▼
page: explain fence contribution
  parse ── JSON → model, checked against the format's rules ──▶ error view (the source as code, the error above)
    │
  layout ── pure geometry: boxes on the row/col grid, arrow paths, sequence lanes
    │
  draw ── the explain layout's part for the format (layouts/default/layout.js), through its kit
    │
  clicks ── tabs, steppers, scenario switch: view state kept in the view
        │
        │ change tour only: ExplainChannel
        ▼
main: explain part ── services.git: the stamped commit, the branch's tip, commits past it, each stop's lines
```

- **Fences.** One fence per format: `explain-lens`, `explain-compare`, `explain-walk`, `explain-tour`. Each is
  `live: false`, since it formats data and runs none of it, so it draws in user messages and the docs browser too.
- **Parse and check.** Each format's parser turns the body into a typed model, or into errors naming each field at
  fault. Unknown fields are errors. The parsers are pure, and a test parses every example in the `auri:explain` skill,
  so the skill and the code cannot drift.
- **Layout.** One shared grid module turns a diagram's boxes and arrows into positions and paths; the walkthrough's
  lanes and steps have their own pure geometry. Both are tested without a page.
- **Draw.** Every view draws through the `explain` layout, so the user can change the look by editing
  `layout.js` and `layout.css` with no rebuild.
- **Git.** The change tour's page asks main over `ExplainChannel` for the tour's status (the stamped commit, the
  branch tip, how many commits past) and each stop's lines at the stamped commit. Main answers through
  `services.git`, which gains `countCommits` (commits one ref holds that another does not), `fileAt` (a file's text at
  a named commit) and `diffStat` (the files, added and removed lines between two commits). A tour whose commit, base
  or repo git cannot reach reads as unreachable, and each stop then shows its path and note without code.
- **Session note.** Main hands chat a note through `addInstructions`, so every session the app starts knows the
  blocks exist and loads `auri:explain` before writing one.

## The four formats

- **Decision lens.** The problem and why it is set up this way today, then one tab per option. Each tab holds the
  option's summary, what it gets and costs, and why to pick it or not, above that option's own diagram or image. It
  may carry an owner line, fixed constraints kept apart from chosen defaults, a Today tab, a take-theirs option, a
  lift-default option, and for an approval every setting the action writes with its before and after.
- **Proposal compare.** One column per proposal and one row per stage, each row's verdict: agree, clash or only one.
- **Mechanism walkthrough.** The parts as lanes and the messages between them, stepped one at a time, one switch per
  scenario, with what each part holds across steps.
- **Change tour.** The intent, the commit stamp and the diff's size, then stops in reading order, each with its
  code read from git at the stamped commit. The header warns when the branch has moved past the stamp.

## Decisions

- **App renderers, not html templates** (form 3): the agent sends data and the app draws, so the look is one and the
  output is small.
- **When to use each format is guidance** (form 4): the wigley `explain` skill describes the situations each format
  suits and the agent chooses case by case; the app's `auri:explain` holds only the data.
- **One diagram per option, its reasons above it** (forms 2 and 3): a shared diagram left the user unsure what each
  option held.
- **Boxes and arrows as data, laid out by the app; an image path for a look** (form 4): no agent markup runs in the
  page, which is not sandboxed.
- **The lens carries the five features the real cases needed** (form 4): owner line and take-theirs, constraints
  apart from defaults with lift-default, the approval variant, the look variant, and the amber tags.
- **The tour reads code from git and warns when stale** (forms 4 and 5).
- **In a form, the lens fills the question's context**, its tabs in the order of the form's choices; the form's
  choices stay the only place to answer.
- **Malformed data draws as code with the error above it.**

## Out of scope

- The html visual and its sandbox stay as they are; the formats do not replace mockups or flowcharts.
- A forms item kind for explanations: a fence in a question's context covers it.
- Explanations clicking through to app actions (the visual-to-page bridge in the follow-ups).
