# Approved side bar mock: Managers section (option 1)

Worker rows revised on 2026-12-01 after the first render (Harness 3588): slim rows.

Approved by the user on 2026-12-01. Sample data; counts and states are illustrative. The mock is html in the app's theme variables; a text form follows it.

```
MANAGERS
▾ Auri Build Master                 [Manager]
  3 workers · 1 needs you
  │ ● Auri 1.1 Remove TUI
  │   ai · Opus · High · 126k · 12m 04s · $0.42
  │ ● Auri 1.6 Transport             [Needs you]
  │   ai · Opus · High · 84k · idle · $1.10
  │ ○ ACP Adapter
  │   wigley-ai-gui · Sonnet · Medium · 40k · idle · $0.18
▸ Agent Docs Audit                  [Manager]
  4 workers · 2 working
RECENT
Wigley AI Dev 1
  Factory Tab Make Run
    idle
```

- The Managers section sits above Favorites and Recent, with the same section label style.
- A manager row is a normal session card with a fold chevron before the title, an outlined accent "Manager" tag at the right, and a foot line with the worker count and a roll-up of worker states (needs you first).
- Workers draw slim, indented under the manager behind a vertical rule: no card, a status dot in the worker's state, its title in regular weight and a solid Needs you Tag only when it applies, over one faint line with its project, model, effort, context tokens, running time or idle, and spend. No state edge, chips or tool calls.
- A folded manager shows only its own row; the foot line still carries the count and roll-up.
- A worker row leaves its project group in Recent; a session with no manager stays where it is today.

```html
<!doctype html><html><head><style>
body{margin:0;background:transparent;color:var(--wg-fg);font-family:var(--wg-font-ui);font-size:var(--wg-text-13)}
.bar{width:260px;border:1px solid var(--wg-border-default);border-radius:var(--wg-radius-md);background:var(--wg-transcript-background);padding:8px}
.sec{font-size:.85em;font-weight:var(--wg-weight-semibold);color:var(--wg-fg-secondary);border-bottom:1px solid var(--wg-border-subtle);padding:2px 4px;margin:8px 0 5px}
.sec:first-child{margin-top:0}
.grp{font-size:.88em;color:var(--wg-fg-secondary);padding:2px 6px;margin-top:4px}.grp b{color:var(--wg-fg)}
.row{border:1px solid var(--wg-card-border);border-radius:var(--wg-radius-md);background:var(--wg-card-background);padding:4px 7px;margin:4px 0}
.wrow{border:1px solid transparent;border-radius:var(--wg-radius-md);padding:2px 7px;margin:2px 0}
.wrow .t{font-weight:var(--wg-weight-regular)}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px;vertical-align:middle}
.dot.run{background:var(--wg-status-running)}.dot.att{background:var(--wg-status-attention)}.dot.idle{border:1px solid var(--wg-fg-tertiary)}
.wline{font-size:.82em;color:var(--wg-fg-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.l1{display:flex;justify-content:space-between;gap:6px;align-items:center}.t{font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.foot{font-size:.82em;color:var(--wg-fg-tertiary);margin-top:2px}
.tag{font-size:.78em;border-radius:999px;padding:1px 7px;white-space:nowrap}
.mgr{border:1px solid var(--wg-accent);color:var(--wg-accent)}
.tag.n{background:var(--wg-status-attention);color:var(--wg-fg-on-accent)}
.kids{margin-left:12px;border-left:1px solid var(--wg-border-strong);padding-left:7px}
.chev{color:var(--wg-fg-tertiary);margin-right:4px}
</style></head><body><div class="bar">
<div class="sec">Managers</div>
<div class="row"><div class="l1"><span class="t"><span class="chev">▾</span>Auri Build Master</span><span class="tag mgr">Manager</span></div><div class="foot">3 workers · 1 needs you</div></div>
<div class="kids">
<div class="wrow"><div class="l1"><span class="t"><span class="dot run"></span>Auri 1.1 Remove TUI</span></div><div class="wline">ai · Opus · High · 126k · 12m 04s · $0.42</div></div>
<div class="wrow"><div class="l1"><span class="t"><span class="dot att"></span>Auri 1.6 Transport</span><span class="tag n">Needs you</span></div><div class="wline">ai · Opus · High · 84k · idle · $1.10</div></div>
<div class="wrow"><div class="l1"><span class="t"><span class="dot idle"></span>ACP Adapter</span></div><div class="wline">wigley-ai-gui · Sonnet · Medium · 40k · idle · $0.18</div></div>
</div>
<div class="row"><div class="l1"><span class="t"><span class="chev">▸</span>Agent Docs Audit</span><span class="tag mgr">Manager</span></div><div class="foot">4 workers · 2 working</div></div>
<div class="sec">Recent</div>
<div class="grp"><b>Wigley AI Dev</b> 1</div>
<div class="row"><div class="l1"><span class="t">Factory Tab Make Run</span></div><div class="foot">idle</div></div>
</div></body></html>
```
