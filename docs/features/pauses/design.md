# Pauses

**Contents**

- **Goal** — what an agent learns about a pause.
- **The pause event** — what one pause holds, and how a source adds a reason.
- **Reasons built in** — each reason, when it starts and ends, and who it holds up.
- **Telling the agent** — where the words go, and what they say.
- **Measuring sleep** — how the app knows the Mac slept.
- **Limits** — what is not told.

## Goal

An agent whose work was held up knows that it was, for how long and why, so it never hunts for a hang that was a pause.
The `pauses` plugin holds one record for every reason. It keeps no Mac awake and moves no timer.

## The pause event

A source calls `begin` with the session, a reason id, the words for why, the start time and which agents it holds up,
and calls `end` on what comes back. That is all a new reason needs: ids are an open set, and no list names them. Each
pause that ends is also the event `pauses.ended`, for any plugin to hear (`src/plugins/pauses/contract.ts`).

`pausedMs` leaves out sleep that came while the agent was running, which is told as sleep. A pause with no agent
running keeps the sleep inside it, and two other reasons that overlap are each told in full.

## Reasons built in

| Reason | Starts | Ends | Holds up |
|---|---|---|---|
| `sleep` | the machine went to sleep | it woke | every agent running in any session |
| `limit` | a turn refused for a usage or spend limit | the block ends, or the main agent works again | the main agent |
| `signIn` | a turn refused for an expired sign-in | as `limit` | the main agent |
| `contextFull` | a turn refused for a full context window | as `limit` | the main agent |
| `stopped` | the user stopped the turn or the session | the next turn the main agent works in starts | the main agent |
| `network` | the harness could not reach its provider | any agent of the session gets a reply, or the next turn starts | every agent running in the session |
| `provider` | the provider answered with an error the harness retries | as `network` | every agent running in the session |

A slash command the harness runs by itself, such as `/compact`, is no turn the main agent works in.

A `limit` carries its reset time in `resetsAt`, and the plugin does nothing at that time.

## Telling the agent

- **On the next tool result.** The `auri` plugin's hook asks the app after every tool call of the main agent or a
  subagent, and adds the words to that call's result. When the machine slept during the call, they end with how long
  the call really ran, unless the call also waited, on a permission card or behind another call.
- **At the start of the next turn.** The main agent's next turn starts with the pauses it was not told of, as an app
  note.

Each agent is told of each pause once. Pauses with one reason add up to one line, and a line under a minute waits until
more adds up. The words are the fact and the reason, with no advice:

`Paused 15m 25s: the Mac was asleep. This command ran for 1s.`

## Measuring sleep

A closed Mac wakes for moments many times an hour, so a pause adds up many sleeps. While an agent runs, the app checks
every 5 seconds, and before it reads any agent event, whether more time passed than the check allows. A gap that long is
sleep once `systemStats.asleepMs()`, the machine's total time asleep, has grown; the growth is the time slept. An OS
with no such reading counts the gap itself.

## Limits

- A pause is held in memory: one not told before the app or the plugin restarts is lost, and sleep in a turn already
  running then is not told.
- A subagent that makes no further tool call after a pause is not told.
- A session the app did not start is told nothing.
- A pause that ended while the app was closed is not told, nor how long a call from before then really ran.
