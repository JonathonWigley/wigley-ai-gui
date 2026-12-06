# 04 — Final verification

Status: not started
Type: Task
Wave: 4 · Depends on: 03
Plan: [plan.md](plan.md)

Files:     none
Consumes:  everything above
Produces:  the run's proof

Checks, in `wigley:make`'s live session:

1. `npm run typecheck`, `npm run lint`, `npm test` pass on the branch tip.
2. `npm run selftest -- --plugin chat` and `npm run selftest -- --plugin demo` pass.
3. Live check of the claim the design rests on (R36.4 proved it at plan time on Claude Code 2.1.327). Repeat it only
   when `claude --version` reads newer. In the session scratchpad, with the installed `claude` CLI and
   `--model haiku` (nothing installed):
   - start a stream-json session with `--append-system-prompt` rule A and send one message;
   - resume it in one stream-json process with rule B, writing `/compact` and then "which pinned rule do you
     follow?" as user messages;
   - confirm the reply names B.
   If it names A, stop and report: the design's compaction step does not load the pin.
4. A drive run (`npm run drive`, the project skill `.agents/skills/drive/SKILL.md`) over the fake harness:
   - start a session, send a message, type `/restart`;
   - confirm the chat shows the compaction with reason `Restart: loading current rules`, then `Session restarted:
     current rules loaded`;
   - confirm the row never shows as stopped and the earlier entries stay.
5. Name in the wrap-up's `Not checked:` line only what needs the user's eyes: a real manager restarted in the
   installed app with a worker's form held through it.
