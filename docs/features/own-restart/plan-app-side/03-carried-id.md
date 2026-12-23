# 03 — A carried conversation id in sessions

Status: done
Type: Task
Rung: hard · adds the past ids, the carried event and `addStopPass` that 07, 08, 09, 11, 12 and 15 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/sessions/contract.ts` · `src/plugins/sessions/main/session-list.ts` · `src/plugins/sessions/main/start.ts` · `src/plugins/sessions/main/consumer-view.ts` · `src/plugins/sessions/main/relay/hook-routes.ts`
- test `src/plugins/sessions/main/session-list.test.ts` · `src/plugins/sessions/main/start.test.ts` · `src/plugins/sessions/main/consumer-view.test.ts` · `src/plugins/sessions/main/relay/hook-routes.test.ts`
- test `agent-plugin/scripts/relay/tests/test_hook_client.py` · `agent-plugin/scripts/checklist/tests/test_hook.py`

Trees: wigley-ai-gui@main

Consumes: nothing

Produces, in `src/plugins/sessions/contract.ts`:

```ts
SessionInfo.pastSessionIds?: readonly string[]                         // oldest first; absent reads as []
OwnedSession.setHostSessionId(hostSessionId: string, options?: { carried?: true }): void
export interface HostSessionChangedEvent extends AgentSession { carried?: true }
SessionsMainEvents.hostSessionChanged: HostSessionChangedEvent
SessionsMainExports.addStopPass(isPassed: (rowId: string) => boolean): Disposable
```

In `hook-routes.ts`:
`createHookRoutes(sessionOf, log, isStopPassed: (rowId: string) => boolean): HookRoutes`. The third parameter is required.

The `//` notes above are for the reader; the new contract lines carry no comment.

## Decisions

**The past list.** `setHostSessionId` in `session-list.ts` now sets the id, retires the old one, writes the row and emits. It
also sets `info.pastSessionIds`:

| Call | The list after |
|---|---|
| the id is the one held | untouched, an absent list stays absent |
| a new id, `carried` | the list without the new id, then the old id at the end when it is not null |
| a new id, not carried (`/clear`, or any other move) | `[]` |

- Each change puts a new array on `info`; the old array is never changed in place. `info` stays the one shared object.
- The table gives the undo by itself: A, carried to X, then carried back to A, leaves `[X]`. A later carry to B leaves
  `[X, A]`.
- A throw on an id another session holds comes before any change, as today: the id, the list, the retired ids and the row
  stay.
- `ownedHandle` passes the options on. After `keep` or the session's end the call still does nothing.

**The event.** A call with `carried` emits `{ ...entry.session, carried: true }`. Any other call emits `entry.session` itself,
as today. Either goes out after the list is set and the row is written, so a listener reads the new list from
`event.info.pastSessionIds`. Today's listeners (chat, board, docs, workflow) take the wider type with no edit.

**An owner that hands in a list.** `open(info)` takes past ids as `info.pastSessionIds`; it gets no new option.
- A new entry keeps the list as it came in `info`.
- `addEntry` starts `retiredHostIds` from that list in place of an empty set. The set lives in memory only, so without this an old
  relay's late hello after an app start would open a phantom session.
- `adopt` of a kept entry applies a list `info` holds; an absent one leaves the kept list. When the adoption also moves the
  host id, the given list wins over the table and is on `info` before the event goes out. The ids in it join the retired set.
  `open` must hand `info.pastSessionIds` to `adopt`, which today gets only the host id.
- A retired id is no bar to an owned session that holds it as its present id: `connect` looks for that session first, as today.

**The join** on a carried change is today's: a non-null old id is retired and `joinedBy` goes to null, so the old relay's calls
are refused. A set-back takes the old id out of the retired set and retires the unused one. No use of `holdConnects`: the
Claude adapter reports a new id before it looks up and spawns the program, so no hello comes before the id is set.

**`addStopPass`.** A predicate says that a row's Stop hooks pass without a word.
- `start.ts` keeps a `Set` of registration objects, as `addToolPreload` does, so one function added twice is two
  registrations and a second `dispose` does nothing.
- `start.ts` gives `createHookRoutes` one `isStopPassed(rowId)`: true when any registration answers true. A predicate that
  throws is logged as `stop pass failed: <text>`, counts as false, and the others are still asked.
- `answer` in `hook-routes.ts` checks it after the handler and the session are found and before the handler runs, and only when
  `modeOf(request) === 'stop'`. It then answers `{ ok: true, reply: {} }` and the handler never runs, so nothing is recorded.
  The filter is the mode and not the hook's name: the same names also serve `edit`, `compact` and `denied`.
- An unknown name and an unknown session answer `ok: false` as today, pass or no pass.
- `consumer-view.ts` files the registration under the consumer: `consumer.track(exports.addStopPass(isPassed))`.
- `SessionList` in `session-list.ts` leaves `addStopPass` out through its `Omit`, beside `addToolPreload`.
- All seven Stop scripts read `{}` as "allow the stop": five through `hook_client.run_stop_hook`, approval-stop and checklist
  through their own `decide`. No script changes. `approval-stop/tests/test_hook.py` already has the `{}` row; the other two
  tables get one.

**Comments.** The comment above `OwnedSession` and the one above `SessionsMainEvents` say what the method and the event do. Edit
a sentence only where this task makes it untrue, and add none.

## Behaviour

GIVEN a row on conversation A WHEN its owner sets B with `carried` THEN `info.pastSessionIds` is `[A]`, and the event holds
`carried: true` and that list

GIVEN a row on B with past ids `[A]` WHEN its owner sets C without `carried` THEN the list is `[]` and the event has no
`carried` key

GIVEN an app start WHEN a row opens on B with past ids `[A]` and a relay says hello with A THEN the hello is refused as retired
and no session is added

GIVEN a stop pass that answers true for a row WHEN one of that row's hooks asks with mode `stop` THEN the reply is `{}` and the
handler was not called; WHEN it asks with mode `edit` THEN the handler answers

## Tests

`session-list.test.ts`
- `setHostSessionId_PastIds_FollowTheTable`: rows for first id carried, first id not carried, carried once, carried twice, set
  back (`[X]`), carried again after a set-back (`[X, A]`), same id carried (the list as it was), plain change with a list
  (`[]`). Each asserts the list and whether the emitted payload holds `carried`
- `setHostSessionId_Carried_ListenerReadsTheNewList`: a snapshot of `info` taken inside `emit` holds the new id and list
- `setHostSessionId_CarriedBack_OldRelayIdJoinsAndUnusedIsRefused`
- `open_PastIds_LateHelloOfAnOldIdIsRefused`: also asserts that the row count stays 1
- `open_KeptRowPastIds_GivenListWins`: rows for a list with the same host id, a list with a new host id, no list
- extend `setHostSessionId_IdHeldElsewhere_ThrowsAndChangesNothing` with a carried call, and assert the list is unchanged

`hook-routes.test.ts`: its two `createHookRoutes` calls pass the new predicate. `answer_Outcomes` gains the columns `mode` and
`isPassed`, with rows for:
- passed and mode `stop`: `{ ok: true, reply: {} }`, nothing received
- passed and mode `edit`: the handler answers
- not passed and mode `stop`: the handler answers
- passed, mode `stop`, unknown session: today's `ok: false`

`start.test.ts`
- `addStopPass_Registrations_AnyTruePassesUntilDisposed`: over the socket with a hook hello, as `addToolPreload_…` does with a
  relay hello. Two registrations of one function, the first disposed (still passes), both disposed (the handler answers)
- `addStopPass_OneThrows_LoggedAndTheNextIsAsked`

`consumer-view.test.ts`
- `addStopPass_ConsumerStops_RegistrationIsDisposed`

Python
- `test_stop_output_for_the_app_reply`: a row `("empty reply", STOP_INPUT, {"ok": True, "reply": {}}, "")`
- `test_decide` in the checklist's test: a row for mode `stop` whose app reply is `{}`, expecting `None`

Done when:
- `npm run typecheck` passes
- `npm test -- src/plugins/sessions/main/session-list.test.ts src/plugins/sessions/main/start.test.ts src/plugins/sessions/main/consumer-view.test.ts src/plugins/sessions/main/relay/hook-routes.test.ts` passes
- `python3 -m unittest discover -s agent-plugin/scripts/relay/tests` and the same for `agent-plugin/scripts/checklist/tests` pass
- `npm run lint` passes, except its changelog line

Commit: one commit for the group

## Proof

Commit f99db9596 · proof: typecheck clean; 1089 tests of src/plugins/sessions pass; relay (121, 3 skipped) and checklist (7) Python tests pass · concerns: AGENTS.md describes addToolPreload and has no line on addStopPass; one comment line above OwnedSession in contract.ts runs past its neighbours; no test covers a kept row adopted under a new host id with no list given
