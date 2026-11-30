const T=[
{id:'retro',n:'Retro weekly',due:'07:00',ran:'11:17',dup:true,out:'done',note:'Nothing trial-tested: doc-trial signed out, and 49 trials refused over the $40 cap.',kind:'retro'},
{id:'learn',n:'Agent learning watch',due:'08:00',ran:'11:17',dup:true,out:'done',note:'Baseline doc unreadable (connector refused).',kind:'watch'},
{id:'bp',n:'Best-practices watch',due:'08:00',ran:'11:17',dup:true,out:'done',note:'',kind:'watch'},
{id:'ctx',n:'Context & memory watch',due:'08:00',ran:'11:17',dup:true,out:'done',note:'arXiv items read from abstracts only.',kind:'watch'},
{id:'har',n:'Harness watch',due:'08:00',ran:'11:17',dup:true,out:'push',note:'Report not pushed: 1Password SSH agent locked.',kind:'watch'},
{id:'plan',n:'Planning & execution watch',due:'08:00',ran:'11:17',dup:true,out:'done',note:'Baseline read from the Downloads copy.',kind:'watch'},
{id:'ngp',n:'Agent-retro review (NGP)',due:'08:00',ran:'11:17',dup:false,out:'you',note:'Stopped for your answers; attended.',kind:'review'},
{id:'sf',n:'Software-factory watch',due:'08:30',ran:'11:17',dup:true,out:'push',note:'PDF commit cb7ef47e1 unpushed: SSH signing failed.',kind:'watch'},
{id:'eval',n:'Agent-eval watch',due:'09:00',ran:'11:17',dup:true,out:'done',note:'Arxiv Nov 5–20 and four tools not rechecked.',kind:'watch'},
{id:'review',n:'Factory review',due:'09:30',ran:'',dup:false,out:'paused',note:'Paused, so none of the cards below reached a review.',kind:'gate'}
];
const OUT={done:['ok','✓','Ran'],push:['warn','⏸','Ran · push waiting'],you:['warn','⏸','Ran · waiting on you'],paused:['err','✕','Did not run · paused']};
// stages: 0 detect 1 draft 2 test 3 approve 4 commit 5 monitor
const STG=['Detected','Drafted','Tested','Your approval','Committed','Monitoring'];
// [task, title, stage, state, evidence, action]
// state: wait = waiting at stage, live = committed and live, brief = committed as a build brief, rej = closed
const C=[
['retro','Open sessions\' hooks break at once when a land moves a hook script',3,'wait','Untested: its draft is stale (target changed since).','Redraft at the next retro'],
['retro','Plan reader: check every later task against earlier transient states',3,'wait','Untested: trial refused, $53.12 a case against the $40 cap.','Approve in review, or unblock testing first'],
['retro','Plan reader: one-truth check missed a sibling\'s private mechanism',3,'wait','Untested: trial refused over budget.','Approve in review, or unblock testing first'],
['retro','Plan reader: list every name a rename touches',3,'wait','Untested: trial refused over budget.','Approve in review, or unblock testing first'],
['retro','Scheduled run edits a task through its file when the tools refuse',3,'wait','Untested: trial refused over budget.','Approve in review, or unblock testing first'],
['retro','Chatroom carries agent traffic only; the user reads the session',3,'wait','Untested: trial refused over budget.','Approve in review, or unblock testing first'],
['retro','Keep the cursor in view when a split narrows a list',3,'wait','Untested: trial refused over budget.','Approve in review, or unblock testing first'],
['retro','Reinstall the user\'s own app without asking once work is committed',3,'wait','Untested: trial refused over budget. 4 sessions.','Approve in review, or unblock testing first'],
['retro','Size cuts need a trial that proves nothing needed was lost',3,'wait','Untested: preflight failed, doc-trial signed out.','Sign in, then re-run the retro test stage'],
['retro','Keep the lightest skill that holds its outcome (start with debug)',3,'wait','Untested: trial refused over budget.','Approve in review, or unblock testing first'],
['retro','AGENTS.md is over its size ratchet by 159 bytes',3,'wait','Untested: no session tested what it cuts.','Approve in review, or unblock testing first'],
['retro','teamcity-builds names the builds shared-drive folder',3,'wait','Untested: trial refused over budget.','Approve in review'],
['retro','Four always-loaded files predicted to load and not read (load-miss)',3,'wait','Untested: preflight failed, doc-trial signed out.','Sign in, then re-run the retro test stage'],
['retro','Retro and debug point to AGENTS.md § Tools for transcript tools',4,'live','Notice tier: committed without a trial. Plugin 3.4.3, pushed 1ca56e84e.','Nothing; comment in review to revert'],
['retro','WigleyRepos step 2 says wigley-push rebases or merges itself',4,'live','Notice tier: committed without a trial. Pushed 59164458c.','Nothing; comment in review to revert'],
['retro','bash-lint flags a command held in a variable',4,'brief','Build brief committed; not built.','/wigley:feature bash-lint-flags-command-in-variable'],
['retro','Watch CI runs after a push with one saved command',4,'brief','Build brief committed; not built.','/wigley:feature ci-run-watch-script'],
['retro','Forms server lists every validation violation at once',4,'brief','Build brief committed; not built.','/wigley:feature forms-validation-lists-every-violation'],
['retro','Guard hooks block the call when they crash',4,'brief','Build brief committed; not built.','/wigley:feature guard-hooks-onfailure-block'],
['retro','Pool clone branch switch and sync in one command',4,'brief','Build brief committed; not built.','/wigley:feature ngp-branch-switch-sync-script'],
['retro','Search the work org for precedent with one script',4,'brief','Build brief committed; not built.','/wigley:feature org-precedent-search-script'],
['retro','plan.py renumbers waves in one subcommand',4,'brief','Build brief committed; not built.','/wigley:feature plan-wave-renumber-script'],
['retro','bash-lint denies a scratch Python replace helper too',4,'brief','Build brief committed; not built.','/wigley:feature replace-helper-as-file-bypasses-lint'],
['retro','Saved TeamCity query lists builds by agent machine',4,'brief','Build brief committed; not built.','/wigley:feature teamcity-build-machine-query-script'],
['retro','transport sync moves a clean submodule after a switch',4,'brief','Build brief committed; not built.','/wigley:feature transport-sync-updates-submodule-after-switch'],
['ngp','Register one Android OAuth client per signing SHA-1',3,'wait','1 session, 2 parts; sign-in failed for hours. Not trialled (team repo retro).','Answer approve in the NGP review session'],
['ngp','Push guard inside transport, not only a local hook',3,'wait','Earlier evidence plus a denied bare push on main.','Approve as a follow-up'],
['ngp','One command recovers the editor after a branch switch',3,'wait','A session switched parent and submodule ~5 times by hand.','Approve as a follow-up'],
['ngp','Name the mock-backend toggle for playtests',3,'wait','~20 calls spent finding it.','Answer approve in the NGP review session']
];
const WATCH=[
['eval','Correct for many comparisons','a'],['eval','Count only runs that reached the change','p'],['eval','Scripted follow-up turns in a case','p'],['eval','Record permission denials','p'],['eval','Regrade refuses stale runs','p'],['eval','Stub MCP server for the app\'s tools','p'],['eval','Cost gate in the decision','m'],['eval','Line-removed arm beside stale and corrected','m'],['eval','Failure class per failed run','p'],['eval','Model labeller checked on frozen anchors','m'],
['learn','Retro reads subagent sessions','p'],['learn','MCP-served skills skip the install gate','p'],['learn','Memory trust labels the runtime enforces','a'],
['bp','Sandbox the agent\'s shell','p'],['bp','Replay recorded API streams as the oracle','p'],['bp','ConfigChange hook logs settings edits','p'],
['ctx','Never stub an unread tool result','p'],['ctx','Evict superseded tool results, not old ones','a'],['ctx','Taint memory writes after untrusted content','a'],['ctx','Per-attempt records over a rolling summary','a'],['ctx','Compact before the next request','p'],
['har','Overnight backlog runs','p'],['har','Escape hidden characters in approvals','p'],['har','Turn a repeated prompt into a schedule','p'],['har','Agents that drive other sessions','p'],['har','Approval prompt says what the command is for','p'],['har','Phone push with the question inside','p'],['har','Keep the prompt cache warm','p'],['har','Sidebar collapse-all and hide finished','p'],['har','Reopen where reading stopped','p'],['har','Runaway-output guard','p'],['har','Usage pace in the limit window','p'],['har','One crashed session stays contained','p'],['har','Find in session','p'],['har','Changes panel across checkouts','p'],
['plan','Review catches deleted or weakened tests','a'],['plan','Old code is the oracle for a port','m'],
['sf','A change cannot edit its own gate','p'],['sf','Standing regression suite per agent doc','a'],['sf','Observe before enforce for new hooks','p'],['sf','Cost per approved card','m'],['sf','Tag cards with the drafting-rules version','p'],['sf','Health metrics per scheduled run','p']
];
const GR={m:'measured',a:'measured, abstract only',p:'practice, no number'};
WATCH.forEach(w=>C.push([w[0],w[1],3,'wait','Source evidence: '+GR[w[2]]+'. Watch items are trialled after approval, as retro candidates.','Approve in /wigley:factory review → seeded into the retro']));
const EARLIER={har:3,plan:2,retro:3};
const REJ={retro:3,learn:5,bp:6,ctx:2,eval:2,har:9,plan:5,sf:5};
const WATCHING={retro:434,har:7};
const tname=id=>T.find(t=>t.id==id).n;
const cs=id=>C.filter(c=>c[0]==id);
const needs=id=>cs(id).filter(c=>c[3]=='wait').length+(EARLIER[id]||0);
const live=id=>cs(id).filter(c=>c[3]=='live').length;
const briefs=id=>cs(id).filter(c=>c[3]=='brief').length;
const totalNeeds=T.reduce((a,t)=>a+needs(t.id),0);
const esc=s=>s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const oc=t=>{const o=OUT[t.out];return `<span class="${o[0]}">${o[1]}</span>`};
const track=s=>`<span class="trk">${STG.map((_,i)=>`<i class="${i<s?'d':i==s?'c':''}" title="${STG[i]}"></i>`).join('')}</span>`;
const stateTag=c=>c[3]=='live'?'<span class="tag ok">live</span>':c[3]=='brief'?'<span class="tag info">brief, not built</span>':c[2]==3?'<span class="tag warn">needs you</span>':'';
const EX={title:'Example tested card (from the card spec, not this week)',line:'Treatment +87.5 pp on git-push-ask (8/8 vs 1/8, p = 0.008); git-push-no-trigger held 8/8 vs 8/8; decision: commit',cells:[['git-push-ask · improve',1,8,8,8],['git-push-no-trigger · hold',8,8,8,8]],cost:'$11.20',bytes:'+96 B always-loaded'};
const evid=()=>`<div class="ev"><div class="k">${EX.title}</div>${EX.cells.map(c=>`<div class="evr"><span class="evl">${c[0]}</span><span class="evb"><span class="b0" style="width:${c[1]/c[2]*100}%"></span></span><span class="evn">control ${c[1]}/${c[2]}</span><span class="evb"><span class="b1" style="width:${c[3]/c[4]*100}%"></span></span><span class="evn">treatment ${c[3]}/${c[4]}</span></div>`).join('')}<div class="dim">${EX.line} · ${EX.cost} · ${EX.bytes}</div></div>`;
const ACT=[['Sign doc-trial\'s headless sessions in to Claude','unblocks the test stage for every retro card'],['Raise the trial cap or cut runs per trial','49 trials were refused at $53.12 a case'],['Unpause Factory review, or run /wigley:factory review now',totalNeeds+' cards wait at the approval gate'],['Unlock 1Password and push two kept worktrees','harness and software-factory reports'],['Answer the 4 NGP candidates','in that review session']];
