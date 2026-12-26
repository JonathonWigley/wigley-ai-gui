# 02 — The pauses plugin

Status: done
Rung: deep · session lifecycle events, async sleep readings and two outlets share one record
Wave: 2 · Depends on: 01, 03 (both list `README.md`)
Plan: [plan.md](plan.md)

Files:     create `src/plugins/pauses/manifest.ts` · create `src/plugins/pauses/contract.ts` · create `src/plugins/pauses/main/start.ts` · create `src/plugins/pauses/main/pause-book.ts` · create `src/plugins/pauses/main/running-agents.ts` · create `src/plugins/pauses/main/sleep-watch.ts` · create `src/plugins/pauses/main/pause-text.ts` · test `src/plugins/pauses/main/start.test.ts` · test `src/plugins/pauses/main/pause-text.test.ts` · modify `src/plugins/manifests.ts` · modify `src/plugins/main.ts` · modify `README.md` · modify `CHANGELOG.md` · modify `AGENTS.md`
Trees:     wigley-ai-gui@main
Consumes:  `asleepMs(): Promise<number | null>` ← 01 · `{ type: 'requestsFailing'; at: number; cause: 'network' | 'provider' }` and `{ type: 'requestsRecovered'; at: number }` ← 01 · `addSendPrefix`, `toolCaller`, `chatSessionSlot`, `ChatMainEvents` in `src/plugins/chat/contract.ts` · `addHookHandler` in `src/plugins/sessions/contract.ts` · `appNoteBlock` in `src/shared/app-note.ts` · `formatDuration` in `src/shared/format-duration.ts` · `resetTimeText` in `src/shared/clock-text.ts`
Produces:  `PausesMainExports`, `PausesMainEvents`, `pausesMainKey` and `PAUSES_HOOK_TOOL_ENDED = 'pauses.toolEnded'` in `src/plugins/pauses/contract.ts`, as below

```ts
export interface PauseStart {
  sessionId: string; // the row's id
  reason: string; // an open set: a new source names its own
  why: string; // the words after "Paused 5m 02s: ", with no full stop
  at: number; // epoch ms
  holdsUp: 'main' | 'running'; // the main agent, or every agent running in the session
  resetsAt?: number;
}
export interface OpenPause {
  end(at: number): void; // a second call does nothing
}
export interface EndedPause {
  sessionId: string;
  reason: string;
  why: string;
  startedAt: number;
  endedAt: number;
  pausedMs: number;
  resetsAt: number | null;
  agentIds: readonly string[];
}
export interface PausesMainExports {
  begin(pause: PauseStart): OpenPause;
}
export interface PausesMainEvents extends EventShape {
  ended: EndedPause;
}
```

Decisions:
- `docs/features/pauses/design.md` holds the reasons table, who is told and what is measured. Follow it.
- The hook request is `{ "toolUseId": str, "tool": str }` and the reply `{ "text"?: str }`. The handler checks for sleep and waits for a
  reading under way before it answers. It finds the agent by the call's `toolStarted`, else by `chat.toolCaller`.
- An agent is running from `turnStarted` to `turnEnded` (main) or `agentSpawned` to `agentFinished`. The main agent also
  counts as running while any subagent or background task of its session runs. `chat.processEnded` ends them all.
- Sleep is read when an agent event or the 5 s tick finds more than 10 s since the last look, before that event is
  applied. The held-up agents and open tool calls are taken at that moment, and the time slept is given to each once
  `asleepMs` answers: its growth since the last reading, at most the gap. Growth of 0 is no pause. A null or failed
  reading counts the gap. The tick runs only while an agent runs.
- A tool call's own sleep is kept on the call: ran = now − `toolStarted.at` − its sleep. That sentence is added only when
  its sleep is above 0 and a line is told: `This command ran for 1s.` for `Bash`, `This call ran for 1s.` for any other.
- Sleep given to an agent is taken off every open pause that holds the same agent up.
- A block starts at its `turnBlocked` event's `at`, and ends when `blocked` in `chat.session` goes null. A new block
  replaces an open one, and closes an open `network` or `provider` pause at its `at`. `stopped` starts on `chat.turnInterrupted`, or when `userStopped` turns true with none open, and
  closes an open `network` or `provider` pause.
- Asking chat's send prefix, and `turnStarted`, both mean the main agent resumes: each ends an open `stopped`, and a
  `network` or `provider` pause its turn gave up on.
- The prefix takes what it tells; `returned` gives it back. It is `appNoteBlock('pauses', <lines>)`.
- `chat.sessionClosed` and `chat.sessionCleared` drop the row's pauses, open ones included. An ended subagent's owed
  pauses go with it.
- Lines, one per reason in the order they began, each summed over its pauses, under 60 s left owed:
  - `sleep`: `the Mac was asleep` on macOS, else `the computer was asleep`
  - `limit`: `a limit was reached ("<the first line of the block's message>")`, and with a reset time
    `, which resets at <resetTimeText>`
  - `signIn`: `the sign-in had expired`
  - `contextFull`: `the context window was full`
  - `stopped`: `the user stopped you`
  - `network`: `the network was out, so requests could not be sent`
  - `provider`: `the model's provider was refusing requests`
- The manifest's `demoSkip`: `It has no view of its own: a pause shows as a note to the agent.` It depends on `chat` and
  `sessions`.
- `README.md` gets the plugin's row, `CHANGELOG.md` an `Added` line under Unreleased, and `AGENTS.md`'s list of hook
  handlers `pauses.toolEnded`.

## Checks

- C1: a Bash call slept through for 925 s of 926 answers `Paused 15m 25s: the Mac was asleep. This command ran for 1s.`, and the same agent's next call answers nothing · shown by: a case in `start.test.ts` through the hook handler
  Proof: start.test.ts: tells the call that was slept through, with how long it ran, and once
  Review: proven · start.test.ts goes through the hook handler, pins the whole sentence and an empty second call; passes · reviewer
  Review: proven · at c8ea1b9b8 the same case passes, and three more pin the sentence against the harness's duration_ms with the sleep in it, out of it, and a call that waited · reviewer, round 2
- C2: with a main agent and a subagent running, each is told of the sleep on its own next call, and an idle session is told nothing · shown by: cases in `start.test.ts`
  Proof: start.test.ts: tells each running agent on its own next call, and an idle session nothing
  Review: proven · start.test.ts tells helper and main each on its own call; its idle row was never known to the plugin, so the idle half rests on running-agents.ts:126-137, which gives a row with nothing running no agents · reviewer
  Review: proven · at c8ea1b9b8 the idle row has a turn that started and ended before the sleep and is told nothing · reviewer, round 2
- C3: many short sleeps in one call add up to one line, and under a minute says nothing · shown by: cases in `start.test.ts`
  Proof: start.test.ts: adds short sleeps up, and says nothing of a sum under a minute
  Review: proven · start.test.ts: 25 s and 30 s tell nothing, 20 s more tells one line of 1m 15s · reviewer
- C4: a gap in which the machine did not sleep is no pause · shown by: a case with an unchanged `asleepMs`
  Proof: start.test.ts: counts only the sleep in a gap, row 'none of it asleep'
  Review: proven · start.test.ts: a 925 s gap with asleepMs unchanged tells nothing, and 600 s of growth tells 10m · reviewer
  Review: proven · at c8ea1b9b8 the unchanged asleepMs case passes with readSlept, which caps each gap at what the reading grew · reviewer, round 2
- C5: a limit, an expired sign-in and a user's stop each lead the next turn with their line, once, and a returned prefix is told again · shown by: cases in `start.test.ts`
  Proof: start.test.ts: leads the next turn, once, four rows, each given back and told again
  Review: proven · start.test.ts: four rows each lead the prefix once and again after returned; chat-sessions.ts emits the event before it sets blocked, as the test does · reviewer
  Review: proven · at c8ea1b9b8 five rows pass, a full context added; prefix ends block and stopped at once, start.ts:348-350 · reviewer, round 2
- C6: a network pause with sleep inside gives two lines whose times do not overlap · shown by: a case in `start.test.ts`
  Proof: start.test.ts: takes the sleep inside a network pause off it; takes off a sleep still being read when the network comes back
  Review: proven · start.test.ts: 925 s of sleep in a 1025 s network pause gives 15m 25s and 1m 40s; also with the reading still under way · reviewer
  Review: proven · at c8ea1b9b8 both network and sleep cases pass; a network pause still ends at the turn's start itself, so no later sleep reaches it · reviewer, round 2
  Review: proven · at f17298d9a the pause keeps each sleep and takes off those that began before its end; both network and sleep cases still pass · reviewer, round 3
- C7: a reason no built-in names is told after one `begin` and `end`, and `pauses.ended` carries it · shown by: a case that calls the exports
  Proof: start.test.ts: tells a reason another plugin names, and emits it
  Review: proven · start.test.ts: another plugin's begin and end emit the whole ended event once and are told on the next call · reviewer
  Review: proven · at f17298d9a pausedMs is worked out per agent and the whole ended event still matches in the test · reviewer, round 3
- C8: closing or clearing a row drops its pauses, and stopping the plugin leaves no timer or listener · shown by: cases over the harness's `counts()`
  Proof: start.test.ts: drops the pauses of the row (closed, cleared); leaves no timer, listener or outlet once stopped
  Review: proven · start.test.ts: closed and cleared each leave the prefix null with one pause open and one owed; counts() equals noCounts after a stop · reviewer
  Review: proven · at c8ea1b9b8 the closed, cleared and stopped cases pass; a row that rests also leaves no timer · reviewer, round 2
