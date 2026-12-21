# 08 — Final verification

Status: not started
Type: Task
Wave: 4 · Depends on: none
Plan: [plan.md](plan.md)

`wigley:make` walks these in its live session after the test gate, in a drive run (`.agents/skills/drive/SKILL.md`),
with `--harness claude` where the check needs Claude Code itself.

1. **Preload reaches Claude Code** (expected; the unit test pins the `_meta`, not Claude Code honouring it). Start a
   drive run under `--harness claude`, open a worker-role chat, and send a prompt that asks the agent to call
   `read_board` once. Pass: the session's transcript shows a call to
   `mcp__plugin_auri_auri__read_board` with no `ToolSearch` call before it, and the context breakdown's deferred
   tokens drop by the preloaded tools' share against a run with `role.json` removed.
2. **Worker start packet end to end** (expected). In the drive run, seed a manager with a domain and a card
   (`npm run drive -- actions` lists the managers seed), have it `start_session` a worker with `cards` and `title`.
   Pass: the worker's row shows the title; its system prompt (the harness's launch args in the drive log) holds the
   `Your cards:` line with the card's title and a `Decisions in force (<domain>):` block, and no name-yourself text;
   the worker's first tool call is its size skill.
3. **Decision change reaches a running worker** (low-confidence: depends on the store watch firing in a drive home).
   Record a decision in the seeded domain while the worker runs. Pass: the worker's next turn opens on a
   `link-changed` note holding the new record.

Dropped: the cards line format, the dedupe, the title validation and the role.json reading — each pinned by the
tests in 01, 03 and 04.

Not live-checkable here: the weekly saving. The manager opens a duty card from the run's result to review it on about
five real worker starts after the release (software-factory/D58).
