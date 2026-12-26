import { definePlugin } from '../../shared/define-plugin';
import { LIST_PICKER_COMMANDS } from '../../shared/list-picker-commands';

// Manager sessions: a row tagged as a manager holds worker rows, linked when the manager starts them with
// `start_session` or attached by hand, and a worker's forms go to its manager first through sessions' presenter route.
// Its main part keeps the roles and links in `managers.json` and the `managers.state` and `managers.everyRow` slots,
// ends a link at the close of either row or the end of a connected session, sends a manager a stop, stall or end event
// through the mailbox each time one of its workers stops or ends, the mailbox holding a stop that needs no manager for
// the manager's next turn instead of waking it, sends a manager back once through the `completion-check` Stop hook
// (`managers.completionCheck`) when its turn took in a worker's done or blocked result and told the user nothing,
// blocks a worker's stop at most twice in a row through the `stop-gate` Stop hook while the work
// since its last stop that went through changed a clone and reported nothing to its manager, or left a check the change
// needs failed, stale or never run, or that ended with no terminal action (`TerminalAction`, the silent
// stop, whose let-through wakes the manager), forwards into a manager's own worker, as the user's own message, an
// approval the user gave that manager in its form or typed in its chat, when the source holds it, reminds a manager
// once, through the mailbox, of each worker form held for its review that a finished turn of it took in and left
// unreviewed, sends a held manager back once through the `hold-reminder` Stop hook when its reply does not name the
// stop hold, gives each worker a note naming its manager, with the worker rules of each node on its manager's domains'
// chains, root first (`decision worker-rules <node> --show`, read only, rerun at each change the ledgers' watch hears),
// with its cards line, a block of each card in full and a block of each node's pinned and open decisions on its cards'
// domains' chains, at each of the worker's process starts, and tells chat that a running row's pins moved
// (`pinsMoved`) when its link, its role, its worker rules or its nodes' decisions change, a node's first read included,
// so chat's changed-pins note leads its next turn and never wakes it; a resting row is not marked, since its next start
// carries its pins. A row is a manager exactly while
// its chat role is the `role` setting: the tag command sets that role, or chat's default role on a manager, and each
// role change, a launch's start, the restore and a change of the setting bring the record in line, a manager saved with
// no role taking the setting's. A connected session has no chat role, so it is never a manager: the tag command refuses
// it, and one saved by an earlier run is dropped at the load with every row sessions no longer holds, its workers
// released. A row tagged or untagged mid-session while its process runs is told once, as a role event through the
// mailbox that leads its next turn and never wakes it; a resting row's next start carries its role. A user's stop of a
// real manager's turn holds its mail in the mailbox until its `move_on` tool or the `moveOn` command releases it, or
// the row stops being a manager. A tag sets the session's model and effort from the `model` and `effort` settings.
// Every manager row is chat-only, so its chat draws only the user and the manager and its composer only the box. Main
// also reads each tagged manager's initiatives from the intake tool's ledgers (`intake ledgers` and `intake show`, read
// only) into the `managers.initiatives` keyed slot, every ledger of the manager's domains root first, writes the board
// through `intake` alone (a card per message the user typed to a manager and per form's notes, a card's waits, session links and moves, the
// install card of a finished worker run, a form's card waits), closes a worker's cards on a done, pushed result
// that owes the user nothing beyond installs, closes an open install card once the running app is at or above its
// version, links a session to the cards whose plan folder it reports, passes a finished plan session's cards to its build
// session, links a resumed session to its cards again, unlinks a closing session with a line saying where it stopped and
// sends the card's manager a `cards-stopped` event for the cards left in progress with no session, keeps in
// `managers.json` what it wants on each card (`wants`: each linked session's cards and unlink lines, each card's plan
// folder, each part's waits and the cards of closed sessions), the last
// renumber of each ledger it passed on (`renamedSeq`) and each plan row's resets (`resets`: the latest `resetsAt` seen
// and the latest handled), blocks a manager's stop through the `route-gate` Stop hook while a message the user typed or a form's notes are
// unrouted, sends a manager the cards it parked until a plan usage reset as a `reset-list` event (the reset times read
// from the `usage` snapshot), pins at each manager row's process start, after the manager rules, one standing
// instructions block per node on its domains' chains, root first (`decision show <node> --own --kind process --brief`
// for a node it owns, with `--passed-down` for an ancestor it does not, read only, rerun at each change the ledgers'
// watch hears), then one block per node of its other pinned and open decisions (`--not-kind process`), each block
// saying how many records in force it does not show, publishes each manager's domains (`managers.domains`) and, once a good
// list has gone through, the managers no domain charter names (`managers.domainPending`), both from the last good list,
// telling each once per pending spell, running or resting, as a `domain-pending` event through the mailbox that leads
// its next turn, and pinning that note at each of its process starts while it is pending, puts each manager row on
// workflow's Manager flow, its stage Waiting on you while the row's top activity in `sessions.activity` is Needs you,
// else Reviewing while it holds a worker's form, else Managing, with its initiatives that need the user counted, and
// offers a drive run the `managers.seed` fixture. Its page part draws the Managers section at the top of the side bar,
// each manager drawn as a brief card of one row (its title with Headless, its profile, Error and Needs you as row tags,
// Needs you also while `mailbox.views` shows it held; folded, its workers as small cards) and each worker nested under
// its manager with its slim line (its running time or idle, context, model and effort), sets `Answers forms` and its
// domain (`Domain: <names>`, or `Domain: none yet` while pending) on a manager's hub header, draws a tagged manager
// session's hub section Initiatives (the cards that need the user, each with why, then the cards in progress with their
// newest open session, then the work that starts next and the Done today fold), and runs the commands. It names `sessions` for the
// rows, their section, tags, close, end, close guards, projects, the presenter route, the `move_on` tool, the seed's
// connected sessions and the title a takeover sets (`setTitle`), and `chat` for the launch, close, clear and turn-end
// events, a row's process start, its running process, its own running subagents and tasks and its process end in
// `chat.session`, the end of chat's restore, a worker's replies, a manager's controls and their pick, the row
// instructions that carry a worker's note and a manager's rules, standing instructions and decisions, the mark that those moved
// (`pinsMoved`), the agent that called
// `move_on`, the chat-only manager rows, the launch check that refuses a domain-pending manager's `start_session` of a
// non-manager and a real manager's start of a non-manager, outside the `cardFreeRoles` roles, that names no cards
// (`addLaunchCheck`), a row's role and its change, the messages the user typed in a manager's
// chat (`userTyped`) and each one's write to the agent (`typedSent`, which captures it), a worker's transcript entries
// (`entries`), the send of a forwarded approval (`sendIntoTurn`, else
// `send`), the close of the manager a takeover ends (`close`), and the profile a hand-off launches its successor on and
// a manager's close records (`launch`, `profileOf`). Main names `mailbox` for the stop, stall, end, role,
// domain pending, cards stopped and review reminder events it sends (`send`), the mail a manager took in and
// a worker sent
// its manager (`messagesOf`), and the stop hold it puts on a manager and releases (`hold`, `release`). It names
// `checks` for a worker's check runs and git facts at its stop (`factsOf`) and the commits its result leaves on no
// remote (`commitsOf`). It names `agent-commands` for the exemptions that let a manager run its worker's stage
// action, and close its idle worker, with no Allow. Main names `workflow` for a manager's Manager flow base, a
// worker's stage and its workflow's declared stages, the plan folders sessions report and the finished plan's launch
// link, and `forms` for
// the actions the user approved in a manager's form (`approvedActions`) and its `notesSubmitted` event, and the `forms.held` slot: the held rounds of
// a worker and of a manager's review, which the reminder reads, and the `forms.cards` slot: the cards each open form
// names, which the card waits read; the page names `sessions` too for the rows' slim parts that draw a worker's chip in
// the hub (`drawSlimParts`), `workflow` for the demo step's sample flows on the workers, and `chat` for the hub
// sections (`addSidePart`), the demo's hub holds, the hub header's `Answers forms` and Domain tags (`setHeaderTag`),
// and a worker's clock and controls, and reads `forms` for the rounds held for a manager's review, `mailbox` for a
// manager's stop hold (`mailbox.views`) and `usage` for a worker's context and spend, which a missing `usage` leaves
// out. The main commands `forwardFormApproval` and `forwardChatApproval` act on their `arg.worker`, run from the
// session of that worker's manager. A manager's close, unless a takeover closes it, records it in `managers.state` and
// `managers.json` as ended: its title, host session, profile, answers switch and workers, kept 30 days. The main
// command `takeOver`, run from a manager's session (the successor's, through `run_command`), takes over `arg.from`:
// from a manager it moves every worker to the caller with the answers switch and closes `arg.from` as the user's close;
// from an ended manager it re-links each former worker still open, linked to no manager and no manager itself, copies
// the switch, and drops the ended record. Either way it then sets the caller's title to `arg.title`, `''` keeping
// `arg.from`'s, as `attach`'s `''` stands in for a left-out argument. The main command `setWorkerModel`, run from a
// manager's session, sets the model and effort of that manager's worker `arg.worker`, as the user's pick in the
// worker's picker does, `''` leaving one as it is; it refuses another manager's worker, a value the worker's picker
// lacks, and a worker the app neither runs nor knows the controls of. The main command `setManagerModel` does the same for the manager row `arg.manager` from any caller, and refuses a
// row that is not a manager. The attach of a worker to a domain pending
// manager is refused through main with `attachRefusal`'s text, which the page toasts. Each page command but
// `toggleHubFold` acts on its run's target, else its caller's session, else the row in focus; `toggleHubFold` acts on
// its run's target, else the focused pane's session, and flips one of that manager session's folds for the app run:
// `next` (the rest of Next) or `done` (Done today). `attach` always takes a string, since a
// `'string'` argument cannot be left out: `''` opens the manager picker, `'none'` detaches the row, any other value is
// the manager's row id.
export const managersManifest = definePlugin({
  id: 'managers',
  label: 'Managers',
  description:
    "Manager sessions: each holds worker sessions, and a worker's forms go to its manager first.",
  dependsOn: {
    main: [
      'sessions',
      'chat',
      'agent-commands',
      'workflow',
      'forms',
      'mailbox',
      'checks',
    ],
    page: ['sessions', 'workflow', 'chat'],
  },
  reads: { main: ['usage'], page: ['forms', 'usage', 'mailbox'] },
  commands: {
    toggleManager: {
      label: 'tag or untag a manager',
      group: 'sessions',
      runsIn: 'page',
      targets: true,
    },
    attach: {
      label: 'attach to a manager',
      group: 'sessions',
      runsIn: 'page',
      arg: 'string',
      targets: true,
    },
    toggleAnswers: {
      label: "flip the manager's answers switch",
      group: 'sessions',
      runsIn: 'page',
      targets: true,
    },
    moveOn: {
      label: 'let a held manager move on',
      group: 'sessions',
      runsIn: 'page',
      targets: true,
    },
    forwardFormApproval: {
      label: "forward the user's form approval to a worker",
      group: 'sessions',
      runsIn: 'main',
      arg: { worker: 'string', roundId: 'string' },
    },
    forwardChatApproval: {
      label: "forward the user's chat approval to a worker",
      group: 'sessions',
      runsIn: 'main',
      arg: { worker: 'string', quote: 'string' },
    },
    setWorkerModel: {
      label: "set a worker's model and effort",
      group: 'sessions',
      runsIn: 'main',
      arg: { worker: 'string', model: 'string', effort: 'string' },
    },
    setManagerModel: {
      label: "set a manager's model and effort",
      group: 'sessions',
      runsIn: 'main',
      arg: { manager: 'string', model: 'string', effort: 'string' },
    },
    takeOver: {
      label: "take over another manager's workers",
      group: 'sessions',
      runsIn: 'main',
      arg: { from: 'string', title: 'string' },
    },
    toggleHubFold: {
      label: 'open or fold an Initiatives fold',
      group: 'sessions',
      runsIn: 'page',
      arg: 'string',
      targets: true,
    },
    ...LIST_PICKER_COMMANDS,
  },
  scopes: { picker: 'In the manager picker' },
  settings: {
    layout: 'default',
    model: 'opus',
    effort: 'medium',
    stallMinutes: 30,
    flaggedWakeStreak: 3,
    lookupNudgeAfter: 6,
    staleCardHours: 24,
    role: 'manager',
    cardFreeRoles: ['artifact-publisher'] as string[],
  },
  settingControls: { layout: 'layout' },
  settingInfo: {
    layout: {
      label: 'Layout',
      description:
        "The managers layout a worker's slim line (its running time or idle, context, model and effort) and a manager hub's Initiatives draw in: a folder name in managers' layouts folder, or default.",
    },
    model: {
      label: 'Manager model',
      description:
        "The model a session takes when it is tagged a manager: a value of its harness's model picker. Empty, the tag leaves the model as it is.",
    },
    effort: {
      label: 'Manager effort',
      description:
        "The effort a session takes when it is tagged a manager: a value of its harness's effort picker. Empty, the tag leaves the effort as it is.",
    },
    stallMinutes: {
      label: 'Worker stall minutes',
      description:
        "How long a worker whose turn ended may wait on its own subagents or background tasks before its manager gets a stall event. The event leads the manager's next turn, and wakes it once per wait when the worker made no commit since its last stop, and once per finished turn that still waits when nothing it waits on still runs. 0 sends none.",
    },
    flaggedWakeStreak: {
      label: 'Flagged stops that wake',
      description:
        "How many flagged run-ending stops in a row (a check not passing, a test deleted or skipped, or the stop gate letting the stop through) make a worker's flagged turn end wake its manager even while the worker still waits on its own subagents or background tasks. 0 never wakes for it.",
    },
    lookupNudgeAfter: {
      label: 'Manager lookup nudge',
      description:
        "How many lookups (reads, greps, searches) a manager's main agent makes in one turn before the agent guard reminds it, once, to hand the question to a worker or a background agent. 0 sends none.",
    },
    staleCardHours: {
      label: 'Stale card hours',
      description:
        "How many hours an open card may go with no event before the Stale cards block under a worker's result lists it. 0 leaves the block out.",
    },
    role: {
      label: 'Manager role',
      description:
        "The role that makes a session a manager: a role folder name in chat's roles folder. Tagging a session sets this role; picking it at start tags the session.",
    },
    cardFreeRoles: {
      label: 'Roles that need no card',
      description:
        "The roles a manager starts without naming an Initiatives card. A start in any other role but the manager's must name one.",
    },
  },
  designDocs: [
    'docs/features/managers/design.md',
    'docs/features/roles/design.md',
    'docs/features/worker-stop-gates/design.md',
  ],
  themeTokens: {},
});
