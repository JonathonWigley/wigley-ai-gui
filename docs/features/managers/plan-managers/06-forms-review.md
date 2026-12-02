# 06 — Forms review hold and manager tools

Status: done
Type: Task
Rung: deep · it joins forms, the shared agent-forms service, sessions' presenter route and chat's running state through
async holds, route changes and a saved-body field, and three plugins wire it
Wave: 2 · Depends on: 02, 03
Plan: [plan.md](plan.md)

Files:     create `src/shared/agent-forms/presenter-routing.ts` · test `src/shared/agent-forms/presenter-routing.test.ts`
           · create `src/plugins/forms/main/review.ts` · test `src/plugins/forms/main/review.test.ts`
           · create `src/plugins/forms/main/review-tools.ts`
           · modify `src/plugins/forms/contract.ts` · modify `src/plugins/forms/main/round.ts`
           · test `src/plugins/forms/main/round.test.ts` · modify `src/plugins/forms/main/round-type.ts`
           · test `src/plugins/forms/main/round-type.test.ts` · modify `src/plugins/forms/main/mcp-wording.ts`
           · test `src/plugins/forms/main/mcp-wording.test.ts`
           · modify `src/plugins/forms/main/kinds/question/question-format.ts`
           · modify `src/plugins/forms/main/kinds/finding/finding-format.ts`
           · modify `src/plugins/forms/main/kinds/notice/notice-format.ts`
           · modify `src/plugins/forms/main/tool-definitions.ts` · test `src/plugins/forms/main/tool-definitions.test.ts`
           · modify `src/plugins/forms/main/forms-tools.golden.txt`
           · modify `src/plugins/forms/main/tool-contribution.ts` · test `src/plugins/forms/main/tool-contribution.test.ts`
           · modify `src/plugins/forms/main/start.ts` · test `src/plugins/forms/main/start.test.ts`
           · modify `src/plugins/forms/main/selftest-script.ts`
           · modify `src/plugins/agent-form-fakes.test-support.ts`
           · modify `src/plugins/primer/main/start.ts` · test `src/plugins/primer/main/start.test.ts`
           · modify `src/plugins/audio-picker/main/start.ts` · test `src/plugins/audio-picker/main/start.test.ts`
           · modify `agent-plugin/scripts/relay/README.md`
           · modify `README.md` · modify `CHANGELOG.md` · modify `scripts/readme-coverage.test.mts`
Consumes:  `SessionsMainExports.presenterOf(ownerSessionId: string): PresenterRoute | null` ← 02
           `SessionsMainExports.onPresenterChanged(listener: () => void): Disposable` ← 02
           `SessionsMainExports.addPresenterRoute(route: (ownerSessionId: string) => PresenterRoute | null): PresenterRouteHandle` ← 02 (self-test only)
           `interface PresenterRoute { presentIn: string; reviews: boolean; answers: boolean; reviewNote: string }` in
           `src/contracts/presenter-route.ts` ← 02 (Ruling C14; sessions' contract re-exports it)
           `ChatMainEvents.turnStarted: { sessionId: string }` and `ChatMainEvents.turnFinished: { sessionId: string;
           how: 'idle' | 'rested' }` — in the tree, `src/plugins/chat/contract.ts`
           `interface AgentFormRoute { presentIn: string; label: string; hold: boolean }` ← 03
           `interface AgentFormRouting<Form> { routeOf(ownerSessionId: string, form: Form): AgentFormRoute | null; onChanged(listener: () => void): Disposable; held(form: HeldAgentForm<Form>): void }` ← 03
           `interface HeldAgentForm<Form> { formId: string; ownerSessionId: string; form: Form }` ← 03
           `AgentFormServiceDeps<Form, Body, Payload>.routing?: AgentFormRouting<Form>` ← 03
           `interface AgentFormHolds<Form, Body> { heldForm(formId: string): HeldAgentForm<Form> | null; present(formId: string, form: Form, draft: Body | null): 'shown' | 'not-held'; finishHeld(formId: string, body: Body): 'finished' | 'not-held' }`, and `createAgentFormService(deps): AgentFormService<Payload> & AgentFormHolds<Form, Body>` ← 03
           `type AgentFormAnsweredBy = 'user' | 'reviewer'`, the fifth parameter `answeredBy: AgentFormAnsweredBy` of `AgentFormType.payload` and `AgentFormType.handedBackPayload` ← 03
           A held form's end and move call `presenter.close(formId)` and `presenter.show`; `formId` is the saved `<formId>.json` ← 03
           `PresentedAgentForm<Form, Body>.ownerSessionId: string` ← 03
           `ChatMainExports.send`, `ChatMainExports.sendIntoTurn`, `ChatMainExports.profileOf` and `chatSessionSlot`
           (`ChatSessionInfo.running`) — in the tree, `src/plugins/chat/contract.ts`
           `SessionsMainExports.titles`, `SessionsMainExports.label`, `editableTitle` — in the tree,
           `src/plugins/sessions/contract.ts`
Produces:  Tools `pass_round` and `answer_round` beside `ask_round`, in `formsTools()` (`src/plugins/forms/main/tool-definitions.ts`)
           `interface HeldRound { roundId: string; presentIn: string }` and `formsHeldSlot: KeyedSlotKey<readonly HeldRound[], 'main', 'forms'>` (`forms.held`, keyed by owner row id), in `src/plugins/forms/contract.ts`
           `interface PresenterRoutes` and `presenterRouting<Form>(deps): AgentFormRouting<Form>` in `src/shared/agent-forms/presenter-routing.ts`
           A round payload with `answered_by: 'reviewer'` for answers `answer_round` gave
Decisions: see § Decisions below; each names its source.
Self-test: group `presenter route` in `src/plugins/forms/main/selftest-script.ts` (§ Self-test below)
Done when: compiles (`npm run typecheck`), `npm run lint` passes, the tests below pass, the README coverage test's
           tool rows and `finds every contributed tool` (`scripts/readme-coverage.test.mts`) pass, and
           `npm run selftest -- --plugin forms` passes
Commit:    one commit for the group

## Decisions

Source "caller" is the plan's main agent, settling task 06 on 2026-12-01. Source "drafter" is this task's drafter.

### Names, types and files

- `src/plugins/forms/contract.ts` adds (caller, plan File Structure):

  ```ts
  // A round held for review, keyed in `formsHeldSlot` by its owner's row id.
  export interface HeldRound { roundId: string; presentIn: string }
  export const formsHeldSlot: KeyedSlotKey<readonly HeldRound[], 'main', 'forms'> = {
    id: 'forms.held', process: 'main', kind: 'keyed' };
  ```

  Put it after `formsConfirmsSlot`, with a comment: the rounds the agents' service holds for review, keyed by the
  owning session's row id, each with the session that reviews it; set when the round is held, and the round leaves
  it when it shows or ends; a key with no rounds is deleted.
- Who answered (plan decision, Ruling R2): `FormBody` does not change. The saved form's `answered_by` and the
  `answeredBy` parameter task 03 adds carry the fact; this task writes it into the round payload (§ `answered_by`
  in the payload below). No `answered_by_manager` or other name exists.
- `MainItemKind` gains one optional member (drafter, from the boundary rule "a new kind edits no table": the hand-off
  text reads each kind through a registration, not a switch on kind ids):

  ```ts
  // One line of the item for the review hand-off message, after its
  // `<noun> <n>` prefix; absent writes the prefix alone.
  reviewText?(item: Item): string;
  ```

  The comment on `fingerprintContent` gains one sentence (drafter): "`parse` reads it back, with the item's
  `layout` added when not null, as the same item; `pass_round` builds a reviewed item that way."
- Tool name constants go in `src/plugins/forms/main/mcp-wording.ts` beside `ROUND_OPEN_TOOL`:
  `ROUND_PASS_TOOL = 'pass_round'`, `ROUND_ANSWER_TOOL = 'answer_round'`.
- `src/shared/agent-forms/presenter-routing.ts` (drafter, from "one truth": forms, primer and audio picker build the
  same routing) exports:

  ```ts
  // The two members of sessions' main exports that routing reads; sessions' exports satisfy it.
  export interface PresenterRoutes {
    presenterOf(ownerSessionId: string): PresenterRoute | null;
    onPresenterChanged(listener: () => void): Disposable;
  }
  export function presenterRouting<Form>(deps: {
    routes: PresenterRoutes;
    label(ownerSessionId: string): string;
    hold?(route: PresenterRoute): boolean;
    held?(form: HeldAgentForm<Form>): void;
    onHoldChanged?(listener: () => void): Disposable;
  }): AgentFormRouting<Form>;
  ```

  `PresenterRoute` is imported from `src/contracts/presenter-route.ts` (Ruling C14: one definition, which task 02
  writes and sessions' contract re-exports). No file restates its shape.

  `routeOf(owner)`: `routes.presenterOf(owner)`; null gives null; else
  `{ presentIn: route.presentIn, label: deps.label(owner), hold: deps.hold?.(route) ?? false }`. `onChanged(listener)`
  subscribes the listener to `routes.onPresenterChanged` and, when given, `deps.onHoldChanged`; the returned
  Disposable disposes both. `held(form)` calls `deps.held?.(form)`.
- `src/plugins/forms/main/review.ts` holds forms' routing, the hand-off text, the held slot and the answer copy:

  ```ts
  export function ownerTitle(sessions: Pick<SessionsMainExports, 'titles' | 'label'>, sessionId: string): string;
  export function handOffText(kinds: readonly MainItemKind[], hand: {
    ownerTitle: string; ownerId: string; roundId: string; round: Round; answers: boolean; reviewNote: string;
    savedPath: string }): string;
  export function answerCopyText(kinds: readonly MainItemKind[], ownerTitle: string, round: Round, body: FormBody): string;
  export function createReviewHold(deps: {
    sessions: Pick<SessionsMainExports, 'presenterOf' | 'onPresenterChanged' | 'titles' | 'label'>;
    chat: Pick<ChatMainExports, 'profileOf' | 'send' | 'sendIntoTurn'>;
    chatSessions: KeyedSlotReader<ChatSessionInfo>;
    held: KeyedSlotWriter<readonly HeldRound[]>;
    // chat's `turnStarted` and `turnFinished`, as chatroom's delivery takes `onTurnFinished`.
    onTurnStarted(listener: (sessionId: string) => void): Disposable;
    onTurnFinished(listener: (sessionId: string) => void): Disposable;
    kinds: () => readonly MainItemKind[];
    savedPath: (roundId: string) => string;
    log: PluginLog;
  }): {
    routing: AgentFormRouting<Round>;
    presenter(inner: AgentFormPresenter<Round, FormBody>): AgentFormPresenter<Round, FormBody>;
  } & Disposable;
  ```

- `src/plugins/forms/main/review-tools.ts` serves the two tools:

  ```ts
  export function createReviewTools(deps: {
    service: AgentFormHolds<Round, FormBody>;
    sessions: Pick<SessionsMainExports, 'presenterOf' | 'titles' | 'label'>;
    kinds: () => readonly MainItemKind[];
  }): { call(callerId: string, name: string, args: unknown): Promise<ToolResult> | null };
  ```

  `call` returns null for a name other than `pass_round` and `answer_round`. `service` is the agents' service as
  `createAgentFormService` returns it, before `afterLoad` and `withKnownLayouts` wrap it (03's `AgentFormHolds`).

### The owner's title (caller, drafter from the tree)

`ownerTitle(sessions, id)`: `editableTitle(sessions.titles(id))` when `titles` is not null and that text is not
empty; else `sessions.label(id)`; else `id`. This is the main side's rule today: `editableTitle(row.titles) || row.label`
in `src/plugins/system-stats/main/grouping.ts:115`. `shownTitle` in `src/plugins/sessions/session-title.ts` is the
page's cut title and needs `titleMaxLength`, which forms' main does not read.

### Routing (caller)

- Forms passes `routing: hold.routing` to the agents' service only (`createForms` in `start.ts`), not to the preview
  service.
- Where the hold sits in `createForms` (drafter, from the 06 cold read): the presenter chain becomes
  `hold.presenter(withShownWaits(tracker.presenter(presenter)).presenter)`, so the hold's wrapper is outermost and
  sees every `show` and `close` that reaches the page once. `withShownWaits` and the confirm tracker do not change.
- `start` publishes the held slot beside `confirms`: `const held = api.state.publish(formsHeldSlot)`, then deletes
  every key of `held.all()`, as it does for `forms.confirms`. `createForms` gains one parameter, `held:
  KeyedSlotWriter<readonly HeldRound[]>`, and builds `createReviewHold` with `chatSessions:
  api.state.read(chatSessionSlot)`, `onTurnStarted: (listener) => api.events.on('chat.turnStarted', ({ sessionId })
  => listener(sessionId))`, `onTurnFinished` the same over `'chat.turnFinished'`, `kinds`, `savedPath` (below) and
  `log: services.log`. `createForms` returns `hold` (a `Disposable`, which `start` disposes at stop with the other
  parts) and `agents` (the unwrapped agents' service) beside `forms`.
- `hold.routing` is `presenterRouting<Round>({ routes: sessions, label: (owner) => \`Form from ${ownerTitle(sessions, owner)}\`, hold, held, onHoldChanged })`.
- `hold(route)` is `route.reviews && chatSessions.get(route.presentIn)?.running === true`. A row chat does not hold
  (a relay session) reads as not running, so its forms show at once.
- `onHoldChanged(listener)`: keep a `Map<string, boolean>` of each `chat.session` key's `running`, filled from
  `chatSessions.all()` at `createReviewHold`. On each `chatSessions.on` change, compare the new `running` (false for a
  deleted key) with the map; when it differs, update the map and call every listener. Every flip fires, not only a
  flip of some route's `presentIn`: the routes are not enumerable, and the service re-routes its forms on each call,
  so a spare call changes nothing (drafter).
- A held round whose presenting session's turn ends shows to the user at once in that session's popup (Ruling C3).
  So a presenting session that ends its turn with no `pass_round` or `answer_round` (it asks the user in chat, fails,
  or never loads the skill) never leaves the round held with no way out:
  - The hold keeps, per slot entry, whether the presenting session has had the hand-off in a turn: `armed`. The
    hand-off by `sendIntoTurn` resolving true arms it at once. The hand-off by `send` arms it at the next
    `turnStarted` of `presentIn` after the `send` call (the queued message starts that turn). A new `held` call
    for the round (a hold moved to another session) disarms it.
  - On `turnFinished` of session P, when one or more armed entries name P: add P to a `released` set, call every
    `onHoldChanged` listener, then delete P from `released`. `hold(route)` is false while `route.presentIn` is in
    `released`. The service re-routes each held round on that call, so the armed rounds show in P's popup at once
    and leave the slot through the wrapper's `show`.
  - A `turnFinished` of P that comes before the hand-off reached a turn (the `send` path, while P's earlier turn
    still ran) releases nothing.
  - The release reaches every round held for P at that moment, armed or not. This is the accepted cost of one
    `hold(route)` per route: a round held in the same turn end is rare, and it shows to the user, which is safe.
- Primer (`src/plugins/primer/main/start.ts`) passes `routing: presenterRouting({ routes: sessions, label: (owner) => \`Primer from ${title}\` })`
  to its agents' service (the `afterLoad(loaded, createAgentFormService(…))` one), not to its preview service. Audio
  picker does the same with `Audio picker from ${title}`. `title` is the same owner-title rule, written in each
  file: `editableTitle(sessions.titles(owner) …) || label || id` (three copies by plan decision, Ruling R6; a shared
  helper is task 11's follow-up). Neither passes `hold`, so both never hold (caller:
  "their answers are the user's picks"). Both manifests already list `sessions` and `chat` in `dependsOn.main`; no
  manifest changes.

### Held: the hand-off message and the slot (caller)

`held(form)`, in `createReviewHold`:

1. `route = sessions.presenterOf(form.ownerSessionId)`. Null: log `held form <formId> has no route` and return.
2. Write the slot: `held.set(owner, [...current.filter((r) => r.roundId !== form.formId), { roundId: form.formId, presentIn: route.presentIn }])`.
3. When `chat.profileOf(route.presentIn)` is null, send nothing. Else send `handOffText(…)`, with
   `reviewNote: route.reviewNote`, as
   `{ text, images: [] }`: `chat.sendIntoTurn(presentIn, message)`; when it resolves false, `chat.send(presentIn, message)`.
   Log a rejection of either as `review hand-off not sent to <presentIn>: <errorText>`, as `chat-wake.ts` does.

Task 03 calls `held` again when a route change moves a held round's hold to another session (03's route-change
table). The same three steps then run: step 2 replaces the slot entry, so it names the new session, and step 3 sends
the new session the hand-off. The old session gets no message; its `pass_round` on the round fails step 3.

The presenter wrapper `presenter(inner)` removes a round from the slot: on `show(form, …)` of a `form.formId` the slot
holds, and on `close(formId)`. Remove by owner key: delete the key when its list empties. At `createReviewHold`
the wrapper starts with an empty slot: forms' start deletes every `forms.held` key first, as it does for
`forms.confirms` (an earlier start's holds ended with its service).

### The hand-off text (caller wording, drafter layout)

`handOffText` writes these lines, joined by `\n`. `<…>` is a value; `[…]` is a part written only when its condition
holds.

```
A form from "<ownerTitle>" (row <ownerId>) waits for your review: round <roundId>, "<heading>".
<overview>
Items:
- <noun> <n>[: <reviewText>]
…
Answers switch: <on|off>.
<reviewNote>
Next: call pass_round with round_id <roundId>[, or answer_round for the items you are sure of, since the answers switch is on].
```

- `<reviewNote>` is the route's `reviewNote`, as it is; leave its line out when it is empty (plan decision, Ruling
  R2: the route supplies the pointer to a skill, and forms names none).
- `<overview>` is the round's overview; leave its line out when it is empty.
- One item line per item, kinds in registration order, items in order, `<n>` 1-based within the kind, `<noun>` the
  kind's `noun`.
- `reviewText` per built-in kind. "Cut" means cut to that many code points, the last one replaced by `…`, when longer.

  | Kind | `reviewText(item)` |
  |---|---|
  | question | `"<title>" — choices: 1) <choice 1> 2) <choice 2> …; recommended <recommend>: <rationale>` then, when `approves` is not empty, `; approves: choice <c> → <action>, choice <c> → <action>`. Each choice cut to 80, the rationale cut to 200. |
  | finding | `"<title>" (<origin>[, <severity>]) — choices: 1) [<action>] <text> 2) [<action>] <text> …; recommended <recommend> (<recommend_action>)`, or `; recommended the <recommend_action> action alone` when `recommend` is null. Each choice text cut to 80. |
  | notice | `"<title>" (<badge>)` |

- Over 4,000 code points: write the `Items:` line as `Items: <count> items; read them in the saved round <savedPath>.`
  and no item lines. `savedPath` is `services.paths.join(services.homeDir, SAVED_ROUNDS_FOLDER, \`${roundId}.json\`)`
  (the folder store names each file `<id>.json`, `form-store.ts:346`).

### `pass_round` (caller)

Input: `round_id` (string, required), `items` (optional array of
`{ kind: string, index: integer ≥ 1, recommend?: integer ≥ 1, rationale?: string, recommend_action?: 'fix_now' | 'follow_up' | 'leave_it' }`),
`note` (optional string).

`call(callerId, 'pass_round', args)`, in this order; each refusal is `errorResult(text)`:

1. `readReviewArgs(args)` (review-tools.ts, shared by both tools; drafter, from the 06 cold read: hosts do not always
   enforce `inputSchema`) refuses with this text: `pass_round takes round_id (string), and optional items (list) and note (string).`
   It refuses when `args` is not an object, `round_id` is not a string, `note` is given and not a string, or
   `items` is given and is not an array of objects each with a string `kind`, an integer `index` ≥ 1, and, when
   given, an integer `recommend` ≥ 1, a string `rationale` and a string `recommend_action`. `reviewedRound` reads
   no other field of an `items` entry; the kind's parse checks the value of `recommend_action` with its own text.
2. `held = service.heldForm(round_id)`; null: `Round <round_id> is not held for review: it was shown, it ended, or no such round is open.`
3. `sessions.presenterOf(held.ownerSessionId)?.presentIn !== callerId`: `Round <round_id> is held for another session's review.`
4. Build the shown round: `reviewedRound(kinds(), held.form, items, note)` (round.ts). A `RoundError` becomes
   `errorResult(text)`: `roundErrorText(kinds(), error)` for an `item` path (`Question 2: …`), and
   `<problem> <detail>` for a `call` path, since `roundErrorText` prefixes a call path with `ask_round `.
5. `service.present(round_id, shown, null)`; `'not-held'` gives the text of step 2.
6. Success: `textResult('Round <round_id> is shown to the user in this session. The answers go straight to "<ownerTitle>"\'s waiting call; you get a one-line copy.')`.

`reviewedRound(kinds, round, items, note)` in round.ts, exported; throws `RoundError`:

- An `items` entry whose `kind` names no registered kind: `RoundError({ path: { at: 'call' }, problem: 'items names no item kind "<kind>".', detail: 'The kinds are <quotedList of kind ids>.' })`.
- `index` outside 1..(that kind's item count): `RoundError({ path: { at: 'item', kind, number: index }, problem: 'is not in the round, which has <count> <noun>.' })`,
  with `s` after the noun when the count is not 1.
- Two entries for one kind and index: `RoundError({ path: { at: 'item', kind, number: index }, problem: 'is listed twice in items.' })`.
- An entry with none of `recommend`, `rationale`, `recommend_action`: skip it.
- Else the reviewed item is `kind.parse({ ...fingerprintContent(item), ...(layout !== null ? { layout } : {}), ...overrides }, { at: 'item', kind, number: index })`,
  where `overrides` holds the entry's given fields among `recommend`, `rationale` and `recommend_action`. When the
  entry gives `recommend_action` and not `recommend`, the merged args drop `recommend` first. So a question takes
  `recommend` and `rationale`, a finding `recommend` and `recommend_action`, and the kind's own parse rejects every
  other field (a finding's `rationale`, any field on a notice) with its own `unknown field(s)` text.
- `note`, when a string that trims non-empty: the shown round's `overview` becomes `<overview> **Review note:** <note trimmed>`
  (with no leading space when the overview is empty). The `overview` is the round field drawn above the items.
- Every other field of the round stays the same. The worker's held round is never changed, so its re-send still
  re-attaches by fingerprint.

### `answer_round` (caller)

Input: `round_id` (string, required), `answers` (array, required, of `{ kind: string, index: integer ≥ 1, entry: object }`),
`items` and `note` as in `pass_round`.

`call(callerId, 'answer_round', args)`, in this order:

1. `readReviewArgs(args)`'s checks, plus `answers` an array of objects with string `kind`, integer `index` ≥ 1 and
   object `entry`; any refusal of this step has the text `answer_round takes round_id (string), answers (list of {kind, index, entry}), and optional items (list) and note (string).`
2. Steps 2 and 3 of `pass_round`.
3. `route.answers` false: `The answers switch is off for this session, so you may not answer round <round_id>. Pass it to the user with pass_round.`
4. Per answer, against `held.form` (the owner's round), refusals worded as `pass_round`'s step 4:
   - unknown kind, index out of range, listed twice: the three `reviewedRound` errors above, with `answers` in place
     of `items` in the texts.
   - a kind whose `spec.answerable` is false: `problem: 'takes no answer.'`.
   - `approvesAnyChoice(kind, item, index)` true: `problem: 'has a choice that approves an action, so only the user may answer it.', detail: 'Leave it out of answers.'`
     — `approvesAnyChoice` (round.ts, exported) is true when `kind.approvedActions` exists and, for some `c` in
     1..`MAX_ENTRIES`, `approvedActions(item, readEntry(index, { index, choice: c }, item))` is not empty.
   - the read entry's status `untouched` (`kind.status(kind.result(item, kind.readEntry(index, { ...entry, index }, item)))`):
     `problem: 'answers nothing: pick a choice, or set not_applicable true.'`.
5. `items` and `note` through `reviewedRound` as `pass_round` does.
6. Each answer's entry is built from four fields of `entry` only: `choice`, `action`, `not_applicable` and `notes`,
   each copied when present (drafter, from the 06 cold read: `dont_ask` and `dont_ask_reason` are the user's
   signal alone, so a reviewer's entry never carries them). Step 4's `readEntry` reads this built entry too.
   `body = readFormBody(kinds(), held.form, { note: '', [bodyKey]: [{ ...built, index }, …] per kind })`.
7. A round with no item of an answerable kind (notices only) refuses:
   `The round has nothing to answer: pass it with pass_round.` (drafter: `answer_round` never finishes a round the
   user has not seen when nothing in it was answered.)
8. When every item of every answerable kind has an answer: `service.finishHeld(round_id, body)`; task 03's service
   marks the answers `answeredBy: 'reviewer'`.
   `'finished'`: `textResult('Round <round_id> is answered: "<ownerTitle>"\'s call returns your answers, marked answered_by: reviewer.')`.
9. Else `service.present(round_id, shown, body)`. `'shown'`:
   `textResult('Round <round_id> is shown to the user in this session with your <k> answers filled in; <m> items wait on the user.')`,
   `k` the answers given, `m` the answerable items left.
10. `'not-held'` from 8 or 9 gives `pass_round`'s step 2 text.

### `answered_by` in the payload (plan decision, Ruling R2)

- Forms' form type (`createRoundType` in `src/plugins/forms/main/round-type.ts`) takes the fifth parameter
  `answeredBy: AgentFormAnsweredBy` of `payload` and `handedBackPayload` (task 03) in its two lambdas and passes it
  on. A lambda that leaves the parameter out still compiles, so the reviewer's mark would drop with no error: both
  lambdas name it.
- Signatures in `src/plugins/forms/main/round.ts` (drafter, from the 06 cold read; a required parameter makes the
  compiler find every caller):
  `answersResult(kinds, round, outcome, body, approvalPosted: boolean, answeredBy: AgentFormAnsweredBy): RoundResult`
  and `handedBackResult(kinds, round, outcome, body, approvalPosted: boolean, answeredBy: AgentFormAnsweredBy):
  RoundResult`, which passes it to `answersResult`. `notShownResult` passes `'user'`. `autoAnsweredPayload`
  (round-type.ts) passes `'user'`. The calls in `round.test.ts` pass `'user'`.
- `RoundResult` gains `answeredBy: AgentFormAnsweredBy`; `answersResult` sets it from its parameter, and
  `noRoundResult` sets `'user'`.
- `AnswersPayload` (`src/plugins/forms/contract.ts`) gains `answered_by?: 'reviewer'` after `note`, with the comment
  "Set only when the reviewing session answered through answer_round".
- `roundPayload` writes `answered_by: 'reviewer'` after `note` and before `earlier_heading`, only when
  `answeredBy` is `'reviewer'`; a user's answers carry no `answered_by` key, so today's payloads do not change. The
  `summary` and `next` stay as they are for `outcome: 'submitted'`.

### The answer copy (caller)

The presenter wrapper wraps `listener.finish` of each shown form whose `sessionId !== ownerSessionId`. After the inner
`finish` returns without throwing, and only for `end.kind === 'submitted'`, when `chat.profileOf(form.sessionId)` is
not null, it sends `chat.send(form.sessionId, { text: answerCopyText(…), images: [] })`, logging a rejection as
`answer copy not sent to <sessionId>: <errorText>`. `round` is `form.form` (the shown round), `body` is `end.body`.

`answerCopyText`:
`The user answered "<ownerTitle>"'s form "<heading>": <part>, <part>, ….` — one part per item of each answerable
kind, in kind then item order: `<noun> <n> → <pick>[ (notes)]`. `<pick>`: from `kind.result(item, entry)` of the read
body: status `not_applicable` → `n/a`; `untouched` → `unanswered`; `answered` → the result's `choice` when above 0,
else its `action` string. ` (notes)` when the result's `notes` is a non-empty string. With no answerable items the
text ends at the heading: `The user answered "<ownerTitle>"'s form "<heading>".`

### Tool wiring (caller; per-session route picked by the drafter)

- `contributeFormsTools` deps gain `review: (callerId: string, name: string, args: unknown) => Promise<ToolResult> | null`.
  Its `start(session)` returns a `ToolSession` whose `call` first asks `deps.review(session.id, name, args)` and
  returns that promise when not null; else it calls the form type's tool session as today. Why not `callFormTool`: it
  is the shared tool session of every form type (primer and audio picker included) and knows only a type's open and
  collect tools; the review tools are forms' own, read forms' kinds and need the caller's row id, which `start`
  already has.
- `start.ts`: `review: (callerId, name, args) => reviewTools.call(callerId, name, args)`. `createForms` returns the
  agents' service unwrapped as `agents` beside `forms`, for `createReviewTools`.
- `formsTools(kinds)` lists `ask_round`, `collect_last_round`, `pass_round`, `answer_round`, in that order.
- `options.offline` gains `pass_round` and `answer_round`, both `REVIEW_OFFLINE` in `tool-definitions.ts`:
  `{ result: textResult('The app is closed, so no form is held for review. The asking session sends its form again once the app opens.'), replay: false }`.

### Tool descriptions (pinned, drafter)

`pass_round`:

> Pass a form another session's agent asked, which the app holds for your review, to the user in this session. The
> app sends you a message naming each held form's round id, items and recommendations; name the round in round_id.
> In items, change a recommendation where you know better: kind and index (1-based within that kind) name the item;
> recommend sets the recommended choice of a question or a finding, rationale a question's rationale, and
> recommend_action a finding's recommended action (send recommend too when that action has choices). Items you leave
> out keep the asking agent's recommendation. note draws under the form's overview. The form shows in this session
> headed 'Form from <session>', and the user's answers go straight back to the asking agent's waiting call; you get a
> one-line copy. Only the session the round is held for may pass it.

`answer_round`:

> Answer a form held for your review yourself, while the user has turned on this session's Answers forms switch. In
> answers, send one entry per item you are sure of: kind and index (1-based within that kind) name the item, and
> entry is its answer as the form's saved body holds it — a question {choice, notes?}, a finding {choice, action,
> notes?} with choice 0 for an action picked alone, or {not_applicable: true}. An item with a choice that approves an
> action is the user's alone: leave it out. items and note change what the user sees, as in pass_round. When every
> question and finding has an answer, the asking agent's call returns your answers at once, marked
> answered_by: reviewer; otherwise the form shows to the user in this session with your answers filled in. With the
> switch off the call fails: pass the round with pass_round.

Field descriptions: `round_id` — `The round id from the review message.`; `items` — `Changed recommendations, one per item.`;
`note` — `A short note for the user, drawn under the form's overview. Inline markdown only.`; `answers` — `Your answers, one per item you are sure of.`;
`kind` — `The item's kind: questions are question, findings finding.`; `index` — `The item's 1-based number within its kind.`;
`entry` — `The item's answer as the form's saved body holds it.`; `recommend`, `rationale`, `recommend_action` — the
same text as `ask_round`'s field of that name. Both input schemas set `additionalProperties: false` on the call and
on each `items` and `answers` entry, but not on `entry`.

### Relay README (caller)

In `agent-plugin/scripts/relay/README.md`:

- Contents bullet one: `the server's six form tools` → `the server's eight form tools`.
- § The two tools, first sentence: `registers six form tools: the two tools for forms below, the` →
  `registers eight form tools: the two tools for forms below, the two review tools a reviewing session calls
  (pass_round and answer_round, below), the` (each tool name in backticks).
- After the `collect_last_round` bullet, add:
  - `**pass_round**` — takes `round_id`, optional `items` (per item `kind`, `index`, and a changed `recommend`,
    `rationale` or `recommend_action`) and optional `note`, and shows a form the app holds for the calling session's
    review in that session, headed `Form from <session>`. The asking session's waiting call returns the user's
    answers, and the reviewing session gets a one-line copy. The app holds a form for review when a plugin's
    presenter route sends a session's forms to a reviewing session whose process runs; it then sends the reviewing
    session a message naming the round and its items.
  - `**answer_round**` — takes `round_id`, `answers` (per item `kind`, `index` and `entry`, the answer as the saved
    body holds it) and the same optional `items` and `note`. It fails while the reviewing session's answers switch
    is off, and for an item with a choice that approves an action. When every question and finding is answered, the
    asking call returns the answers at once with `answered_by: "reviewer"`; otherwise the form shows with the
    answers filled in.
- § Outcomes, after the `earlier_heading` paragraph: `A result carrying answered_by ("reviewer") holds answers the
  reviewing session gave through answer_round, not the user's.` (names in backticks).
- The relay README holds no table of saved-form fields (checked at plan time), so the saved `answered_by` gets no
  row there. Task 10 does not edit this file.

### README, tool count and changelog (plan decision "Changelog and README per task", Ruling R3)

- `README.md` § MCP tools: add a row for `pass_round` and one for `answer_round` after the `collect_last_round`
  row, in the table's own format; each row's text is the first sentence of the tool's pinned description below.
- `scripts/readme-coverage.test.mts`: `TOOL_COUNT` changes from 36 to 38.
- `CHANGELOG.md`, under `## Unreleased` › `### Added` (the heading exists once wave 1 is committed), this line, verbatim:
  ``- A session's forms can go to another session for review first: that session's agent shows each one to the user with `pass_round`, or answers the items it is sure of with `answer_round` while the user allows it.``
  Task 10 does not repeat it.

## Behaviours

GIVEN no presenter route for the owner WHEN it asks a round THEN the round shows in the owner's popup, as today.
GIVEN a route with reviews and a running presenting session WHEN the owner asks a round THEN nothing shows, `forms.held` holds `{ roundId, presentIn }` under the owner, and the presenting session gets the hand-off by `sendIntoTurn`.
GIVEN `sendIntoTurn` resolves false WHEN a round is held THEN the same text goes by `send`.
GIVEN a route with reviews and a presenting session not running WHEN the owner asks THEN the round shows at once in the presenting session's popup, labelled `Form from <owner title>`, and no message is sent.
GIVEN a held round WHEN the presenting session's `running` turns false THEN the round shows in its popup and leaves `forms.held`.
GIVEN a held round WHEN the presenting session calls `pass_round` with a changed recommend THEN the popup shows the round with that recommend, and the user's submit returns to the owner's call and sends the presenting session the answer copy.
GIVEN a held round WHEN another session calls `pass_round` THEN it gets the "held for another session's review" error.
GIVEN the answers switch off WHEN `answer_round` is called THEN it gets the switch-off error.
GIVEN an item with an `approves` choice WHEN `answer_round` answers it THEN it gets the approves error.
GIVEN answers for every question and finding WHEN `answer_round` is called THEN the owner's call returns `submitted` with `answered_by: 'reviewer'`, and nothing shows.
GIVEN answers for some items WHEN `answer_round` is called THEN the round shows with those answers as its draft.
GIVEN a routed owner WHEN it opens a primer or an audio picker THEN it shows in the presenting session's popup at once.
GIVEN a held round whose hand-off reached the presenting session's turn WHEN that turn ends with the round still held THEN the round shows in the presenting session's popup and leaves `forms.held`.
GIVEN a held round handed off by `send` behind a running turn WHEN that earlier turn ends THEN the round stays held.
GIVEN a held round WHEN the route moves its hold to another running session THEN `forms.held` names the new session and the new session gets the hand-off.
GIVEN a route with `reviews: false` and a running presenting session WHEN the owner asks THEN the round shows at once.
GIVEN a round of notices only WHEN `answer_round` is called THEN it gets the nothing-to-answer error.
GIVEN an `answer_round` entry with `dont_ask: true` WHEN the round finishes THEN the owner's answers carry no `dont_ask`.
GIVEN a shown routed round WHEN the user cancels it THEN the presenting session gets no answer copy; GIVEN an unrouted round WHEN the user submits THEN no copy is sent.

## Tests

Fakes first, in `src/plugins/agent-form-fakes.test-support.ts`:

- `fakeChat(isHeadless = () => false, sends: FakeChatSends = {})`, where
  `interface FakeChatSends { sent?: { sessionId: string; text: string; into: boolean }[]; intoTurn?: boolean; profileOf?: (sessionId: string) => string | null }`.
  The fake gains `send` (records `into: false`, resolves) and `sendIntoTurn` (records `into: true`, resolves
  `sends.intoTurn ?? false`); `profileOf` is `sends.profileOf ?? (() => null)`. Existing callers stay as they are.
- Move `toolSessions()` from `src/plugins/forms/main/start.test.ts` here as
  `toolSessionsFake(routes: Map<string, PresenterRoute> = new Map())`, and add to its sessions exports:
  `presenterOf: (owner) => routes.get(owner) ?? null`, `onPresenterChanged` (keeps listeners; the fake returns
  `changed()` to call them), `titles: (id) => ({ user: null, agent: \`${id} title\`, firstMessage: null })`. Primer
  and audio picker tests use it too.

Tests (each names the break it catches):

- `presenterRouting_RouteOrNone_RoutesWithLabelAndHold` (`presenter-routing.test.ts`, `it.each`): no route → null;
  route, no `hold` dep → `{ presentIn: 'mgr', label: 'L worker', hold: false }`; `hold` dep returning true →
  `hold: true`. Breaks if a route's presentIn or label is dropped.
- `presenterRouting_OnChanged_HearsRoutesAndHoldAndStopsOnDispose`: one listener hears a routes change and a hold
  change, and neither after `dispose`.
- `handOffText_Round_WritesEachItem` (`review.test.ts`): a round of one question (choices `A`, `B`, recommend 2,
  rationale `B fits.`, approves choice 1 `push main`), one finding (`caused`, `important`, choices `Fix it`
  [fix_now], `Later` [follow_up], recommend 1, `fix_now`) and one notice (`Decided`), owner `Worker title`, row
  `row-w`, round `r-1`, heading `Pick`, overview `Two things.`, answers false, reviewNote `Read the review guide
  first.` → the exact text, every line of the § The hand-off text block; a second row with answers true ends on the
  `answer_round` clause; a third row with reviewNote `''` has no line between `Answers switch:` and `Next:`.
- `handOffText_LongValues_CutsThem` (`it.each`): a question choice of 81 code points → its first 79 code points and
  `…`; a choice of 80 → whole; a rationale of 201 → 199 and `…`; a choice of 80 emoji (each one code point, two UTF-16
  units) → whole. Breaks if a cut counts UTF-16 units or drops the `…`.
- `ownerTitle_` (`it.each`): titles `{ user: 'Mine', agent: 'A', firstMessage: null }` → `'Mine'`; titles all null,
  label `'gamma 2'` → `'gamma 2'`; titles null, label null → the id. Breaks if the fallback order changes.
- `handOffText_Over4000_PointsToTheSavedRound`: 60 questions with 80-character choices → the `Items:` line names
  `/home/user/.agents/wigley-forms/rounds/r-1.json` and no item line follows.
- `answerCopyText_Picks_WritesEachPart` (`it.each`): question answered 2 with notes → `question 1 → 2 (notes)`; not
  applicable → `n/a`; untouched → `unanswered`; finding header pick `follow_up` → `finding 1 → follow_up`; notices
  only → the text ending at the heading.
- `reviewedRound_Overrides_` (`round.test.ts`, `it.each`): question recommend 1 → 2 and rationale → item changed;
  finding `recommend_action: 'follow_up'` with `recommend: 2` → changed; finding `recommend_action: 'leave_it'` with
  no recommend on a finding whose leave_it has no choices → `recommend: null`; question `recommend: 5` of 2 choices →
  RoundError text `Question 1: 'Name' has 2 choices; recommend was 5. Use a number from 1 to 2.`; finding
  `rationale` → RoundError `unknown field(s) rationale`; notice `recommend` → RoundError; index 3 of 1 → the
  not-in-the-round text; kind `poll` → the no-item-kind text; note `See B.` → overview `Two things. **Review note:** See B.`.
- `fingerprintContent_ParsesBackToTheItem` (`round.test.ts`, `it.each` over the built-in kinds' fixtures, with and
  without a layout): `parse({ ...fingerprintContent(item), layout }, at)` equals `item`. Breaks if a kind's
  fingerprint stops being args-shaped, which `pass_round` relies on.
- `approvesAnyChoice_` (`round.test.ts`, `it.each`): question with approves → true; question without → false; finding
  → false; notice → false.
- `round-type.test.ts`, one `it.each` `the round type passes who answered into the payload: $case` — catches a
  lambda that drops the fifth parameter. Rows: `payload(round, 'submitted', body, false, 'reviewer')` → `answered_by:
  'reviewer'`; `handedBackPayload(…, 'reviewer')` → `answered_by: 'reviewer'` and `earlier_heading`; `payload(…,
  'user')` → no `answered_by` key.
- Two `PAYLOAD_ROWS` rows in `mcp-wording.test.ts`: `answered by the reviewer` — a submitted result with
  `answeredBy: 'reviewer'` → the payload with `answered_by: 'reviewer'` after `note`; `answered by the user` — the
  same result with `answeredBy: 'user'` → no `answered_by` key. Breaks if the reviewer's answers read as the user's,
  or if today's payloads change.
- `publishes the round tools as today` (`mcp-wording.test.ts`) — the golden file regenerates with the two tools;
  run the test with `-u` once and read the diff: only the two new tools are added.
- `formsTools_ListsTheFourToolsInOrder` (`tool-definitions.test.ts`): names `ask_round`, `collect_last_round`,
  `pass_round`, `answer_round`.
- `start_RoutesAReviewToolBeforeTheFormType` (`tool-contribution.test.ts`): a `review` that answers `pass_round`
  gets the call with the session id; a `review` that returns null lets `ask_round` reach the form session.
- In `start.test.ts`, a `describe('presenter route')` over `toolSessionsFake` and `fakeChat(…, sends)`, the chat
  slot written through `harness.state.publish(chatSessionSlot)` (as `src/plugins/chat/page/start.test.ts:187` does)
  with `row-mgr` running and `profileOf` returning `'p'` for `row-mgr`; worker `row-w`, route
  `{ presentIn: 'row-mgr', reviews: true, answers: false, reviewNote: 'Read the review guide first.' }`:
  - `heldRound_RunningPresenter_SendsHandOffAndShowsNothing`: no `formShown`; `forms.held` reads
    `[{ roundId, presentIn: 'row-mgr' }]` under `row-w`; `sent` holds one `into: true` and, with `intoTurn` false,
    one `into: false` with the same text.
  - `heldRound_PresenterStops_ShowsInPresenter`: write `running: false` → `formShown` with `sessionId: 'row-mgr'`,
    `ownerSessionId: 'row-w'`, `label: 'Form from row-w title'`; `forms.held` has no `row-w` key.
  - `passRound_` (`it.each`): caller `row-other` → the held-for-another text; unknown round → the not-held text;
    question index 2 of 1 → the not-in-the-round text; caller `row-mgr` with recommend 2 → `formShown` whose round's
    question has `recommend: 2`.
  - `passRound_UserSubmits_AnswersTheOwnerAndCopiesThePresenter`: after the pass, `harness.invoke('finish', formId,
    { kind: 'submitted', body })` → the worker's `ask_round` resolves `submitted`; `sent` ends on
    `{ sessionId: 'row-mgr', text: 'The user answered "row-w title"\'s form "Pick a name": question 1 → 2.', into: false }`.
  - `answerRound_` (`it.each`): `answers: false` → the switch-off text; with `answers: true`, an answer to a question
    with approves → the approves text; every item answered → the worker's call resolves `submitted` with
    `answered_by: 'reviewer'` and no `formShown`; one of two questions answered → `formShown` whose `draft` holds
    that answer.
  - `answerRound_Refuses` (`it.each`, `answers: true`; each row asserts the exact `errorResult` text and that the
    worker's call is still unsettled): an entry `{}` (untouched) → `Question 1: answers nothing: pick a choice, or
    set not_applicable true.` (`roundErrorText`'s item prefix); an answer to `kind: 'notice'` → `Notice 1: takes
    no answer.`; one item answered twice → the `is listed twice in answers.` text; kind `poll` → the `answers names no
    item kind "poll".` text; index 3 of 1 → the not-in-the-round text; `answers: 'all'` → the step 1 text; `items:
    [{ kind: 'question', index: 1.5 }]` → the step 1 text (add the same `items` as a `passRound_` row → `pass_round`'s
    step 1 text); a notices-only round with `answers: []` → `The round has nothing to answer: pass it with
    pass_round.`.
  - `answerRound_SomeAnswered_CountsWhatIsLeft`: two questions and one finding, one question answered →
    `Round <id> is shown to the user in this session with your 1 answers filled in; 2 items wait on the user.`
  - `answerRound_DropsDontAsk`: every item answered, the question's entry with `dont_ask: true, dont_ask_reason:
    'x'` → the worker's payload holds the answer with no `dont_ask` and no `dont_ask_reason`.
  - `answerCopy_` (`it.each`): routed round, user submits → one copy (as in `passRound_UserSubmits_…`); routed round,
    user cancels → `sent` gains nothing; unrouted round (no route for the owner), user submits → `sent` gains
    nothing. Breaks if the copy goes on a cancel or to every owner.
  - `holdDecision_` (`it.each`, `formShown` and `sent` after the ask): route `reviews: true`, `row-mgr` not running →
    `formShown` in `row-mgr`, `sent` empty; route `reviews: false`, `row-mgr` running → `formShown` in `row-mgr`,
    `sent` empty; route `reviews: true`, running, `profileOf` null → no `formShown`, `forms.held` holds the round,
    `sent` empty.
  - `heldRound_OwnerCancels_LeavesTheSlot`: a held round whose only `ask_round` call the host aborts → `forms.held`
    has no `row-w` key.
  - `heldRound_TurnEnds_` (`it.each`; Ruling C3): `intoTurn` true, then `turnFinished` of `row-mgr` → `formShown`
    in `row-mgr`, no `row-w` key in `forms.held`; `intoTurn` false (hand-off by `send`), `turnFinished` of
    `row-mgr` before any `turnStarted` → no `formShown`, the round still held; the same, then `turnStarted` and
    `turnFinished` of `row-mgr` → `formShown` in `row-mgr`. Emit the events with `harness.emit('chat.turnStarted',
    { sessionId })` and `harness.emit('chat.turnFinished', { sessionId, how: 'idle' })`, as
    `src/plugins/chatroom/main/start.test.ts` emits `sessions.ended`.
  - `heldRound_HoldMoves_TellsTheNewPresenter`: route `presentIn` changes from `row-mgr` to `row-mgr2` (both
    running, `profileOf` `'p'` for both) and the fake's `changed()` runs → `forms.held` reads `[{ roundId,
    presentIn: 'row-mgr2' }]` under `row-w`, and `sent` gains one hand-off to `row-mgr2`.
- `routedOwner_PrimerShowsInPresenter` (`primer/main/start.test.ts`) and `routedOwner_PickerShowsInPresenter`
  (`audio-picker/main/start.test.ts`), over `toolSessionsFake` with the route above: the open tool's form shows
  with `sessionId: 'row-mgr'` and `label: 'Primer from row-w title'` (`'Audio picker from row-w title'`), with
  `row-mgr` running. Breaks if either passes a hold or no routing.

## Self-test

Add group `presenter route` to `src/plugins/forms/main/selftest-script.ts`, after `second session`:

- `formsSelfTestScript`'s `sessions` widens to `Pick<SessionsMainExports, 'connect' | 'open' | 'addPresenterRoute'>`;
  `start.ts` already passes the whole export.
- In `open(run)`, beside the other connects: connect `selftest-<run>-routed` (project dir `routed`, `claude`) and
  `selftest-<run>-presenting` (project dir `presenting`, `claude`). Register
  `sessions.addPresenterRoute((owner) => owner === routed.session.id ? { presentIn: presenting.session.id, reviews: true, answers: false, reviewNote: '' } : null)`,
  and push `{ end: () => handle.dispose() }` onto `started`. Ask `secondRound(run)` in the routed session; add
  `showsOrRejects(presenting, routedAsk)` to `roundsShown` (`shown` keys by the presenting session after 03), and
  `routedAsk.catch(() => undefined)`. Relay sessions are not chat rows, so `running` is false and the round shows at
  once, labelled `Form from routed`: a connected row's titles are all null, so the owner title is the row label,
  and `labelOf` (`src/plugins/sessions/main/session-list.ts`) gives the first row of a group its group name alone,
  as the existing rows read `selftest` and `selftest 2`.
- The routed round shows during `open(run)`, before any step, so its log line goes in `open`'s returned `alsoShown`
  (`SelfTestScript.open` in `src/contracts/plugin.ts`: a line the opening causes never reaches a step's
  `alsoExpect`): `alsoShown: [/^\[forms\] form shown: Form from routed$/]`. Run the group once at implementation
  (`npm run selftest -- --plugin forms`). If the group name differs from `routed`, write the logged label into
  this pattern and the step texts below.
- Steps:
  1. `stepToSessionRow('<A-S-o>', '[sessions] activated presenting', STEP_TO_ROW_PRESSES_MAX)`.
  2. `{ keys: [' ', 'b', 'p'], expect: '[sessions] hid Form popup in presenting' }`.
  3. `{ keys: [' ', 'b', 'p'], expect: '[sessions] opened Form popup in presenting' }`.
  4. `stepToSessionRow('<A-S-i>', '[sessions] activated selftest', STEP_TO_ROW_PRESSES_MAX)`.
- `why`: `A round from a session with a presenter route shows in the presenting session's popup, labelled with the asking session, and not in its own.`
- The two new rows sit among the existing rows: check every `stepToSessionRow` still reaches its row within
  `STEP_TO_ROW_PRESSES_MAX` (13), and raise it if not.

## Proof

Commit 4ad2c6db · proof: diff read: pass_round/answer_round in formsTools, HeldRound + formsHeldSlot in forms/contract.ts, presenterRouting in shared/agent-forms; wave 2 typecheck clean; worker ran the 10 touched test files (392 pass) · concerns: self-test row counts unverified; pass_round recommend_action on a question refuses naming missing recommend; heldRound_HoldMoves expects the hand-off twice where the spec says one; worker fixed answersResult answeredBy args and describe-time finding parses after a compile failure
