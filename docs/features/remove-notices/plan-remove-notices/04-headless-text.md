# 04 — Headless and worker-note text

Status: done
Type: Batch
Rung: standard · three string edits to agent-facing text, each pinned verbatim below, with their tests' literals following the same strings, as `src/plugins/managers/main/worker-note.test.ts` already pins the note's lines
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/chat/contract.ts`
- modify `src/plugins/audio-picker/main/tool-definitions.ts`
- test `src/plugins/audio-picker/main/start.test.ts`
- modify `src/plugins/managers/main/worker-note.ts`
- test `src/plugins/managers/main/worker-note.test.ts`

Trees:     wigley-ai-gui@main
Consumes:  nothing
Produces:  `HEADLESS_NOTE` in `src/plugins/chat/contract.ts` with the text pinned below ·
           `OPEN_AUDIO_PICKER_OFFLINE.result` in `src/plugins/audio-picker/main/tool-definitions.ts` with the text pinned below ·
           the first `fallbackLines` entry in `src/plugins/managers/main/worker-note.ts` with the text pinned below

Decisions:
- Headless auto-picked answers are shown nowhere (plan.md § Where each notice payload goes, row "Headless auto-picked
  answers"). The headless and app-closed texts stop telling the agent to list its picks; they still tell it to take
  each recommended pick.
- A manager's settle is silent to the user (plan.md, row "A manager's settle"). The worker note stops saying the
  manager settles items "as Decided notices"; the rest of the line stays word for word.
- `AUTO_ANSWER_GATE_CLAUSE` (`src/plugins/chat/contract.ts`, the constant above `HEADLESS_NOTE`) stays as it is: it
  names no notice, and forms' auto-answered result ends on it too.
- Forms' own copies of this text (`src/plugins/forms/main/tool-definitions.ts` offline answer for `ask_round`,
  `src/plugins/forms/main/mcp-wording.ts` `NEXT_ON_AUTO_ANSWERED`) belong to 02, not this task.

Pinned values (verbatim; `${…}` is the existing interpolation):
- `HEADLESS_NOTE` after:
  `This session is headless until a tool result says the session is no longer headless: nobody answers forms. Build no form: take each item's recommended pick. ${AUTO_ANSWER_GATE_CLAUSE}`
  (today: `… take each item's recommended pick and list every pick as a Decided notice in your reply. ${AUTO_ANSWER_GATE_CLAUSE}`)
- `OPEN_AUDIO_PICKER_OFFLINE` result text after:
  `The app is closed, so no audio picker was shown. Take each moment's recommended candidate and wire it as its play, volume and pitch say.`
  (today: `… Take each moment's recommended candidate, wire it as its play, volume and pitch say, and list every pick as a Decided notice in your reply.`)
- Worker note's first fallback line after, from its start to the first changed word:
  `- Your forms go to "${title}" first. It may answer them, settle single items from research and pass the rest to the user, or send a form back to you with send_back_round: …`
  (today: `… settle single items from research as Decided notices and pass the rest to the user, …`). Everything after
  `send_back_round:` is unchanged.

GIVEN a session set headless WHEN `set_headless` returns or the session starts headless THEN its note holds no
"Decided notice" and still says to take each item's recommended pick and ends on `AUTO_ANSWER_GATE_CLAUSE`.
GIVEN the app is closed WHEN `open_audio_picker` is called THEN the offline answer is the pinned text above.
GIVEN a worker of a manager titled "Docs" WHEN its note is built from the fallback lines THEN the first line reads
"… It may answer them, settle single items from research and pass the rest to the user, …".

Tests:
- `src/plugins/audio-picker/main/start.test.ts` (the case around line 457 asserting the offline answer): its expected
  text becomes the pinned audio-picker text.
- `src/plugins/managers/main/worker-note.test.ts` `FALLBACK` (line 15): the first line's literal becomes the pinned
  worker-note line with `"Docs"` for the title.
- `src/plugins/chat/main/set-headless-tool.test.ts` and `src/plugins/chat/main/chat-sessions.test.ts` assert through the
  `HEADLESS_NOTE` constant and need no edit (claim: they import `HEADLESS_NOTE` from `../contract` and hold no literal
  of its text).
- No test is added or deleted.

Done when:
- `npm run typecheck` and `npm run lint` pass.
- `npm test -- src/plugins/chat src/plugins/audio-picker src/plugins/managers/main/worker-note.test.ts` passes.
- `grep -rn "Decided notice" src --include='*.ts' | grep -v '^src/plugins/forms/' | grep -v '^src/contracts/agent-forms.ts'`
  prints nothing (run from the repo root). The two excluded paths belong to 02.
- Live checks: none of its own; 11 (Final verification) covers the run.

Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `src/plugins/chat/contract.ts` exports `HEADLESS_NOTE` with today's text `… take each item's recommended pick and list every pick as a Decided notice in your reply. ${AUTO_ANSWER_GATE_CLAUSE}` | wigley-ai-gui@main | tree | holds | `src/plugins/chat/contract.ts` 42–46 |
| `AUTO_ANSWER_GATE_CLAUSE` is the constant above `HEADLESS_NOTE` and names no notice | wigley-ai-gui@main | tree | holds | `src/plugins/chat/contract.ts` 34–38 |
| forms' auto-answered result ends on `AUTO_ANSWER_GATE_CLAUSE` too | wigley-ai-gui@main | tree | holds | `src/plugins/forms/main/mcp-wording.ts` 14, 41–45 (`NEXT_ON_AUTO_ANSWERED`) |
| `HEADLESS_NOTE` is what `set_headless` returns and what a session starting headless gets | wigley-ai-gui@main | tree | holds | `src/plugins/chat/main/set-headless-tool.ts` 59; `src/plugins/chat/main/chat-sessions.ts` 3668 (also used by `src/plugins/workflow/contract.ts` 936 and `src/plugins/workflow/main/headless-line.ts` 55, which hold no literal of its text) |
| `OPEN_AUDIO_PICKER_OFFLINE.result` in `src/plugins/audio-picker/main/tool-definitions.ts` holds today's text `… Take each moment's recommended candidate, wire it as its play, volume and pitch say, and list every pick as a Decided notice in your reply.` | wigley-ai-gui@main | tree | holds | `src/plugins/audio-picker/main/tool-definitions.ts` 173–178 |
| `start.test.ts` case around line 457 asserts the audio-picker offline answer as a literal | wigley-ai-gui@main | tree | holds | `src/plugins/audio-picker/main/start.test.ts` 442–457 |
| the first `fallbackLines` entry in `worker-note.ts` reads `… settle single items from research as Decided notices and pass the rest to the user, …`, the rest unchanged from `send_back_round:` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/worker-note.ts` 12–13 |
| `worker-note.test.ts` `FALLBACK` (line 15) holds the first line as a literal with `"Docs"` as title | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/worker-note.test.ts` 14–15 |
| `set-headless-tool.test.ts` and `chat-sessions.test.ts` import `HEADLESS_NOTE` from `../contract` and hold no literal of its text | wigley-ai-gui@main | tree | holds | `src/plugins/chat/main/set-headless-tool.test.ts` 2; `src/plugins/chat/main/chat-sessions.test.ts` 69; neither matches `headless until` or `Decided notice` |
| forms' copies (`ask_round` offline answer, `NEXT_ON_AUTO_ANSWERED`) exist and are 02's | wigley-ai-gui@main / plan | tree+sibling | holds | `src/plugins/forms/main/tool-definitions.ts` 615; `src/plugins/forms/main/mcp-wording.ts` 41–45; `02-forms-main.md` 88–90 promises both |
| outside `src/plugins/forms/` and `src/contracts/agent-forms.ts`, the only `.ts` hits for `Decided notice` under `src` are this task's five files, so the Done-when grep goes empty after the three edits | wigley-ai-gui@main | tree | holds | `git grep "Decided notice"` at 343c78b89: `src/plugins/chat/contract.ts` 45, `src/plugins/audio-picker/main/tool-definitions.ts` 175, `src/plugins/audio-picker/main/start.test.ts` 457, `src/plugins/managers/main/worker-note.ts` 13, `src/plugins/managers/main/worker-note.test.ts` 15; no non-`.ts` hit outside forms |
| `npm run typecheck`, `npm run lint` and `npm test` (vitest, path filters) exist | wigley-ai-gui@main | tree | holds | `package.json` 17, 22, 23 |
| plan.md § Where each notice payload goes has rows "Headless auto-picked answers" and "A manager's settle" | plan | sibling | holds | `plan.md` § Design Overview table |

## Proof

Commit fa99ee9dc 4acac0594 · proof: diff read after fix (pinned texts match); wave 1 compile passed: app typecheck, oxlint and oxfmt (after lint fix 71b1084d1; changelog entry pending wave 4) · concerns: none
