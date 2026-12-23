# 06 — The waits plugin: watch, stop, tell

Status: done
Type: Task
Rung: deep · joins async probes, timers and the session lifecycle, where a late answer could stop the wrong task
Wave: 4 · Depends on: 02, 04, 05
Plan: [plan.md](plan.md)

Files:     create `src/plugins/waits/manifest.ts` · create `src/plugins/waits/main/stuck-watch.ts` · create `src/plugins/waits/main/start.ts` · test `src/plugins/waits/main/stuck-watch.test.ts` · test `src/plugins/waits/main/start.test.ts` · modify `src/plugins/manifests.ts` · modify `src/plugins/main.ts` · modify `README.md` · modify `CHANGELOG.md`
Trees:     wigley-ai-gui@stuck-commands
Consumes:  the `background-command` kind and its data ← 02 · `readingOf`, `withReading`, `isCandidate`, `treeOf`, `stuckCauseOf`, `stoppedMessage` ← 04 · `ChatMainExports.stopTask`, `ChatMainExports.findTask` ← 05 · `mailboxMainKey` in `src/plugins/mailbox/contract.ts` · `services.systemStats`, `services.processInspector`, `services.files.modified`, `services.timers`
Produces:  `export const waitsManifest` in `src/plugins/waits/manifest.ts` · `export const waitsMainPart` in `src/plugins/waits/main/start.ts`
Decisions:
- Manifest: id `waits`, label `Background waits`, description "Stops a command that can never finish and tells its session why.", `dependsOn: { main: ['chat', 'mailbox'], page: [] }`, no command, setting, scope or page part, as `checks` has none. `demoSkip`: "It has no view of its own: a stop shows as a message in the chat."
- With `services.processInspector` null the part listens to nothing.
- **Tasks.** `chat.agentEvent` feeds them, replayed events included, so a task that outlived an app restart is watched again. `taskStarted` adds, `taskBackgrounded` sets `isBackground`, `taskFinished` removes. `agentSpawned` keeps each subagent's name. `sessionEnded`, and `chat.processStarted`, `chat.processEnded`, `chat.sessionClosed` and `chat.sessionCleared`, drop every task and name of the row.
- **Sampling.** One timer for all sessions, 15000 ms after the last pass ended. It is set only while a task is held, and cleared with the last one. One pass runs at a time. One `systemStats.sample()` serves every task of the pass. A sample that rejects is logged once until one succeeds; the pass ends, and every spell starts over.
- **Finding.** A task is looked up with `chat.findTask` until it is found, at most 3 passes. After three nulls it is never looked up again. A rejection counts as a null.
- **Reading.** The output time is `files.modified(outputPath)`, null when that rejects. An empty tree starts the spell over.
- **Testing.** A candidate is marked tested before its probe starts. Probes of two tasks run one after another.
- **Stopping.** After a cause, take one more sample and one more output time. Stop only when the task is still held, is the same record, and its new reading equals the spell's. Then call `chat.stopTask`. False sends nothing.
- **Telling.** On the task's `taskFinished` with `failed`, send the message. With `done`, send nothing. With no end within 10000 ms, log it and send nothing.
- The send copies the shape of `mailbox.send` in `src/plugins/builds/main/start.ts`: `from: { app: 'waits' }`, `kind: 'background-command'`, `important: false`, key `waits:stopped:<hostSessionId>:<taskId>`, data `{ kind, what: 'stopped', taskId, agentId }`. A refused or failed send is logged.
- Every stop logs one line: the session, the task id, the cause's program and how. Every candidate the test cleared logs one line with the task id. The live check and the first week's count read them.
- The part's stop clears both timers. A probe that ends after it does nothing.
- `README.md` gets a `waits` row in the plugin table. `CHANGELOG.md` gets one line under `## Unreleased` › `### Added`: "The app stops a command that can never finish, such as one waiting for input nothing will send, within about a minute, and tells the session why."
GIVEN a task that ends while its probe runs WHEN the cause arrives THEN chat gets no `stopTask`
GIVEN a new process of the row that reuses the task id while the probe runs WHEN the cause arrives THEN chat gets no `stopTask`
GIVEN a task whose reading changed between the probe and the last sample WHEN the cause arrives THEN chat gets no `stopTask`
Tests:     `stuck-watch.test.ts`, over fake timers, a scripted process list, a scripted inspector and a recording chat: a stuck background task is stopped on its fourth equal reading and told once on its end; the three cases above; a task never matched is looked up three times and never sampled further; a healthy candidate is probed once per spell; no timer is set with no task; a rejected sample starts the spell over; an end `done` sends nothing; no end within 10 s sends nothing; each lifecycle event drops the row's tasks. `start.test.ts`, one case through the part harness: a replayed `taskStarted` leads to one mailbox send with the right row, kind, data and key.
Done when: compiles; the tests above are written; `scripts/readme-coverage.test.mts` and `scripts/check-layers.mts` cover the new folder
Commit:    one commit for the group

## Proof

Commit 47b6158b5 · proof: diff read, npm run typecheck passed · concerns: a stop pending when the app quits is never told; the last sample must match CPU times read before the probe, so a sample that charges CPU to its target would stop nothing (live check confirms)
