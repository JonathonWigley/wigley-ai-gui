import { definePlugin } from '../../shared/define-plugin';
import { LIST_PICKER_COMMANDS } from '../../shared/list-picker-commands';

// Manager sessions: a row tagged as a manager holds worker rows, linked when the manager starts them with
// `start_session` or attached by hand, and a worker's forms go to its manager first through sessions' presenter route.
// Its main part keeps the roles and links in `managers.json` and the `managers.state` slot, ends a link at the close of
// either row or the end of a connected session, sends a running manager a report each time one of its workers stops,
// makes each manager's forms return at once without waiting for the user, forwards into a manager's own worker, as the
// user's own message, an approval the user gave that manager in its form or typed in its chat, when the source holds
// it, reminds a manager once of each worker form held for its review that a finished turn of it took in and left
// unreviewed, gives each worker a note naming its manager, with the rules the manager set with its `set_worker_rules`
// tool, at each of the worker's process starts, and tells a worker once when its link or its manager's rules change: at
// once while its turn runs, else, while its process runs, the worker is owed the note, which leads its next
// turn-starting message through chat's send prefix, never as a message of its own, and a clear of the worker or the end
// of its process drops; a resting worker is owed none, since its next start carries it. A row is a manager exactly
// while its chat role is the `role` setting: the tag command sets that role, or chat's default role on a manager, and
// each role change, a launch's start, the restore and a change of the setting bring the record in line, a manager saved
// with no role taking the setting's. A connected session has no chat role, so it is never a manager: the tag command
// refuses it, and one saved by an earlier run is dropped at the load with every row sessions no longer holds, its
// workers released. A row tagged or untagged mid-session while its process runs is told once, as a notice kept out of
// the manager's notifications, in its running turn or the next one as it starts, never by a message that wakes it; a
// resting row's next start carries its role. A user's stop of a real manager's turn holds every delivery to it through
// chat's `hold` until its `move_on` tool or the `moveOn` command releases them, or the row stops being a manager. A tag
// sets the session's model and effort from the `model` and `effort` settings. Every manager row is chat-only, so its
// chat draws only the user and the manager and its composer only the box, and main records each notice chat reports
// sent to a manager, and when its agent took it in, in the `managers.notifications` keyed slot, the newest 50 per
// manager saved in `managers.json`; a row that stops being a manager loses its list. Main also reads each tagged
// manager's initiatives from the intake tool's ledgers (`intake ledgers` and `intake show`, read only) into the
// `managers.initiatives` keyed slot, pins at each manager row's process start, after the manager rules, its domain's
// standing instructions (`decision show <domain> --kind process --brief`, read only, rerun at each change the
// ledgers' watch hears), puts each manager row on workflow's Manager flow, its stage Waiting on you while
// the row's top activity in `sessions.activity` is Needs you, else Reviewing while it holds a worker's form, else
// Managing, with its initiatives that need the user counted, and offers a drive run the `managers.seed` and
// `managers.setRules` fixtures. Its page part draws the Managers section at the top of the side bar, each manager drawn
// as a brief card with its card line (its state, `compacting` included, a held manager's waiting count and Move on, and
// its need-you count) and each worker nested under its manager with its slim line (its running time or idle, context,
// model and effort), sets `Answers forms` on a manager's hub header, draws a tagged manager session's hub sections
// Initiatives (the initiatives that need the user, grouped by what they wait on, with the workers that have them, and
// its Parked fold) and Worker chat (its notifications as a running conversation, folded until the user opens it), and
// runs the commands. It names `sessions` for the rows, their section, tags, close, end, close guards, projects, the
// presenter route, the `set_worker_rules` tool, the seed's connected sessions and the title a takeover sets
// (`setTitle`), and `chat` for the launch, close, clear and turn-end events, a row's process end in `chat.session`, the
// end of chat's restore, a worker's replies, a manager's running and the report's send, a manager's controls and their
// pick, the row instructions that carry a worker's note and a manager's rules and standing instructions, the send
// prefix that carries a worker's owed link note, the agent that called `set_worker_rules`, the chat-only manager rows,
// the stop hold and its release, the `noticeSent` and `noticeTakenIn` events the notifications record, a row's role,
// its change and its rules, the turn starts a role note waits for, and the messages the user typed in a manager's chat
// (`userTyped`), the send of a forwarded approval (`sendIntoTurn`, else `send`), the close of the manager a takeover
// ends (`close`), and the profile a hand-off launches its successor on and a manager's close records (`launch`,
// `profileOf`). It names `agent-commands` for the exemptions that let a manager run its worker's stage action, and
// close its idle worker, with no Allow. Main names `workflow` for a manager's Manager flow base and a worker's stage
// and its workflow's declared stages, and `forms` for the send rule its `sendsAtOnce` takes, the actions the user
// approved in a manager's form (`approvedActions`), and the `forms.held` slot: the held rounds of a worker and of a
// manager's review, which the reminder reads; the page names `sessions` too for the rows' slim parts that draw a
// worker's chip in the hub (`drawSlimParts`), `workflow` for the demo step's sample flows on the workers, and `chat`
// for the hub sections (`addSidePart`), the demo's hub holds, the hub header's `Answers forms` tag (`setHeaderTag`),
// and a worker's clock and controls, and reads `forms` for the rounds held for a manager's review and `usage` for a
// worker's context and spend, which a missing `usage` leaves out, and the core's `core.agentHarnesses` slot
// (`coreAgentHarnessesSlot`) for the hand-off picker's profiles. The main commands `forwardFormApproval` and
// `forwardChatApproval` act on their `arg.worker`, run from the session of that worker's manager. A manager's close,
// unless a takeover closes it, records it in `managers.state` and `managers.json` as ended: its title, host session,
// profile, answers switch, worker rules and workers, kept 30 days. The main command `takeOver`, run from a manager's
// session (the successor's, through `run_command`), takes over `arg.from`: from a manager it moves every worker to the
// caller with the answers switch and worker rules and closes `arg.from` as the user's close; from an ended manager it
// re-links each former worker still open, linked to no manager and no manager itself, copies the switch and rules, and
// drops the ended record. Either way it then sets the caller's title to `arg.title`, `''` keeping `arg.from`'s, as
// `attach`'s `''` stands in for a left-out argument. The page command `handOff` has no key: on a manager it opens a
// picker of every listed harness's profiles, the row's own first as its restart, and the pick has main launch a
// manager-role session on that profile in the row's folder, whose first message tells it to take the row over. Each
// page command but `toggleHubFold` and `showAllWorkerChat` acts on its run's target, else its caller's session, else
// the row in focus; those two act on their run's target, else the focused pane's session: `toggleHubFold` flips that
// manager session's `parked` fold, and `showAllWorkerChat` shows every held message of its Worker chat, each for the
// app run. `attach` always takes a string, since a `'string'` argument cannot be left out: `''` opens the manager
// picker, `'none'` detaches the row, any other value is the manager's row id.
export const managersManifest = definePlugin({
  id: 'managers',
  label: 'Managers',
  description:
    "Manager sessions: each holds worker sessions, and a worker's forms go to its manager first.",
  dependsOn: {
    main: ['sessions', 'chat', 'agent-commands', 'workflow', 'forms'],
    page: ['sessions', 'workflow', 'chat'],
  },
  reads: { main: [], page: ['forms', 'usage'] },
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
    takeOver: {
      label: "take over another manager's workers",
      group: 'sessions',
      runsIn: 'main',
      arg: { from: 'string', title: 'string' },
    },
    handOff: {
      label: 'hand off to a new manager',
      group: 'sessions',
      runsIn: 'page',
      targets: true,
    },
    toggleHubFold: {
      label: 'fold parked initiatives',
      group: 'sessions',
      runsIn: 'page',
      arg: 'string',
      targets: true,
    },
    showAllWorkerChat: {
      label: 'show the whole worker chat',
      group: 'sessions',
      runsIn: 'page',
      targets: true,
    },
    ...LIST_PICKER_COMMANDS,
  },
  scopes: { picker: 'In the manager and hand-off pickers' },
  settings: {
    layout: 'default',
    model: 'fable',
    effort: 'medium',
    stallMinutes: 30,
    role: 'manager',
  },
  settingControls: { layout: 'layout' },
  settingInfo: {
    layout: {
      label: 'Layout',
      description:
        "The managers layout a worker's slim line (its running time or idle, context, model and effort) and a manager hub's Initiatives and Worker chat draw in: a folder name in managers' layouts folder, or default.",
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
        'How long a worker whose turn ended may wait on its own subagents or background tasks before its manager gets a stall report; until then such a turn end sends the manager nothing. 0 sends no stall report.',
    },
    role: {
      label: 'Manager role',
      description:
        "The role that makes a session a manager: a role folder name in chat's roles folder. Tagging a session sets this role; picking it at start tags the session.",
    },
  },
  themeTokens: {},
});
