# 08 — Final verification

Status: done
Type: Task
Wave: 5 · Depends on: 07 (runs on the finished tree)
Plan: [plan.md](plan.md)

Files:     none
Decisions:
- Whole `npm test`, `npm run typecheck` and `npm run lint` pass once.
- The live checks run in a drive run from this worktree, never in the installed app: `npm run drive -- start --run stuck --harness claude --system-stats live`, on Haiku, by `.agents/skills/drive/SKILL.md`. One session serves every check. `quit` ends it.
- An unfed input needs a heredoc in the command: `cat; : <<'X'`, a line with `x`, a line with `X`.
- Each check is one small paid turn or two. Run each once.

Live checks:

1. Expected: the session starts the unfed `cat` in the background and goes idle. Within about 75 s the app stops it, the "I stopped background command" message shows as app text, and one turn starts.
2. Expected: the session runs the unfed `cat` in the foreground. The app stops it, the message arrives in the running turn, and the turn goes on.
3. Low confidence, a healthy Node child: in the background, `node -e "require('child_process').spawn('/bin/cat'); setTimeout(() => {}, 150000)"` with the same heredoc. It runs its 150 s and ends by itself. The app log holds a line that the test cleared it.
4. Low confidence, healthy quiet commands together: background `sleep 150` and `python3 -m http.server 8931`. Neither is stopped in 150 s. Then stop the server.
5. Low confidence, a restart: start the unfed `cat` in the background, then `npm run drive -- restart` within 30 s. The app stops it after the restart and sends one message.
6. Low confidence, named pipes: `mkfifo p` in a scratch folder. Then two background commands: `command grep -r x <that folder>` and `cat <that folder>/p`. The `grep` is stopped, and the message names the pipe. The `cat` is not stopped in 90 s, since a writer may come later. Then run `echo done > <that folder>/p`, and the `cat` ends by itself. Use `command grep`: Claude's shell replaces `grep` with a function that skips named pipes.
7. Low confidence, a subagent's command: a subagent runs the unfed `cat` in the background. The main agent's message names the subagent.
8. Low confidence, healthy commands that only look stuck, together in the background, each with check 1's heredoc: `timeout 100 cat`, `bash -c 'read -t 100 x'`, and `python3 -c "import sys,threading,time; threading.Thread(target=time.sleep,args=(100,)).start(); sys.stdin.read()"`. None is stopped in 90 s. The first two end by themselves at 100 s; stop the third afterwards.

Dropped: the classes of the stuck test (`stuck-test.test.ts`), the races (`stuck-watch.test.ts`), Monitor's `background` (`stream-decoder.test.ts`).

Done when: every check above has its result written in Proof, with the app log line it rests on
Commit:    none

## Proof

Commit none · proof: live run on a90d4539f, Haiku 5.5: checks 1, 2, 4, 5, 6, 7, 8 passed; 3 passed on a rerun whose command can end by itself; every stuck command stopped 54 to 67 s after its start or the app restart; no healthy command stopped; a stopped session fixed its command and finished its task · concerns: none
