# Self-test and drive runs

**Contents**

- **What a run changes in its own app** — sound and caches.
- **Keeping the machine awake** — the hold, and its limit.

How to run each one is in `AGENTS.md` § Running and testing. This holds why the runs are set up as they are.

## What a run changes in its own app

- A run's app plays through Chromium's fake audio output (`disable-audio-output`). Its timer runs the Web Audio clock
  even when the machine's output device renders nothing, such as a closed MacBook's speakers. On the real output there,
  the clock stands still and a step that waits on sound never ends.
- Chromium's HTTP and code caches are off, since no run reuses them.

## Keeping the machine awake

On macOS, `npm test`, `npm run selftest` and a drive run's app hold the machine awake with `caffeinate` until they exit
(`scripts/keep-awake.mts`), since a closed MacBook sleeps mid-run. The hold keeps a closed MacBook awake only on AC
power: on battery a long run still stops partway.
