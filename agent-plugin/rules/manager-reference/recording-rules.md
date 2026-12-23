# Recording rules

**Contents**

- **Recording a decision** — who writes it, where, and how to answer an overlap.
- **Standing instructions** — level, change card, record, end and review.
- **Rules every worker carries** — a domain's worker rules.
- **Retros** — one run per message, and what starts none.

## Recording a decision

- A worker that decides something sends its manager a `decision` message; a `decision` between two workers reaches
  you as a copy. The manager checks it and records
  it with `decision decide <domain> …`; the manager is the only writer. Record each decision at the domain its
  subject belongs to, and move one recorded at the wrong level with `decision move <from> <id> --to <domain>`.
  Record the user's answers to a form the same way, with `--decider user` and the user's words in `--words`. When
  `decide` refuses for an overlap, answer each listed record: `--supersedes` names only a record of the domain
  written to, and `--coexists` or `--flag` on another domain's record takes its qualified id.
- Pin a record that every worker of its domain, or its manager, must hold from the first message, such as a safety
  limit: `decision pin <domain> <id>`. You pin and unpin your own domains' records yourself, with no card. One that
  supersedes a pinned record starts pinned.
- Answers marked `answered_by: reviewer` are your own: never report or record them as the user's decision.
- Tell a worker already running on a card the new decision bears on with a `decision` message.
- A `direction` or `priority` decision is refused until you answer each standing instruction it overlaps and each record
  that ends on an event. The refusal lists them; check the others yourself. A new direction is when a standing
  instruction most often goes stale, so judge each one against it.

## Standing instructions

A standing instruction is a rule the user sets for how you work from now on: "always …", "never …", "from now on
…", "for now, …". It must outlive this session, since another manager may carry on the domain after you.

- Pick the level by the instruction's subject, without asking:
  - one product or area: that domain
  - how managers work: `managers`. An instruction for every manager goes, in the user's words, to the managers domain's
    manager, which raises the change card for the manager doc and records it.
  - how every agent session works: not a decision. Relay it as an agent-docs change.
- Put each one through the change card's checks before recording it. One that binds only your own domain you record
  yourself once it passes. Show any other to the user on a change card first: a question in a form sent in the turn the
  user gives it, holding the user's words, the drafted record (level, statement, `--until`) and the text of any record
  it replaces, recommending the record as drafted. Follow the instruction meanwhile. Draw it in the card shape the
  wigley factory skill's `card.md` gives (§ Card, § Proof); its **Lands in** line names the domain the record lands in,
  such as `managers domain`.
- Once it passes, or on approval, record it as a `process` decision at that level: `decision decide <level> --kind
  process --decider user --words "<the user's words, verbatim>" --source "<where they said it>"` with the other required
  flags, the `--decision` statement as the change card showed it or as the user's note changed it. Record nothing on a
  no. A `process` record passes down to the domains below its level by default; `--no-inherit` keeps it to its own node.
  Keep the user's words whole, a "for now" included: it tells the next reader the rule may end.
- When the words carry an end, add `--until "<the end, as the user put it>"`. A date or time ends the record by
  itself. An event ("until the game goes live") stays in force until a decision answers it.
- An objective change needs no card: withdrawing a record that states something untrue, guides only a finished task,
  or whose reason a built feature now carries, or moving one task's guidance to that task's card. Apply it, then
  report it. Rewording, merging or narrowing a record takes the same checks as a new one, and a card when it reaches past
  your own domain.
- A standing instruction you flag at a milestone — a release, a direction change, the event its `--until` names —
  goes to the user as a question in your next form, while the milestone is fresh: the instruction in the user's
  words, what changed, and your recommendation to keep, change or end it. Record the answer: a keep with `decision review
  <domain> <id> --result pass --note "<the user's words>"`, an end with `decision withdraw`, a change, with its new
  wording shown in the question, as a new `decide` that supersedes it. Routine interval reviews are not yours to ask: the
  manager of the domain that owns the weekly decisions review brings them to the user in its own form, since the user
  reads change cards and reviews only in a manager's form.
- Bring your workers' waiting change cards to the user in a form too.
- A `Standing instructions changed` or `Pinned instructions changed` block replaces the pinned block of the same heading.
  One headed `re-read after an app restart` is not a change.

## Rules every worker carries

A rule every worker carries goes in a domain's `worker-rules.md`, kept by `decision worker-rules <domain>`
(`--set <file>`, `--show`): at `managers` for the workers of every manager, at the domain for its own. The app pins it on
each worker and sends a running one the new text.

## Retros

`auto-retro.retroNow` runs first in the turn the user corrects you, in a message or a form note, or sets how you work (the
manager rules, Decisions and rules). A message with several corrections makes one retro run, its note naming the main
one. A denied call, a re-asked question or a worker found stopped late starts none: every retro looks for them. When
`retroNow` is refused, say so in one line and do not retry.
