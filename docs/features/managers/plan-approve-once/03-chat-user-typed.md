# 03 — Chat keeps the user's typed messages

Status: not started
Type: Task
Rung: deep · adds a field to chat's saved rows file and the `userTyped` export that 04 consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/main/start.ts` · modify
           `src/plugins/chat/main/open-sessions.ts` · modify `src/plugins/chat/main/chat-sessions.ts` · test
           `src/plugins/chat/main/open-sessions.test.ts` · test `src/plugins/chat/main/chat-sessions.test.ts`
Consumes:  none
Produces:  `userTyped(sessionId: string): readonly string[];` on `ChatMainExports` in `src/plugins/chat/contract.ts`
           `export const USER_TYPED_LIMIT = 50;` in `src/plugins/chat/main/chat-sessions.ts`
Decisions: record only the page's sends (design review: a `byUser` flag also marks the app's own wake lines, which
           carry agent-written form headings, so it cannot prove the user typed a text) · keep the newest 50 per row,
           saved with the row, so an app restart between the user's yes and the manager's forward keeps the yes ·
           record the text only, without images.

## The change

1. `src/plugins/chat/main/chat-sessions.ts`:
   - Add `USER_TYPED_LIMIT = 50` near the other module constants.
   - Give the held session a `typed: string[]` list, oldest first, beside `instructions`. A new row starts with `[]`.
   - Add a method that records one typed text for a row: it appends the text, drops the oldest past
     `USER_TYPED_LIMIT`, and saves the rows the way a change to `instructions` saves them. A text that is empty after
     `trim()` is not recorded. A row chat does not hold records nothing.
   - Add `userTyped(sessionId)`: the row's list, oldest first; `[]` for a row chat does not hold.
   - The saved row (the function that builds `SavedSession`, which writes `instructions: [...session.instructions]`)
     writes `typed: [...session.typed]`. A restored row takes its saved list back.
   - A `/clear` keeps the list: the user's words stay the user's words.
2. `src/plugins/chat/main/open-sessions.ts`: add `typed: string[]` to the saved session type with a comment: the
   messages the user typed into the row's composer, oldest first, at most `USER_TYPED_LIMIT`. The reader takes
   `stored.typed` when it is an array of strings, else `[]`, so a file written before the field reads `[]`.
3. `src/plugins/chat/main/start.ts`: the page channel handlers `send` and `sendAllNow` (with a non-null message)
   record `message.text` for the row before they call `chat.send` or `chat.sendAllNow`. They are the only callers:
   the page sends the user's own words through them (the comment `The page sends the user's own words` sits above
   `send`). Skip a session `ignoredInPreview` skips. Expose `userTyped` in chat's main exports.
4. `src/plugins/chat/contract.ts`: add `userTyped` to `ChatMainExports` with the comment: the messages the user typed
   into the row's composer, oldest first, the newest `USER_TYPED_LIMIT` kept and saved with the row, a `/clear`
   included; `[]` for a row chat does not hold. Messages other plugins send, `byUser` ones included, are not in it.

## Behaviour

GIVEN a row where the user typed 51 messages
WHEN `userTyped` runs
THEN it returns the newest 50, oldest first.

GIVEN a row where a plugin sent a `byUser` message by `chat.send`
WHEN `userTyped` runs
THEN that text is not in the list.

## Tests

- `src/plugins/chat/main/open-sessions.test.ts`: a row to the existing read table: a file with `typed: ['yes']`
  reads `['yes']`; a file without `typed` reads `[]`; a file with `typed: [1]` reads `[]`.
- `src/plugins/chat/main/chat-sessions.test.ts`: one test `userTyped_KeepsTheNewestTypedTexts` with cases: 51 texts
  keep the newest 50; a blank text is skipped; a plugin's `byUser` send is not recorded; the list survives a save
  and restore of the row. Drive it through the same entry points the existing `instructions` save rows use.

Done when: `npm run typecheck` passes; the test gate runs both test files.
Commit:    one commit for the group.

## Proof

