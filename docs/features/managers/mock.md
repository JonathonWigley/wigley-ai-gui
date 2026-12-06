# Approved side bar mock: Managers section (option 1)

Worker rows revised on 2026-12-01 after the first render (Harness 3588): slim rows. Revised on 2026-12-02 (managers-gaps):
the manager card is high level, and a worker's line drops its project and gains its workflow chip. Revised on
2026-12-03 (option B): the manager card has no Manager flow chip. Revised again on 2026-12-03 (I64, I68): the card drops its context line, so it is two rows, title and card line, and the line counts the initiatives that need the user (`2 need you`). Revised on 2026-12-05 (I73, Manager Card Rows): the card is one thin row of its title, Headless, its profile, Error and Needs you, with no state line and no Move on, and a folded card lists its workers as small dark cards.

Approved by the user on 2026-12-01 and 2026-12-02. Sample data; counts and states are illustrative. The mock is html in the app's theme variables; a text form follows it.

```
MANAGERS
▾ Auri Build Master            [personal] [Needs you]
  │ ● Auri 1.1 Remove TUI                 L Make 4/9
  │   12m 04s · 126k · Opus · High
  │ ● Auri 1.6 Transport       S Review  [Needs you]
  │   idle · 84k · Opus · High
  │ ○ ACP Adapter                         M Interview
  │   idle · 40k · Sonnet · Medium
▸ Agent Docs Audit                 [work] [Needs you]
  ┌ Docs Lint Pass                       S Make 1/3 ┐
  ┌ Audit Notes                                     ┐
RECENT
Wigley AI Dev 1
  Factory Tab Make Run
    idle
```

- The Managers section sits above Favorites and Recent, with the same section label style.
- A manager row is a thin card of one row, as tall with a fold chevron as without one: the chevron and the title,
  then `Headless` (accent) on a headless manager, its profile's name (neutral), `Error` while an activity is an error,
  and a solid Needs you Tag with the attention edge while its turn or form waits, it is held, or an ask waits on the
  user. No state words, need-you count, Move on button or anything else clickable: the user acts in the manager's
  chat. Its initiatives and the mailbox's Messages section show in the manager session's own side pane (design.md § The manager's side
  pane).
- Workers draw slim, indented under the manager behind a vertical rule, newest first: no card, a status dot in the
  worker's state, its title in regular weight, its compact workflow chip (size badge and stage) and a solid Needs you
  Tag only when it applies, over one faint line with its running time or idle, context tokens, model and effort. No
  state edge or tool calls, and no labels between workers.
- A folded manager's card lists every worker its fold hides, newest first, each a small dark card (`block-background`,
  `card-border`, `radius-md`, padding `space-0_5 space-1 space-0_5 space-2`, `space-1` apart): its title, ellipsized,
  then its compact workflow chip, or its title alone with no workflow. No status dot, run time or Needs you there.
- A worker row leaves its project group in Recent; a session with no manager stays where it is today.

```html
<!doctype html><html><head><style>
body{margin:0;background:transparent;color:var(--wg-fg);font-family:var(--wg-font-ui);font-size:var(--wg-text-13)}
.bar{width:280px;border:1px solid var(--wg-border-default);border-radius:var(--wg-radius-md);background:var(--wg-transcript-background);padding:8px}
.sec{font-size:.85em;font-weight:var(--wg-weight-semibold);color:var(--wg-fg-secondary);border-bottom:1px solid var(--wg-border-subtle);padding:2px 4px;margin:8px 0 5px}
.sec:first-child{margin-top:0}
.grp{font-size:.88em;color:var(--wg-fg-secondary);padding:2px 6px;margin-top:4px}.grp b{color:var(--wg-fg)}
.row{border:1px solid var(--wg-card-border);border-radius:var(--wg-radius-md);background:var(--wg-card-background);padding:4px 7px;margin:4px 0}
.wrow{border:1px solid transparent;border-radius:var(--wg-radius-md);padding:2px 7px;margin:2px 0}
.wrow .t{font-weight:var(--wg-weight-regular)}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px;vertical-align:middle}
.dot.run{background:var(--wg-status-running)}.dot.att{background:var(--wg-status-attention)}.dot.idle{border:1px solid var(--wg-fg-tertiary)}
.wline{font-size:.82em;color:var(--wg-fg-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.l1{display:flex;gap:6px;align-items:center}.t{flex:1;min-width:0;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.foot{font-size:.82em;color:var(--wg-fg-secondary);margin-top:2px}
.tag{font-size:.78em;border-radius:999px;padding:1px 7px;white-space:nowrap}
.tag.n{background:var(--wg-status-attention);color:var(--wg-fg-on-accent)}
.chip{font-size:.78em;line-height:1.3;background:var(--wg-accent-tint);color:var(--wg-fg-secondary);border-radius:var(--wg-radius-sm);padding:0 5px;white-space:nowrap}
.badge{font-weight:var(--wg-weight-semibold)}
.kids{margin-left:12px;border-left:1px solid var(--wg-border-strong);padding-left:7px}
.chev{color:var(--wg-fg-tertiary);margin-right:4px}
.tag.p{background:var(--wg-block-background);color:var(--wg-fg-secondary);border:1px solid var(--wg-border-subtle)}
.fold{display:flex;flex-direction:column;gap:4px;margin:4px 0 0 16px}
.fw{display:flex;gap:6px;align-items:center;font-size:.85em;color:var(--wg-fg-secondary);background:var(--wg-block-background);border:1px solid var(--wg-card-border);border-radius:var(--wg-radius-md);padding:2px 4px 2px 8px}
.fw .t{font-weight:var(--wg-weight-regular)}
</style></head><body><div class="bar">
<div class="sec">Managers</div>
<div class="row"><div class="l1"><span class="t"><span class="chev">▾</span>Auri Build Master</span><span class="tag p">personal</span><span class="tag n">Needs you</span></div></div>
<div class="kids">
<div class="wrow"><div class="l1"><span class="t"><span class="dot run"></span>Auri 1.1 Remove TUI</span><span class="chip"><span class="badge">L</span> Make 4/9</span></div><div class="wline">12m 04s · 126k · Opus · High</div></div>
<div class="wrow"><div class="l1"><span class="t"><span class="dot att"></span>Auri 1.6 Transport</span><span class="chip"><span class="badge">S</span> Review</span><span class="tag n">Needs you</span></div><div class="wline">idle · 84k · Opus · High</div></div>
<div class="wrow"><div class="l1"><span class="t"><span class="dot idle"></span>ACP Adapter</span><span class="chip"><span class="badge">M</span> Interview</span></div><div class="wline">idle · 40k · Sonnet · Medium</div></div>
</div>
<div class="row"><div class="l1"><span class="t"><span class="chev">▸</span>Agent Docs Audit</span><span class="tag p">work</span><span class="tag n">Needs you</span></div><div class="fold"><div class="fw"><span class="t">Docs Lint Pass</span><span class="chip"><span class="badge">S</span> Make 1/3</span></div><div class="fw"><span class="t">Audit Notes</span></div></div></div>
<div class="sec">Recent</div>
<div class="grp"><b>Wigley AI Dev</b> 1</div>
<div class="row"><div class="l1"><span class="t">Factory Tab Make Run</span></div><div class="foot">idle</div></div>
</div></body></html>
```

## Initiatives section

The manager session's hub (design.md § The manager's side pane). Cards under group heads, option 2 of the I64 look question, picked by the user on 2026-12-03 ("it gives more clarity and there shouldn't be nearly as many active at a time any more"). Every value is an app theme variable; the section frame, its `▾` chevron and its summary are chat's hub section, so these rules draw only the body.

- Body: a column, gap `var(--wg-space-1_5)`, padding `var(--wg-space-1) var(--wg-space-2) var(--wg-space-1) var(--wg-space-4)`, font size `var(--wg-text-13)`.
- Group head (`Needs your answer`, `Needs your review`, `Needs your input`): a baseline row, gap `var(--wg-space-1_5)`, margin-top `var(--wg-space-2)` (0 on the first), `var(--wg-text-12)`, weight `var(--wg-weight-semibold)`, colour `var(--wg-fg-secondary)`, sentence case. Its count follows in `var(--wg-fg-tertiary)`, normal weight.
- Card (one per item): padding `var(--wg-space-2) var(--wg-space-3)`, background `var(--wg-block-background)`, border `1px solid var(--wg-border-subtle)`, radius `var(--wg-radius-md)`. Its title in `var(--wg-fg)`, one line, ellipsis; the full request as the card's tooltip.
- Second line inside the card: margin-top `var(--wg-space-1)`, `var(--wg-text-12)`, colour `var(--wg-fg-tertiary)`. The waits' text as plain text; else each worker as a row, gap `var(--wg-space-1_5)`, items centred, pointer cursor: status dot (`calc(var(--wg-space-2) - 1px)` round, in the worker's activity tone), title (`flex: 1`, min width 0, one line, ellipsis), then the workflow row part's `slimBuild` chip, not managers'; else no second line.
- Empty: one dim line `Nothing needs you`, colour `var(--wg-fg-tertiary)`, `var(--wg-text-12)`.
- Fold (`▸` closed or `▾` open, then `Parked · <n>`; the foot row holds the Parked fold alone): a foot row, gap `var(--wg-space-4)`, margin-top `var(--wg-space-2)`, `var(--wg-text-12)`, colour `var(--wg-fg-tertiary)`; each fold a row, gap `var(--wg-space-1)`, pointer cursor. An open fold lists its initiatives' titles beneath the foot in the same dim colour, one line each, ellipsis.

## Worker chat section

The mailbox's Messages section replaced this section and keeps its look (`docs/features/mailbox/design.md` § What the user sees); the values below are the look it draws, now for every session and both directions.

The manager session's hub (design.md § The manager's side pane), after Initiatives in the same frame. Approved by the user on 2026-12-02 (Harness #400): the open variant without the right-hand bubbles, and the folded variant. Only inbound messages show; the manager's own messages come with the mailbox plan (D36). Every value is an app theme variable; the section frame, its chevron and its summary are chat's hub section, so these rules draw only the body.

```
▸ Worker chat                     1 not taken in      folded, the default

▾ Worker chat                     1 not taken in      opened
              Show 2 earlier
                  Today
  Fix login  result                          10:33
  ┌ Moved the TUI keys to the shell keymap ┐
  Transport  handoff                         10:50
  ┌ Form for review: pick the reconnect backoff ┐
  ACP Adapter  stopped                       11:05
  ┌ Stopped after mapping the ACP calls ┐
  Fix login  question                        11:23
  ┌ Keep the TUI's --json flag for scripts? ┐
  ✓ seen by manager
  ───────────── not taken in ─────────────
  Transport  result                          11:32
  ┏ The relay builds and its self-test passes ┓
```

- Sizes: 12px is `--wg-text-12`, 11px `--wg-text-11`, 10.5px `calc(var(--wg-text-11) * 21 / 22)` and 10px `calc(var(--wg-text-11) - 1px)`.
- Summary: `<n> not taken in`, `n` the items the manager has not taken in, in `var(--wg-accent)`; none at 0. It shows on the folded head too.
- Body: a column, gap 8px (`--wg-space-2`), padding `8px 0 2px 4px`, font size 12px, every message on the left.
- Earlier link (`Show <n> earlier`, only while more are held): 11px, `var(--wg-fg-link)`, centred.
- Day line (`Today`, `Yesterday`, else `Dec 1`, above the first message of each day): 10.5px, `var(--wg-fg-tertiary)`, centred.
- Head line: 11px, a row, gap 6px. The sender semibold in `var(--wg-fg-secondary)`, a click opening its worker when it is one; the kind 10px in `var(--wg-fg-tertiary)`, `question` and `blocker` in `var(--wg-status-warning)`; the time `HH:MM` 10.5px in `var(--wg-fg-tertiary)`, tabular figures, pushed to the end.
- Bubble: 12px, line height 1.4 (`--wg-leading-ui`), padding `5px 8px`, radius `var(--wg-radius-md)`, background `var(--wg-card-background)`, border `1px solid var(--wg-card-border)`, text `var(--wg-fg-secondary)`, max width 88%. Left out when the summary is empty.
- Not taken in: the bubble's text in `var(--wg-fg)` and its border in `var(--wg-accent)`.
- `not taken in` divider (above the oldest shown message not taken in): 10.5px words in `var(--wg-accent)` between two 1px `var(--wg-accent)` rules.
- `✓ seen by manager` (under the newest shown message taken in, when it is above the divider or there is none): 10.5px, `var(--wg-fg-tertiary)`.
