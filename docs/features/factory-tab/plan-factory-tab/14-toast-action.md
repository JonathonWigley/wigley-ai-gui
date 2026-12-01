# 14 — Core toast action: an optional button that runs a command

Status: done
Type: Task
Rung: hard · changes a core contract (`PageServices['toast']`, the shell layout's `ToastInput`) that every layout and 08 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/contracts/plugin.ts`
- modify `src/renderer/shell/layouts/layout.d.ts`
- modify `src/renderer/shell/layouts/default/layout.js`
- modify `src/renderer/shell/layouts/default/layout.css`
- modify `src/renderer/toasts.ts` · test `src/renderer/toasts.test.ts`
- modify `src/renderer/renderer.ts`
- modify `CHANGELOG.md`: under `## Unreleased`, `### Added`, the line `- A toast can carry an action button, such as Open, that runs a command and closes the toast.` (`npm run lint` runs `lint:changelog`, which needs the entry)
- test `src/renderer/shell/shell-chrome.test.ts`
- test `src/renderer/shell/toast-tone.test-d.ts`

Consumes (all in the tree today):
- `createToasts(layer, timers, drawToast, log)` and `TOAST_MS = 4000` in `src/renderer/toasts.ts`
- `ToastTone` (`src/contracts/plugin.ts`, line ~660) and `PageServices.toast(text: string, tone: ToastTone): void`
  (line ~784)
- `ToastInput { text; tone }`, `ShellKit`, `Layout.toast` in `src/renderer/shell/layouts/layout.d.ts`
- the default layout's `toast(parent, input, kit)` in `src/renderer/shell/layouts/default/layout.js`
- `BaseKit.button(parent, label, command, options?: { arg?; variant?; keys? })` and `BaseKit.keys(command)` in
  `src/shared/page/layout-host/kit.d.ts`. On the shell kit both take any plugin's command by its qualified id, and
  `button`'s click runs the command in either process (`ShellKit`'s comment in `layout.d.ts`).
- `Timers.set` / `Timers.clear` (`src/contracts/ambient.ts`); `fakeTimers`, `FakeElement.fire(type, {target})`
  (`src/shared/fake-timers.test-support.ts`, `src/shared/page/test-dom.ts`)

Produces:
- `export interface ToastAction { label: string; command: string }` in `src/contracts/plugin.ts`, beside `ToastTone`.
  `command` is a qualified command id (`factory.open`).
- `PageServices.toast(text: string, tone: ToastTone, action?: ToastAction): void` in `src/contracts/plugin.ts`.
- `export interface ToastAction { label: string; command: string }` and `ToastInput { text: string; tone: ToastTone;
  action?: ToastAction }` in `src/renderer/shell/layouts/layout.d.ts`.
- `createToasts(...)` returning `{ show(text: string, tone: ToastTone, action?: ToastAction): void }` in
  `src/renderer/toasts.ts`, and `export const TOAST_ACTION_MS = 10_000` there.

## Decisions

- **Every other caller is unchanged.** `action` is optional at each step. The four other `toast:` lines in
  `src/renderer/renderer.ts` (in `createDropTargets`, the two after `registerPickerCommands`, and `createPageLayouts`)
  keep `(text, tone) => toasts.show(text, tone)`. Only the `toast:` line in the `services: PageApiServices` object
  (~line 456) becomes `toast: (text, tone, action) => toasts.show(text, tone, action)`, so plugins reach the action.
- **The input.** `show` passes `{ text, tone }` to `drawToast` when `action` is undefined, and `{ text, tone, action }`
  when it is set. A draw without an action is the same as today.
- **The time.** A toast with an action shows for `TOAST_ACTION_MS` (10 000 ms); one without shows for `TOAST_MS`
  (4000 ms). A reader needs time to reach the button.
- **The dismiss.** The core owns it, as it owns the fade and the removal. `show` adds one `click` listener on the
  toast's root. When the event's `target` has a `button` element at or above it inside the root
  (`target.closest('button')`), the listener clears the toast's timer, disposes the draw and removes the root, the
  same teardown the timer runs. A click elsewhere on the toast does nothing. A second dismiss does nothing: the
  teardown runs once.
- **The run.** The layout runs the command, through the kit: the default `toast` part draws
  `kit.button(root, input.action.label, input.action.command, { keys: kit.keys(input.action.command) })` after the
  text, with the class `toast-action` added. `kit.button` makes the `secondary` Button, which never takes focus
  (DESIGN.md § Keys and focus), runs the command on its click through the app's command runner, and draws the
  command's bound key as its control hint (`Space k f` for `factory.open`). With no bind, `keys` is null and no hint
  draws. The button's click runs first; the click then bubbles to the root and the core dismisses the toast.
- **A bad command.** `kit.button` throws while the part builds for an id the app does not know. The part falls back
  to `default`, which throws too, so `createToasts`'s existing catch logs `toast "<text>" failed to draw: …` and
  shows nothing. No new path.
- **CSS.** `layout.css` gains `.toast-action { flex: none; }`, so the text wraps and the Button keeps its width.
- **The contract comments.** `layout.d.ts`'s header comment names the times: the 4000 ms a toast shows for, 10 000 ms
  with an action, and that a click on a button in the toast removes it. The `toast?` part's comment says the part
  draws `input.action`, when set, as a button that runs `action.command`.
- **Two declarations, one shape.** `layout.d.ts` cannot import the plugin contract (the comment on its `ToastTone`
  says why), so `ToastAction` is declared in both files, as `ToastTone` is. `toast-tone.test-d.ts` gains a second
  `it` that checks the two `ToastAction` types are mutually assignable.

GIVEN `show('Done', 'info')` THEN the draw gets `{text: 'Done', tone: 'info'}` and one timer of 4000 ms.
GIVEN `show('Done', 'info', {label: 'Open', command: 'factory.open'})` THEN the draw gets the action and one timer of 10 000 ms.
GIVEN a shown toast with an action WHEN its root gets a `click` whose target is the button THEN the draw is disposed, the root removed and the timer cleared; WHEN the timer would fire later THEN nothing runs twice.
GIVEN the same toast WHEN the click's target is the text span THEN the toast stays.
GIVEN the default layout and an input with an action THEN the toast holds a `.toast-action` Button reading `Open`, and a click on it runs `factory.open`.

## Tests

- `toasts.test.ts`: `createToasts_Show_TimesAndInput` — one `it.each` table: no action → input `{text, tone}`, 4000
  ms; with an action → input with `action`, 10 000 ms. It replaces the timing assertion of
  `createToasts_Show_MarksFadesAndRemovesAfterToastMs`, which keeps its mark, fade and removal checks.
  `createToasts_Click_DismissesOnlyFromAButton` — one `it.each` table over the click's target: the button inside the
  root (disposed, removed, timer in `cleared`), the text span (still shown), the root itself (still shown), the
  button clicked twice (`disposes() === 1`), and a draw whose `dispose` throws (the root still removed). Fire the
  click with `FakeElement.fire('click', { target })`.
- `shell-chrome.test.ts`: one row beside `drawToast_Tone_DefaultDrawsTheDotOnlyForSuccessAndError` — the default draw
  of an input with an action holds a `.toast-action` button with the label; the fake kit commands record its click
  running the command.
- `toast-tone.test-d.ts`: `ToastAction_TwoDeclarations_AreMutuallyAssignable`.

## Done when

`npm run typecheck`, `npm run lint` and the three test files pass. The live look of the Button is checked in task 12.

Commit: one commit for the group.

## Proof

Commit app 6390bb63 · proof: diff read: ToastAction in both declarations, PageServices.toast action?, TOAST_ACTION_MS, click dismiss once, default layout .toast-action button, CSS, CHANGELOG line, only the services toast line passes action; typecheck passes · concerns: each plugin's own deps.toast type still takes two parameters, so 08 widens factory's deps to pass the Open action
