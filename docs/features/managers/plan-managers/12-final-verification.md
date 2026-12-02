# 12 — Final verification

Status: not started
Type: Task
Run by: the main agent, in its own session (Ruling R10): it drives the app and reads every capture itself
Wave: 12 · Depends on: every other task
Plan: [plan.md](plan.md)

Files:     none (a defect a step finds is fixed in the task that owns the file, then this task runs again from step 1)
Consumes:  the committed code of every other task
Produces:  the Proof below: each check's result, with the capture paths
Decisions: the checks are the live checks every drafter named (Ruling R10) · the drive runs follow the project skill
           `drive` (`.agents/skills/drive/SKILL.md`) · a check the fake harness cannot reach (an agent calling
           `pass_round`, `answer_round` or `chatroom_board`) runs in a second drive run with `--harness claude` and is
           named in the Proof as a real-Claude run (the skill's § Real Claude) · `start_session`'s starter
           (task 01) has no drive step: the fake harness calls no tool, and 01's and 05's tests hold the link at launch
           · promises held by unit tests, with no drive step (cold read, gap 11): the worker's turn gets the
           `Approved in form:` lines of a presented form (03's test `the submit message of a presented form goes into
           its owner's turn`); `managers.attach` reached through `run_command` acts on the caller (07's
           `commands_ResolveTheirRow`); a row with no controls yet takes the model and effort when its controls come
           (14's `tagged_NoControlsYet_PicksWhenTheyCome`; the drive cannot make a never-started Claude row)
           · the switch-off refusal (step 18) also has 06's `answerRound_` row `answers: false`

Steps:

**A. Checks with no app**

1. `npm run typecheck` passes.
2. `npm run lint` passes (layers, styles, changelog, boundary, oxlint, oxfmt).
3. `npm test -- src/plugins/chat src/plugins/sessions src/shared/agent-forms src/shared/page src/plugins/forms
   src/plugins/primer src/plugins/audio-picker src/plugins/managers src/plugins/chatroom scripts/readme-coverage.test.mts`
   passes: the folders every task touched, and the README coverage test.
4. `npm run selftest -- --plugin sessions`, `npm run selftest -- --plugin forms`,
   `npm run selftest -- --plugin managers` and `npm run selftest -- --plugin demo` (07 adds a demo step) pass.

**B. Drive run with the fake harness**

Load the skill `drive` and read `.agents/skills/drive/SKILL.md` through its last line first. Start one run
(`npm run drive -- start`), pass its `--run <id>` on every command, and capture each still with
`npm run drive -- screenshot <name>`. Read every PNG. Settle each colour, gap or indent claim with `query` against the
token (`--wg-accent`, `--wg-border-strong`, `--wg-space-*`). A `chat.start` row's composer opens in vim NORMAL mode:
press `i` before you `type`.

Set up: `chat.start` three sessions in three project folders, one each: `boss` (the manager), `w1` and `w2` (the
workers). Keep each returned `{ sessionId, hostSessionId }`. Activate `boss` and press `Space b m`; activate `w1`,
press `Space b a`, pick `boss`; do the same for `w2`.

5. Side bar look (02, 07). Capture `managers-section`. It must show: the Managers section above Favorites and
   Recent; `boss` as a plain session card with the chevron first in its title line, the outlined accent `Manager`
   tag before the activity label, and the foot line `2 workers`; `w1` and `w2` under it, indented behind one vertical
   rule that joins across the gap between them and touches `boss`, each with its project as the first chip.
6. Fold (02). Click `boss`'s chevron: capture `managers-folded`. It must show only `boss` and its foot line, and the
   log must hold `[sessions] folded boss` and no `[sessions] activated` line. Press `<A-h>`, put the cursor on `boss`,
   press `z a`: the log holds `[sessions] unfolded boss`. Fold it again, then `npm run drive -- restart`: after the
   restart `boss` is still folded and both links still hold (`managers.state` in the log or the side bar). Unfold.
7. Answers switch (07). Activate `boss`, press `Space b f`: capture `answers-tag`. `boss` carries `Manager` and
   `Answers forms`. Press `Space b f` again: only `Manager` stays.
8. Hand-off to a running manager, and its turn ending (03, 06, ruling C3). Type `fake: hold` into `boss` and send,
   so its turn stays open. Run `forms.openRound` with `w1`'s `hostSessionId`. The round must not show anywhere; `w1`
   shows `At manager` (the layout capitalises the word); `boss`'s chat shows the hand-off text (`A form from "w1" …`,
   the `Load auri:managing-workers first.` line, `Next: call pass_round …`). Capture `hand-off`. Stop `boss`'s turn
   (Escape in its chat): its turn ends with the round still held and no `pass_round`, so the round shows in
   `boss`'s popup at once, headed `Form from w1`, and `w1` shows `needs you`. Capture `held-turn-ended`.
9. Two forms in one popup (03, 04, 06). With `boss` idle and its process running, run `forms.openRound` for `w2`
   with a new `round`: the hand-off for `w2` goes as a sent message, not into a turn (no turn runs). The fake
   answers that message and ends the turn, so `w2`'s round, still held, shows in `boss`'s popup behind `w1`'s
   (ruling C3). The popup is headed `Form from w1`, its status reads `<status> · 1 more`, and `w1`, `w2` and `boss`
   all show `needs you`; `boss`'s row is marked (03: the mark targets the presenting session). Capture `two-forms`.
   Submit the shown form (`forms.answers` for `w1`'s round reads the answers): the popup shows `w2`'s form next,
   status without `· 1 more`.
10. Close rules (03, 04). With `w2`'s form shown in `boss`'s popup: close `w2`'s row; the close is refused with
    `Finish or cancel … first`. Close `boss`'s row: it closes, `w2`'s form is not cancelled and shows in `w2`'s own
    popup, and the toast reads `Manager "boss" ended: 2 workers back in their projects`. Capture `released`. `w1`
    and `w2` are back in their project groups.
11. Link end moves a shown form (03). Start a new manager `boss2`, attach `w2`, keep `boss2` at rest; open a round
    in `w2`: it shows in `boss2`'s popup. Type a note into the shown form's first question, then at once (inside the
    page's autosave delay) detach `w2` (`Space b a`, `No manager`): the form moves to `w2`'s popup and still holds
    the note (rulings C4, C5).
    Tag `boss2` again with `Space b m` twice: the untag toasts nothing when it released no worker.
12. Primer and audio picker (06). With `w1` a worker of a resting manager, run `primer.openPrimer` and the audio
    picker's open action for `w1`: each shows in the manager's popup at once, headed `Primer from w1` and
    `Audio picker from w1`, with no hand-off message.
13. Stop reports (13). Start a manager `boss3` and two workers of it, `w1` and `w2`, with no form open; `boss3`'s
    process runs:
    - send `fake: blocks` to `w1`: `boss3`'s chat gets one message that starts `Worker "w1"`, says
      `finished its turn.`, quotes the last lines of the reply (at most 6), each after `> `, and ends on
      `Load auri:managing-workers first. Then nudge the worker with run_command chat.sendTo, arg { sessionId:
      "<w1's row id>", text }, or ask the user with your own form.` Capture `stop-report`.
    - open a round in `w1` (held, since `boss3` runs), then send `fake: blocks` to `w1`: `boss3` gets the hand-off
      text (expected), but no new message that starts `Worker "`; the log holds
      `stop report skipped: w1 owns an open form`. Cancel that round.
    - send `fake: end` to `w1`: `boss3` gets a report that says `its process ended.` (The fake reports `working`
      before the process ends, `FAKE_END_TEXT` in `src/shared/fake-agent-harness.ts`, so chat emits
      `how: 'rested'`.) Step 19 checks the nudge the report names.
    - send `fake: end` to `boss3`, then send `fake: blocks` to `w2`: no report; the log holds
      `stop report skipped: boss3 is not running`, and `w2` keeps its own `Turn finished` mark.
14. Demo step (07). Press `Space d d` (`demo.togglePanel`), move the panel cursor with `j` to the step titled
    `Managers` (id `managers.section`), and press Enter (`demo.goToCursor`): the side bar shows only the Managers
    section with `Auri Build Master` over three workers and `Agent Docs Audit` over one, with `Answers forms` on the
    second. Capture `demo-managers`. End the demo with `Space d x` (`demo.stop`): the run's own managers are as
    before, and `managers.json` in the run's home holds no demo row.
15. Relaunch and a connected row (05). `sessions.connect` a session, attach it to a manager, then `restart`: the
    chat workers' links hold, and the connected row's link is gone (log `dropped 1 links of rows gone since the last
    run`).
16. `npm run drive -- quit`.

**C. Drive run with real Claude** (`npm run drive -- start --harness claude`; spends tokens)

Set up a manager `boss` (a real Claude session, tagged with `Space b m`) and a worker `w` (fake round source:
`forms.openRound` with `w`'s `hostSessionId`), `w` attached to `boss`, `boss` idle with its process running. Also
start a plain real Claude session `m3`, send it `Say hello.`, and leave it untagged (step 20 tags it at rest).

17. `pass_round` (06). Open a round in `w`: `boss` gets the hand-off. Type into `boss`: `Call pass_round for that
    round and change question 1's recommendation to choice 2.` The round shows in `boss`'s popup headed
    `Form from w`, with question 1 recommending choice 2. Capture `pass-round`. Submit it: `forms.answers` for `w`
    returns `submitted`, and `boss` gets one line `The user answered "w"'s form "<heading>": …`.
18. `answer_round` (06, 16). With the switch off, open a round in `w`: the hand-off holds the switch line saying
    the switch is off. Cancel it. Turn the switch on (`Space b f` on `boss`): the next hand-off's switch line says it
    is on. Open a round of two questions with no `approves`
    choice in `w`; tell `boss` to answer question 1 only with `answer_round`: the round shows with question 1
    pre-filled. Open another and tell `boss` to answer every question: nothing shows, and `forms.answers` for `w`
    returns `submitted` with `answered_by: 'reviewer'`. Open a round whose question has an `approves` choice and tell
    `boss` to answer it: the tool returns the approves error.
19. Board and nudge (08, 13, ruling C2). Tell `boss` to call `chatroom_board`: `w`'s row carries `manager` with
    `boss`'s name; `boss`'s row has `manager: null`. Then press `Space b X` (`chat.stopAll`; a `restart`
    would not do, since it keeps the sessions running on the session host): every row rests (no process). Type into `boss`: `Nudge w with run_command chat.sendTo, arg { sessionId: "<w's row id>", text:
    "Say hello." }`. `boss` starts; then `w`'s process starts, and its chat shows the message from `boss` (with the
    frame line `chat.sendTo` adds) and a reply. Capture `nudge`.
20. Model and effort (14). Start a new real Claude session `m2`, idle, on its default model. Type into `m2`: `Tag
    yourself a manager with run_command managers.toggleManager.` The tag runs mid-turn, so the log holds `model and
    effort wait for the turn to end on m2`; after that turn ends, the Model and Effort controls' values are `fable`
    and `medium` (read the control values in `chat.controls`, not the picker labels), and the log holds
    `set model to fable on m2` and `set effort to medium on m2`. Capture `manager-controls`. When the log holds
    `model left as it is on m2: no choice fable` instead, write the Model control's choice values in the Proof: it
    is the expected outcome when the harness's model values hold no `fable` (14's decision 3a), and the user
    decides the default.
    Then a resting row: `m3` (set up above) ran before step 19's `chat.stopAll` and rests since. Press `Space b m` on
    `m3`: the log holds `set model to fable on m3` and `set effort to medium on m3`, and no process starts. Send
    `Say hello.` to `m3`: after its turn, its controls' values are still `fable` and `medium`.
21. Worker rules and manager posts (22, 23). Tell `boss` to call `set_worker_rules` with `Post every result to me.`:
    the reply counts `w`. Read `w`'s launch instructions in the log or the fake harness's recorded launch: they hold
    the worker note naming `boss`, then `Rules from "boss":` and the text. Run Clear & make on `w` (or `/clear`): the
    new process's instructions hold the same note. Type `fake: hold` into `w` and send, then tell `boss` to post a
    `note` to `w` with `chatroom_post`: `w`'s chat shows the full text inside its running turn (capture
    `line-post`). Detach `w` (`Space b a`, none): `w` gets `You no longer report to "boss"; its rules no longer apply.`
    With a real Claude worker, run `/compact` and ask it to quote its manager's name from its rules; record the answer
    in the Proof. Then a resting worker: attach `w` again, `fake: end` it, tell `boss` to call `set_worker_rules`
    with new text, and send `w` a message: its turn gets the new note as it starts (a resume keeps the old system
    prompt).
22. Answers held (17, 21). Open a round in `w`; tell `boss` to pass it unchanged. Submit it as the user: `forms.answers`
    for `w` is not `submitted` yet, and `boss` gets the answers hand-off. Tell `boss` to call `return_round` with a
    callout on question 1: the form reopens in `boss`'s popup with the user's answers as draft and a callout box on
    question 1 (capture `callout`). Submit again; tell `boss` to call `release_round`: `forms.answers` for `w`
    returns `submitted` with `answered_by: 'user'`.
23. Clear and make with no Allow (18). Put `w` at its workflow's plan-ready stage (a Large workflow; `workflow.*`
    drive actions or a plan folder); tell `boss` to run the stage's clear-and-make action on `w` through
    `run_command`: it runs with no Allow prompt and replies `Ran <id> with no Allow: …`. Tell `boss` to run the same
    action on a row that is not its worker: the Allow prompt shows. Deny it.
24. Reporting lines (19). Start a second manager `boss2` with a worker `v`. Tell `w` to post a `note` to `v`: the
    post is refused and names `boss` as who to send it to. Tell `boss` to post a `note` to `boss2`: it lands, and
    `boss2`'s chat shows it whole (22). While `boss` runs a turn, tell `w` to post a `question` to `boss`: `boss`'s
    chat shows it whole inside that turn (24). Tell `w` to post a `progress` to `boss`: no chat line appears.
25. `npm run drive -- quit`.

Done when: steps 1 to 4 pass, and every step of B and C showed what it must show, with each capture read. The one
           allowed miss is step 20's `no choice fable` outcome, written in the Proof with the model values
Commit:    none, unless a fix lands in its owning task's group

## Proof
