# 18 — The retro digest's Messages section from the request file

Status: done
Type: Task
Rung: standard · follows the digest's own `_chatroom_section` pattern in `digest.py` and adds nothing another task consumes
Wave: 4 · Depends on: 13, 14
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/digest.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_digest.py`
- modify `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json` and
  `wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json` — the plugin's version bump (Decisions)

Paths are relative to the `ai` worktree `/Users/jonathonwigley/Documents/.worktrees/ai-messaging-rebuild`.

Consumes:
- `RequestMessage` ← 13 (`src/plugins/auto-retro/main/request-file.ts` in the app; the field table in 13 and
  `docs/features/auto-retro/design.md` § The request file), request `version` 1. This task reads the subset `id`
  (number), `at` (ISO 8601 UTC), `from` (the sender's title, or `app:<plugin>`), `to` (recipient titles), `kind`,
  `body` and `copy` (true when the session's row received the message as a manager's copy); the other fields
  (`fromRow`, `fromAgent`, `toRows`, `subject`, `important`, `replyTo`, `forwardOf`, `refs`, `data`, `receipts`) are
  for retro's other readers of the file. `fromUser` is gone: no mailbox message is the user's word.
- `digest.py` after 14 (shared file: 14 rewrites the turn headings in the same file)

Produces: nothing another task uses.

Decisions:
- `_chatroom_section` becomes `_messages_section(messages, since_at, until_at) -> list`, `CHATROOM_CHARS` becomes
  `MESSAGE_CHARS` (600, unchanged), and the heading is `\n## Messages\n` — the section name `skills/retro/SKILL.md`
  and `criteria.md` already name (committed ahead in `1047bc4a9`).
- Each line opens on the message's envelope, as the retro skill describes it: `- [#<id> <kind> from "<from>" at
  HH:MM] → <to joined by ", "> · <body>`, the clock in UTC from `at`; an app sender is written `from app:<plugin>`
  without quotes (the `from` value already carries `app:`); a copy is `[#<id> <kind> copy from "<from>" to
  "<to joined by ", ">" at HH:MM]` with no `→` part. The body is `scrub.one_line(body, MESSAGE_CHARS)`. A title's
  `"` and `\` are backslash-escaped as the envelope does.
- The range rule, the order (the request's own) and the skip of an `at` that does not parse stay as today. The
  `## Retro trigger` section still comes first, then `## Messages`, then the turns.
- The `fromUser` branch (`"user" if message.get("fromUser")`) goes.
- `digest.py`'s module docstring (the request paragraph), `digest()`'s docstring and the `--request` help text say
  "messages" where they say "chatroom messages" or "## Chatroom".
- **The wigley plugin's one version bump sits here.** This is the plan's last task that changes the wigley plugin
  (the skill and rule commit `1047bc4a9`, 14 and this task), and the series is pushed together, so this commit bumps
  `version` in both manifests once (wigley-ai-marketplace `AGENTS.md` § Changing a plugin): MINOR, measured against
  origin's version (3.18.1 at plan time, so 3.19.0), since the skills and scripts gain the mailbox and board and drop
  the chatroom. 14 bumps nothing.

GIVEN a request whose messages hold a worker's question to the manager, a copy and an app event, one outside the
range WHEN the digest is written THEN `## Messages` holds the three in-range lines in the request's order, each
opening on its envelope, after `## Retro trigger` and before the first turn.

Tests: `test_a_request_writes_the_retro_trigger_and_the_chatroom_section` (around line 222) becomes
`test_a_request_writes_the_retro_trigger_and_the_messages_section`, its rows rebuilt on the new shape: an agent
message, a copy, an app event, a message after `until` (left out), one with an unparsable `at` (left out); the
ordering assertions keep `## Retro trigger` < `## Messages` < `## Turn`. Every other test building a request with
`fromUser` moves to the new shape.

Done when: `grep -n "Chatroom\|chatroom\|fromUser" wigley-ai-marketplace/plugins/wigley/scripts/retro/digest.py`
prints nothing; from `wigley-ai-marketplace`, `(cd plugins/wigley/scripts/retro && python3 -m unittest discover -s
tests -t .)` passes; `python3 scripts/check_manifests.py` passes and both manifests name the same bumped version.
Commit:    one commit for the group

## Proof

Commit db22055a7 · proof: diff read; retro suite 388 OK, 1 skipped · concerns: clock-render assertions carried from the old test unconfirmed by the worker (suite passes)
