---
name: explain
description: 'The data the Auri app draws as an explanation: a decision lens, a proposal compare, a mechanism walkthrough or a change tour, each a fenced JSON block (`explain-lens`, `explain-compare`, `explain-walk`, `explain-tour`) in a reply or a form. Use when writing one of those blocks, after the explain guidance picked the format.'
---

**Contents**

- **The block** — one fenced JSON block per explanation, where it draws, and what a slip shows.
- **Shared parts** — text with a tag, a diagram of boxes and arrows, an image, sources.
- **Decision lens** — `explain-lens`: the situation, then one tab per option.
- **Proposal compare** — `explain-compare`: two or more proposals side by side, stage by stage.
- **Mechanism walkthrough** — `explain-walk`: messages between parts, one step at a time.
- **Change tour** — `explain-tour`: a diff in reading order, its code read from git.

An explanation block gives the user enough to understand a situation, or decide on it, without having been in the
session. The agent writes only data; the app draws it in the user's theme through the `explain` plugin's layout, so
every explanation looks the same and a slip in the data shows where it is. Which format fits which situation is the
caller's guidance, not this skill's: this skill holds the data each format takes.

## The block

- One block per explanation: a fenced code block whose language is the format's name and whose body is one JSON object.
- It draws wherever markdown draws: a chat reply, a form's `context`, `finding` or notice, the docs browser. The primer does not draw it.
- While the block streams, the app shows a drawing card; it draws the format once the closing fence arrives.
- A body that is not valid JSON, or that breaks a rule below, draws as code with the error above it, naming the field.
- Every field below is required unless it says optional. An optional list, when present, holds at least one item: leave
  it out rather than write `[]`. Unknown fields are an error, so a misspelt field shows.
- A terminal session sees the block as code. A session that may run outside the app writes the guidance's text form
  instead.

## Shared parts

**Text.** Every text field takes a string, or `{ "text": "…", "tag": "not stated" | "guessed" | "unchecked" }`. A tag
draws an amber mark beside the text: use it for a value nobody stated, a value the agent inferred, or a claim not
checked at its source.

**Diagram.** Boxes on a grid and arrows between them; the app lays them out and draws them.

```json
{
  "boxes": [
    {
      "id": "skill",
      "label": "feature skill",
      "sub": "skill",
      "row": 0,
      "col": 0,
      "kind": "same"
    },
    {
      "id": "cfg",
      "label": "auri.json",
      "sub": "per plugin",
      "row": 0,
      "col": 1,
      "kind": "new"
    }
  ],
  "arrows": [
    {
      "from": "skill",
      "to": "cfg",
      "label": "reads its binding",
      "kind": "new"
    }
  ]
}
```

- A diagram holds at least one box; `arrows` may be empty. Box ids are unique.
- `row` and `col` are whole numbers from 0. Two boxes never share a cell.
- A box's `kind` is `new`, `changed`, `removed`, `theirs` (owned by someone else) or `same`. An arrow's `kind` is
  `new`, `removed` or `same` (the default). `sub` and an arrow's `label` are optional.
- Each arrow's `from` and `to` name two different box `id`s.

**Image.** `"image": "/abs/path.png"` in place of `diagram`, on a lens option or its `today`: a render, capture or
mockup on disk by its absolute path, as `auri:visuals` § Images names one. Use it where a look is the choice. An
owner holds a `diagram` or an `image`, never both.

**Sources.** `"sources": [{ "label": "…", "path": "…" }]` with `"asOf": "YYYY-MM-DD"`. They draw collapsed at the
bottom. `path` is optional. `sources` is required on a lens, compare and walk, as `[]` when there are none.

## Decision lens

The situation first, then one tab per option. Each tab holds what the option gets and costs and why one would pick
it, above that option's own diagram.

```json
{
  "eyebrow": "Architecture · wigley-ai-gui",
  "title": "Where a skill's feature binding lives",
  "problem": "…",
  "why": "…",
  "owners": [{ "who": "Sam", "owns": "the IAM variable" }],
  "constraints": [{ "text": "…", "source": "…" }],
  "defaults": [{ "text": "Five a week", "source": "the agent's pick" }],
  "today": {
    "summary": "…",
    "diagram": {
      "boxes": [
        {
          "id": "skill",
          "label": "feature skill",
          "row": 0,
          "col": 0,
          "kind": "same"
        }
      ],
      "arrows": []
    }
  },
  "options": [
    {
      "title": "Per-plugin auri.json",
      "summary": "…",
      "gets": ["…"],
      "costs": ["…"],
      "why": "…",
      "recommended": true,
      "diagram": {
        "boxes": [
          {
            "id": "skill",
            "label": "feature skill",
            "row": 0,
            "col": 0,
            "kind": "same"
          },
          {
            "id": "cfg",
            "label": "auri.json",
            "sub": "per plugin",
            "row": 0,
            "col": 1,
            "kind": "new"
          }
        ],
        "arrows": [
          {
            "from": "skill",
            "to": "cfg",
            "label": "reads its binding",
            "kind": "new"
          }
        ]
      },
      "caption": "…"
    },
    {
      "title": "Lift the weekly cap",
      "summary": "…",
      "gets": ["…"],
      "costs": ["…"],
      "why": "…",
      "kind": "lift-default",
      "image": "/abs/path/settings-after.png",
      "caption": "…",
      "changes": [
        {
          "setting": "weekly cap",
          "before": "5",
          "after": "default",
          "reset": true
        }
      ]
    }
  ],
  "sources": [],
  "asOf": "2026-12-01"
}
```

- `problem` says what is wrong or open; `why` says why it is set up the way it is today.
- `owners` (optional) names who owns each piece the options touch, so a choice over someone else's work shows whose
  it is.
- `constraints` (optional) are fixed by something outside the choice, each with its `source`. `defaults` (optional)
  are values someone chose and could change, each with who chose it, so a default never reads as a rule.
- `today` (optional) draws as a first tab, unnumbered. It takes `summary`, and a `diagram` or an `image` and a
  `caption`, both optional.
- `options`: two or more. Exactly one has `recommended: true`; the others may leave it out. Each has a `diagram` or an
  `image`, and `caption` is optional. `gets` and `costs` may be empty lists.
- An option's `kind` (optional) is `option` (the default), `take-theirs` (adopt the other owner's version as it is) or
  `lift-default` (the same plan with one of the `defaults` lifted). A `take-theirs` option needs `owners`; a
  `lift-default` option needs `defaults`.
- An option that writes settings — an approval — carries `changes`: `[{ "setting": "…", "before": "…", "after": "…",
  "reset": true }]`, listing every setting the action writes. `reset` (optional) marks a value the action puts back to
  a default, which draws flagged.
- In a form, the lens sits in a question's `context`, and its options keep the order of the question's `choices`:
  tab 1 is choice 1. The form's choices stay the only place the user answers.

## Proposal compare

Two or more proposals for the same thing, side by side, one row per stage.

```json
{
  "eyebrow": "Infra · sign-in",
  "title": "Sam's PR against this run's change",
  "summary": "…",
  "proposals": [
    { "id": "sam", "who": "Sam", "label": "PR #1", "source": "…" },
    { "id": "run", "who": "agent", "label": "this run", "source": "…" }
  ],
  "stages": [
    {
      "name": "Who signs in",
      "cells": { "sam": "…", "run": "…" },
      "verdict": "clash",
      "note": "…"
    }
  ],
  "sources": [],
  "asOf": "2026-12-01"
}
```

- Each stage has a cell for every proposal `id`. `verdict` is `agree`, `clash` or `only-one`; `note` is optional.
- A proposal may carry a `diagram` (optional), drawn under its column.

## Mechanism walkthrough

How a mechanism works: the parts across the top, and the messages between them, stepped one at a time.

```json
{
  "eyebrow": "How it works · session host",
  "title": "What happens when two sessions sign in at once",
  "summary": "…",
  "parts": [
    { "id": "a", "label": "Session A" },
    { "id": "host", "label": "Session host" }
  ],
  "scenarios": [
    {
      "name": "Both at once",
      "steps": [
        {
          "from": "a",
          "to": "host",
          "message": "sign in",
          "note": "…",
          "holds": [{ "part": "host", "label": "lock" }]
        }
      ]
    }
  ],
  "sources": [],
  "asOf": "2026-12-01"
}
```

- `scenarios`: one or more, each drawn as its own switch. A step's `from` and `to` name a part `id` (the same `id`
  for work inside one part). Each step needs its `note`. `holds` (optional) marks a part holding something from that
  step; the hold ends at the first later step whose `holds` names the same part and label text, or runs to the end of the
  scenario when none does.

## Change tour

A diff in reading order. The app reads each stop's code from git at the stamped commit, and warns when the branch
has moved past it.

```json
{
  "title": "Save dialog scrim fix",
  "why": "…",
  "what": "…",
  "repo": "/abs/path/to/clone",
  "branch": "main",
  "base": "a1b2c3d",
  "commit": "3f2a91c",
  "at": "2026-12-01T14:05:00Z",
  "stops": [
    {
      "path": "src/ui/SaveDialog.cs",
      "lines": "120-148",
      "title": "…",
      "note": "…",
      "kind": "changed"
    }
  ]
}
```

- `repo` is the clone's absolute path. The tour describes the diff from `base` to `commit`: `base` is the commit the
  work started from, `commit` the last commit it describes. The header shows the commit, the time and the diff's
  size, which the app counts from git.
- `at` is the time of `commit`, as a timestamp with its zone. `base` and `commit` are commit ids of 4 to 40 hex
  digits.
- `branch` is the local branch. When it has moved past `commit`, the header warns how many commits it is behind;
  when it is missing, the header says staleness is unknown and the code still shows.
- A stop's `lines` is one range, `start-end`. `kind` is `new`, `changed` or `removed`. A `removed` stop's lines
  number the file at `base`, where its code still exists; every other stop's number the file at `commit`. Stops draw in the order given:
  the order a reviewer should read them in.
- When git cannot reach the repo or the commit, each stop shows its path and note without code, and the header says
  why.
