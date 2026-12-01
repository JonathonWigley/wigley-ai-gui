# 09 — Final verification

Status: done
Type: Task
Wave: 5 · Depends on: 07 (checks 3 and 5 use its `labels.bindScript` drive action), 08 (it runs last, after the test gate)
Plan: [plan.md](plan.md)

`wigley:make` walks these checks once, after its test gate. The risk tier is local tooling with a new surface and a
new write path into a committed file, so the checks cover the expected path and the write path.

**Privacy for every check (Decision 11).** Nothing the agent reads, screenshots or pastes may hold a private
example's text, since what the agent reads goes to the model provider.

- Each check runs on a temp copy of the suite. Bind doc-trial to that copy through `$DOC_TRIAL_CONFIG`, a temp
  `config.toml` whose suite is the copy and whose private home is an empty temp folder.
- Each check uses a public example, from `~/wigley-agents/doc-trials/examples/`, which holds 13.
- Never run `doc-trial labels show` or the app on the real private home in a check.

The real `labels.jsonl` and `example.toml` files stay untouched. This is user state, so no check writes to them.

## Checks

1. **doc-trial against the temp suite** _(expected)_. These checks:
   - `labels criteria --json` lists the ten criteria. Each has a `pool` matching the public examples cut for it, and
     `watch` names the temp folders.
   - `label <criterion> <public example> yes --note "check" --json` emits `doc-trial.labels.written/1`.
   - `labels examples <criterion> --json` then shows that example with `label: "yes"`.
   - `--undo` restores it to `null`.
   - `example drop <public example> --reason "check"` hides it from the pool, and `undrop` brings it back.
2. **Private note stays private** _(low-confidence: new split write path)_. Move one public example: remove its
   folder from the temp suite copy and keep it only in the temp private home, with `private = true` in its
   `example.toml`, so doc-trial sees it once, as private. Label it with a note. Check that:
   - the temp suite's `labels.jsonl` row has `"note": ""`
   - the temp private home's `criteria/<id>/notes.jsonl` holds the note
   - `labels show` returns the note

   The example is a public one, so reading it is safe.
3. **The app end to end** _(expected)_. Run `npm run drive` per `.agents/skills/drive/SKILL.md`. A drive run binds
   the fixture (07), so bind the real doc-trial through the drive tool's `labels.bindScript` action with
   `{ "script": "<the wrapper's absolute path>" }`. The wrapper is a small Python script written to a temp folder that
   sets `DOC_TRIAL_CONFIG` to the temp config and runs the real `~/wigley-agents/tools/doc-trial/doc-trial` with the
   same args (`os.execv(sys.executable, [sys.executable, script, *sys.argv[1:]])` after setting the env). Check that:
   - `Space k l` opens Labels with the criteria ordered by Decision 8
   - Enter on a criterion lists its examples
   - the judge pane shows the public example's text
   - `y` writes a row and moves the cursor to the next example to label
   - `u` returns to it and clears the row
   - `x` with a reason marks it dropped, and `x` again undrops it
   - after an edit to the temp suite outside the app, the counts refresh within about 3 s (watch)

   Screenshot each step to the drive output folder.
4. **No example text in a slot** _(low-confidence: Decision 11)_. While the judge pane shows the example from
   check 3, `read_state` of `labels.state` holds only ids, counts, the status and the problem line, with no task or
   record text.
5. **Unbound and refused** _(expected)_. In the same drive run, through `labels.bindScript`:
   - `{ "script": null }`: the mode shows its unbound empty state.
   - `{ "script": "<a temp Python script that prints doc-trial: suite missing to stderr and exits 4>" }`: the mode
     shows that line as its problem.

   `labels.seed` ends the override and puts the fixture back.

The whole `npm run selftest` anchor placement check runs only when the user asks for it in that turn (AGENTS.md
§ Running and testing); without that ask it is left out.

## Proof

Commit db1f0e88 · proof: Live session passed: doc-trial checks on a temp suite, private note split, drive run live09 end to end (Space k l, Enter, y, u, x/x, outside edit refreshed in ~2.2 s), labels.state holds no text, unbound and refused states, labels.seed restores; npm run selftest -- --plugin labels 64/64; real suite untouched · concerns: unbound screen repeats itself (follow-up added); counts after an in-app drop refresh on the watch's 2 s debounce, as designed
