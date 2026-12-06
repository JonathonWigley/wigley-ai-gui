# Demo

**Contents**

- **What it is** — the demo run, its panel, its caption and its keys.
- **Steps** — what a step is, who registers it, and the coverage rule every plugin meets.
- **Demo sessions** — the scripted demo harness, its sessions, and what they never write.
- **Real state stays untouched** — what each step shows instead of the user's data.
- **The step agent** — one real Claude conversation per step, for iterating on that feature.
- **Starting and stopping** — what a run sets up and what Stop removes.
- **Rejected** — approaches turned down in the interview.

## What it is

The `demo` plugin walks through every user-facing feature of the app, one **step** per feature,
for showing the app to a team and for trying one feature without building a real case from
scratch. It runs inside the everyday app, over whatever mode is shown:

- **The Demo panel** sits at the top of the left bar, between the activity bar and the shown
  mode's side bar, in every mode: the step list, grouped by section, above the current step's
  agent chat (the step agent below). The left bar belongs to no mode, so the panel stays put as
  the steps change modes.
- **The caption** runs along the bottom of the window in the status bar: one high-level line per
  step, naming the feature on screen. It points at nothing; the feature fills main.
- **The keys** are the leader `d` group, bound in every scope:

  | Keys | Does |
  |---|---|
  | `Space d d` | show or hide the Demo panel; the first show starts the demo at its first step |
  | `Space d n` / `Space d p` | next or previous beat, then step |
  | `Space d a` | autoplay on or off |
  | `Space d r` | reset the current step's sample data |
  | `Space d h` | show the user's real sessions again, or hide them |
  | `Space d x` | stop the demo and remove everything it set up |

  Inside the focused panel (scope `demo.panel`), `j`/`k` move through the step list, `Enter` goes to
  the step, `i` moves the keys into the step agent's pane, and `Esc` there gives them back.

  A text box in insert mode types `Space` as a space, so the leader keys never reach the demo from
  one. The demo takes the keys back from any text box outside its panel as it starts, after each
  beat shows and after each step leaves, whether the step or the user put the cursor there.

**Autoplay** shows each beat for `demo.autoplaySeconds` (default 5, at least 1), or for a beat's own
longer dwell, then moves on. It stops on the last beat before the real-session step, which only a
key or a jump enters, since it starts a real Claude session, and on the last beat of the last step.

## Steps

A step is one feature, shown through its **beats**: the states worth seeing, in order. The demo is
a showcase, not a tutorial: a step shows that the feature exists and what it looks like at its
best, in one beat, with several states on one screen where they fit (the session-card step shows
working, waiting on you, finished and error cards side by side). A step takes a second beat only
when the feature's point is a change one frame cannot show: auto compact going from a cold
cache to compacted, a stash and the start prompt offering it back, a workflow run early on and
then finished. No step has more than two. A step carries one high-level caption for all its
beats, naming what the feature is, not how to use it.

A step stays set up until the demo leaves it. Entering a step builds its sample data and opens
what it shows; leaving it, resetting it or stopping the demo removes them. Going back a beat
shows the earlier beat again.

**Each plugin registers its own steps.** A step has a page half, registered through the core
`services.demoSteps` registry, and an optional main half under the same id, for sample data that
lives in main (fake sessions, stores, slots). Both halves live in the plugin's own folder
(`page/demo-steps.ts`, `main/demo-steps.ts`), next to the code they show, so a plugin's step
changes with the plugin. The registry is core, as the agent-harness registry is, so no plugin
depends on `demo`: the demo plugin reads the registry, and turning it off turns off nothing else.

**Coverage.** Every built-in plugin registers at least one step or declares why it has none, in
its manifest's `demoSkip` (`demoSkip: 'Its global summon shortcut acts from outside the window.'`).
The demo's self-test script (`npm run selftest -- --plugin demo`) starts the demo, walks every
step before the Live section, and fails on each plugin that does neither and on each step that
failed. A new plugin lands with its step or its skip reason.

Sections, in order: Shell, Sessions and chat, Agent forms, Workflows, Modes, Bars, Live. The Live
section ends on the demo's own **real-session step**.

## Demo sessions

Steps that show sessions launch **demo sessions**: chat sessions on a scripted demo harness, the
app's fake agent harness under its own identity (harness `demo`, profile `demo`). The demo plugin
registers it when the demo starts and disposes it at Stop, in the live app as in a drive run.

- The demo harness is **unlisted**: the start prompt, usage polling and scheduling never offer
  or poll its profile.
- Demo sessions launch **ephemeral**: chat never saves them to `open-sessions.json` or records
  their folder among recent folders.
- They run in the demo's scratch folder, in the demo plugin's data, and Stop closes every one
  through chat's `closeSessionsIn`.
- They draw in their own **Demo** section. While the demo runs the side bar shows only that
  section (a step may show its own section instead for its length, as the Retro step does);
  `Space d h` shows the real sessions again, with the Demo section after Favorites and Recent.
- Leaving a step closes the sessions it launched.
- A step drives its sessions through the fake's triggers (`fake: tool`, `fake: permission`, …)
  and, for anything else, by emitting entries on the session's fake process from its main half.
  The `fake: workflow …` triggers are not used: they write the user's workflow state, so the
  workflow steps show sample flows on the page instead, and workflow opens no flow for a demo
  session.

## Real state stays untouched

No step writes the user's real state, and none shows the user's sessions, rounds, follow-ups or
docs. The Schedules step shows three demo tasks beside the user's real ones. Each plugin's step shows sample data, and its actions do nothing on that data.
The Settings and keys steps show the user's own settings and keymap, read only:

- **Unity pool**: the badge and panel show sample clones; Hold, Release and Open do nothing on
  them.
- **Managers**: the step's managers and workers live in the managers main part's memory beside the user's own;
  `managers.json` is never written for them, and the row actions refuse a demo session.
- **Schedules**: the three demo tasks live in memory; they never fire, run, save or reach the
  schedule store.
- **Auto-retro**: ignores demo sessions (the `ephemeral` key on chat's events); it never queues a
  retro for one.
- **Mailbox**: a demo stage uses an in-memory store, so no demo message reaches the mailbox's files.
- **Builds**: the sample snapshot and the demo session's builds and offer live in the page, and one running Sky Hop build
  carries a backend page and two links; queue, cancel, with agent, open, the links and the offer's queue and
  dismiss do nothing on them, and only the demo session's activity changes.
- **Forms**: the forms step shows sample rounds only, never the user's saved rounds.
- **App update**: the button shows a sample status; pressing it installs nothing.
- **Notes**: the popup shows a sample note; its follow-up actions write nothing.
- **Docs**: sample pages from the scratch folder; the user's docs index is never rebuilt.
- **Backlog and Practice**: a sample repo and a sample problem folder in the scratch folder; the
  user's backlog and practice state are never read or written.
- **Session hub**: a step that shows the hub holds it open for its length without writing the
  user's hub and section choices.

**Off-by-default plugins** (agent lines, the usage tab line, the docs session tab, and any later
one) start in memory for the demo's run, through the plugin switch's `runDisabledForNow`, which
starts each built-in plugin that both the default settings' `plugins.disabled` and the user's list
name and leaves any other plugin as it is, so a plugin the user switched off on purpose stays off
and only the off-by-default steps show; `settings.json` is never written, and Stop restores the user's list.

The **Live view** step streams a real window — the Unity editor when one is running, else the
app's own — through the existing Screen Recording grant, and stops the stream when the step is
left.

## The step agent

Under the step list, the Demo panel holds the current step's **step agent**: a real Claude
session, one conversation per step (scoped-agents, scope = the step id), working in the clone the
app was built from (`services.cloneDir`; the home folder when none resolves). Its instructions carry the step's
id, plugin, title, caption and files, and tell it to read the `demo.run` slot (agent-commands'
`read_state`) for the current beat, so the user can ask for a change to the feature on screen.
Through agent-commands' `run_command` the agent can jump the demo (`demo.goTo`), step it
(`demo.next`, `demo.previous`), set the step up again (`demo.reset`) or stop the demo (`demo.stop`). The conversations persist across demo runs, as Backlog's
assistant does; Stop leaves them.

## Starting and stopping

The first `Space d d` starts the demo: it registers the demo harness, starts the off-by-default
plugins in memory, hides the real sessions behind the Demo section, shows the panel and the
caption, and enters the first step.

The **real-session step** launches a real Claude session in the scratch folder, on the default
profile, with the fixed prompt `Say hello to the team in one short sentence.`, and shows it.

`Space d x` stops the demo: it leaves the current step (removing its setup), closes every demo
session and the real-session step's session, disposes the demo harness, restores the plugin
list and the side bar, and removes the panel and the caption. Hiding the panel alone keeps the
demo running, with the current step still set up.

## Rejected

- **A separate demo window or a mode of its own**: the user chose the everyday app, with the
  panel in the left bar on screen in every mode.
- **A highlight ring or per-element callouts**: the caption stays high level; what it points at
  is obvious on screen.
- **Real agents for every step**: steps use the scripted harness, and one optional last step
  starts a real session.
- **Writing `plugins.disabled` to show off-by-default plugins**: the plugin switch starts them in
  memory instead, so a crash mid-demo leaves the user's settings as they were.
- **A demo registry exported by the demo plugin**: every plugin would depend on `demo`, and
  turning it off would stop them all; the registry is core instead.
- **Reusing the layout previews' commands for steps**: forms' preview cycles the user's saved
  rounds, and the previews have no uniform close; each step builds its own sample.
