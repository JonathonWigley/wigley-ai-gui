# Forms probes

**Contents**

- **Intent** — why the app turns some live questions into recorded tests, and what a good outcome looks like.
- **Shape** — the parts, and the flow from a sent question to a saved probe.
- **Question fields** — `kind`, `choice_reasons` and `settle_audit`, and how they join the fingerprint.
- **The probes** — blind, format, settle audit and repeat: what each card shows and when each is drawn.
- **Eligibility** — which questions and sessions a probe may touch.
- **Live engagement** — the rule that gates every probe.
- **Caps and settings** — the rates, the daily caps and the off switches.
- **Saved fields** — what each probe adds to the saved form file.
- **The settle-audit flow** — from a submitted form to the line in the running turn to the audit card.
- **What stays elsewhere** — what the agent, retro's picks reader and the factories own.
- **Decisions** — what was settled, and why.
- **Out of scope** — what this work leaves alone.

Status: built in `software-factory`.

## Intent

The user's agent factories improve the agent's skills by trial, and they need cases where the right answer is known.
Live forms already hold the user's decisions, but a pick taken with the agent's recommendation in view says little
about what the user would have chosen alone. The app therefore turns a small, random share of live questions into
**probes**: cards drawn a different way, with the odds of each draw recorded. A blind first pick shows what the user
would choose unprompted, a format A/B shows which card shape leads to better decisions, a settle audit checks
decisions the agent would have taken alone, and a repeat measures how consistent the user is with themselves.

A good outcome: probes cost the user a few cards a week, only the settle audit says it is one, since a label on the
blind, format or repeat card would change the pick it measures (a labelled repeat would void test-retest), and
every saved probe carries enough to be read as a test later without guessing what the card showed.

## Shape

```
agent ── ask_round: questions{…, kind?, choice_reasons?, settle_audit?}
          │
          ▼
forms main: question parser ── the three fields are optional; a question without them is as today
          │
          ▼
probes.ts  drawProbes(settings, rng, questions, every saved form) ──▶ the probed questions
          │                          (+ at most one repeat card, and the settle-audit-due flag)
          ▼
form page: question card
   ├─ blind / settle audit  recommendation hidden ──▶ first pick ──▶ reveal ──▶ Keep / Switch
   ├─ format                reasons under the recommended choice | reasons under every choice
   └─ repeat                a past blind question, choices shuffled, appended after the questions
          │
          ▼
saved form file ~/.agents/wigley-forms/rounds/<id>.json
          { …, probes[], repeat_probes[], settle_audit_due, settle_audit_posted? }

submitted form ──▶ settle-audit draw ──▶ the round type's submitMessage (one message with any approval lines)
          ──▶ "Settle audit due: …" in the running turn ──▶ agent's next call it would settle alone sent as a question
          ──▶ queued: settle_audit_posted on the submitted form's file
```

- **`probes.ts`** (`src/plugins/forms/main/probes.ts`) is the only place probes are chosen. It is a deep module: it
  takes the forms settings, an injected random source, the form's questions and a read of every saved form, and
  returns the probed questions, the repeat and whether a settle audit is due (`drawProbes`, `drawSettleAuditLine`). Tests drive it with a seeded random source.
- **`blind-reveal.ts`** (`src/plugins/forms/page/kinds/question/blind-reveal.ts`) draws the blind card's reveal and
  its Keep and Switch.
- **The draw runs once per form**, when its saved file is created. A re-send that re-attaches, replays or opens
  pre-filled keeps the probes its file holds.

## Question fields

Three optional question fields (`src/plugins/forms/contract.ts` `Question`). The relay README § The two tools holds
their exact contract.

- **`kind`** — one of `design`, `architecture`, `scope`, `triage`, `approval`, `factual`, `unblock`, `other`. The
  agent tags it; the app reads it only for eligibility.
- **`choice_reasons`** — one line per choice, the same length as `choices`. The format probe's `reasons_all` arm
  draws each line under its choice.
- **`settle_audit`** — `{ would_pick, rule }`: the agent's would-be choice (1-based) and the decisions rule it cited.
  It marks the question as a settle audit.

Each field joins the fingerprint only when present, as `approves` does, so a question without them is drawn, saved
and fingerprinted exactly as before.

## The probes

A settle-audit card says so with a chip once its pick is revealed. The blind, format and repeat cards carry no chip
of their own.

- **Blind first pick.** The card draws the summary, the context and the choices, with no Recommended tag, no
  rationale and no choice reasons, so Accept has nothing to take. Once the user picks, the card reveals the agent's
  pick and its rationale and offers Keep and Switch, shown only while the first pick differs from the agent's and
  never after Keep. Keep has the key `K` on the form's page (`<Leader>ak` in a box); Switch is the number key of the agent's pick. The first pick and the reveal time are saved; the final pick is the answer as on any card.
- **Format A/B.** The card draws normally in one of two arms: `reasons_recommended`, the rationale under the
  recommended choice only (today's card), or `reasons_all`, each choice's line from `choice_reasons` under it and the
  rationale under the recommended one. The user never sees both. The arm is scored offline by outcome, never by
  whether the user took the recommendation, since that rewards persuasive formats over informative ones.
- **Settle audit.** A question the agent sent with `settle_audit` set is always drawn blind. Its reveal shows the
  rule the agent cited in place of the rationale, with a chip saying the agent would have settled it. It saves like a
  blind probe. [The settle-audit flow](#the-settle-audit-flow) says how
  such a question comes to be sent.
- **Repeat.** The app appends one past blind question, 14 to 42 days old, after the form's own questions: the same
  summary, context and choices, in a shuffled order, drawn as a blind card with no reveal. Its pick is saved in
  `repeat_probes`, never in `answers`, so the agent's payload never carries it. About 5% of blind probes are
  repeated, each at most once. A repeat measures the user's own consistency, the ceiling for every other probe, and
  checks the engagement rule.

## Eligibility

- **Blind**: kinds `design`, `architecture`, `scope` and `triage`.
- **Format**: kinds `scope` and `triage`, and only when `choice_reasons` is present. A question drawn blind gets no
  format arm, since a blind card showing a reason under every choice would mix the two tests.
- **Settle audit**: any question carrying `settle_audit`, whatever its kind, when `probeSettleAuditEnabled` is on and
  the question is not already answered. A question with `approves`, or one in a headless or not-engaged session, is
  never probed, so it draws as an ordinary question. A settle audit never falls through to a blind or format probe.
- **Never probed**:
  - a question with `approves`
  - a question of kind `approval`, `factual`, `unblock` or `other`, or with no kind
  - a form in a headless session
  - a form in a session that is not engaged ([Live engagement](#live-engagement))

A question with `choice_reasons` that no format probe takes draws as today.

## Live engagement

A session is **engaged** when its earlier saved forms hold at least two items carrying the user's text:

- notes on an answer to a question the form sent (the repeat card's answer is excluded)
- a finding answer's notes
- a form note, counted once per form

The app groups forms by the saved `session_id`: a session's forms are those of every conversation its app row has held
since its last `/clear`. The settle audit and the check for a re-sent form go by the same ids. A form with no session id
is never engaged.
Only submitted forms count: cancelled, open and auto-answered forms count for nothing. Time spent on a card is never read or recorded.

The offline rule in retro's picks reader is the same rule read leave-one-out over the whole session, so it weighs
each pick by the user's text on the other items. The live rule reads only earlier forms, since later ones do not
exist yet.

## Caps and settings

Forms settings (`src/plugins/forms/manifest.ts` `settings`), each shown in Settings under the forms plugin:

| Key | Default | Means |
|---|---|---|
| `probeBlindEnabled` | `true` | Blind probes on or off. |
| `probeBlindRate` | `0.1` | The chance an eligible question is drawn blind. |
| `probeBlindMaxPerDay` | `3` | Blind probes a day. |
| `probeFormatEnabled` | `true` | Format probes on or off. |
| `probeFormatRate` | `0.5` | The chance a format probe draws the `reasons_all` arm. |
| `probeSettleAuditEnabled` | `true` | The settle-audit line on or off. |
| `probeSettleAuditRate` | `0.05` | The chance a submitted form makes an audit due (the draw is once per form). |
| `probeSettleAuditMaxPerDay` | `1` | Settle audits a day. |
| `probeRepeatEnabled` | `true` | Repeat cards on or off. |
| `probeRepeatShare` | `0.05` | The share of past blind probes asked again. |
| `probeRepeatMaxPerDay` | `1` | Repeat cards a day. |

- A form holds at most one blind probe. This cap is fixed, not a setting.
- Daily caps count the probes in saved forms across every session, by local day, a re-sent copy not counted again.
- The settle-audit cap limits the lines the app posts. The question the agent then sends counts against no cap, and
  never against the blind cap.
- Rates and shares clamp to [0, 1] and caps to non-negative integers before the draw; the saved propensity is the
  clamped rate.
- A rate change is a settings edit. No skill states a rate.

## Saved fields

Four top-level fields in the saved form file. The relay README § Saved forms holds their exact contract, and retro's
picks reader is their reader; a change to any name changes that reader in the same change.

- **`probes`** — one entry per probed question: `index` (0-based question index), `probe` (`blind`, `format` or
  `settle_audit`), `arm` (`blind`, `reasons_recommended` or `reasons_all`), `propensity` (the probability the drawn
  arm had), `first_pick` (the 1-based choice before the reveal, `null` on a format probe) and `revealed_at` (`null`
  until the reveal). The final pick stays in `body.answers[].choice`.
- **`repeat_probes`** — one entry per repeat card: `source_round` and `source_index` (the past blind question, 0-based),
  `order` (the shuffled order shown, as 1-based source numbers) and `pick` (the 1-based source choice, or `null`).
- **`settle_audit_due`** — `true` on a form sent after the app posted the settle-audit line, on that line's local
  day, before that session answered an audit.
- **`settle_audit_posted`** — epoch seconds, on the submitted form whose settle-audit line the agent queued. It
  drives `settle_audit_due` and the settle-audit daily cap.

Choice numbers, `body.answers[].index` and every pick count from 1. The repeat question's answer sits in
`body.answers` past the questions the agent sent and is read only through `repeat_probes`; the agent's payload leaves
it out.

A file saved before these fields existed has none of them; a reader treats it as holding no probes.

## The settle-audit flow

1. A form is submitted in an engaged session the app's chat owns. Once per submitted form the app draws at `probeSettleAuditRate`, while no audit is due in that session and the day's cap, counted across
   every session, is not reached.
2. On a hit, while a call waits on the form, the app posts one line into the session's running turn through the round
   type's `submitMessage`, in the same message as any "Approved in form" line and after it:
   `Settle audit due: ask the next call you would settle alone as a question with settle_audit set (auri:forms § Settle audit).`
   Once the agent queued it (`submitMessageSent`), the form's file gains `settle_audit_posted`.
3. Each form the session sends from then on saves `settle_audit_due: true`, until a question carrying
   `settle_audit` is answered or the line's local day ends.
4. The agent turns the next call it would settle alone into a question: its would-be decision and two or three alternatives as
   the choices, and `settle_audit` naming its would-be choice and the rule it cited (`auri:forms` § Settle audit).
5. The app draws that question blind as a settle audit and saves it under `probes`. The app refuses a question whose
   `settle_audit.would_pick` differs from its `recommend`.

No new channel is added. A session the app did not start gets no line, as with every wake.

## What stays elsewhere

- **The agent** tags `kind` on every question, writes `choice_reasons` on scope and triage questions, and answers
  the settle-audit line. It never chooses, requests or avoids a probe (`auri:forms`).
- **Retro's picks reader** (`picks.py`, outside this repo) is the one reader of saved forms: picks, probes, repeat
  pairs and the leave-one-out engagement flag.
- **The factories** (outside this repo) turn picks into cases, score tracks and arms, check the engagement rule by
  labels and by repeat agreement, and decide what a probe's result means for a skill.

## Decisions

- **The app chooses probes; the agent only tags `kind`.** One module holds the odds and the caps, so a rate change
  never needs a skill edit and no agent reasons about odds.
- **Questions gain optional fields only**, not a new form item kind: an old question behaves exactly as before.
- **Probes run only in engaged sessions.** A pick from a session the user let run says little, and a probe costs the
  user a slower card.
- **A settle audit is labelled.** Its chip tells the user the agent would have settled it. The blind, format and repeat
  cards carry no label.
- **The format probe is scored by outcome**, never by took-recommendation.
- **The settle-audit line rides the existing wake**, the same send the approval line uses.
- **Time per card is never recorded.** The user ruled it out.

## Out of scope

- Card time, dwell, detail opens and window focus.
- Probes on findings.
- Format pairs beyond the starting one.
- Case building, scoring and labelling, which live in the factories.
