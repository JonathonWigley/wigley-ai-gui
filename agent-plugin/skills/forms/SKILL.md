---
name: forms
description: "Asking the user through a form in the Auri app: the `auri` server's `ask_round` and `collect_last_round` tools, the fields each question, finding and memory review holds, what to do on each outcome, headless sessions, and the written fallback. Use when asking the user a question, sending review findings or memory reviews, reading a form's answers, or when the forms tool is missing."
---

**Contents**

- **The form** — what a form holds, the two tools, the full contract's place, and where calls made alone go.
- **Questions** — the summary, the `context`, mocks and visuals, the `look` field of a look sign-off, sources, change lists, choices, the rationale, `approves`, `kind`, `choice_reasons` and `research`, and the settle test run on every question before a form goes
  out.
- **Findings** — the text of each finding field.
- **Memory reviews** — when to send one, each field, the fixed choices, and the `record` and `verdict` in the result.
- **Outcomes** — what the caller does on each `outcome`, the wake, and failed calls.
- **Reading answers** — status values, notes, Don't ask me this, blank items, and an answer a manager settled.
- **Probes** — cards the app draws as tests, and what a probed answer's first and final pick mean.
- **Settle audit** — what to do on the line `Settle audit due: …`.
- **Headless** — a session that runs to completion with no form.
- **Written fallback** — the same form asked in a reply when no popup can show it.

A **form** is one batch of questions, findings and memory reviews the agent sends to the user. The Auri app shows it in a
popup over the session, the user answers there, and the answers come back as the tool result. A good form holds, in
the popup itself, everything the user needs to answer each item, with a mock of each option when a question decides a
look. This skill gives each item's fields and what each holds; the agent's own style guidance words the text in them.

## The form

- The `auri` server's `ask_round` tool sends a form. In a session the app started, which the app can wake, it
  returns at once with outcome `open` and the form's `round_id`: the form stays open in the user's popup beside the
  session's other open forms, and the app wakes the session when the user finishes it (Outcomes, The wake). In a
  session the app cannot wake, such as a terminal session, it waits for the answers. It takes `heading` (one line naming
  what the form settles), `overview` (one or two short sentences: the work underway, then what this form focuses
  on), an optional `layout`, and the lists `questions`, `findings` and `memory_reviews`. A form holds at least one item.
- `ask_round` also takes an optional `cards` list. A manager session names in it the Initiatives cards (`managers/I29`)
  the form asks about, and each shows in the user's Needs you while the form is open, until it is answered or
  cancelled. Other sessions leave it out.
- The `auri` server's `collect_last_round` tool takes an optional `round_id`. With `round_id` it returns that form's
  answers once it is finished; while the form is open it returns outcome `open` at once in a session the app started,
  and re-attaches and waits in any other. Without `round_id` it returns the oldest finished form not yet returned,
  one form per call, and its `next` names how many more finished forms wait; with none waiting, it does the same for
  the oldest open form, or returns the last finished form's answers again.
- Every result that names a form carries its `round_id`.
- Every field the user sees — a summary, context, choice, rationale, finding or memory review, folds included
  — names no record id: no research finding, decision, intake or message id (`R68`, `R70.5`, `managers/D48`) and no
  cite line. The user cannot tell what an id points to. Say in plain words what the finding or decision holds, and say
  a point is research backed where research stands behind it. Ids go only in the fields agents read: `research`, and
  a reviewer's settle `cite`.
- The tool rejects a malformed item with an error that names each field at fault. Fix every field it names and send
  again.
- `ask_round` also sends some items back by their shape. An approval question with no `approves` comes back once:
  fix what the error names, or send it again unchanged when it was right as it was. A determined-fix finding comes
  back on every send: apply the fix, or send it with `kept_in_form` (below). A raw HTML page (`<!doctype html>` or
  an `<html>` tag opening a line) in any field comes back on every send: wrap it in a ` ```html ` fence in a
  block-markdown field such as `context`, since form text renders no raw HTML. A record id (`R68`, `managers/D48`, a
  message number) in text the user reads comes back too: say the point in plain words and put the id in `research`.
  A bare id that may be no record id, such as the day metric `D7`, comes back once: when it is no record id, send the
  item again as it was.
- The full contract — every field, limit, layout, the saved form files and the relay — is
  [`../../scripts/relay/README.md`](../../scripts/relay/README.md). Read it before using a field this skill does not
  name.
- The app draws the not-applicable control, the Notes box, the form note and Don't ask me this by itself: never
  describe them as questions or choices.
- For a look no layout has, write a new folder in the app's forms layouts folder, name it in `layout`, and name each
  layout file you wrote or changed, with its path, in one line of an item's `context`.

Use `questions` for an open decision, `findings` for a review finding or deferred item the user decides, and
`memory_reviews` for a recorded rule that looks stale.

A form carries only what the user answers, since the user reads forms and nothing beside them:

- A call the agent makes alone shows as one line in the `context` of the open question it bears on, or nowhere.
- A fix the agent applied, or handed to another session, shows nowhere: its commit is the record.
- News the user must act on while a form is open goes in that form as a question, never in the chat the open form
  covers. Other news waits for the run's closing summary.

## Questions

A question card draws `summary` as its headline, then `context`, then the choices, with the recommended choice's
`rationale` under it. It draws no section labels. `title` shows as the item's name in the rail and the review, never
on the card. Each field reads on from the one above it, so a fact in the summary is not repeated in the context, nor
a fact in a choice in the rationale.
One decision per question; a yes-or-no that blocks the rest stands on its own.

- **`summary`** — one or two sentences: what the user is asked to decide, and why it needs deciding now. It
  stands alone: a user who reads only the summary knows what the question is.
- **`context`** — only what the answer turns on, for a user coming back to the topic cold.
  - How the thing works in one plain sentence, then each choice's gain and cost in one sentence each. Why it needs
    deciding now is in the `summary`.
  - With the presenter on, follow its start note instead.
  - Say what each feature, rule or name in the item is and where the user meets it, long-standing ones included.
  - Where the answer turns on it, say who added the thing and what changes for the user or the product's users.
  - A proposal for something new says that the agent searched for an existing one.
  - Plain prose, with no headings and no labelled parts ("Why:", "Risk:"): the card draws none.
  - A question that decides anything a person will see — a screen, a layout, a placement, a colour, an icon, an
    animation, the copy on a button — shows each option as a **mock** in its `context`, beside the look today when
    one exists. Build each mock per the `visuals` skill's Mocking a decision. Mocks the user asked for go in the form
    that asks about them.
  - A question that asks the user to **sign off a look** built in the run shows the reference beside each render: the
    artist's screen, the reference image, or the layout mock drawn from it. Each side is an image, the reference's alt
    text starting with `Reference` or `Mock` (`![Reference: shop popup](/abs/ref.png)`), or an ` ```html ` block whose
    page holds the comment `<!-- Reference: … -->`, `<!-- Mock: … -->` or `<!-- Render: … -->`. What you have as an
    html page goes in live, not as a screenshot. The look critic sees a page only as it first opens, so another state
    to judge goes in as its own page. A render alone gives the user nothing to judge it against. Game UI
    is rendered at a phone's size and shown as the whole screen once and a readable crop of each region; app UI as the
    element cropped tight, captured at the live app's window size, in real 2x pixels (`visuals` skill, Mocking a
    decision). The plugin's `ask_round` hook refuses a `design` question that shows a render with no reference or mock,
    and an image that is missing, blank, tiny, older than the session or mostly empty margin. Before the form goes out,
    check each render by the look critic's prompt and verdict
    ([`../../rules/look-critic.md`](../../rules/look-critic.md)). This check never stands in for the manager's critic.
  - A look sign-off carries `look: { sign_off: <choice number> }`, the 1-based choice that approves the look. The
    field tells a manager to run its look critic before the user sees the form, and tells the critic's record which
    pick is the approval. The app refuses a look question that shows no reference or mock, or no render, in its
    summary and context; whose `sign_off` names no choice, or a choice that approves an action; or whose title
    another look question in the same form has, since send-backs are counted by title.
  - A question weighing options may carry a decision lens in its `context` instead (`explain` skill), its tabs in
    the order of the choices. The app draws it in place.
  - Put each mock or visual in the `context`, never in the chat: the open form covers the chat. An image on disk goes in by its absolute path (`visuals` skill, Images).
  - Put the evidence last, in a `:::details Sources` block: paths, lines, quotes, command output. It stays
    collapsed, so the context above it names a place in words. Research stays out of it: the context says the point
    is research backed, and the ids go in `research`.
  - A question about concrete changes — a diff to review, edits to approve — opens its context with a `:::changes`
    block, or a `:::tree` block grouped by place when the changes span several places. Apart from a tree's place lines,
    the block holds only lines that are added, changed or removed.
- **`choices`** — 2 to 9. Each opens with one sentence saying what the user would get.
- **`recommend`** and **`rationale`** — the choice the agent would pick, and why, in a sentence or two. The rationale
  draws under that choice with no label, so it reads on from the choice and does not repeat it.
- **`approves`** — tags every choice whose pick approves an action auto mode gates, an unrecommended choice and a pick
  that bundles the action included. The gated actions: a push past PR protection, deleting a remote branch, switching a
  shared tree's branch, an install, deleting a plan folder, freeing or taking a pool clone another session or the user
  holds, starting an app session in another project, approving a pending deployment, and editing the agent's own settings
  or hooks. `action` is the exact action in plain words.
  - `approval_posted` true: the app posted the approval as the user's own message, so ask for no second yes.
  - `approval_posted` false, or a session with no form: ask in one chat line naming the action and any bypass.
  - `ask_round` sends back once a question that tags no choice and is of kind `approval`, or names a gated action in a
    choice. Send it again unchanged when nothing in it is gated.
  - The line reaches only the session that sent the form: a manager carries an approval for its worker's call to that
    worker with its forward command (the `auri` manager rules, `manager-reference/approvals.md`).
- **`kind`** — tag every question with what it decides. The app reads it to
  decide which probes a question may take ([Probes](#probes)), so a wrong tag puts a test where it does not belong.
  - `design` — how something looks, behaves or feels to use.
  - `architecture` — how code or a system is structured: modules, seams, where a thing lives.
  - `scope` — what a change covers: what goes in now, later or never.
  - `triage` — what to do about a found problem: fix it now, defer it, or drop it.
  - `approval` — a go-ahead for an action, such as a question carrying `approves`.
  - `factual` — a fact only the user knows.
  - `unblock` — an action only the user can take. A turn that stops for one ends on a form, each way to unblock a
    choice.
  - `other` — none of these.
- **`choice_reasons`** — on every `scope` and `triage` question, one line per
  choice, in the order of `choices`: why one would pick that choice. Write each as fairly as the recommended one's,
  since the app may show every line to test whether reasons help the user decide. Leave it out on other kinds.
- **`research`** — the evidence behind a question that stays open after the settle test (below). The manager reads
  it to judge whether the question had to reach the user; the user's card does not draw it, so the ids live here alone: the
  `context` and `rationale` give what each finding says in plain words, and say the point is research backed.
  - `findings` — the ids of the research findings and user decisions the question rests on (`R30.4`, `managers/D32`),
    a task-research finding written with a `task:` prefix (`task:R38.2`; The settle test, step 2). May be empty.
  - `searches` — each search run for the question, as its query. At least one when `findings` is empty. With no
    `research` command on PATH, name the other lookups run instead (a `decision` query, the user's intent file).
  - `forked` — one line: why the question stays open ("two viable choices: R30.4 supports both").

  A worker of a manager carries `research` on every question, except a look sign-off and a question with an
  `approves` choice: the app refuses its form otherwise, naming each question that lacks it. Any other session may
  send it. A memory review carries `research` under the same rule and the same exemptions.

### The settle test

The user decides the big questions and wants every other one answered without asking. A
recorded decision, or research done for the task at hand, already answers a question it points to one clear answer
for, so that question is not asked again. Older research found by search was gathered for some other case, so on a big
question it only informs the recommendation. Run this test on every question before a form goes out, and on every item
a manager reviews. A question it settles is settled without asking.

1. **Size.** A question is **big** when it is design, architecture or user-facing, or when its answer has a widespread
   or long-term impact or is hard to change. Every other question is **small**: a functional, low-level choice. A
   widening of what the user asked for is small when it stays inside the ask's intent and changes only the internals
   of the user's own tools; any other widening is big.
2. **Sources.** Gather what bears on the question. When the `research` command is on PATH, run `research search "<the
   question's title and summary>"`, then once for each choice label that names something the first search did not. Run
   `decision search <domain>` too, a manager's worker with its manager's domain. Read the findings the manager named.
   Make each recommendation agree with the decisions found, or name the clash. Keep only sources in scope: the same
   product, version and case as the question. Each kept source settles only the questions its tier names:
   - **A user decision** in force (the `decision` tool's records): settles any question, unless current best practice or
     evidence contradicts it. Then the question goes to the user as a challenge: what was decided, the evidence against
     it and the recommendation. The decision is followed until the user answers.
   - **Task research**: a `current` finding from a report done for this task, either one the user asked for and the
     work is planned from (a manager's brief names it on its `Task research` line; otherwise the user's ask or the plan
     names it), or one this run filed for one of its own questions (step 5). Settles any question.
   - **Other sources**: a finding from older research that a search turns up, a line of the user's intent, and for a
     manager its own conversation with the user and its research history. Settle a small question; on a big
     question they move the recommendation and settle nothing.

   Two kept sources that disagree settle nothing.

   The tiers hold for a manager and a worker of a manager, by the user's decision. In
   any other session every kept source settles any question but the always-the-user's items, so older research and
   intent settle a big question there too, as the user's own deciding rules allow.

3. **Always the user's items.** These go up whatever the research says: a look sign-off (`look`), a question with a
   choice that `approves` an action, a memory review or any other question to keep or discard a possibly stale rule,
   what a player or the user sees or presses (a screen, copy, a key), work that crosses into another repo or team, and a
   question the user already answered in this run. A user decision in force that names the case and that nothing
   contradicts (step 2) still settles one, except a look sign-off, an `approves` question and a memory review.
4. **Eliminate.** Strike a choice only where a source that may settle this question rules it out in so many words.
   The question has **one clear answer** when exactly one choice survives, the survivor rests on at least one such
   source, and nothing kept contradicts it. Several viable choices surviving, or a survivor resting on nothing that may
   settle it, is **forked**; when unsure which, it is forked. A forked question goes up — to the manager first for a
   worker of a manager, then to the user — only when it is big (step 1) or an always-the-user's item (step 3). A
   forked small question — an internal mechanism, a functional tradeoff inside one project — is settled on
   the agent's judgement and the user's intent.
5. **Nothing filed.** When nothing on file bears on a question outside research could answer, research it, file the
   report in the research store, and run the test again: that report is task research.
6. **Act.** A question with one clear answer, and a forked small question, are settled without asking; the call
   shows only as a line in the context of an open question it bears on (The form). A manager settles a worker's item
   with `pass_round` (the manager rules, `manager-reference/reviewing-forms.md` § Reviewing a held form). A forked
   question that goes up goes in the form with its `research` field, its
   rationale saying in plain words what the kept sources hold, and its recommendation moved toward what they support.

## Findings

What becomes a finding is the calling skill's decision. The card opens on the tags and the `impact`, then the
`finding` text with no label, so the `finding` carries the whole explanation.

- **`origin`** — `caused` (a defect the change introduced), `pre_existing` (a real defect in code the change read),
  `design` (a decision to weigh), or `nit` (nothing builds on it, and it cannot be shown happening).
- **`title`** — the finding, one line.
- **`impact`** — one sentence: what goes wrong, and for whom.
- **`finding`** — up to three bold-headed sections, each a short paragraph:
  - **What's going on** — what the thing is, why it exists and how it works today.
  - **What breaks** — what goes wrong, when, and for whom; on a `design` finding, what is to decide.
  - **Why** — the cause as short bullets, when it takes more than a sentence; left out otherwise.

  A `design` finding that decides a look carries a mock of each choice, as a question does.
  It has no separate Where section and no evidence list.

- **`severity`** — on `caused` and `pre_existing` only: `critical`, `important` or `minor`.
- **`proof`** — on a `nit`: why it cannot happen, shown under "Why it's safe".
- **Each choice** — its `text` names the fix alone, opening with what the user gets, never with an action's label
  (the card draws the action headers). Its `reason` says what that fix does and why one would pick it. Its `action`
  is `fix_now` (the default), `follow_up` or `leave_it`.
- **`recommend_action`** and **`recommend`** — the recommended action, and the recommended choice's number when a
  choice carries that action.
- **`action_reasons`** — one sentence each on why to defer or drop the finding.
- **`kept_in_form`** — a `caused` or `pre_existing` finding with one `fix_now` choice, recommended, is a determined
  fix: the agent applies it without asking, so `ask_round` sends such a finding back. Send
  `kept_in_form`, quoting in one line the rule that keeps the finding with the user, only when a rule does.

## Memory reviews

A memory review asks the user whether one recorded rule, a record in the decision ledger, still holds. Send one when a
recorded rule looks stale, such as a rule the code or the user's later words contradict. One item holds one record;
a second stale rule is a second item. The user answers with one of the fixed choices below, so the item carries no
`choices`.

The card draws the title as `Memory Review: <title>`, then the `summary` and the `intro`, then The rule, Why it looks
stale (the evidence as bullets), the proposed wording when given, a row of If discarded beside the Record block's
Possibly stale tag, and Sources.

- **`title`** — the short rule name, one line.
- **`summary`** — one or two sentences: what the user is asked.
- **`intro`** — what the rule is about and where the user meets it, before anything about its history.
- **`rule`** — the rule in the user's own words, as recorded.
- **`evidence`** — 1 to 9 items, each `{lead, text}`: a plain `lead` of 1 to 32 characters (the card draws it bold)
  and a `text` of inline markdown saying why the rule looks stale.
- **`if_discarded`** — what changes for the user if the record goes.
- **`record`** — the decision id, such as `managers/D7`. It is for the agent: the card does not draw it.
- **`replacement`** — the proposed new wording. Leave it out when no wording is proposed; the Replace choice exists
  only when it is present.
- **`sources`** — where the evidence came from, in plain words with no record id; the card folds them.
- **`recommend`** and **`rationale`** — the recommended choice's number and why. `3` needs a `replacement`.
- **`research`** — as on a question.

The choices are fixed: 1 **Keep**, 2 **Discard**, 3 **Replace** (only with `replacement`). In the answers,
`memory_reviews` holds one entry per item, with the usual answer fields plus `record` and, once answered, `verdict`:
`keep`, `discard` or `replace`. `choice_text` is the bare label. The agent acts on the verdict, for example with
`decision review`, `decision withdraw` or a superseding `decision decide`.

A memory review always reaches the user: a reviewing session can change its recommendation
but never settle it with `pass_round` or answer it with `answer_round`, and the app refuses both.

## Outcomes

| `outcome`           | The caller                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `submitted`         | Reads the answers.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `open`              | The form is open and no call waits on it: the app started the session and wakes it. Carries on with work no answer can change, then ends the turn. When the wake names the form's `round_id`, calls `collect_last_round` with that `round_id`.                                                                                                                                                                                         |
| `draft`             | Calls `collect_last_round`, again after every `draft`, however many come back in a row: a draft is the user still writing. A `draft` whose `next` says the form was not opened has no answers: send the same form again with `ask_round`.                                                                                                                                                                                              |
| `cancelled`         | Leaves the form closed and reports what it settled. A manager's worker sends its manager a `blocker` naming what the form settled.                                                                                                                                                                                                                                                                                                     |
| `rework`            | A manager sent the form back before the user saw it. Renders each look item in `rework` again against its references and fixes every checklist line; for the `note` and each other item's `note`, researches and settles what it names (The settle test). Then sends a new form with `ask_round`. A look takes at most 2 send-backs, and a form sent back for research at most 2, unless the item rests on a failed or oversized test. |
| `needs_manual_open` | Sends the same form again with `ask_round` once. On a second one, tells the user the `summary`'s reason and asks the form in the reply (Written fallback).                                                                                                                                                                                                                                                                             |
| `auto_answered`     | Reads each pick as its own, and sends no more forms while the session stays headless (Headless).                                                                                                                                                                                                                                                                                                                                       |
| `no_round`          | Sends the same form again with `ask_round`; the user's saved answers fill in.                                                                                                                                                                                                                                                                                                                                                          |

- Only a call that waits returns `draft`, in a session the app cannot wake, and the `draft` row above holds for
  each such call.
- A result carrying `earlier_heading` holds the answers to that earlier form. Read them as that form's answers,
  then send the current form again. A call that returns `open` never carries `earlier_heading`.
- **The wake.** In a session the app started, a submit, a cancel or a manager's send-back that no call waits for sends the session a message
  naming the form's `round_id`: `The user submitted the form "<heading>" (round_id <id>) in the forms app. Call
  collect_last_round with round_id "<id>" for its answers.` Call `collect_last_round` with that `round_id`. When the
  user picked an `approves` choice, the `Approved in form:` line follows on the lines after it. For a form that
  returned `open`, the wake is how its answers arrive.
- **Cancelling a form.** Any agent cancels an open form by its `round_id` with no Allow: the `auri` server's
  `run_command`, command `forms.cancelForm` (`primer.cancelForm`, `audio-picker.cancelForm`), `arg`
  `{ "round_id": "<round_id>", "reason": "<why>" }`. It ends the form `cancelled` wherever it shows or is held, and
  the asking agent's wake and collect name the canceller and the reason, so it does not read as the user's cancel.
- A call that fails, or a reply that was lost, is not an absent tool: call `collect_last_round` first and read its
  outcome by the table, since the lost reply may have handed back an earlier form.

## Reading answers

- Each answer's `status` is `answered`, `not_applicable` or `untouched`. Read each as itself; never infer one from a
  blank.
- `notes` is the user's own free text. An `untouched` answer with notes is an answer, not a blank. Carry notes into the
  work: they hold the reasoning a choice leaves out. An item left blank throughout is re-asked in a follow-up form. The
  one exception is an item another answer made moot: name that answer and report the drop.
- On a finding, `action` is the picked action, and `choice` the picked choice's number in `choices` as sent, or 0
  with an empty `choice_text` when the user picked an action with no choices. That is an answer, not a blank.
- `dont_ask: true` means the user says the agent should have settled that kind of item alone. The choice still
  counts. Settle that kind of item without asking for the rest of the session. Its reason, when given, sets how far
  that kind reaches, and it covers every item not yet sent.
- A correction in a note applies to the work already done as well as the work ahead.
- A question the user wrote in `notes` is answered in the follow-up form: the item comes back with the answer in its
  context. When the answer leaves nothing to decide, it goes in chat instead.
- Never answer a form's items with one default for the whole set.
- A result carrying `answered_by: "reviewer"` holds the manager's answers, not the user's: the user never saw the form.
- An answer carrying `settled_by: "reviewer"` is a manager's settle, not the user's pick: the manager took the item
  off the form by the settle test, or filled it with `release_round` after the user left it blank. The user never
  picked it. Its `notes` hold the cite, after the user's own note when the user left one. Act on it as on any answer.
  A manager's settle teaches its worker: for the rest of the session, settle that kind of item without asking, while
  it is a small question or the same source settles it.
- A manager that returned the form to the user with callouts showed the user only the items it questioned; the
  answers still cover every item, each held-back one as the user first gave it.

## Probes

The app turns a few questions into **probes**, cards drawn another way so the user's picks can test the agent's
skills later: a blind card that hides the recommendation until the user picks, a card with a reason under every
choice, and now and then an old question asked again. The app alone chooses them, by chance, from its settings and
each question's `kind`, and only in a session where the user has written notes on at least two items of earlier forms (cancelled,
open and auto-answered forms count for nothing). Write every form the same whether or not a probe may come;
never ask for, steer toward or avoid one.

An answer to a blind or settle-audit card carries `probe` and `first_pick`:

- `choice` is the final pick, the answer. Act on it as on any answer.
- `first_pick` is what the user chose before seeing the agent's pick.
  - The same as `choice`: the user chose it unprompted.
  - Different from `choice`: the agent's pick or rationale changed the user's mind. Act on `choice`, and check
    whether the reason was something the context left out.
  - `null`: the user had recorded no first pick. Act on `choice`.

Choice numbers, `answers[].index` and `first_pick` count from 1. A card showing a reason under every choice adds
nothing to the answer. The app asks an old question again at the end of a form; its answer never comes back to the
agent.

## Settle audit

After a form is submitted, the app sometimes posts a line into the running turn that starts `Settle audit due:`, at
most once per submitted form. It asks for one
test of a call the agent would have made alone.

1. Take the next call the agent would settle without asking, and send it as a question instead.
2. Write its choices as the decision the agent would take and two or three real alternatives, each a choice the user
   could reasonably pick.
3. Set `recommend` and `rationale` as on any question, and set `settle_audit`: `would_pick` is the number of the
   choice the agent would have settled on, and `rule` names the decisions rule that would have let it settle.
   `would_pick` must equal `recommend`: the app refuses a question where they differ.
4. Tag `kind` as on any question.

The app shows the question blind, so the user picks before seeing the agent's choice. Act on the user's pick: a pick
other than `would_pick` overrides the decision. Send one audit per line; later calls are settled without asking as
usual.

## Headless

A **headless** session runs to completion with no one answering, so the user can leave the run going. Only a session the
app started can be headless. It turns on when the user presses the Headless chip, or when the agent calls the `auri`
server's `set_headless` tool with `headless: true` because the user handed it the rest of the run ("continue with your
own suggestions", "run headless", "stop asking me, finish it"). "Go with your recommendations" said of one form answers
that form only. Call `set_headless` with `headless: false` when the user asks to be asked again. The run keeps its
workflow's steps and gates; only who answers changes.

- The agent learns the session is headless from the app's session note, from a tool result line beginning
  `This session is headless`, or from an `ask_round` result with outcome `auto_answered`. A form result whose `note`
  reads `headless` is a request to turn it on, not a report that it is on.
- While headless, send no form. A form sent anyway comes back `auto_answered`, and is read the same way.
- Each pick that would have gone to the user takes its recommendation.
- An auto-answered pick never approves an action tagged with `approves`: the reply names what the action needs, and
  the turn ends there.
- When the user turns headless off from the chip, the next workflow tool result carries the line
  `This session is no longer headless`, once, and the next form goes to the user again.
- A primer is never auto-answered (`primer` skill).

## Written fallback

When the forms tool is absent, or `needs_manual_open` came back twice, ask the form in the reply with the same
wording the popup would show. Say once, in one line, that the popup was unavailable. Each question takes this shape:

```
❓ **Q1 — <title>**
<summary>

<context, with tables or a visual where the popup would hold one>

1. <choice>
2. <choice>

**Recommended: 2.** <rationale>
```

A finding takes the same shape, with its severity and `impact` under the title and its `finding` in place of the
context, and a `nit`'s `proof` after it.
