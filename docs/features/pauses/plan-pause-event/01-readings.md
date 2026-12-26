# 01 — Readings: time asleep and failed requests

Status: done
Rung: hard · adds `SystemStats.asleepMs` and two agent events that 02 uses
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/contracts/system-stats.ts` · modify `src/main/system-stats/mac-system-stats.ts` · modify `src/main/system-stats/windows-system-stats.ts` · modify `src/main/system-stats/unavailable-system-stats.ts` · modify `src/shared/fake-system-stats.ts` · modify `src/contracts/agent.ts` · modify `src/plugins/claude-code/main/stream-decoder.ts` · modify `docs/features/agent-tower/design.md` · modify `docs/features/agent-chat/claude-stream.md` · test `src/main/system-stats/mac-system-stats.test.ts` · test `src/plugins/claude-code/main/stream-decoder.test.ts`
Trees:     wigley-ai-gui@main
Consumes:  none
Produces:  `asleepMs(): Promise<number | null>` in `src/contracts/system-stats.ts` · `{ type: 'requestsFailing'; at: number; cause: 'network' | 'provider' }` and `{ type: 'requestsRecovered'; at: number }`, two `AgentEvent` members in `src/contracts/agent.ts`
Decisions:
- `asleepMs` is the machine's total time asleep since it started, in ms; null when the OS gives none. It rejects when a
  command that should give it fails.
- macOS runs `python3 -c` with the two clocks of `plan.md` § Preconditions. Windows, the unavailable adapter and the fake
  resolve null.
- The first `api_retry` line after a reply, or after a turn's start, sends `requestsFailing`: `network` when
  `error_status` is null or missing, else `provider`. Further ones send nothing.
- The next `stream_event` line, or `assistant` line that is neither from `SYNTHETIC_MODEL` nor marked
  `is_api_error_message`, sends `requestsRecovered` ahead of that line's own events. Claude prints such a made-up reply
  when it gives up, just before the error `result`. A turn's end or a turn's start ends the failing state and sends
  nothing.
- The raw entry the chat draws for `api_retry` stays as it is.
- An exhaustive `switch` over `AgentEvent` elsewhere gets the two cases as no-ops, where the compiler asks.

## Checks

- C1: the Mac adapter turns the clocks' difference into ms and rejects on a failed command · shown by: a case in `mac-system-stats.test.ts` over a fake runner, and one real reading compared with the precondition's command
  Proof: mac-system-stats.test.ts: 925.4567 s gives 925457 ms, and a failed python3 rejects; one real reading 770075986 ms beside the command's 770075.98599 s
  Review: proven · mac-system-stats.test.ts pins 925.4567 s as 925457 ms and three failures reject; the clocks command, run again, printed 770075.98600, the reading in the proof · reviewer
- C2: retries, then a reply, give one `requestsFailing` and one `requestsRecovered` in that order, and a status 529 gives `provider` · shown by: cases in `stream-decoder.test.ts`, which fail with the decoder change removed
  Proof: decode_FailedRequests_* in stream-decoder.test.ts; all 4 fail with the tracking call removed
  Review: proven · stream-decoder.test.ts expects one requestsFailing then one requestsRecovered, provider for 529; without trackFailedRequests neither event exists; tests pass · reviewer
  Review: proven · at c8ea1b9b8 the decoder cases also pin a reply begun before the failure whose deltas end nothing; the retry, reply and 529 cases still pass · reviewer, round 2
  Review: proven · at f17298d9a recovery needs a reply id not seen before for that agent; the retry, reply and 529 cases pass, and the old reply's assistant line now ends nothing · reviewer, round 3
- C3: a turn that gives up after its retries sends no `requestsRecovered` · shown by: a case in `stream-decoder.test.ts` whose lines hold the synthetic API-error `assistant` line before the `result`
  Proof: decode_FailedRequests_* case 'given up, then the next turn replies': requestsFailing and turnEnded only
  Review: proven · the given-up case holds three made-up reply shapes before the result and expects no requestsRecovered; isProviderReply rejects each · reviewer
  Review: proven · at c8ea1b9b8 the given-up case runs through the result and the next init with no requestsRecovered; a subagent's reply after the result sends it, which is the changed rule · reviewer, round 2
